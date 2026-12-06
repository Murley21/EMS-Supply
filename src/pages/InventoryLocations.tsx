import { PullExpired } from './PullExpired'
import { Fragment, useState } from 'react'
import { api, useCan, useDb, useMe } from '../api/store'
import { canManualCount, canTransferFrom } from '../domain/ops'
import { heldAt, itemsAt, locationById, onHand, productById, shelfOrder } from '../domain/queries'
import type { DbState, ID, Location, Replenishment, Stock } from '../domain/types'
import { daysUntil, fmtDate } from '../domain/util'
import { countDue, isStationCloset, MAIN_ID } from '../domain/schedule'
import { go, goBack } from '../router'
import { Badge, Button, Card, done, Empty, Icon, inputCls, PageHeader } from '../ui/kit'
import { StockDetail } from './StockDetail'
import { OpenRequests } from './OpenRequests'
import { Tabs, useTab } from '../ui/Tabs'
import { ExpiringSoon } from '../ui/ExpiringSoon'
import { setTransferPreset } from './Transfers'
import { useClosetMovesHidden, visibleRequests } from '../ui/visibility'

/** The three supply-room sections shown on the Inventory page (owner decision 2026-12-04). */
export const SECTIONS: { id: ID; label: string }[] = [
  { id: 'loc-main', label: 'Main Inventory' },
  { id: 'loc-st1', label: 'Station 1' },
  { id: 'loc-st2', label: 'Station 2' },
]

/** Display name for a supply closet ("Main Inventory" for the Main Closet). */
export const closetLabel = (db: DbState, id: ID | null) => SECTIONS.find((x) => x.id === id)?.label ?? (id ? locationById(db, id)?.name : undefined) ?? '—'

/** One shelf on a supply closet's shelf list (owner 2026-12-06: each shelf its own page, like the MICU compartments). */
export function ShelfButton({ name, sub, badge, onClick }: { name: string; sub: string; badge?: React.ReactNode; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
        <span className="min-w-0 flex-1"><span className="block text-lg font-bold">{name}</span><span className="block text-sm text-slate-500">{sub}</span></span>
        {badge}
        <Icon name="chevron" className="size-5 text-slate-400" />
      </button>
    </li>
  )
}

/** Shelves of a closet in order, from rows that carry `shelf` (null = not on a shelf). */
export function shelvesOf<T extends { shelf: string | null }>(list: T[]): (string | null)[] {
  return [...new Set(list.map((r) => r.shelf))]
}
export const NOT_HERE = '\u0000not-stocked'

function rows(db: DbState, locationId: ID) {
  const station = isStationCloset(locationById(db, locationId)) // stations: par only, no reorder number
  const order = shelfOrder(db, locationId) // by shelf, in the closet's order (owner 2026-12-06); A–Z when it has no shelves
  return db.stock
    .filter((st) => st.locationId === locationId)
    .map((st) => {
      const p = productById(db, st.productId)
      if (!p || p.archived) return null
      const qty = onHand(db, locationId, p.id)
      const units = p.tracking === 'individual' ? itemsAt(db, locationId, p.id) : []
      const expired = units.filter((u) => daysUntil(u.expiration) < 0).length
      const low = station ? st.max > 0 && qty < st.max : st.min > 0 && qty < st.min
      const need = st.max > qty ? st.max - qty : 0
      return { st, p, qty, expired, low, need, shelf: order.shelf(st) }
    })
    .filter((r) => r !== null)
    .sort((a, b) => (order.hasShelves ? order.compare(a.st, b.st) : 0) || a.p.name.localeCompare(b.p.name))
}

