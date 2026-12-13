import { requestRestockNow, saveRestockSettings } from './schedule'
import { createSeed } from './seed'
import { endOfMonthOf } from './drugAudit'
import type { DbState } from './types'
import { addDays, newId, todayLocal } from './util'

/**
 * Fresh TRAINING data, loaded every time someone signs in (owner request 2026-12-05, training
 * only — remove when real individual logins arrive). Fictional demo data plus a realistic
 * starting point: stations partly stocked, open restock requests for both stations, NO checkoffs
 * done yet (every MICU "Not done today"), and a manual count due at both stations.
 */
/**
 * Bump when the training data changes: saved training data from an older version is replaced
 * the next time the app opens, so the owner sees the change without signing out and back in.
 */
export const TRAINING_DATA_VERSION = 'training-2026-12-13-st1'
/**
 * Earlier versions whose vials are still kept, except at units newly loaded since (owner 2026-12-12: M101 from its own sheet).
 * On a version change MICU drugs are also topped up to par (owner 2026-12-12: MICUs start full) — vials already there keep their dates.
 */
const KEEP_VIALS_FROM: Record<string, string[]> = {
  'training-2026-12-07-m102-real-vials': ['loc-m101', 'loc-st1'],
  'training-2026-12-12-m101': ['loc-st1'],
  'training-2026-12-12-micu-par': ['loc-st1'], // Station 1 from its own report (owner 2026-12-13)
}

export function createTrainingData(today = todayLocal()): DbState {
  let s = createSeed(today)
  const ADMIN = 'emp-admin'
  // Real supplies on M102, Station 2 (owner 2026-12-06) and M101 (its own sheet, owner 2026-12-12). No checkoffs done yet: every MICU starts "Not done today".
  // No practice drug vials (owner 2026-12-06): real vials come in through Receiving and are kept through sign-ins (keepVials).
  // Monthly drug expiration audit ON, first one the last day of this week (owner 2026-12-07)
  s.drugAuditSettings = { on: true, start: endOfMonthOf(today) }
  // Scheduled restock every 14 days (next one in a week), count reminder due today; open request for Station 2 now
  s = saveRestockSettings(s, ADMIN, {
    sameForAll: true,
    all: { restock: { on: true, everyDays: 14, start: addDays(today, -7) }, count: { on: true, everyDays: 14, start: today } },
    perLocation: {},
  })
  for (const st of ['loc-st2', 'loc-st1']) try { s = requestRestockNow(s, ADMIN, st) } catch { /* already at par */ }
  s.migrations = [...(s.migrations ?? []), TRAINING_DATA_VERSION]
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: ADMIN, action: 'data.training', detail: 'Fresh training data loaded at sign-in' })
  return s
}

/**
 * Owner 2026-12-06: the training reset puts the demo stock back but KEEPS the barcodes people linked
 * (a real vial scanned once in Receiving → "Unknown barcode" → picked the drug). Copies each supply's
 * barcode, extra barcodes and FDA drug identity from the old data onto the fresh data (same supply id).
 * A code that would end up on two supplies is skipped (barcodes must stay unique).
 */
export function keepLinkedBarcodes(fresh: DbState, old: DbState | null | undefined): DbState {
  if (!old?.products?.length) return fresh
  const oldById = new Map(old.products.map((p) => [p.id, p]))
  const owner = new Map<string, string>() // code → product id, after the merge
  const next = fresh.products.map((p) => {
    const o = oldById.get(p.id)
    return o ? { ...p, barcode: o.barcode, barcodeAliases: [...o.barcodeAliases], ...(o.fdaKey ? { fdaKey: o.fdaKey } : {}) } : p
  })
  for (const p of next) {
    const keep = (c: string) => !c || !owner.has(c) || owner.get(c) === p.id
    if (!keep(p.barcode)) p.barcode = fresh.products.find((x) => x.id === p.id)!.barcode
    p.barcodeAliases = p.barcodeAliases.filter(keep)
    for (const c of [p.barcode, ...p.barcodeAliases]) if (c) owner.set(c, p.id)
  }
  return { ...fresh, products: next }
}

/**
 * Owner 2026-12-07: drug vials are REAL — Station 2 starts with the cycle-count sheet's vials (expiration
 * "not entered yet" until someone scans one and types the label date), plus whatever is received.
 * The training reset keeps the vials as they were (where they are, with the dates people entered), as long
 * as the saved data is from this same training version. Test-fixture data is used as is.
 */
export function keepVials(fresh: DbState, old: DbState | null | undefined): DbState {
  if (!old?.items || (fresh.migrations ?? []).includes('test-fixture')) return fresh
  const om = old.migrations ?? []
  const prev = Object.keys(KEEP_VIALS_FROM).find((v) => om.includes(v))
  if (!om.includes(TRAINING_DATA_VERSION) && !prev) return fresh // older data (e.g. practice vials): start from the sheet
  const newUnits = new Set(om.includes(TRAINING_DATA_VERSION) ? [] : KEEP_VIALS_FROM[prev!]) // units loaded after that version: vials from the sheet
  const products = new Set(fresh.products.map((p) => p.id))
  const locations = new Set(fresh.locations.map((l) => l.id))
  const keep = old.items.filter((i) => i.status === 'in_stock' && products.has(i.productId) && locations.has(i.locationId) && !newUnits.has(i.locationId) && !/-DEMO-/.test(i.lot))
  const uids = new Set(keep.map((i) => i.uid))
  const added = fresh.items.filter((i) => newUnits.has(i.locationId) && !uids.has(i.uid))
  if (!om.includes(TRAINING_DATA_VERSION)) {
    // version change: MICU drugs short of par get blank-date vials from the fresh data (never removes any)
    const micu = new Set(fresh.locations.filter((l) => l.kind === 'ambulance').map((l) => l.id))
    const have = new Map<string, number>()
    for (const i of [...keep, ...added]) have.set(`${i.locationId}|${i.productId}`, (have.get(`${i.locationId}|${i.productId}`) ?? 0) + 1)
    for (const i of fresh.items) {
      const k = `${i.locationId}|${i.productId}`
      if (!micu.has(i.locationId) || newUnits.has(i.locationId) || uids.has(i.uid)) continue
      const want = fresh.items.filter((x) => x.locationId === i.locationId && x.productId === i.productId).length
      if ((have.get(k) ?? 0) < want) { added.push(i); uids.add(i.uid); have.set(k, (have.get(k) ?? 0) + 1) }
    }
  }
  return { ...fresh, items: [...keep, ...added].map((i) => ({ ...i })) }
}

/** The drug audit setting (on/off, date) and the audits already done survive the training reset (owner 2026-12-07). */
export function keepDrugAudit(fresh: DbState, old: DbState | null | undefined): DbState {
  if (!old || (fresh.migrations ?? []).includes('test-fixture')) return fresh
  return { ...fresh, ...(old.drugAuditSettings ? { drugAuditSettings: { ...old.drugAuditSettings } } : {}), drugAudits: [...(old.drugAudits ?? [])] }
}
