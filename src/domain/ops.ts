// All inventory changes go through these functions. Each one:
//  1. checks the employee's permission (backend enforcement, not just UI),
//  2. validates everything BEFORE changing anything,
//  3. returns a brand-new state (all-or-nothing, like a database transaction),
//  4. records a transaction and/or audit entry.
// The Supabase backend will implement the same operations as Postgres functions.

import { can, type Permission } from './permissions'
import { productsUsingCode } from './scan'
import { createSeed, DEFAULT_AMBULANCE_EQUIPMENT, defaultCheckMode } from './seed'
import { foundBySupply, lineMin, lineStatus, needsReplacing } from './checkoff'
import type { CheckMode, CheckoffLine, DbState, Employee, ID, Location, Product, Stock, Transaction, TxLine } from './types'
import { newId, newItemUid } from './util'
import { availableAt, heldAt, heldItemIds, receivingLocation, SUPPLIER } from './queries'

export class OpError extends Error {}

/**
 * Can this employee transfer out of this location (optionally: to this destination)?
 * Firefighter / Paramedics may only move supplies from a station closet to a MICU.
 */
/**
 * OWNER 2026-12-08: "have [Firefighter / Paramedics] log into a unit during the log in screen. If someone logs in and says
 * they are on M102 they can't be doing inventory transfers to M101. Same with Daily Check Offs." Only roles that fill units
 * (no general transfer right) are bound to a unit; supervisors / supply managers / admins are not.
 */
export function unitBound(s: DbState, employeeId: ID): boolean {
  const e = s.employees.find((x) => x.id === employeeId)
  return !s.noUnitSignIn && !!e && !can(e.role, 'inventory.transfer') && can(e.role, 'inventory.fill_unit')
}
/** The MICU this person signed in on: an id, null (no unit today), or undefined (not chosen yet). */
export function assignedUnit(s: DbState, employeeId: ID): ID | null | undefined {
  return s.unitAssignments?.[employeeId]
}
/** May this person work on this MICU (checkoff, supplies sent to it)? Always yes for people not bound to a unit. */
export function onAssignedUnit(s: DbState, employeeId: ID, locationId: ID): boolean {
  return !unitBound(s, employeeId) || assignedUnit(s, employeeId) === locationId
}
export function notYourUnitMsg(s: DbState, employeeId: ID, loc: Location): string {
  const a = assignedUnit(s, employeeId)
  const name = a ? s.locations.find((l) => l.id === a)?.name : null
  return name ? `You're signed in on ${name}, not ${loc.name}. Sign in on ${loc.name} to work on it.` : `You're not signed in on a unit today, so you can't work on ${loc.name}. Sign in on ${loc.name} to work on it.`
}

/** Sign-in: which MICU (or none) a Firefighter / Paramedic is on today. */
export function setUnitAssignment(prev: DbState, employeeId: ID, unitId: ID | null): DbState {
  const s = structuredClone(prev)
  const e = actor(s, employeeId)
  if (unitId !== null) {
    const l = s.locations.find((x) => x.id === unitId && !x.archived)
    if (!l || l.kind !== 'ambulance') throw new OpError('Pick a MICU.')
  }
  s.unitAssignments = { ...(s.unitAssignments ?? {}), [employeeId]: unitId }
  audit(s, employeeId, 'session.unit', `${e.name} signed in on ${unitId ? s.locations.find((l) => l.id === unitId)!.name : 'no unit'}`)
  return s
}

export function canTransferFrom(s: DbState, employeeId: ID, loc: Location, to?: Location): boolean {
  const e = s.employees.find((x) => x.id === employeeId)
  if (!e) return false
  if (can(e.role, 'inventory.transfer')) return !loc.restricted || can(e.role, 'inventory.transfer_restricted')
  return can(e.role, 'inventory.fill_unit') && loc.kind === 'closet' && !loc.restricted && (!to || (to.kind === 'ambulance' && onAssignedUnit(s, employeeId, to.id)))
}

/** Can this employee mark this request filled / cancel it? */
export function canCloseRequest(s: DbState, employeeId: ID, r: { locationId: ID }, status: 'filled' | 'cancelled'): boolean {
  const e = s.employees.find((x) => x.id === employeeId)
  if (!e) return false
  if (can(e.role, 'replenishment.manage')) return true
  return status === 'filled' && can(e.role, 'inventory.fill_unit') && s.locations.find((l) => l.id === r.locationId)?.kind === 'ambulance' && onAssignedUnit(s, employeeId, r.locationId)
}

function actor(s: DbState, employeeId: ID, perm?: Permission): Employee {
  const e = s.employees.find((x) => x.id === employeeId && x.active)
  if (!e) throw new OpError('Unknown or inactive employee.')
  if (perm && !can(e.role, perm)) throw new OpError('You do not have permission to do that.')
  return e
}

function audit(s: DbState, employeeId: ID, action: string, detail: string) {
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId, action, detail })
}

function activeLoc(s: DbState, id: ID): Location {
  const l = s.locations.find((x) => x.id === id)
  if (!l) throw new OpError('Location not found.')
  if (l.archived) throw new OpError(`${l.name} is archived.`)
  return l
}

function isInt(n: number) {
  return Number.isInteger(n) && n >= 0
}

/** Make sure a product has a stock row (layout slot + min/max) at a location. */
function ensureStock(s: DbState, locationId: ID, productId: ID): Stock {
  let st = s.stock.find((x) => x.locationId === locationId && x.productId === productId)
  if (!st) {
    const sorts = s.stock.filter((x) => x.locationId === locationId).map((x) => x.sort)
    const p = s.products.find((x) => x.id === productId)
    st = { id: newId(), locationId, productId, sectionId: null, sort: sorts.length ? Math.max(...sorts) + 1 : 0, qty: 0, min: 0, max: 0, binBarcode: '', checkMode: p ? defaultCheckMode(p) : 'count' }
    s.stock.push(st)
  }
  return st
}

// ---------------------------------------------------------------- transfers

export interface TransferInput {
  requestId: ID
  employeeId: ID
  fromLocationId: ID
  toLocationId: ID
  bulk: { productId: ID; qty: number }[]
  itemIds: ID[]
  note?: string
  /** Supply request this transfer fills (links it so the request can be marked filled). */
  replenishmentId?: ID
  /**
   * What was read when each vial was scanned before sending (owner decision 2026-12-05: every
   * drug vial is scanned). The scanned lot / expiration replace what was on record.
   */
  vialChecks?: { itemId: ID; lot: string; expiration: string }[]
}

