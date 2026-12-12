import * as records from '../domain/records'
import { useSyncExternalStore } from 'react'
import * as ops from '../domain/ops'
import * as drugAudit from '../domain/drugAudit'
import * as schedule from '../domain/schedule'
import { todayLocal } from '../domain/util'
import { createTrainingData, keepDrugAudit, keepLinkedBarcodes, keepVials, TRAINING_DATA_VERSION } from '../domain/training'
import { createFixtureSeed, createFixtureTraining } from '../domain/fixture'
import { makeNdcLookup } from '../domain/ndc'
import * as narc from '../domain/narcotics'
import { pinHash } from '../domain/pin'
import { setNdcLookup } from '../domain/scan'
import { can, type Permission } from '../domain/permissions'
import { applyDemoPar, applyDemoStationPar, createSeed, DEMO_FDA_KEYS, DEMO_MED_BARCODES, DEFAULT_AMBULANCE_EQUIPMENT, defaultCheckMode, REAL_SUPPLY_LISTS, SCHEMA_VERSION } from '../domain/seed'
import type { CheckMode, DbState, Employee, ID, Location, Product } from '../domain/types'
import { newId } from '../domain/util'
import { LocalStorageBackend, type Backend } from './backend'

// The app's single API surface. Screens never change data directly — they call
// these functions, which run the validated domain operations and persist the
// result. Mobile apps will call the same operations on the shared backend.

let backend: Backend = new LocalStorageBackend()
let state: DbState | null = null
let userId: ID = 'emp-admin'
let signedIn = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const USER_KEY = 'ems-inventory:user'

// AUTOMATED BROWSER TESTS ONLY: run on the small fixed set of 5 fictional supplies (domain/fixture.ts)
// instead of the department's real lists. Never set in normal use.
const fixture = () => { try { return localStorage.getItem('ems-inventory:fixture') === '1' } catch { return false } }
const freshSeed = () => (fixture() ? createFixtureSeed() : createSeed())
const freshTraining = () => (fixture() ? createFixtureTraining() : createTrainingData())

export async function initStore(b?: Backend) {
  if (b) backend = b
  let loaded: DbState | null = null
  try {
    loaded = await backend.load()
  } catch {
    backend = new LocalStorageBackend() // preview store unreachable: fall back to this device
    loaded = await backend.load()
  }
  if (loaded && loaded.schemaVersion === SCHEMA_VERSION && isOldTraining(loaded)) {
    state = records.keepRecords(keepDrugAudit(keepVials(keepLinkedBarcodes(freshTraining(), loaded), loaded), loaded), loaded) // vials kept (dates people entered) where keepVials allows; training data changed since it was saved: load the new version (linked barcodes kept)
    await backend.save(state)
  } else if (loaded && loaded.schemaVersion === SCHEMA_VERSION) state = upgrade(loaded)
  else {
    state = freshSeed()
    await backend.save(state)
  }
  backend.watch?.((remote) => {
    if (remote.schemaVersion !== SCHEMA_VERSION) return
    state = upgrade(remote)
    emit()
  })
  // FDA drug list (EMS drugs, ~2 MB) for recognizing real vials: loaded in the background.
  void import('../data/ems-ndc.json?raw').then((m) => { setNdcLookup(makeNdcLookup(JSON.parse(m.default).packages)); emit() }).catch(() => {})
  runDueSchedules()
  setInterval(runDueSchedules, 60_000) // prototype: schedules run while the app is open (server job later)
  try {
    const u = localStorage.getItem(USER_KEY)
    if (u && state.employees.some((e) => e.id === u)) {
      userId = u
      signedIn = true
    }
  } catch {
    /* ignore */
  }
  emit()
}

/** Saved TRAINING data made before the latest training-data change (TRAINING MODE only). */
function isOldTraining(s: DbState) {
  const m = s.migrations ?? []
  // data from before the real supply lists (owner 2026-12-06: delete the 5 demo supplies) is replaced too
  return !m.includes(REAL_SUPPLY_LISTS) || (s.audit.some((a) => a.action === 'data.training') && !m.includes(TRAINING_DATA_VERSION))
}

/** Turns due restock schedules into requests (no save when nothing is due). */
function runDueSchedules() {
  if (!state) return
  const next = ops.expireHolds(schedule.runSchedules(state, todayLocal())) // + drop 2-hour holds
  if (next !== state) commit(next)
}

/** Current saved data (for code that needs the newest state right after an api call). */
export const currentDb = () => state!

