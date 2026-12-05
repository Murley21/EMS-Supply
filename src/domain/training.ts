import { buildChecklist, needsReplacing } from './checkoff'
import { completeCheckoff, transfer } from './ops'
import { itemsAt } from './queries'
import { requestRestockNow, saveRestockSettings } from './schedule'
import { createSeed } from './seed'
import type { DbState, ID } from './types'
import { addDays, newId, todayLocal } from './util'

/**
 * Fresh TRAINING data, loaded every time someone signs in (owner request 2026-12-05, training
 * only — remove when real individual logins arrive). Fictional demo data plus a realistic
 * starting point: stations partly stocked, open restock requests for both stations, one MICU
 * checkoff request, and a manual count due at both stations.
 */
export function createTrainingData(today = todayLocal()): DbState {
  let s = createSeed(today)
  const ADMIN = 'emp-admin'
  const vials = (pid: ID, n: number) => itemsAt(s, 'loc-main', pid).filter((u) => !needsReplacing(u.expiration, today)).slice(0, n).map((u) => u.id)
  const move = (to: ID, bulk: [ID, number][], itemIds: ID[]) => {
    s = transfer(s, { requestId: newId(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: to, bulk: bulk.map(([productId, qty]) => ({ productId, qty })), itemIds })
  }
  // Stations partly stocked (par: supplies 20, drugs 6)
  move('loc-st1', [['prod-iv16', 12], ['prod-iv18', 5], ['prod-nc', 8]], vials('prod-zofran', 2))
  move('loc-st2', [['prod-iv16', 18], ['prod-iv18', 20], ['prod-nc', 15]], vials('prod-epi', 3))
  // M101 has a few supplies on board for its checkoff
  move('loc-m101', [['prod-iv16', 5], ['prod-iv18', 5], ['prod-nc', 2]], [...vials('prod-zofran', 2), ...vials('prod-epi', 1)])

  // A finished M101 checkoff that requested supplies from Station 1
  const lines = buildChecklist(s, 'loc-m101').map((l) => {
    const on = itemsAt(s, 'loc-m101', l.productId)
    const found = l.productId === 'prod-nc' ? 2 : l.productId === 'prod-epi' ? 1 : l.par
    return { ...l, found, scannedItemIds: on.map((u) => u.id).slice(0, found), status: found < l.par ? ('short' as const) : ('ok' as const) }
  })
  s = completeCheckoff(s, {
    id: newId(), employeeId: 'emp-medic', locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic',
    lines, equipment: [], notes: '', replenish: [{ productId: 'prod-nc', qty: 3 }, { productId: 'prod-epi', qty: 1 }], sourceLocationId: 'loc-st1',
  })

  // Scheduled restock every 14 days (next one in a week), count reminder due today; open requests now
  s = saveRestockSettings(s, ADMIN, {
    sameForAll: true,
    all: { restock: { on: true, everyDays: 14, start: addDays(today, -7) }, count: { on: true, everyDays: 14, start: today } },
    perLocation: {},
  })
  s = requestRestockNow(s, ADMIN, 'loc-st1')
  s = requestRestockNow(s, ADMIN, 'loc-st2')
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: ADMIN, action: 'data.training', detail: 'Fresh training data loaded at sign-in' })
  return s
}