export function transfer(prev: DbState, inp: TransferInput): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId)
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('This transfer was already completed.')
  const from = activeLoc(s, inp.fromLocationId)
  const to = activeLoc(s, inp.toLocationId)
  if (!canTransferFrom(s, inp.employeeId, from, to)) {
    const e = s.employees.find((x) => x.id === inp.employeeId)!
    if (!can(e.role, 'inventory.transfer') && !can(e.role, 'inventory.fill_unit')) throw new OpError('You do not have permission to do that.')
    if (to.kind === 'ambulance' && !onAssignedUnit(s, inp.employeeId, to.id)) throw new OpError(notYourUnitMsg(s, inp.employeeId, to))
    throw new OpError(can(e.role, 'inventory.transfer') ? `Only supply managers and administrators can transfer out of ${from.name}.` : 'Firefighter / Paramedics can only transfer from a station closet to a MICU.')
  }
  if (from.id === to.id) throw new OpError('Origin and destination must be different.')

  // Merge duplicate bulk lines for the same product
  const bulk = new Map<ID, number>()
  for (const l of inp.bulk) {
    if (!isInt(l.qty) || l.qty === 0) throw new OpError('Quantities must be whole numbers greater than zero.')
    bulk.set(l.productId, (bulk.get(l.productId) ?? 0) + l.qty)
  }
  if (!bulk.size && !inp.itemIds.length) throw new OpError('Nothing to transfer.')

  for (const [productId, qty] of bulk) {
    const p = s.products.find((x) => x.id === productId)
    if (!p) throw new OpError('Product not found.')
    if (p.tracking !== 'bulk') throw new OpError(`${p.name} is individually tracked — each unit must be scanned.`)
    const avail = availableAt(s, from.id, productId, inp.replenishmentId) // held supplies are locked
    const held = heldAt(s, from.id, productId, inp.replenishmentId)
    if (qty > avail) throw new OpError(`Only ${avail} ${p.name} available at ${from.name}${held ? ` (${held} on hold for a MICU)` : ''}.`)
  }

  if (new Set(inp.itemIds).size !== inp.itemIds.length) throw new OpError('The same unit was scanned more than once.')
  const heldIds = heldItemIds(s, inp.replenishmentId)
  const items = inp.itemIds.map((id) => {
    const it = s.items.find((x) => x.id === id)
    if (!it) throw new OpError('Unit not found.')
    if (heldIds.has(it.id)) {
      const h = s.replenishments.find((r) => r.status === 'open' && r.pending?.itemIds.includes(it.id))
      throw new OpError(`${it.uid} is on hold for ${s.locations.find((l) => l.id === h?.locationId)?.name ?? 'a MICU'} — pick another vial.`)
    }
    if (it.status !== 'in_stock') throw new OpError(`${it.uid} is no longer in stock.`)
    if (it.locationId !== from.id) throw new OpError(`${it.uid} is not at ${from.name}. It may have already been transferred.`)
    return it
  })
  for (const c of inp.vialChecks ?? []) {
    if (!inp.itemIds.includes(c.itemId)) throw new OpError('A scanned vial is not on this transfer.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.expiration)) throw new OpError('Every scanned vial needs an expiration date.')
  }

  // --- all checks passed: apply
  const lines: TxLine[] = []
  for (const [productId, qty] of bulk) {
    s.stock.find((x) => x.locationId === from.id && x.productId === productId)!.qty -= qty
    ensureStock(s, to.id, productId).qty += qty
    lines.push({ productId, qty, itemIds: [] })
  }
  const byProduct = new Map<ID, ID[]>()
  for (const it of items) {
    const c = inp.vialChecks?.find((x) => x.itemId === it.id)
    if (c && (c.expiration !== it.expiration || (c.lot.trim() && c.lot.trim() !== it.lot))) {
      audit(s, inp.employeeId, 'item.verified', `${it.uid}: scanned lot ${c.lot.trim() || it.lot}, exp ${c.expiration} (record said lot ${it.lot}, exp ${it.expiration})`)
      it.expiration = c.expiration
      if (c.lot.trim()) it.lot = c.lot.trim()
    }
    it.locationId = to.id
    ensureStock(s, to.id, it.productId)
    byProduct.set(it.productId, [...(byProduct.get(it.productId) ?? []), it.id])
  }
  for (const [productId, ids] of byProduct) lines.push({ productId, qty: ids.length, itemIds: ids })

  const tx: Transaction = {
    id: newId(),
    requestId: inp.requestId,
    type: 'transfer',
    at: new Date().toISOString(),
    employeeId: inp.employeeId,
    fromLocationId: from.id,
    toLocationId: to.id,
    lines,
    reason: inp.note?.trim() ?? '',
  }
  s.transactions.push(tx)
  if (inp.replenishmentId) {
    const r = s.replenishments.find((x) => x.id === inp.replenishmentId)
    if (!r || r.status !== 'open') throw new OpError('That supply request is no longer open.')
    if (r.locationId !== to.id) throw new OpError(`That supply request is for ${s.locations.find((l) => l.id === r.locationId)?.name}.`)
    r.transferIds = [...(r.transferIds ?? []), tx.id]
  }
  return s
}

// ---------------------------------------------------------------- adjustments

export function adjustQuantity(prev: DbState, inp: { requestId: ID; employeeId: ID; locationId: ID; productId: ID; newQty: number; reason: string }): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId, 'inventory.adjust')
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('Already saved.')
  if (!inp.reason.trim()) throw new OpError('A reason is required for every adjustment.')
  if (!isInt(inp.newQty)) throw new OpError('Quantity must be a whole number, zero or more.')
  const loc = activeLoc(s, inp.locationId)
  const p = s.products.find((x) => x.id === inp.productId)
  if (!p) throw new OpError('Product not found.')
  if (p.tracking !== 'bulk') throw new OpError('Individually tracked units are adjusted one unit at a time.')
  const st = ensureStock(s, loc.id, p.id)
  const diff = inp.newQty - st.qty
  if (diff === 0) throw new OpError('Quantity is unchanged.')
  st.qty = inp.newQty
  s.transactions.push({
    id: newId(), requestId: inp.requestId, type: 'adjust', at: new Date().toISOString(), employeeId: inp.employeeId,
    fromLocationId: diff < 0 ? loc.id : null, toLocationId: diff > 0 ? loc.id : null,
    lines: [{ productId: p.id, qty: Math.abs(diff), itemIds: [] }], reason: inp.reason.trim(),
  })
  return s
}