function commit(next: DbState) {
  next = schedule.syncOpenRestocks(next) // open restock requests always = par − on hand
  state = next
  emit()
  void backend.save(next)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Fills in fields added after data was first saved (keeps existing data). */
function upgrade(s: DbState): DbState {
  drugAudit.fixAuditEpi(s)
  for (const l of s.locations) {
    if (l.restricted === undefined) l.restricted = l.id === 'loc-main'
    l.equipmentChecks = [...DEFAULT_AMBULANCE_EQUIPMENT] // equipment checks removed (owner decision)
  }
  for (const st of s.stock) {
    if (!st.checkMode) {
      const p = s.products.find((x) => x.id === st.productId)
      st.checkMode = p ? defaultCheckMode(p) : 'count'
    }
  }
  for (const [pid, code] of Object.entries(DEMO_MED_BARCODES)) {
    const p = s.products.find((x) => x.id === pid)
    if (p && !p.barcode && !s.products.some((x) => x.barcode === code || x.barcodeAliases.includes(code))) p.barcode = code
  }
  for (const [pid, key] of Object.entries(DEMO_FDA_KEYS)) {
    const p = s.products.find((x) => x.id === pid)
    if (p && !p.fdaKey) p.fdaKey = key // recognize real vials of the demo drugs (2026-12-06)
  }
  s.migrations ??= []
  if (!s.migrations.includes('demo-micu-par-5')) {
    applyDemoPar(s)
    s.migrations.push('demo-micu-par-5')
  }
  if (!s.migrations.includes('demo-micu-drug-par-2')) {
    applyDemoPar(s) // re-applies demo pars: supplies 5, medications 2
    s.migrations.push('demo-micu-drug-par-2')
  }
  if (!s.migrations.includes('no-archive')) {
    for (const l of s.locations) l.archived = false // Archive buttons removed (owner decision 2026-12-05): bring back anything archived
    s.migrations.push('no-archive')
  }
  if (!s.migrations.includes('demo-station-par')) {
    applyDemoStationPar(s) // Station 1 / 2 par (demo numbers)
    s.migrations.push('demo-station-par')
  }
  if (!s.migrations.includes('station-no-reorder')) {
    for (const st of s.stock) if (st.locationId === 'loc-st1' || st.locationId === 'loc-st2') st.min = 0 // stations: par only
    s.migrations.push('station-no-reorder')
  }
  for (const r of s.replenishments ?? []) if (r.sourceLocationId === undefined) r.sourceLocationId = 'loc-main'
  s.checkoffs ??= []
  s.replenishments ??= []
  // Narcotics demo (2026-12-06): demo people with PINs + fictional safes and vials
  const fresh = createSeed()
  for (const e of fresh.employees) {
    const have = s.employees.find((x) => x.id === e.id)
    if (!have) s.employees.push(e)
    else if (!have.pinHash && e.pinHash) have.pinHash = e.pinHash
  }
  s.narcotics ??= fresh.narcotics
  return schedule.syncOpenRestocks(s)
}

export function useDb(): DbState {
  return useSyncExternalStore(subscribe, () => state!)
}

/** True once someone has picked a role on the login screen (prototype: no passwords yet). */
export function useSignedIn(): boolean {
  return useSyncExternalStore(subscribe, () => signedIn)
}

export function useMe(): Employee {
  const s = useDb()
  const uid = useSyncExternalStore(subscribe, () => userId)
  return s.employees.find((e) => e.id === uid) ?? s.employees[0]
}

export function useCan(p: Permission): boolean {
  return can(useMe().role, p)
}

export const backendInfo = () => ({ name: backend.name, description: backend.description })

/** Runs an operation. Returns an error message, or null on success. */
function run(fn: (s: DbState) => DbState): string | null {
  try {
    commit(records.addNewRecords(state!, fn(state!))) // saved reports for finished checkoffs / audits / transfers (owner 2026-12-08)
    return null
  } catch (e) {
    if (e instanceof ops.OpError || e instanceof narc.NarcError) return e.message
    console.error(e)
    return 'Something went wrong. Nothing was changed.'
  }
}

export const api = {
  newRequestId: newId,
  signOut() {
    signedIn = false
    try {
      localStorage.removeItem(USER_KEY)
    } catch {
      /* ignore */
    }
    emit()
  },
  /** Sign in with your name + PIN (DEMO PINs). Returns an error message, or null. */
  signIn(id: ID, pin: string): string | null {
    const e = state!.employees.find((x) => x.id === id && x.active)
    if (!e) return 'Pick your name.'
    if (!e.pinHash || e.pinHash !== pinHash(e.id, pin.trim())) return 'Wrong PIN.'
    api.signInAs(id)
    return null
  },
  signInAs(id: ID) {
    // TRAINING ONLY (owner 2026-12-05): every sign-in starts from fresh training data.
    // Remove when real individual logins are added.
    commit(drugAudit.fixAuditEpi(records.keepRecords(keepDrugAudit(keepVials(keepLinkedBarcodes(freshTraining(), state), state), state), state))) // received vials + linked vial barcodes survive the reset (owner 2026-12-06)
    userId = id
    signedIn = true
    try {
      localStorage.setItem(USER_KEY, id)
    } catch {
      /* ignore */
    }
    emit()
  },
  transfer: (inp: Omit<ops.TransferInput, 'employeeId'>) => run((s) => ops.transfer(s, { ...inp, employeeId: userId })),
  adjustQuantity: (inp: { requestId: ID; locationId: ID; productId: ID; newQty: number; reason: string }) =>
    run((s) => ops.adjustQuantity(s, { ...inp, employeeId: userId })),
  manualCount: (inp: Omit<ops.ManualCountInput, 'employeeId'>) => run((s) => ops.manualCount(s, { ...inp, employeeId: userId })),
  fixCountForTransfer: (locationId: ID, productId: ID, qty: number) => run((s) => ops.fixCountForTransfer(s, { requestId: newId(), employeeId: userId, locationId, productId, qty })),
  removeItem: (inp: { requestId: ID; itemId: ID; status: 'disposed' | 'removed'; reason: string }) =>
    run((s) => ops.removeItem(s, { ...inp, employeeId: userId })),
  saveLayout: (locationId: ID, draft: ops.LayoutDraft) => run((s) => ops.saveLayout(s, userId, locationId, draft)),
  saveProduct: (p: Product) => run((s) => ops.saveProduct(s, userId, p)),
  setPars: (locationId: ID, changes: { stockId: ID; spot?: number; par: number }[]) => run((s) => ops.setPars(s, userId, locationId, changes)),
  updateStock: (stockId: ID, patch: { min?: number; max?: number; binBarcode?: string }) => run((s) => ops.updateStock(s, userId, stockId, patch)),
  addProductToLocation: (locationId: ID, productId: ID) => run((s) => ops.addProductToLocation(s, userId, locationId, productId)),
  saveLocation: (loc: { id?: ID; name: string; kind: Location['kind']; restricted?: boolean }) => run((s) => ops.saveLocation(s, userId, loc)),
  setEmployeeRole: (id: ID, role: Employee['role']) => run((s) => ops.setEmployeeRole(s, userId, id, role)),
  resetDemoData: () => run((s) => ops.resetDemoData(s, userId)),
  receive: (inp: Omit<ops.ReceiveInput, 'employeeId'>) => run((s) => ops.receive(s, { ...inp, employeeId: userId })),
  setMyUnit: (unitId: ID | null) => run((s) => ops.setUnitAssignment(s, userId, unitId)),
  completeCheckoff: (inp: Omit<ops.CheckoffInput, 'employeeId'>) => run((s) => ops.completeCheckoff(s, { ...inp, employeeId: userId })),
  pullExpired: (locationId: ID, itemIds?: ID[]) => run((s) => ops.pullExpired(s, { requestId: newId(), employeeId: userId, locationId, itemIds })),
  holdForPickup: (inp: Omit<Parameters<typeof ops.holdForPickup>[1], 'employeeId'>) => run((s) => ops.holdForPickup(s, { ...inp, employeeId: userId })),
  setReplenishmentStatus: (id: ID, status: 'filled' | 'cancelled', note?: string) => run((s) => ops.setReplenishmentStatus(s, userId, id, status, note)),
  setCheckMode: (stockId: ID, mode: CheckMode) => run((s) => ops.setCheckMode(s, userId, stockId, mode)),
  saveRestockSettings: (next: Omit<schedule.RestockSettings, 'lastRestock'>) => {
    const err = run((s) => schedule.saveRestockSettings(s, userId, next))
    if (!err) runDueSchedules()
    return err
  },
  saveDrugAuditSettings: (next: drugAudit.DrugAuditSettings) => run((s) => drugAudit.saveDrugAuditSettings(s, userId, next)),
  completeDrugAudit: (locationId: ID, checks: drugAudit.DrugAuditCheck[], extras: drugAudit.DrugAuditExtra[] = [], startedAt?: string) => run((s) => drugAudit.completeDrugAudit(s, userId, locationId, checks, undefined, extras, startedAt)),
  /** Administration → Records: opening a record clears its NEW badge for you. */
  markRecordSeen: (recordId: ID) => run((s) => records.markRecordSeen(s, userId, recordId)),
  linkDrugBarcode: (productId: ID, code: string) => run((s) => drugAudit.linkDrugBarcode(s, userId, productId, code)),
  unlinkDrugBarcode: (productId: ID, code: string) => run((s) => drugAudit.unlinkDrugBarcode(s, userId, productId, code)),
  requestRestockNow: (locationId: ID) => run((s) => schedule.requestRestockNow(s, userId, locationId)),
  // Narcotics — DEMO / TESTING ONLY. The signed-in person is always the one giving / moving / receiving.
  narcMedicTransfer: (inp: { requestId: ID; pin: string; receiving: narc.Signer; vialIds: ID[] }) =>
    run((s) => narc.medicTransfer(s, { requestId: inp.requestId, giving: { employeeId: userId, pin: inp.pin }, receiving: inp.receiving, vialIds: inp.vialIds })),
  narcSafeTransfer: (inp: { requestId: ID; pin: string; witness: narc.Signer; fromSafeId: ID; toSafeId: ID; vialIds: ID[] }) =>
    run((s) => narc.safeTransfer(s, { ...inp, moving: { employeeId: userId, pin: inp.pin } })),
  narcReceive: (inp: { requestId: ID; pin: string; witness: narc.Signer; drugId: ID; lot: string; expiration: string; count: number }) =>
    run((s) => narc.receiveVials(s, { ...inp, receiving: { employeeId: userId, pin: inp.pin } })),
  saveEquipmentChecks: (locationId: ID, names: string[]) => run((s) => ops.saveEquipmentChecks(s, userId, locationId, names)),
}
