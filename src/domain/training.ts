import { itemsAt } from './queries'
import { requestRestockNow, saveRestockSettings } from './schedule'
import { createSeed } from './seed'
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
export const TRAINING_DATA_VERSION = 'training-2026-12-06-st2-shelves'

export function createTrainingData(today = todayLocal()): DbState {
  let s = createSeed(today)
  const ADMIN = 'emp-admin'
  // Real supplies on M102 and Station 2 only (owner 2026-12-06). No checkoffs done yet: every MICU starts "Not done today".
  // One M102 Zofran is EXPIRED, to practice removing expired drugs (owner request 2026-12-06).
  const zofran = itemsAt(s, 'loc-m102', 'prod-zofran').at(-1)
  if (zofran) {
    zofran.lot = 'ZF-DEMO-0311'
    zofran.expiration = addDays(today, -4)
  }
  // Scheduled restock every 14 days (next one in a week), count reminder due today; open request for Station 2 now
  s = saveRestockSettings(s, ADMIN, {
    sameForAll: true,
    all: { restock: { on: true, everyDays: 14, start: addDays(today, -7) }, count: { on: true, everyDays: 14, start: today } },
    perLocation: {},
  })
  try { s = requestRestockNow(s, ADMIN, 'loc-st2') } catch { /* already at par */ }
  s.migrations = [...(s.migrations ?? []), TRAINING_DATA_VERSION]
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: ADMIN, action: 'data.training', detail: 'Fresh training data loaded at sign-in' })
  return s
}