/** Who may do a manual count here: adjusters anywhere; fire medics at every supply closet incl. Main Inventory (owner 2026-12-05), not MICUs. */
export function canManualCount(s: DbState, employeeId: ID, loc: Location): boolean {
  const e = s.employees.find((x) => x.id === employeeId)
  if (!e || loc.archived) return false
  if (can(e.role, 'inventory.adjust')) return true
  return can(e.role, 'inventory.count') && loc.kind === 'closet'
}

export interface ManualCountInput {
  requestId: ID
  employeeId: ID
  locationId: ID
  counts: { productId: ID; qty: number }[]
}

/**
 * Manual count of a supply closet: fixes discrepancies by setting what is really on the shelf.
 * Supplies: the quantity is set. Medications: a lower count removes units (expired first, then the
 * soonest to expire); a higher count is refused, because new medications must come in through
 * Receiving or a Transfer so their lot and expiration are recorded. Each change is recorded.
 */
export function manualCount(prev: DbState, inp: ManualCountInput): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId)
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('Already saved.')
  const loc = activeLoc(s, inp.locationId)
  if (!canManualCount(s, inp.employeeId, loc)) {
    throw new OpError(loc.kind !== 'closet' ? 'Manual counts are for supply closets. Units are counted on the daily checkoff.' : 'Your role cannot do manual counts.')
  }
  const at = new Date().toISOString()
  const today = at.slice(0, 10)
  let changed = 0
  for (const c of inp.counts) {
    if (!isInt(c.qty)) throw new OpError('Counts must be whole numbers, zero or more.')
    const p = s.products.find((x) => x.id === c.productId)
    if (!p) throw new OpError('Product not found.')
    const tx = (diff: number, itemIds: ID[]) => s.transactions.push({
      id: newId(), requestId: inp.requestId, type: 'adjust', at, employeeId: inp.employeeId,
      fromLocationId: diff < 0 ? loc.id : null, toLocationId: diff > 0 ? loc.id : null,
      lines: [{ productId: p.id, qty: Math.abs(diff), itemIds }], reason: 'Manual count',
    })
    if (p.tracking === 'bulk') {
      const st = ensureStock(s, loc.id, p.id)
      const diff = c.qty - st.qty
      if (diff === 0) continue
      st.qty = c.qty
      tx(diff, [])
      changed++
      continue
    }
    const heldNow = heldItemIds(s) // vials on hold for a MICU are removed last
    const units = s.items
      .filter((it) => it.locationId === loc.id && it.productId === p.id && it.status === 'in_stock')
      .sort((a, b) => Number(heldNow.has(a.id)) - Number(heldNow.has(b.id)) || Number(b.expiration < today) - Number(a.expiration < today) || a.expiration.localeCompare(b.expiration))
    const diff = c.qty - units.length
    if (diff === 0) continue
    if (p.controlled) throw new OpError('Controlled substances must be handled in the Narcotics module.')
    if (diff > 0) throw new OpError(`${p.name}: to add medications, receive or transfer them so the lot and expiration are recorded.`)
    const gone = units.slice(0, -diff)
    for (const it of gone) it.status = 'removed'
    tx(diff, gone.map((it) => it.id))
    changed++
  }
  if (changed === 0) {
    // Everything matched: record that the count was done (clears a scheduled "count due").
    s.transactions.push({ id: newId(), requestId: inp.requestId, type: 'adjust', at, employeeId: inp.employeeId, fromLocationId: loc.id, toLocationId: null, lines: [], reason: 'Manual count' })
  }
  return s
}

/**
 * OWNER 2026-12-07: "we need a droperidol… there are 5 physical ones in the closet but somehow the count got [messed] up".
 * On a transfer, when the closet shows too few of a supply, the person transferring types how many are REALLY on the
 * shelf and the closet's count goes up to that (only up — lowering is a Manual count). Anyone who may transfer out of
 * this closet may do it (medics too). Drugs: the missing vials are added with lot / expiration "not entered yet" —
 * the transfer scan then records each one's date. Recorded with the person's name ('Count fixed during a transfer').
 */
export function fixCountForTransfer(prev: DbState, inp: { requestId: ID; employeeId: ID; locationId: ID; productId: ID; qty: number }): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId)
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('Already saved.')
  const loc = activeLoc(s, inp.locationId)
  if (loc.kind !== 'closet') throw new OpError('Counts can only be fixed here for a supply closet.')
  if (!canTransferFrom(s, inp.employeeId, loc)) throw new OpError(`You cannot transfer out of ${loc.name}, so you cannot fix its count here.`)
  const p = s.products.find((x) => x.id === inp.productId && !x.archived)
  if (!p) throw new OpError('Product not found.')
  if (p.controlled) throw new OpError('Controlled substances must be handled in the Narcotics module.')
  if (!isInt(inp.qty)) throw new OpError('Type how many are on the shelf (a whole number).')
  const at = new Date().toISOString()
  const tx = (diff: number, itemIds: ID[]) => s.transactions.push({
    id: newId(), requestId: inp.requestId, type: 'adjust', at, employeeId: inp.employeeId,
    fromLocationId: null, toLocationId: loc.id, lines: [{ productId: p.id, qty: diff, itemIds }], reason: 'Count fixed during a transfer',
  })
  let before: number
  if (p.tracking === 'bulk') {
    const st = ensureStock(s, loc.id, p.id)
    before = st.qty
    if (inp.qty <= before) throw new OpError(`${loc.name} already shows ${before} ${p.name}. Type a bigger number, or do a Manual count to lower it.`)
    st.qty = inp.qty
    tx(inp.qty - before, [])
  } else {
    const units = s.items.filter((it) => it.locationId === loc.id && it.productId === p.id && it.status === 'in_stock')
    before = units.length
    if (inp.qty <= before) throw new OpError(`${loc.name} already shows ${before} ${p.name}. Type a bigger number, or do a Manual count to lower it.`)
    if (inp.qty - before > 200) throw new OpError('That is more than 200 to add at once — check the number.')
    ensureStock(s, loc.id, p.id)
    const uids = new Set(s.items.map((i) => i.uid))
    const ids: ID[] = []
    for (let k = before; k < inp.qty; k++) {
      const uid = newItemUid(uids)
      uids.add(uid)
      const id = newId()
      s.items.push({ id, uid, productId: p.id, locationId: loc.id, status: 'in_stock', lot: '', expiration: '', serial: '', manufacturerBarcode: '', rfidEpc: null, receivedAt: at })
      ids.push(id)
    }
    tx(ids.length, ids)
  }
  s.audit.push({ id: newId(), at, employeeId: inp.employeeId, action: 'inventory.fix_count', detail: `${loc.name} ${p.name}: count fixed from ${before} to ${inp.qty} during a transfer` })
  return s
}

