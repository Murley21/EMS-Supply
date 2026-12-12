import { PullExpired } from './PullExpired'
import { useState } from 'react'
import { useCan, useDb, useMe } from '../api/store'
import { canTransferFrom } from '../domain/ops'
import { isMicu, itemsAt, layoutOf, locationById, locationSummary, onHand, productById, toTransfer } from '../domain/queries'
import type { Stock } from '../domain/types'
import { daysUntil, fmtDate } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, Empty, Icon, PageHeader } from '../ui/kit'
import LayoutEditor from './LayoutEditor'
import { StockDetail } from './StockDetail'
import { setTransferPreset } from './Transfers'

export default function LocationPage({ route }: { route: string }) {
  const editing = route.startsWith('layout-')
  // manage-<id> = opened from Administration → Rooms / Units → Supplies (owner 2026-12-06): only there can a
  // supply's details (par, bin barcode, check mode, adjust quantity) be opened. loc-<id> is view only.
  const manage = route.startsWith('manage-')
  const locationId = route.replace(/^(loc|layout|manage)-/, '')
  const db = useDb()
  const canLayout = useCan('layout.edit')
  const me = useMe()
  const [detail, setDetail] = useState<Stock | null>(null)
  const loc = locationById(db, locationId)

  if (!loc) return <Empty title="Location not found"><Button onClick={() => go('inventory')}>Back to Inventory</Button></Empty>
  if (editing) return <LayoutEditor location={loc} />

  const lay = layoutOf(db, loc.id)
  const sum = locationSummary(db, loc.id)
  const groups = [...lay.sections.map((g) => ({ key: g.section.id, name: g.section.name, stock: g.stock })), ...(lay.unassigned.length ? [{ key: 'un', name: 'Not assigned to a section', stock: lay.unassigned }] : [])]

  return (
    <div>
      <PageHeader
        back={() => goBack(manage ? 'units' : `inv-${loc.id}`)}
        title={<span className="flex items-center gap-2">{loc.name} {loc.archived && <Badge>Archived</Badge>}</span>}
        subtitle={isMicu(loc) ? `Ambulance · ${sum.products} products · ${sum.sections} sections` : `Supply closet · ${sum.units} units · ${sum.products} products · ${sum.sections} sections`}
        actions={
          <>
            {canTransferFrom(db, me.id, loc) && <Button icon="swap" onClick={() => { setTransferPreset(loc.id); go('transfers') }}>Transfer from here</Button>}
            {manage && canLayout && <Button variant="primary" icon="edit" onClick={() => go(`layout-${loc.id}`)}>Edit layout</Button>}
          </>
        }
      />
      <PullExpired locationId={loc.id} className="mb-3" />

      {groups.length === 0 && (
        <Card><Empty title="No supplies here yet">Transfer supplies to {loc.name}, or open Edit layout to add sections and assign products.</Empty></Card>
      )}

      <div className="space-y-4">
        {groups.map((g) => (
          <Card key={g.key} className="overflow-hidden">
            <div className={`flex items-center justify-between px-4 py-2.5 ${g.key === 'un' ? 'bg-slate-100 dark:bg-slate-800' : 'bg-slate-800 text-white dark:bg-slate-800'}`}>
              <h2 className="font-bold">{g.name}</h2>
              <span className="text-sm opacity-70">{g.stock.length} items</span>
            </div>
            {g.stock.length === 0 ? <p className="px-4 py-4 text-sm text-slate-500">Empty section</p> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.stock.map((st) => <StockRow key={st.id} st={st} onOpen={manage ? () => setDetail(st) : undefined} />)}
              </ul>
            )}
          </Card>
        ))}
      </div>

      <StockDetail stock={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

function StockRow({ st, onOpen }: { st: Stock; onOpen?: () => void }) {
  const db = useDb()
  const p = productById(db, st.productId)
  if (!p) return null
  const micu = isMicu(locationById(db, st.locationId)) // MICU: Par + Transfer N only, no on-hand (owner 2026-12-12)
  const qty = onHand(db, st.locationId, p.id)
  const send = micu ? toTransfer(db, st.locationId, p.id) : 0
  const Row = onOpen ? 'button' : 'div'
  const low = !micu && st.min > 0 && qty < st.min
  const units = p.tracking === 'individual' ? itemsAt(db, st.locationId, p.id) : []
  const earliest = units[0]
  const d = earliest ? daysUntil(earliest.expiration) : null
  const expiredCount = units.filter((u) => daysUntil(u.expiration) < 0).length
  return (
    <li>
      <Row onClick={onOpen} className={`flex w-full items-center gap-3 px-4 py-3 text-left ${onOpen ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60' : ''}`}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold">
            {p.name}
            {p.tracking === 'individual' && <Badge tone="violet">Per unit</Badge>}
            {st.binBarcode && <Icon name="scan" className="size-4 text-slate-400" />}
          </div>
          <div className="text-sm text-slate-500">
            {micu ? (st.max ? null : 'No par set') : st.min || st.max ? `Reorder ${st.min} · Par ${st.max}` : 'No reorder / par set'}
            {earliest?.expiration && <>{micu && st.max ? '' : ' · '}Next exp {fmtDate(earliest.expiration)}</>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {micu
            ? <span className="text-right"><span className="num text-2xl font-bold">{st.max}</span><span className="block text-xs text-slate-500">par</span></span>
            : <span className={`num text-2xl font-bold ${low ? 'text-amber-600 dark:text-amber-400' : ''}`}>{qty}</span>}
          <span className="flex gap-1">
            {send > 0 && <Badge tone="blue">Transfer {send}</Badge>}
            {low && <Badge tone="amber">Low</Badge>}
            {expiredCount > 0 && <Badge tone="red">{expiredCount} expired</Badge>}
            {!expiredCount && d !== null && d <= 30 && <Badge tone="amber">Exp {d}d</Badge>}
          </span>
        </div>
      </Row>
    </li>
  )
}
