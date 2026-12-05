import { api, useCan, useDb, useMe } from '../api/store'
import { canCloseRequest, canTransferFrom, HOLD_HOURS } from '../domain/ops'
import { locationById, productById } from '../domain/queries'
import { SYSTEM_ID } from '../domain/schedule'
import type { ID, Replenishment } from '../domain/types'
import { fmtDateTime } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Card, done } from '../ui/kit'
import { closetLabel } from './InventoryLocations'
import { setTransferPreset } from './Transfers'
import { useClosetMovesHidden, visibleRequests } from '../ui/visibility'

/**
 * Open supply requests list (Inventory → Supply requests: station ↔ Main Inventory restocks).
 * MICU requests from checkoffs are shown on each unit's Daily Checkoffs card instead (UnitRequest).
 */
export function OpenRequests({ filter, title = 'Open supply requests', empty }: { filter?: (r: Replenishment) => boolean; title?: string; empty: string }) {
  const db = useDb()
  const hide = useClosetMovesHidden()
  const open = visibleRequests(db, hide).filter((r) => r.status === 'open' && (!filter || filter(r)))
  return (
    <Card>
      <h2 className="border-b border-slate-200 px-4 py-3 text-lg font-bold dark:border-slate-800">{title} ({open.length})</h2>
      {open.length === 0 ? <p className="px-4 py-4 text-slate-500">{empty}</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {open.map((r) => <li key={r.id} className="px-4 py-3"><RequestItem r={r} /></li>)}
        </ul>
      )}
    </Card>
  )
}

/** A MICU's open supply request, shown on its Daily Checkoffs card (owner decision 2026-12-06). */
export function UnitRequest({ locationId }: { locationId: ID }) {
  const db = useDb()
  const r = db.replenishments.find((x) => x.status === 'open' && x.locationId === locationId)
  if (!r) return null
  return <div className="mt-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:ring-amber-900"><RequestItem r={r} unitCard /></div>
}

function RequestItem({ r, unitCard }: { r: Replenishment; unitCard?: boolean }) {
  const db = useDb()
  const me = useMe()
  const canManage = useCan('replenishment.manage')
  const who = (id: ID) => (id === SYSTEM_ID ? 'Automatic schedule' : db.employees.find((e) => e.id === id)?.name ?? '?')
  const l = locationById(db, r.locationId)
  const src = locationById(db, r.sourceLocationId ?? 'loc-main')
  const mayTransfer = !!src && !!l && canTransferFrom(db, me.id, src, l)
  const mayFill = canCloseRequest(db, me.id, r, 'filled')
  const show = canManage || mayTransfer || mayFill
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {unitCard
          ? <div className="font-semibold">Supply request <span className="font-normal text-slate-500">from</span> {closetLabel(db, r.sourceLocationId)}</div>
          : <div className="font-semibold">{closetLabel(db, r.locationId)} <span className="font-normal text-slate-500">requests from</span> {closetLabel(db, r.sourceLocationId)} {r.checkoffId === null && <Badge tone="blue">{r.note || 'Restock'}</Badge>}</div>}
        <div className="text-sm text-slate-500">{who(r.employeeId)} · {fmtDateTime(r.createdAt)}</div>
      </div>
      {r.lines.length === 0 ? <p className="mt-1 text-sm text-slate-500">Already back at par — nothing needed now.</p>
        : <ul className="mt-1 text-sm">{r.lines.map((x) => <li key={x.productId}><b className="num">{x.qty}</b> × {productById(db, x.productId)?.name}</li>)}</ul>}
      {r.pending && (
        <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
          On hold at {closetLabel(db, r.pending.fromLocationId)} — not moved yet. Tap Mark filled once it's on the ambulance.
          <span className="block text-xs font-normal">Goes back to the closet at {fmtTime(addHours(r.pending.at, HOLD_HOURS))} if not marked filled.</span>
        </p>
      )}
      {show && !r.pending && r.transferIds?.length ? <p className="mt-1 text-sm font-semibold text-amber-700 dark:text-amber-300">Partly transferred ({r.transferIds.length} transfer{r.transferIds.length > 1 ? 's' : ''}). Transfer the rest, or Mark filled if that's all.</p> : null}
      {show && !r.pending && !r.transferIds?.length && <p className="mt-1 text-xs text-slate-500">Mark filled unlocks once the transfer is done in the app.</p>}
      {show && (
        <div className="mt-2 flex flex-wrap gap-2">
          {mayTransfer && !r.pending && src && l && <Button size="sm" variant="primary" icon="swap" onClick={() => { setTransferPreset(src.id, l.id, r.id); go('transfers') }}>Transfer from {closetLabel(db, src.id)}</Button>}
          {mayFill && <Button size="sm" variant="success" icon="check" disabled={!r.transferIds?.length && !r.pending} title={r.transferIds?.length || r.pending ? undefined : 'Transfer the supplies first'} onClick={() => done(api.setReplenishmentStatus(r.id, 'filled'), r.pending ? 'Marked filled — supplies moved to the unit' : 'Marked as filled')}>Mark filled</Button>}
          {canManage && <Button size="sm" variant="ghost" onClick={() => done(api.setReplenishmentStatus(r.id, 'cancelled'), 'Request cancelled')}>Cancel request</Button>}
        </div>
      )}
    </>
  )
}

const addHours = (iso: string, h: number) => new Date(new Date(iso).getTime() + h * 3600_000).toISOString()
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