/** Remove one individually tracked unit from inventory (e.g. broken vial). History is kept. */
export function removeItem(prev: DbState, inp: { requestId: ID; employeeId: ID; itemId: ID; status: 'disposed' | 'removed'; reason: string }): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId, 'inventory.adjust')
  if (!inp.reason.trim()) throw new OpError('A reason is required.')
  const it = s.items.find((x) => x.id === inp.itemId)
  if (!it || it.status !== 'in_stock') throw new OpError('Unit is not in stock.')
  const p = s.products.find((x) => x.id === it.productId)
  if (p?.controlled) throw new OpError('Controlled substances must be handled in the Narcotics module.')
  it.status = inp.status
  s.transactions.push({
    id: newId(), requestId: inp.requestId, type: 'adjust', at: new Date().toISOString(), employeeId: inp.employeeId,
    fromLocationId: it.locationId, toLocationId: null, lines: [{ productId: it.productId, qty: 1, itemIds: [it.id] }], reason: inp.reason.trim(),
  })
  return s
}

/** Vials to pull at a location: expired or due for replacement (≤ REPLACE_DAYS_BEFORE), not controlled. */
export function expiredToPull(s: DbState, locationId: ID, today?: string) {
  const held = heldItemIds(s) // a vial on hold for a MICU stays with its request
  return s.items.filter((it) => it.locationId === locationId && it.status === 'in_stock' && needsReplacing(it.expiration, today) && !held.has(it.id) && !s.products.find((p) => p.id === it.productId)?.controlled)
}

/**
 * "Pull expired" (owner request 2026-12-06): removes every expired / due-for-replacement drug vial
 * at a location in one step, recorded with who and when. Fire medics may do this (MICUs and closets).
 */
/** Pulls expired / due-for-replacement vials; `itemIds` picks which ones (default: all of them). */
export function pullExpired(prev: DbState, inp: { requestId: ID; employeeId: ID; locationId: ID; itemIds?: ID[] }): DbState {
  const s = structuredClone(prev)
  const e = actor(s, inp.employeeId)
  if (!can(e.role, 'inventory.adjust') && !can(e.role, 'checkoff.perform')) throw new OpError('You do not have permission to do that.')
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('Already saved.')
  const loc = activeLoc(s, inp.locationId)
  const all = expiredToPull(s, loc.id)
  if (inp.itemIds && inp.itemIds.some((id) => !all.some((it) => it.id === id))) throw new OpError(`A picked vial is no longer an expiring drug at ${loc.name}. Close and try again.`)
  const pull = inp.itemIds ? all.filter((it) => inp.itemIds!.includes(it.id)) : all
  if (!pull.length) throw new OpError(inp.itemIds ? 'Pick at least one vial to remove.' : `No expired drugs at ${loc.name}.`)
  const byProduct = new Map<ID, ID[]>()
  for (const it of pull) {
    it.status = 'disposed'
    byProduct.set(it.productId, [...(byProduct.get(it.productId) ?? []), it.id])
  }
  s.transactions.push({
    id: newId(), requestId: inp.requestId, type: 'adjust', at: new Date().toISOString(), employeeId: inp.employeeId,
    fromLocationId: loc.id, toLocationId: null, lines: [...byProduct].map(([productId, itemIds]) => ({ productId, qty: itemIds.length, itemIds })), reason: 'Expired — removed',
  })
  audit(s, inp.employeeId, 'items.pull_expired', `${loc.name}: ${pull.length} vial(s)`)
  return s
}

// ---------------------------------------------------------------- layout

export interface LayoutDraft {
  sections: { id: ID; name: string; area?: string }[] // in order; area = MICU area (Inside / Outside / Red Bag / Monitor)
  /** every product slot at this location, in order; sectionId null = unassigned */
  slots: { stockId: ID | null; productId: ID; sectionId: ID | null }[]
  /**
   * A supply's OTHER compartments (Stock.spots[1..], M102), placed by the editor like any supply (owner 2026-12-06).
   * sort = position in the same running order as slots. Left out = they keep their place.
   */
  spots?: { productId: ID; spot: number; sectionId: ID; sort: number }[]
}

/**
 * Save a location's physical layout. Only names, order and placement change —
 * quantities, lots, expirations and unit ids are never touched.
 */
