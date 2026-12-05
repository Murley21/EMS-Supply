import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { expiredToPull } from '../domain/ops'
import { locationById, productById } from '../domain/queries'
import type { ID } from '../domain/types'
import { fmtDate } from '../domain/util'
import { Button, done, Modal } from '../ui/kit'

/**
 * "Pull expired" step (owner request 2026-12-06): shows when a location has expired / due-for-
 * replacement drug vials; one tap (plus a confirm) removes them all and records who and when.
 */
export function PullExpired({ locationId, className = '' }: { locationId: ID; className?: string }) {
  const db = useDb()
  const allowed = [useCan('inventory.adjust'), useCan('checkoff.perform')].some(Boolean)
  const [open, setOpen] = useState(false)
  const pull = expiredToPull(db, locationId)
  if (!allowed || !pull.length) return null
  const name = locationById(db, locationId)?.name
  const groups = [...new Map(pull.map((i) => [`${i.productId}|${i.lot}|${i.expiration}`, { ...i, n: pull.filter((x) => x.productId === i.productId && x.lot === i.lot && x.expiration === i.expiration).length }])).values()]
  return (
    <>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 p-3 ring-1 ring-red-200 dark:bg-red-950/40 dark:ring-red-900 ${className}`}>
        <span className="text-sm font-semibold text-red-800 dark:text-red-300">{pull.length} expired drug vial{pull.length > 1 ? 's' : ''} at {name}</span>
        <Button size="sm" variant="danger" onClick={() => setOpen(true)}>Pull expired</Button>
      </div>
      <Modal center open={open} onClose={() => setOpen(false)} title={`Pull expired: ${name}`}
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" onClick={() => { if (done(api.pullExpired(locationId), `Pulled ${pull.length} expired vial${pull.length > 1 ? 's' : ''} from ${name}`)) setOpen(false) }}>Pull {pull.length} vial{pull.length > 1 ? 's' : ''}</Button></>}>
        <p className="mb-3 text-sm text-slate-500">Take these out of {name} now. They are removed from inventory and recorded with your name and the time.</p>
        <ul className="space-y-2">
          {groups.map((g) => (
            <li key={`${g.productId}${g.lot}${g.expiration}`} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <span><b>{productById(db, g.productId)?.name}</b><span className="block text-sm text-slate-500">Lot {g.lot} · Exp {fmtDate(g.expiration)}</span></span>
              <b className="num text-xl">{g.n}</b>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}
