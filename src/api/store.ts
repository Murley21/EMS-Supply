import { useSyncExternalStore } from 'react'
import * as ops from '../domain/ops'
import { can, type Permission } from '../domain/permissions'
import { createSeed, SCHEMA_VERSION } from '../domain/seed'
import type { DbState, Employee, ID, Location, Product } from '../domain/types'
import { newId } from '../domain/util'
import { LocalStorageBackend, type Backend } from './backend'

// The app's single API surface. Screens never change data directly — they call
// these functions, which run the validated domain operations and persist the
// result. Mobile apps will call the same operations on the shared backend.

let backend: Backend = new LocalStorageBackend()
let state: DbState | null = null
let userId: ID = 'emp-admin'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const USER_KEY = 'ems-inventory:user'

export async function initStore(b?: Backend) {
  if (b) backend = b
  let loaded: DbState | null = null
  try {
    loaded = await backend.load()
  } catch {
    backend = new LocalStorageBackend() // preview store unreachable: fall back to this device
    loaded = await backend.load()
  }
  if (loaded && loaded.schemaVersion === SCHEMA_VERSION) state = upgrade(loaded)
  else {
    state = createSeed()
    await backend.save(state)
  }
  backend.watch?.((remote) => {
    if (remote.schemaVersion !== SCHEMA_VERSION) return
    state = upgrade(remote)
    emit()
  })
  try {
    const u = localStorage.getItem(USER_KEY)
    if (u && state.employees.some((e) => e.id === u)) userId = u
  } catch {
    /* ignore */
  }
  emit()
}

function commit(next: DbState) {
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
  for (const l of s.locations) if (l.restricted === undefined) l.restricted = l.id === 'loc-main'
  return s
}

export function useDb(): DbState {
  return useSyncExternalStore(subscribe, () => state!)
}

export function useMe(): Employee {
  const s = useDb()
  return s.employees.find((e) => e.id === userId) ?? s.employees[0]
}

export function useCan(p: Permission): boolean {
  return can(useMe().role, p)
}

export const backendInfo = () => ({ name: backend.name, description: backend.description })

/** Runs an operation. Returns an error message, or null on success. */
function run(fn: (s: DbState) => DbState): string | null {
  try {
    commit(fn(state!))
    return null
  } catch (e) {
    if (e instanceof ops.OpError) return e.message
    console.error(e)
    return 'Something went wrong. Nothing was changed.'
  }
}

export const api = {
  newRequestId: newId,
  signInAs(id: ID) {
    userId = id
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
  removeItem: (inp: { requestId: ID; itemId: ID; status: 'disposed' | 'removed'; reason: string }) =>
    run((s) => ops.removeItem(s, { ...inp, employeeId: userId })),
  saveLayout: (locationId: ID, draft: ops.LayoutDraft) => run((s) => ops.saveLayout(s, userId, locationId, draft)),
  saveProduct: (p: Product) => run((s) => ops.saveProduct(s, userId, p)),
  updateStock: (stockId: ID, patch: { min?: number; max?: number; binBarcode?: string }) => run((s) => ops.updateStock(s, userId, stockId, patch)),
  addProductToLocation: (locationId: ID, productId: ID) => run((s) => ops.addProductToLocation(s, userId, locationId, productId)),
  saveLocation: (loc: { id?: ID; name: string; kind: Location['kind']; restricted?: boolean }) => run((s) => ops.saveLocation(s, userId, loc)),
  setLocationArchived: (id: ID, archived: boolean) => run((s) => ops.setLocationArchived(s, userId, id, archived)),
  setEmployeeRole: (id: ID, role: Employee['role']) => run((s) => ops.setEmployeeRole(s, userId, id, role)),
  resetDemoData: () => run((s) => ops.resetDemoData(s, userId)),
}