export function saveLayout(prev: DbState, employeeId: ID, locationId: ID, draft: LayoutDraft): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'layout.edit')
  const loc = activeLoc(s, locationId)
  const names = draft.sections.map((x) => x.name.trim())
  if (names.some((n) => !n)) throw new OpError('Every section needs a name.')
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new OpError('Section names must be unique within a location.')
  const productIds = draft.slots.map((x) => x.productId)
  if (new Set(productIds).size !== productIds.length) throw new OpError('A product can only appear once per location.')

  // Sections removed from the draft must be empty
  const keep = new Set(draft.sections.map((x) => x.id))
  const draftSec = new Set(draft.slots.map((x) => x.sectionId))
  const spotSec = new Set(draft.spots ? draft.spots.map((x) => x.sectionId) : s.stock.filter((x) => x.locationId === loc.id).flatMap((x) => (x.spots ?? []).slice(1).map((sp) => sp.sectionId)))
  for (const old of s.sections.filter((x) => x.locationId === loc.id && !keep.has(x.id))) {
    if (draftSec.has(old.id) || spotSec.has(old.id)) throw new OpError(`Section "${old.name}" still has supplies.`)
  }
  s.sections = s.sections.filter((x) => x.locationId !== loc.id || keep.has(x.id))
  draft.sections.forEach((d, i) => {
    const ex = s.sections.find((x) => x.id === d.id)
    if (ex) Object.assign(ex, { name: d.name.trim(), sort: i }, d.area ? { area: d.area } : {})
    else s.sections.push({ id: d.id, locationId: loc.id, name: d.name.trim(), sort: i, ...(d.area ? { area: d.area } : {}) })
  })

  // Existing stock rows must all still be present (layout can't delete inventory)
  const existing = s.stock.filter((x) => x.locationId === loc.id)
  for (const st of existing) if (!draft.slots.some((d) => d.stockId === st.id)) throw new OpError('Layout is out of date — reopen the editor.')
  // Order of each section before the change, including a supply's other compartments (Stock.spots)
  type Row = { st: Stock; spot: number; sort: number }
  const before = new Map<ID, Row[]>()
  for (const st of existing) {
    const rows: Row[] = st.spots?.length ? st.spots.map((sp, i) => ({ st, spot: i, sort: sp.sort, sec: sp.sectionId })) as (Row & { sec: ID })[] : st.sectionId ? [{ st, spot: -1, sort: st.sort, sec: st.sectionId } as Row & { sec: ID }] : []
    for (const r of rows as (Row & { sec: ID })[]) before.set(r.sec, [...(before.get(r.sec) ?? []), r])
  }
  for (const rows of before.values()) rows.sort((a, b) => a.sort - b.sort)
  draft.slots.forEach((d, i) => {
    if (d.sectionId && !keep.has(d.sectionId)) throw new OpError('Supply placed in an unknown section.')
    const st = d.stockId ? existing.find((x) => x.id === d.stockId) : ensureStock(s, loc.id, d.productId)
    if (!st || st.productId !== d.productId) throw new OpError('Layout is out of date — reopen the editor.')
    st.sectionId = d.sectionId
    st.sort = i
    if (st.spots?.length && d.sectionId) Object.assign(st.spots[0], { sectionId: d.sectionId, sort: i }) // the editor shows a supply's first compartment
  })
  if (draft.spots) {
    for (const d of draft.spots) {
      const st = existing.find((x) => x.productId === d.productId)
      if (!st?.spots || d.spot < 1 || d.spot >= st.spots.length) throw new OpError('Layout is out of date — reopen the editor.')
      if (!keep.has(d.sectionId)) throw new OpError('Supply placed in an unknown section.')
      Object.assign(st.spots[d.spot], { sectionId: d.sectionId, sort: d.sort })
    }
    for (const st of existing) {
      if (st.spots && new Set(st.spots.map((x) => x.sectionId)).size !== st.spots.length) throw new OpError(`${s.products.find((p) => p.id === st.productId)?.name ?? 'A supply'} is in the same compartment twice.`)
    }
  } else for (const rows of before.values()) {
    // other compartments keep their place: right after the supply that was above them
    let last = -1
    let k = 0
    for (const r of rows) {
      if (r.spot > 0) r.st.spots![r.spot].sort = last + ++k / 1000
      else { last = r.st.sort; k = 0 }
    }
  }
  audit(s, employeeId, 'layout.save', `${loc.name}: ${draft.sections.length} sections, ${draft.slots.length} supplies`)
  return s
}

// ---------------------------------------------------------------- catalog & barcodes

export function checkCodeFree(s: DbState, code: string, productId: ID) {
  const others = productsUsingCode(s, code).filter((id) => id !== productId)
  if (others.length) {
    const p = s.products.find((x) => x.id === others[0])
    throw new OpError(`Barcode ${code} is already assigned to ${p?.name ?? 'another product'}.`)
  }
  if (s.items.some((i) => i.uid === code.trim().toUpperCase())) throw new OpError('That code is a medication unit label.')
}

export function saveProduct(prev: DbState, employeeId: ID, p: Product): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'catalog.edit')
  if (!p.name.trim()) throw new OpError('Product name is required.')
  for (const n of [p.unitCost, p.packageQty, p.caseQty]) if (!(n >= 0) || !Number.isFinite(n)) throw new OpError('Costs and quantities must be zero or more.')
  const codes = [p.barcode, ...p.barcodeAliases].map((c) => c.trim()).filter(Boolean)
  if (new Set(codes).size !== codes.length) throw new OpError('The same barcode is listed twice.')
  for (const c of codes) checkCodeFree(s, c, p.id)
  const existing = s.products.find((x) => x.id === p.id)
  if (existing?.tracking === 'individual' && p.tracking === 'bulk' && s.items.some((i) => i.productId === p.id && i.status === 'in_stock'))
    throw new OpError('Units of this product are tracked individually; it cannot be switched to bulk while units are in stock.')
  if (existing?.tracking === 'bulk' && p.tracking === 'individual' && s.stock.some((x) => x.productId === p.id && x.qty > 0))
    throw new OpError('Bulk quantity is on hand; it cannot be switched to individual tracking until it is zero.')
  const clean: Product = { ...p, name: p.name.trim(), barcode: p.barcode.trim(), barcodeAliases: p.barcodeAliases.map((c) => c.trim()).filter(Boolean) }
  if (existing) Object.assign(existing, clean)
  else s.products.push(clean)
  audit(s, employeeId, existing ? 'catalog.update' : 'catalog.create', clean.name)
  return s
}

export function updateStock(prev: DbState, employeeId: ID, stockId: ID, patch: { min?: number; max?: number; binBarcode?: string }): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'catalog.edit')
  const st = s.stock.find((x) => x.id === stockId)
  if (!st) throw new OpError('Not found.')
  const min = patch.min ?? st.min
  const max = patch.max ?? st.max
  if (!isInt(min) || !isInt(max)) throw new OpError('Reorder and par must be whole numbers.')
  if (max && min > max) throw new OpError('Reorder point cannot be higher than par.')
  if (patch.binBarcode !== undefined && patch.binBarcode.trim()) checkCodeFree(s, patch.binBarcode, st.productId)
  Object.assign(st, { min, max, binBarcode: patch.binBarcode !== undefined ? patch.binBarcode.trim() : st.binBarcode })
  const p = s.products.find((x) => x.id === st.productId)
  const l = s.locations.find((x) => x.id === st.locationId)
  audit(s, employeeId, 'stock.update', `${p?.name} @ ${l?.name}: min ${min}, max ${max}${patch.binBarcode !== undefined ? `, bin barcode "${patch.binBarcode.trim()}"` : ''}`)
  return s
}

/**
 * Edit par quantities of a whole room / MICU at once (owner 2026-12-06). One change per line:
 * spot = which compartment (Stock.spots index) for a supply kept in several compartments; par of the supply = sum.
 * MICU reorder point follows par (it was par before); it never ends up above par.
 */
