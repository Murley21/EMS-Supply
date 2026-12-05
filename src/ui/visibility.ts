import { useCan } from '../api/store'
import type { DbState, ID, Replenishment, Transaction } from '../domain/types'

/**
 * Firefighter / Paramedics don't see moves between supply closets (e.g. Station → Main
 * restocks) — only what concerns the MICUs (owner decision 2026-12-06). Display only;
 * staff who can transfer between closets (inventory.transfer) see everything.
 */
const isCloset = (db: DbState, id: ID | null | undefined) => !!id && db.locations.find((l) => l.id === id)?.kind === 'closet'

export function useClosetMovesHidden(): boolean {
  return !useCan('inventory.transfer')
}

export const closetRequest = (db: DbState, r: Replenishment) => isCloset(db, r.locationId) && isCloset(db, r.sourceLocationId ?? 'loc-main')
export const closetTransfer = (db: DbState, t: Transaction) => t.type === 'transfer' && isCloset(db, t.fromLocationId) && isCloset(db, t.toLocationId)

/** Requests / transactions this viewer should see. */
export const visibleRequests = (db: DbState, hide: boolean) => db.replenishments.filter((r) => !hide || !closetRequest(db, r))
export const visibleTransactions = (db: DbState, hide: boolean) => db.transactions.filter((t) => !hide || !closetTransfer(db, t))