export default function InventoryHome() {
  const db = useDb()
  const canTransfer = [useCan('inventory.transfer'), useCan('inventory.fill_unit')].some(Boolean)
  const [tab, setTab] = useTab<'inventory' | 'requests'>('inventory', 'inventory')
  const hide = useClosetMovesHidden()
  // Inventory shows only supply-closet requests (station → Main); MICU requests live on Daily Checkoffs.
  const closetReq = (r: Replenishment) => locationById(db, r.locationId)?.kind === 'closet'
  const openCount = visibleRequests(db, hide).filter((r) => r.status === 'open' && closetReq(r)).length
  const sections = SECTIONS.map((s) => ({ ...s, loc: locationById(db, s.id) })).filter((s) => s.loc && !s.loc.archived)
  return (
    <div>
      <PageHeader title="Inventory" />
      {/* Firefighter / Paramedics don't see closet-to-closet requests, so they get no tabs here */}
      {!hide && <Tabs value={tab} onChange={setTab} tabs={[{ id: 'inventory', label: 'Inventory' }, { id: 'requests', label: 'Supply requests', count: openCount }]} />}
      {tab === 'requests' && !hide ? (
        <OpenRequests title="Open supply requests" filter={closetReq} empty="None open. Station restock requests come from the schedule (Administration → Scheduled restock). MICU requests are on Daily Checkoffs." />
      ) : (<>
      {canTransfer && <div className="mb-4 flex justify-end"><Button size="sm" variant="ghost" icon="swap" onClick={() => go('transfers')}>Transfer supplies</Button></div>}
      <div className="grid gap-3 sm:grid-cols-3">
        {sections.map((s) => {
          const r = rows(db, s.id)
          const low = r.filter((x) => x.low).length
          const exp = r.reduce((a, x) => a + x.expired, 0)
          const station = isStationCloset(s.loc)
          const cDue = station ? countDue(db, s.id) : null
          const restockOpen = !hide && db.replenishments.some((x) => x.status === 'open' && x.locationId === s.id && x.sourceLocationId === MAIN_ID && x.checkoffId === null)
          return (
            <button key={s.id} onClick={() => go(`inv-${s.id}`)} className="group rounded-2xl bg-white p-5 text-left ring-1 ring-slate-200 transition hover:shadow-md hover:ring-red-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-red-800">
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"><Icon name="closet" className="size-7" /></span>
                <span className="min-w-0 flex-1 text-xl font-bold">{s.label}</span>
                <Icon name="chevron" className="size-5 text-slate-400 group-hover:text-red-600" />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
                {r.length} supplies
                {low > 0 && <Badge tone="amber">{low} {station ? 'below par' : 'low'}</Badge>}
                {exp > 0 && <Badge tone="red">{exp} expired</Badge>}
                {cDue && <Badge tone="violet">Count due</Badge>}
                {restockOpen && <Badge tone="blue">Restock requested</Badge>}
              </div>
            </button>
          )
        })}
      </div>
      </>)}
    </div>
  )
}