export function setPars(prev: DbState, employeeId: ID, locationId: ID, changes: { stockId: ID; spot?: number; par: number }[]): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'catalog.edit')
  const loc = activeLoc(s, locationId)
  if (!changes.length) throw new OpError('Nothing changed.')
  const names: string[] = []
  for (const c of changes) {
    const st = s.stock.find((x) => x.id === c.stockId && x.locationId === loc.id)
    if (!st) throw new OpError('Supply not found here — reopen the page.')
    if (!isInt(c.par) || c.par < 0) throw new OpError('Par must be a whole number, 0 or more.')
    const oldMax = st.max
    if (st.spots?.length) {
      const sp = st.spots[c.spot ?? 0]
      if (!sp) throw new OpError('Compartment not found — reopen the page.')
      sp.par = c.par
      st.max = st.spots.reduce((a, x) => a + x.par, 0)
    } else st.max = c.par
    if (st.min === oldMax || st.min > st.max) st.min = loc.kind === 'ambulance' || st.min > st.max ? st.max : st.min
    names.push(`${s.products.find((p) => p.id === st.productId)?.name} ${c.par}`)
  }
  audit(s, employeeId, 'stock.par', `${loc.name}: ${names.join(', ')}`)
  return s
}

/** Assign a product to a location (creates its layout slot with zero quantity). */
export function addProductToLocation(prev: DbState, employeeId: ID, locationId: ID, productId: ID): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'layout.edit')
  activeLoc(s, locationId)
  ensureStock(s, locationId, productId)
  return s
}

// ---------------------------------------------------------------- locations & admin

export function saveLocation(prev: DbState, employeeId: ID, loc: { id?: ID; name: string; kind: Location['kind']; restricted?: boolean }): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'locations.manage')
  const name = loc.name.trim()
  if (!name) throw new OpError('Location name is required.')
  if (s.locations.some((x) => x.id !== loc.id && !x.archived && x.name.toLowerCase() === name.toLowerCase())) throw new OpError('A location with that name already exists.')
  const ex = loc.id ? s.locations.find((x) => x.id === loc.id) : undefined
  const restricted = loc.restricted ?? ex?.restricted ?? false
  if (ex) Object.assign(ex, { name, kind: loc.kind, restricted })
  else s.locations.push({ id: newId(), departmentId: s.department.id, name, kind: loc.kind, archived: false, restricted, equipmentChecks: loc.kind === 'ambulance' ? [...DEFAULT_AMBULANCE_EQUIPMENT] : [], sort: Math.max(0, ...s.locations.map((x) => x.sort)) + 1 })
  audit(s, employeeId, ex ? 'location.update' : 'location.create', name)
  return s
}

export function setLocationArchived(prev: DbState, employeeId: ID, locationId: ID, archived: boolean): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'locations.manage')
  const l = s.locations.find((x) => x.id === locationId)
  if (!l) throw new OpError('Location not found.')
  if (archived) {
    const hasStock = s.stock.some((x) => x.locationId === l.id && x.qty > 0) || s.items.some((i) => i.locationId === l.id && i.status === 'in_stock')
    if (hasStock) throw new OpError(`${l.name} still holds inventory. Transfer it out before archiving.`)
  }
  l.archived = archived
  audit(s, employeeId, archived ? 'location.archive' : 'location.restore', l.name)
  return s
}

export function setEmployeeRole(prev: DbState, employeeId: ID, targetId: ID, role: Employee['role']): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'employees.manage')
  const t = s.employees.find((x) => x.id === targetId)
  if (!t) throw new OpError('Employee not found.')
  if (t.role === 'admin' && role !== 'admin' && s.employees.filter((x) => x.role === 'admin' && x.active).length === 1)
    throw new OpError('At least one administrator is required.')
  t.role = role
  audit(s, employeeId, 'employee.role', `${t.name} → ${role}`)
  return s
}

export function resetDemoData(prev: DbState, employeeId: ID): DbState {
  actor(prev, employeeId, 'data.reset')
  const s = createSeed()
  audit(s, employeeId, 'data.reset', 'Fictional test data reset')
  return s
}

// ---------------------------------------------------------------- receiving

export interface ReceiveUnits {
  productId: ID
  count: number // how many units share this lot/expiration
  lot: string
  expiration: string // YYYY-MM-DD
  serial: string // only when count === 1
  manufacturerBarcode: string
}

export interface ReceiveInput {
  requestId: ID
  employeeId: ID
  locationId: ID
  reference: string // packing slip / invoice #
  bulk: { productId: ID; qty: number }[]
  units: ReceiveUnits[]
  placements: Record<ID, ID> // productId → sectionId (only used if not yet placed here)
}

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d)

/** Receive a shipment. Every medication unit gets its own record and QR label id. */
export function receive(prev: DbState, inp: ReceiveInput): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId, 'inventory.receive')
  if (s.transactions.some((t) => t.requestId === inp.requestId)) throw new OpError('This shipment was already received.')
  const loc = activeLoc(s, inp.locationId)
  if (loc.id !== receivingLocation(s)?.id) throw new OpError(`Receiving goes into the ${receivingLocation(s)?.name ?? 'Main Closet'} only. Use a transfer to move supplies anywhere else.`)
  if (!inp.bulk.length && !inp.units.length) throw new OpError('Nothing to receive.')

  const bulk = new Map<ID, number>()
  for (const b of inp.bulk) {
    const p = s.products.find((x) => x.id === b.productId)
    if (!p) throw new OpError('Product not found.')
    if (p.tracking !== 'bulk') throw new OpError(`${p.name} is tracked per unit — register each unit.`)
    if (!Number.isInteger(b.qty) || b.qty <= 0) throw new OpError('Quantities must be whole numbers greater than zero.')
    bulk.set(p.id, (bulk.get(p.id) ?? 0) + b.qty)
  }
  const serials = new Set<string>()
  for (const u of inp.units) {
    const p = s.products.find((x) => x.id === u.productId)
    if (!p) throw new OpError('Product not found.')
    if (p.tracking !== 'individual') throw new OpError(`${p.name} is a bulk item — enter a quantity instead.`)
    if (!Number.isInteger(u.count) || u.count <= 0 || u.count > 500) throw new OpError('Unit count must be between 1 and 500.')
    if (p.trackExpiration && !u.expiration) throw new OpError(`${p.name}: expiration date is required.`)
    if (u.expiration && !isDate(u.expiration)) throw new OpError(`${p.name}: invalid expiration date.`)
    if (p.trackLot && !u.lot.trim()) throw new OpError(`${p.name}: lot number is required.`)
    if (u.serial.trim()) {
      if (u.count !== 1) throw new OpError('A serial number identifies exactly one unit.')
      const key = `${p.id}|${u.serial.trim()}`
      if (serials.has(key) || s.items.some((i) => i.productId === p.id && i.serial === u.serial.trim())) throw new OpError(`${p.name} serial ${u.serial} is already registered.`)
      serials.add(key)
    }
  }
  for (const [pid, sid] of Object.entries(inp.placements)) {
    if (sid && !s.sections.some((c) => c.id === sid && c.locationId === loc.id)) throw new OpError('Storage section not found at this location.')
    void pid
  }

  // --- apply
  const lines: TxLine[] = []
  const place = (productId: ID) => {
    const st = ensureStock(s, loc.id, productId)
    const sid = inp.placements[productId]
    if (sid && !st.sectionId) st.sectionId = sid
    return st
  }
  for (const [productId, qty] of bulk) {
    place(productId).qty += qty
    lines.push({ productId, qty, itemIds: [] })
  }
  const uids = new Set(s.items.map((i) => i.uid))
  const now = new Date().toISOString()
  const byProduct = new Map<ID, ID[]>()
  for (const u of inp.units) {
    place(u.productId)
    for (let i = 0; i < u.count; i++) {
      const uid = newItemUid(uids)
      uids.add(uid)
      const id = newId()
      s.items.push({ id, uid, productId: u.productId, locationId: loc.id, status: 'in_stock', lot: u.lot.trim(), expiration: u.expiration, serial: u.serial.trim(), manufacturerBarcode: u.manufacturerBarcode.trim(), rfidEpc: null, receivedAt: now })
      byProduct.set(u.productId, [...(byProduct.get(u.productId) ?? []), id])
    }
  }
  for (const [productId, ids] of byProduct) lines.push({ productId, qty: ids.length, itemIds: ids })
  s.transactions.push({ id: newId(), requestId: inp.requestId, type: 'receive', at: now, employeeId: inp.employeeId, fromLocationId: null, toLocationId: loc.id, lines, reason: `From ${SUPPLIER}${inp.reference.trim() ? ` · Ref ${inp.reference.trim()}` : ''}` })
  return s
}

