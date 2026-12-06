import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { expiredToPull } from '../domain/ops'
import { locationById, productById } from '../domain/queries'
import type { ID, Item } from '../domain/types'
import { fmtDate, todayLocal } from '../domain/util'
import { Button, done, Modal } from '../ui/kit'

/**
 * "Expiring Drugs" (owner request 2026-12-06): lists every expired / due-for-replacement drug vial
 * at a location line by line, with Select all, and removes the picked ones (recorded with who and when).
 *  - kind 'header': button on the checkoff screen, next to "Set all to All present"
 *  - kind 'line':   small "Remove" button on one drug's checkoff line (only that drug)
 *  - kind 'banner': red banner on a closet / MICU supply list
 */
export function PullExpired({ locationId, productId, productIds, kind = 'banner', className = '', onRemoved }: { locationId: ID; productId?: ID; /** only these drugs (e.g. the ones kept in one compartment) */ productIds?: ID[]; kind?: 'header' | 'line' | 'banner'; className?: string; onRemoved?: (vials: Item[]) => void }) {
  const db = useDb()
  const allowed = [useCan('inventory.adjust'), useCan('checkoff.perform')].some(Boolean)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<ID>>(new Set())
  const today = todayLocal()
  const vials = expiredToPull(db, locationId)
    .filter((i) => (!productId || i.productId === productId) && (!productIds || productIds.includes(i.productId)))
    .sort((a, b) => (productById(db, a.productId)?.name ?? '').localeCompare(productById(db, b.productId)?.name ?? '') || a.expiration.localeCompare(b.expiration))
  if (!allowed || !vials.length) return null
  const name = locationById(db, locationId)?.name
  const show = () => { setPicked(new Set(vials.map((v) => v.id))); setOpen(true) }
  const chosen = vials.filter((v) => picked.has(v.id))
  const allOn = chosen.length === vials.length
  const toggle = (id: ID) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pull = () => {
    if (done(api.pullExpired(locationId, chosen.map((v) => v.id)), `Removed ${chosen.length} expiring vial${chosen.length > 1 ? 's' : ''} from ${name}`)) {
      setOpen(false)
      onRemoved?.(chosen)
    }
  }
  const box = 'size-6 shrink-0 accent-red-700'
  return (
    <>
      {kind === 'banner' && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 p-3 ring-1 ring-red-200 dark:bg-red-950/40 dark:ring-red-900 ${className}`}>
          <span className="text-sm font-semibold text-red-800 dark:text-red-300">{vials.length} expiring drug vial{vials.length > 1 ? 's' : ''} at {name}</span>
          <Button size="sm" variant="danger" onClick={show}>Expiring Drugs</Button>
        </div>
      )}
      {kind === 'header' && <Button size="sm" variant="danger" className={`whitespace-nowrap ${className}`} onClick={show} aria-label={`Expiring Drugs (${vials.length})`}>Expiring Drugs <span className="ml-1 rounded-full bg-red-700 px-1.5 text-xs text-white">{vials.length}</span></Button>}
      {kind === 'line' && <Button size="sm" variant="danger" className={className} onClick={show} aria-label={`Remove expiring ${productById(db, productId!)?.name}`}>Remove</Button>}

      <Modal center open={open} onClose={() => setOpen(false)} title={`Expiring Drugs: ${name}`}
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={!chosen.length} onClick={pull}>Remove expiring drugs ({chosen.length})</Button></>}>
        <p className="mb-3 text-sm text-slate-500">Check the vials you are taking off {name}. Removed vials come out of inventory and recorded with your name and the time.</p>
        <label className="mb-2 flex items-center gap-3 rounded-xl px-3 py-2 font-semibold ring-1 ring-slate-200 dark:ring-slate-700">
          <input type="checkbox" className={box} checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(vials.map((v) => v.id)))} />
          Select all ({vials.length})
        </label>
        <ul className="space-y-2">
          {vials.map((v) => (
            <li key={v.id}>
              <label className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <input type="checkbox" className={box} checked={picked.has(v.id)} onChange={() => toggle(v.id)} aria-label={`${productById(db, v.productId)?.name} lot ${v.lot}`} />
                <span className="min-w-0">
                  <b>{productById(db, v.productId)?.name}</b>
                  <span className="block text-sm text-slate-500">Lot {v.lot} · <span className="font-semibold text-red-700 dark:text-red-300">{v.expiration < today ? 'EXPIRED' : 'Expires'} {fmtDate(v.expiration)}</span></span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}
