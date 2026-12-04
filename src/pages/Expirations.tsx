import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { activeLocations, expBucket, expirationRows, type ExpBucket, type ExpRow } from '../domain/queries'
import { fmtDate, money } from '../domain/util'
import { Badge, Button, Card, done, Empty, Field, inputCls, Modal, PageHeader, type Tone } from '../ui/kit'

const BUCKETS: { key: ExpBucket | 'all'; label: string; tone: Tone }[] = [
  { key: 'all', label: 'All ≤ 90 days', tone: 'slate' },
  { key: 'expired', label: 'Expired', tone: 'red' },
  { key: '7', label: '≤ 7 days', tone: 'red' },
  { key: '14', label: '≤ 14 days', tone: 'amber' },
  { key: '30', label: '≤ 30 days', tone: 'amber' },
  { key: '60', label: '≤ 60 days', tone: 'blue' },
  { key: '90', label: '≤ 90 days', tone: 'blue' },
]

export default function ExpirationsPage() {
  const db = useDb()
  const canAdjust = useCan('inventory.adjust')
  const [bucket, setBucket] = useState<ExpBucket | 'all'>('all')
  const [loc, setLoc] = useState('')
  const [remove, setRemove] = useState<ExpRow | null>(null)
  const all = expirationRows(db, 90)
  const rows = all.filter((r) => (bucket === 'all' || expBucket(r.days) === bucket) && (!loc || r.location.id === loc))
  const expired = all.filter((r) => r.days < 0)
  const expiredValue = expired.reduce((a, r) => a + r.product.unitCost, 0)
  const disposedValue = db.transactions
    .filter((t) => t.type === 'adjust' && t.lines.some((l) => l.itemIds.length) && /expir/i.test(t.reason))
    .reduce((a, t) => a + t.lines.reduce((b, l) => b + l.qty * (db.products.find((p) => p.id === l.productId)?.unitCost ?? 0), 0), 0)

  return (
    <div>
      <PageHeader title="Expirations" subtitle="Individually tracked units expiring within 90 days, earliest first. Use the earliest-expiring units first." />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="p-4"><div className="num text-3xl font-bold text-red-700 dark:text-red-400">{expired.length}</div><div className="text-sm font-semibold">Expired units in stock</div></Card>
        <Card className="p-4"><div className="num text-3xl font-bold">{money(expiredValue)}</div><div className="text-sm font-semibold">Value of expired stock</div></Card>
        <Card className="col-span-2 p-4 sm:col-span-1"><div className="num text-3xl font-bold">{money(disposedValue)}</div><div className="text-sm font-semibold">Expired & disposed (recorded)</div></Card>
      </div>

      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {BUCKETS.map((b) => {
          const n = b.key === 'all' ? all.length : all.filter((r) => expBucket(r.days) === b.key).length
          return (
            <button key={b.key} onClick={() => setBucket(b.key)} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-1 ${bucket === b.key ? 'bg-slate-900 text-white ring-slate-900 dark:bg-white dark:text-slate-900' : 'ring-slate-300 dark:ring-slate-700'}`}>
              {b.label} <span className="opacity-60">{n}</span>
            </button>
          )
        })}
      </div>
      <select className={`${inputCls} mb-4 sm:max-w-xs`} value={loc} onChange={(e) => setLoc(e.target.value)}>
        <option value="">All locations</option>
        {activeLocations(db).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>

      <Card>
        {rows.length === 0 ? <Empty icon="clock" title="Nothing in this range" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <li key={r.item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.product.name}</div>
                  <div className="text-sm text-slate-500"><code>{r.item.uid}</code> · Lot {r.item.lot} · {r.location.name}{r.section ? ` / ${r.section.name}` : ''}</div>
                </div>
                <div className="text-right">
                  <Badge tone={r.days < 0 ? 'red' : r.days <= 14 ? 'red' : r.days <= 30 ? 'amber' : 'blue'}>{r.days < 0 ? `Expired ${-r.days}d ago` : `${r.days} days`}</Badge>
                  <div className="text-sm text-slate-500">{fmtDate(r.item.expiration)}</div>
                </div>
                {canAdjust && !r.product.controlled && <Button size="sm" variant={r.days < 0 ? 'danger' : 'ghost'} onClick={() => setRemove(r)}>Remove</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="mt-3 text-sm text-slate-500">Notification thresholds: 90, 60, 30, 14, 7 days and expired. Push/email notifications are planned for a later phase. Bulk-supply expirations arrive with Receiving (Phase 2).</p>

      <RemoveModal row={remove} onClose={() => setRemove(null)} />
    </div>
  )
}

function RemoveModal({ row, onClose }: { row: ExpRow | null; onClose: () => void }) {
  const [reason, setReason] = useState('Expired — disposed per policy')
  if (!row) return null
  return (
    <Modal open onClose={onClose} title="Remove unit from inventory" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!reason.trim()} onClick={() => done(api.removeItem({ requestId: api.newRequestId(), itemId: row.item.id, status: 'disposed', reason }), `${row.item.uid} removed`) && onClose()}>Record removal</Button></>}>
      <p className="mb-3"><b>{row.product.name}</b> <code>{row.item.uid}</code><br /><span className="text-sm text-slate-500">Lot {row.item.lot} · Exp {fmtDate(row.item.expiration)} · {row.location.name}</span></p>
      <Field label="Reason (required)">
        <select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>
          <option>Expired — disposed per policy</option>
          <option>Expired — returned to vendor</option>
          <option>Damaged / broken</option>
          <option>Contaminated</option>
        </select>
      </Field>
      <p className="mt-3 text-sm text-slate-500">The unit's record and history are kept permanently; it is marked as no longer in stock.</p>
    </Modal>
  )
}