// ---------------------------------------------------------------- daily checkoffs

export interface CheckoffInput {
  id: ID
  employeeId: ID
  locationId: ID
  startedAt: string
  signature: string
  lines: CheckoffLine[]
  equipment: { name: string; ok: boolean; note: string }[]
  notes: string
  replenish: { productId: ID; qty: number }[]
  /** Supply closet to request from — required when anything is requested. */
  sourceLocationId?: ID | null
}

export function completeCheckoff(prev: DbState, inp: CheckoffInput): DbState {
  const s = structuredClone(prev)
  actor(s, inp.employeeId, 'checkoff.perform')
  if (s.checkoffs.some((c) => c.id === inp.id)) throw new OpError('This checkoff was already submitted.')
  const loc = activeLoc(s, inp.locationId)
  if (loc.kind === 'ambulance' && !onAssignedUnit(s, inp.employeeId, loc.id)) throw new OpError(notYourUnitMsg(s, inp.employeeId, loc))
  if (!inp.signature.trim()) throw new OpError('Sign the checkoff by typing your full name.')
  for (const l of inp.lines) {
    if (!s.products.some((p) => p.id === l.productId)) throw new OpError('Unknown product on checklist.')
    // A negative count is allowed on counted supplies: it means "request that many extra above par".
    if (!Number.isInteger(l.found) || (l.found < 0 && l.mode === 'confirm')) throw new OpError('Counts must be whole numbers.')
    for (const id of l.scannedItemIds) {
      const it = s.items.find((i) => i.id === id)
      if (!it || it.locationId !== loc.id || it.status !== 'in_stock') throw new OpError('A scanned unit is not at this location.')
    }
    if (new Set(l.scannedItemIds).size !== l.scannedItemIds.length) throw new OpError('A unit was scanned twice.')
  }
  for (const e of inp.equipment) if (!e.ok && !e.note.trim()) throw new OpError(`Describe the problem with: ${e.name}`)
  const lines = inp.lines.map((l) => ({ ...l, status: lineStatus(l, lineMin(s, loc.id, l)) }))
  const now = new Date().toISOString()
  const repl = inp.replenish.filter((r) => Number.isInteger(r.qty) && r.qty > 0)
  let replenishmentId: ID | null = null
  // One open request per unit: a newer checkoff (e.g. "Check again") updates the unit's open
  // request instead of adding a duplicate — its count is the current truth.
  const existing = s.replenishments.find((r) => r.status === 'open' && r.locationId === loc.id && r.checkoffId !== null)
  if (repl.length) {
    const src = inp.sourceLocationId ? s.locations.find((l) => l.id === inp.sourceLocationId && !l.archived) : undefined
    if (!src) throw new OpError('Choose which supply closet to request from.')
    if (src.id === loc.id) throw new OpError('A unit cannot request supplies from itself.')
    if (existing) {
      Object.assign(existing, { employeeId: inp.employeeId, createdAt: now, checkoffId: inp.id, sourceLocationId: src.id, lines: repl, pending: undefined })
      replenishmentId = existing.id
    } else {
      replenishmentId = newId()
      s.replenishments.push({ id: replenishmentId, locationId: loc.id, employeeId: inp.employeeId, createdAt: now, checkoffId: inp.id, sourceLocationId: src.id, lines: repl, status: 'open', closedAt: null, closedBy: null, note: '' })
    }
  } else if (existing) {
    // the newer checkoff found nothing missing: the old request is no longer needed
    Object.assign(existing, { status: 'cancelled', closedAt: now, closedBy: inp.employeeId, note: 'Nothing needed at the next checkoff', pending: undefined })
  }
  s.checkoffs.push({ id: inp.id, locationId: loc.id, employeeId: inp.employeeId, startedAt: inp.startedAt, completedAt: now, signature: inp.signature.trim(), lines, equipment: inp.equipment, notes: inp.notes.trim(), replenishmentId })
  const issues = lines.filter((l) => l.status !== 'ok').length + inp.equipment.filter((e) => !e.ok).length
  audit(s, inp.employeeId, 'checkoff.complete', `${loc.name}: ${issues} issue(s)${repl.length ? `, replenishment requested (${repl.length} items)` : ''}`)
  return s
}

/**
 * At "Mark filled" on a checkoff request (owner decision 2026-12-06): the unit's supply counts become
 * what the checkoff found + what was delivered, so the unit is back at par and the issues clear.
 * Bulk supplies only — drug vials are tracked one by one and arrive with the transfer.
 */
