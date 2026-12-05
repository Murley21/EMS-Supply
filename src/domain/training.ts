import { needsReplacing } from './checkoff'
import { transfer } from './ops'
import { itemsAt } from './queries'
import { requestRestockNow, saveRestockSettings } from './schedule'
import { createSeed } from './seed'
import type { DbState, ID } from './types'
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
export const TRAINING_DATA_VERSION = 'training-2026-12-06-expired-zofran'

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
  // ...plus one EXPIRED Zofran on M101, to practice pulling expired drugs off a MICU (owner request 2026-12-06)
  const oldZofran = vials('prod-zofran', 1)[0]
  const vial = s.items.find((i) => i.id === oldZofran)!
  vial.lot = 'ZF-DEMO-0311'
  vial.expiration = addDays(today, -4)
  move('loc-m101', [], [oldZofran])

  // No checkoffs are done yet: every MICU starts "Not done today" (owner request 2026-12-06).

  // Scheduled restock every 14 days (next one in a week), count reminder due today; open requests now
  s = saveRestockSettings(s, ADMIN, {
    sameForAll: true,
    all: { restock: { on: true, everyDays: 14, start: addDays(today, -7) }, count: { on: true, everyDays: 14, start: today } },
    perLocation: {},
  })
  s = requestRestockNow(s, ADMIN, 'loc-st1')
  s = requestRestockNow(s, ADMIN, 'loc-st2')
  s.migrations = [...(s.migrations ?? []), TRAINING_DATA_VERSION]
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: ADMIN, action: 'data.training', detail: 'Fresh training data loaded at sign-in' })
  return s
}
