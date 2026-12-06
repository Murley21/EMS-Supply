import { Fragment, useMemo, useState } from 'react'
import { api, useDb, useMe } from '../api/store'
import { canManualCount } from '../domain/ops'
import { locationById, onHand, productById, shelfOrder } from '../domain/queries'
import type { ID } from '../domain/types'
import { go, goBack } from '../router'
import { Badge, Button, Card, done, Empty, Icon, Modal, PageHeader } from '../ui/kit'
import { closetLabel, ShelfButton, shelvesOf } from './InventoryLocations'
import { ExpiringSoon } from '../ui/ExpiringSoon'

/**
 * Manual count of a supply closet (owner decision 2026-12-05): fire medics fix discrepancies
 * in any supply closet by entering what is really on the shelf. Every change is recorded.
 */
export default function ManualCount({ locationId }: { locationId: ID }) {
  const db = useDb()
  const me = useMe()
  const loc = locationById(db, locationId)
  const [requestId] = useState(api.newRequestId)
  const [counts, setCounts] = useState<Record<ID, number>>({})
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState<string | null | undefined>(undefined) // shelf page shown (undefined = shelf list)
  const [seen, setSeen] = useState<Set<string | null>>(new Set())
  const lines = useMemo(() => {
    const order = shelfOrder(db, locationId) // count shelf by shelf (owner 2026-12-06)
    return db.stock
      .filter((st) => st.locationId === locationId)
      .map((st) => ({ st, p: productById(db, st.productId), qty: onHand(db, locationId, st.productId), shelf: order.shelf(st) }))
      .filter((r) => r.p && !r.p.archived && !r.p.controlled)
      .sort((a, b) => (order.hasShelves ? order.compare(a.st, b.st) : 0) || a.p!.name.localeCompare(b.p!.name))
  }, [db, locationId])
  if (!loc) return <Empty title="Location not found" />
  const label = closetLabel(db, loc.id)
  const back = () => goBack(`inv-${loc.id}`)
  if (!canManualCount(db, me.id, loc)) {
    return (
      <div>
        <PageHeader back={back} title={`Manual count: ${label}`} />
        <Empty icon="lock" title="Not allowed">{loc.kind !== 'closet' ? 'Manual counts are for supply closets. Units are counted on the daily checkoff.' : 'Your role cannot do manual counts.'}</Empty>
      </div>
    )
  }
  const value = (pid: ID, qty: number) => counts[pid] ?? qty
  const changed = lines.filter((r) => value(r.p!.id, r.qty) !== r.qty)
  const set = (pid: ID, n: number) => setCounts((c) => ({ ...c, [pid]: Math.max(0, n) }))
  // Shelf pages (owner 2026-12-06): count one shelf at a time; counts are kept while moving between shelves.
  const shelves = lines.some((r) => r.shelf) ? shelvesOf(lines) : []
  const onShelf = shelves.length > 0 && open !== undefined
  const shelfName = (sh: string | null) => sh ?? 'Not on a shelf'
  const openShelf = (sh: string | null | undefined) => { setOpen(sh); if (sh !== undefined) setSeen((x) => new Set(x).add(sh)); window.scrollTo({ top: 0 }) }
  const shown = onShelf ? lines.filter((r) => r.shelf === open) : shelves.length ? [] : lines
  const nextShelf = onShelf ? shelves[shelves.indexOf(open as string | null) + 1] : undefined
  const save = () => {
    const ok = done(api.manualCount({ requestId, locationId: loc.id, counts: changed.map((r) => ({ productId: r.p!.id, qty: value(r.p!.id, r.qty) })) }), `Manual count saved for ${label}`)
    setConfirm(false)
    if (ok) go(`inv-${loc.id}`, true) // Back from the station list then skips the finished count
  }
  return (
    <div>
      <PageHeader back={onShelf ? () => openShelf(undefined) : back} title={onShelf ? shelfName(open as string | null) : `Manual count: ${label}`} subtitle={onShelf ? `Manual count: ${label}` : 'Enter what is really on the shelf, then Save count (also when everything matches).'} />
      {shelves.length > 0 && !onShelf && (
        <ul className="space-y-2">
          {shelves.map((sh) => {
            const r = lines.filter((x) => x.shelf === sh)
            const ch = r.filter((x) => value(x.p!.id, x.qty) !== x.qty).length
            return <ShelfButton key={sh ?? ''} name={shelfName(sh)} sub={`${r.length} suppl${r.length === 1 ? 'y' : 'ies'}`} onClick={() => openShelf(sh)}
              badge={ch > 0 ? <Badge tone="amber">{ch} changed</Badge> : seen.has(sh) ? <Badge tone="green">Looked at</Badge> : undefined} />
          })}
        </ul>
      )}
      {(onShelf || shelves.length === 0) && <Card className="overflow-hidden">
        {lines.length === 0 ? <Empty icon="box" title="Nothing stocked here yet" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map(({ st, p, qty }) => {
              const v = value(p!.id, qty)
              const med = p!.tracking === 'individual'
              return (<Fragment key={p!.id}>
                <li className={`flex flex-wrap items-center gap-3 px-4 py-3 ${v !== qty ? 'bg-amber-50 dark:bg-amber-950/40' : ''}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{p!.name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
                      {st.bin && <span className="font-semibold text-slate-700 dark:text-slate-300">Location {st.bin} ·</span>}
                      Was {qty}
                      {v !== qty && <Badge tone={v < qty ? 'red' : 'blue'}>{v > qty ? '+' : ''}{v - qty}</Badge>}
                      {med && <ExpiringSoon locationId={loc.id} productId={p!.id} />}
                      {med && <span>· meds can only go down here (receive or transfer to add)</span>}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label={`Fewer ${p!.name}`} onClick={() => set(p!.id, v - 1)}><Icon name="minus" /></button>
                    <input inputMode="numeric" aria-label={`${p!.name} count`} className="num h-11 w-20 rounded-xl text-center text-lg font-bold ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={String(v)} onChange={(e) => set(p!.id, Math.min(med ? qty : Infinity, Number(e.target.value.replace(/\D/g, '') || 0)))} />
                    <button className="grid size-11 place-items-center rounded-xl bg-slate-100 disabled:opacity-40 dark:bg-slate-800" aria-label={`More ${p!.name}`} disabled={med && v >= qty} onClick={() => set(p!.id, v + 1)}><Icon name="plus" /></button>
                  </span>
                </li>
              </Fragment>)
            })}
          </ul>
        )}
      </Card>}
      {onShelf && (
        <div className="mt-4">
          {nextShelf !== undefined
            ? <Button size="lg" className="w-full" icon="chevron" onClick={() => openShelf(nextShelf)}>Next: {shelfName(nextShelf)}</Button>
            : <Button size="lg" className="w-full" onClick={() => openShelf(undefined)}>Back to all shelves</Button>}
        </div>
      )}
      <div className="sticky bottom-20 z-20 mt-4 lg:bottom-4">
        <Card className="flex items-center gap-3 p-3 shadow-lg">
          <span className="flex-1 text-sm font-semibold">{changed.length === 0 ? 'Everything matches so far' : `${changed.length} ${changed.length === 1 ? 'supply' : 'supplies'} changed`}</span>
          <Button onClick={back}>Cancel</Button>
          <Button variant="primary" icon="check" disabled={lines.length === 0} onClick={() => setConfirm(true)}>Save count</Button>
        </Card>
      </div>
      <Modal center open={confirm} onClose={() => setConfirm(false)} title="Save manual count?" footer={<><Button onClick={() => setConfirm(false)}>Go back</Button><Button variant="primary" onClick={save}>Yes, save</Button></>}>
        <p className="text-lg"><b>{label}</b>: {changed.length === 0 ? 'everything matches. The count is recorded as done.' : `${changed.length} ${changed.length === 1 ? 'supply' : 'supplies'} will be updated to your count.`}</p>
        <p className="mt-2 text-sm text-slate-500">The change is recorded under your name in the transaction history.</p>
      </Modal>
    </div>
  )
}