function restockToCheckoffCount(s: DbState, employeeId: ID, r: DbState['replenishments'][number]) {
  const c = s.checkoffs.find((x) => x.id === r.checkoffId)
  if (!c) return
  const txs = s.transactions.filter((t) => r.transferIds?.includes(t.id))
  const found = foundBySupply(c.lines) // a supply in several compartments: all its lines added up
  const seen = new Set<ID>()
  for (const l of c.lines) {
    const p = s.products.find((x) => x.id === l.productId)
    if (!p || p.tracking !== 'bulk' || l.mode === 'confirm' || seen.has(p.id)) continue
    seen.add(p.id)
    const delivered = txs.reduce((a, t) => a + t.lines.filter((x) => x.productId === p.id).reduce((b, x) => b + x.qty, 0), 0)
    const st = ensureStock(s, r.locationId, p.id)
    const target = (found.get(p.id) ?? 0) + delivered
    const diff = target - st.qty
    if (diff === 0) continue
    st.qty = target
    s.transactions.push({
      id: newId(), requestId: newId(), type: 'adjust', at: new Date().toISOString(), employeeId,
      fromLocationId: diff < 0 ? r.locationId : null, toLocationId: diff > 0 ? r.locationId : null,
      lines: [{ productId: p.id, qty: Math.abs(diff), itemIds: [] }], reason: 'Checkoff count + delivered supplies (Mark filled)',
    })
  }
}

/** How long a checkoff request's supplies stay on hold before going back to the closet. */
export const HOLD_HOURS = 2

/**
 * Puts a checkoff request's supplies ON HOLD for pickup (drug vials already scanned). Nothing moves
 * in inventory; everything is checked now (availability, permissions) and moved at "Mark filled".
 */
export function holdForPickup(prev: DbState, inp: { employeeId: ID; replenishmentId: ID; bulk: { productId: ID; qty: number }[]; itemIds: ID[]; vialChecks: { itemId: ID; lot: string; expiration: string }[] }): DbState {
  const r0 = prev.replenishments.find((x) => x.id === inp.replenishmentId)
  if (!r0 || r0.status !== 'open') throw new OpError('This request is not open.')
  if (!r0.sourceLocationId) throw new OpError('This request has no supply closet.')
  // Dry run: the same checks as a real transfer (throws if anything is wrong)
  transfer(prev, { requestId: newId(), employeeId: inp.employeeId, fromLocationId: r0.sourceLocationId, toLocationId: r0.locationId, bulk: inp.bulk, itemIds: inp.itemIds, replenishmentId: r0.id, vialChecks: inp.vialChecks })
  const s = structuredClone(prev)
  const r = s.replenishments.find((x) => x.id === inp.replenishmentId)!
  r.pending = { fromLocationId: r0.sourceLocationId, bulk: inp.bulk, itemIds: inp.itemIds, vialChecks: inp.vialChecks, at: new Date().toISOString() }
  audit(s, inp.employeeId, 'replenishment.hold', `${s.locations.find((l) => l.id === r.locationId)?.name}: on hold for pickup`)
  return s
}

/** Drops holds older than HOLD_HOURS: the supplies count as back in the closet and the request closes. */
export function expireHolds(prev: DbState, now = new Date()): DbState {
  const due = prev.replenishments.filter((r) => r.status === 'open' && r.pending && now.getTime() - new Date(r.pending.at).getTime() >= HOLD_HOURS * 3600_000)
  if (!due.length) return prev
  const s = structuredClone(prev)
  for (const d of due) {
    const r = s.replenishments.find((x) => x.id === d.id)!
    r.pending = undefined
    Object.assign(r, { status: 'cancelled', closedAt: now.toISOString(), closedBy: 'system', note: `Not marked filled within ${HOLD_HOURS} hours — supplies back in the closet. Request again.` })
    audit(s, 'system', 'replenishment.hold_expired', s.locations.find((l) => l.id === r.locationId)?.name ?? '')
  }
  return s
}

export function setReplenishmentStatus(prev: DbState, employeeId: ID, id: ID, status: 'filled' | 'cancelled', note = ''): DbState {
  const held = prev.replenishments.find((x) => x.id === id)
  if (held?.status === 'open' && held.pending && status === 'filled' && canCloseRequest(prev, employeeId, held, 'filled')) {
    // Mark filled on a held request: NOW the supplies move (all or nothing)
    const p = held.pending
    prev = transfer(prev, { requestId: newId(), employeeId, fromLocationId: p.fromLocationId, toLocationId: held.locationId, bulk: p.bulk, itemIds: p.itemIds, replenishmentId: id, vialChecks: p.vialChecks })
  }
  const s = structuredClone(prev)
  actor(s, employeeId)
  const r = s.replenishments.find((x) => x.id === id)
  if (!r) throw new OpError('Request not found.')
  if (!canCloseRequest(s, employeeId, r, status)) throw new OpError('You do not have permission to do that.')
  if (r.status !== 'open') throw new OpError('This request is already closed.')
  if (status === 'filled' && !r.transferIds?.length) throw new OpError('Transfer the supplies first — a request can only be marked filled after its transfer is recorded.')
  r.pending = undefined
  if (status === 'filled' && r.checkoffId) restockToCheckoffCount(s, employeeId, r)
  Object.assign(r, { status, closedAt: new Date().toISOString(), closedBy: employeeId, note: note.trim() })
  audit(s, employeeId, `replenishment.${status}`, s.locations.find((l) => l.id === r.locationId)?.name ?? '')
  return s
}

export function setCheckMode(prev: DbState, employeeId: ID, stockId: ID, mode: CheckMode): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'layout.edit')
  const st = s.stock.find((x) => x.id === stockId)
  if (!st) throw new OpError('Not found.')
  const p = s.products.find((x) => x.id === st.productId)
  if (p?.tracking === 'individual' && mode === 'count') throw new OpError('Medications are checked by scanning each unit.')
  if (p?.tracking === 'bulk' && mode === 'scan') throw new OpError('Bulk supplies are counted, not scanned unit by unit.')
  st.checkMode = mode
  return s
}

export function saveEquipmentChecks(prev: DbState, employeeId: ID, locationId: ID, names: string[]): DbState {
  const s = structuredClone(prev)
  actor(s, employeeId, 'layout.edit')
  const loc = activeLoc(s, locationId)
  const clean = names.map((n) => n.trim()).filter(Boolean)
  if (new Set(clean.map((n) => n.toLowerCase())).size !== clean.length) throw new OpError('Each equipment check must be listed once.')
  loc.equipmentChecks = clean
  audit(s, employeeId, 'checkoff.equipment', `${loc.name}: ${clean.length} equipment checks`)
  return s
}