export function LocationInventory({ locationId }: { locationId: ID }) {
  const db = useDb()
  const me = useMe()
  const [q, setQ] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [detail, setDetail] = useState<Stock | null>(null)
  const [open, setOpen] = useState<string | null | undefined>(undefined) // shelf page shown (undefined = shelf list)
  const canSetUp = useCan('layout.edit')
  const loc = locationById(db, locationId)
  if (!loc) return <Empty title="Location not found" />
  const label = SECTIONS.find((s) => s.id === locationId)?.label ?? loc.name
  const all = rows(db, locationId)
  const station = isStationCloset(loc as Location)
  const cDue = station ? countDue(db, loc.id) : null
  const allNotHere = db.products.filter((p) => !p.archived && !all.some((r) => r.p.id === p.id)).sort((a, b) => a.name.localeCompare(b.name))
  // Shelf pages (owner 2026-12-06): a closet with shelves opens on its list of shelves; tap one → only that shelf.
  // Searching or "only below par" shows matches from every shelf on one page.
  const shelves = all.some((r) => r.shelf) ? shelvesOf(all) : []
  const filtering = q.trim() !== '' || onlyLow
  const paged = shelves.length > 0 && !filtering
  const onShelf = paged && open !== undefined
  const shelfName = (sh: string | null) => sh ?? 'Not on a shelf'
  const openShelf = (sh: string | null | undefined) => { setOpen(sh); window.scrollTo({ top: 0 }) }
  const list = onShelf ? (open === NOT_HERE ? [] : all.filter((r) => r.shelf === open)) : all.filter((r) => (!onlyLow || r.low || r.expired) && r.p.name.toLowerCase().includes(q.toLowerCase()))
  const notHere = onShelf ? (open === NOT_HERE ? allNotHere : []) : onlyLow || paged ? [] : allNotHere.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
  const nextShelf = onShelf && open !== NOT_HERE ? shelves[shelves.indexOf(open as string | null) + 1] : undefined
  return (
    <div>
      <PageHeader
        back={() => (onShelf ? openShelf(undefined) : goBack('inventory'))}
        title={onShelf ? (open === NOT_HERE ? 'Not stocked here' : shelfName(open as string | null)) : label}
        subtitle={onShelf ? label : label !== loc.name ? loc.name : undefined}
        actions={onShelf ? undefined : <>
          {canManualCount(db, me.id, loc as Location) && <Button icon="check" onClick={() => go(`count-${loc.id}`)}>Manual count</Button>}
          {canTransferFrom(db, me.id, loc as Location) && <Button icon="swap" onClick={() => { setTransferPreset(loc.id); go('transfers') }}>Transfer from here</Button>}
        </>}
      />
      {!onShelf && <PullExpired locationId={loc.id} className="mb-3" />}
      {!onShelf && cDue && (
        <Card className="mb-3 flex flex-wrap items-center justify-between gap-2 bg-violet-50 p-4 text-violet-900 dark:bg-violet-950/50 dark:text-violet-200">
          <span><b>Manual count due</b> (scheduled {fmtDate(cDue)}). Count the closet and save, even if everything matches.</span>
          {canManualCount(db, me.id, loc as Location) && <Button icon="check" onClick={() => go(`count-${loc.id}`)}>Count now</Button>}
        </Card>
      )}
      {!onShelf && <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className={`${inputCls} min-w-0 flex-1`} placeholder="Search supplies…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-5" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> {station ? 'Only below par / expired' : 'Only low / expired'}</label>
      </div>}
      {paged && !onShelf && (
        <ul className="space-y-2">
          {shelves.map((sh) => {
            const r = all.filter((x) => x.shelf === sh)
            const low = r.filter((x) => x.low).length
            const exp = r.reduce((a, x) => a + x.expired, 0)
            return <ShelfButton key={sh ?? ''} name={shelfName(sh)} sub={`${r.length} suppl${r.length === 1 ? 'y' : 'ies'}`} onClick={() => openShelf(sh)}
              badge={<span className="flex flex-wrap justify-end gap-1">{low > 0 && <Badge tone="amber">{low} below par</Badge>}{exp > 0 && <Badge tone="red">{exp} expired</Badge>}</span>} />
          })}
          {allNotHere.length > 0 && canSetUp && <ShelfButton name="Not stocked here" sub={`${allNotHere.length} supplies from the supply list — add one to this closet`} onClick={() => openShelf(NOT_HERE)} />}
        </ul>
      )}
      {(!paged || onShelf) && <Card className="overflow-hidden">
        {list.length + notHere.length === 0 ? <Empty icon="box" title="Nothing matches">Clear the search or filter.</Empty> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((r, k) => (<Fragment key={r.st.id}>
              {!onShelf && list.some((x) => x.shelf) && (k === 0 || r.shelf !== list[k - 1].shelf) && <li className="bg-slate-800 px-4 py-2 font-bold text-white">{r.shelf ?? 'Not on a shelf'}</li>}
              <li>
                <button onClick={() => setDetail(r.st)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{r.p.name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
                      {r.st.bin && <span className="font-semibold text-slate-700 dark:text-slate-300">Location {r.st.bin} ·</span>}
                      {station ? `Par ${r.st.max}` : `Reorder ${r.st.min} · Par ${r.st.max}`}
                      {r.low && <Badge tone="amber">{station ? 'Below par' : 'Low'}</Badge>}
                      {r.st.max > 0 && r.qty > r.st.max && <Badge tone="blue">Over par +{r.qty - r.st.max}</Badge>}
                      {heldAt(db, locationId, r.p.id) > 0 && <Badge tone="violet">{heldAt(db, locationId, r.p.id)} on hold for a MICU</Badge>}
                      {r.p.tracking === 'individual' && <ExpiringSoon locationId={locationId} productId={r.p.id} />}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={`num block text-2xl font-bold ${r.low ? 'text-amber-600 dark:text-amber-400' : ''}`}>{r.qty}</span>
                    {r.need > 0 && <span className="block text-xs text-slate-500">need {r.need}</span>}
                  </span>
                </button>
              </li>
            </Fragment>))}
            {!onShelf && notHere.length > 0 && list.some((r) => r.shelf) && <li className="bg-slate-100 px-4 py-2 font-bold text-slate-500 dark:bg-slate-800">Not stocked here</li>}
            {notHere.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-slate-400">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{p.name}</span>
                  <span className="text-sm">Not stocked here</span>
                </span>
                {canSetUp && <Button size="sm" icon="plus" onClick={() => done(api.addProductToLocation(loc.id, p.id), `${p.name} added to ${label}`)}>Stock here</Button>}
                <span className="num w-10 text-right text-2xl font-bold">0</span>
              </li>
            ))}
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
      <StockDetail stock={detail} onClose={() => setDetail(null)} />
    </div>
  )
}
