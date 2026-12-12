import { useState } from 'react'
import { useDb } from '../api/store'
import { activeLocations, isMicu, onHand } from '../domain/queries'
import { fmtDateTime, money } from '../domain/util'
import { Badge, Button, Card, PageHeader, toast } from '../ui/kit'
import { useClosetMovesHidden, visibleTransactions } from '../ui/visibility'

type Tab = 'quantities' | 'transactions'

export default function ReportsPage() {
  const db = useDb()
  const [tab, setTab] = useState<Tab>('quantities')
  const hide = useClosetMovesHidden()
  const locs = activeLocations(db).filter((l) => !isMicu(l)) // supply rooms only: no MICU on-hand (owner 2026-12-12)
  const products = db.products.filter((p) => !p.archived)
  const n = (id: string | null) => (id ? db.locations.find((l) => l.id === id)?.name ?? '?' : '')
  const pn = (id: string) => db.products.find((p) => p.id === id)?.name ?? '?'
  const who = (id: string) => db.employees.find((e) => e.id === id)?.name ?? '?'

  const qtyRows = products.map((p) => [p.name, ...locs.map((l) => onHand(db, l.id, p.id))])
  const value = products.reduce((a, p) => a + locs.reduce((b, l) => b + onHand(db, l.id, p.id), 0) * p.unitCost, 0)
  const tx = [...visibleTransactions(db, hide)].reverse()

  const copyCsv = async () => {
    const rows =
      tab === 'quantities'
        ? [['Product', ...locs.map((l) => l.name)], ...qtyRows]
        : [['Date', 'Type', 'Employee', 'From', 'To', 'Product', 'Qty', 'Units', 'Reason'], ...tx.flatMap((t) => t.lines.map((l) => [t.at, t.type, who(t.employeeId), n(t.fromLocationId), n(t.toLocationId), pn(l.productId), l.qty, l.itemIds.map((id) => db.items.find((i) => i.id === id)?.uid).join(' '), t.reason]))]
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    try {
      await navigator.clipboard.writeText(csv)
      toast('CSV copied — paste into Excel or Google Sheets')
    } catch {
      toast('Copy was blocked by the browser.', 'err')
    }
  }

  return (
    <div>
      <PageHeader title="Reports" subtitle="More reports (consumption, usage by unit, vendor spend, checkoff completion, narcotics) come in Phase 3." actions={<Button icon="copy" onClick={copyCsv}>Copy as CSV</Button>} />
      <div className="mb-4 flex gap-2">
        {(['quantities', 'transactions'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 font-semibold ring-1 ${tab === t ? 'bg-slate-900 text-white ring-slate-900 dark:bg-white dark:text-slate-900' : 'ring-slate-300 dark:ring-slate-700'}`}>
            {t === 'quantities' ? 'Inventory quantities' : 'Transaction history'}
          </button>
        ))}
      </div>

      {tab === 'quantities' ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-100 text-left dark:bg-slate-800"><tr><th className="px-3 py-2">Product</th>{locs.map((l) => <th key={l.id} className="px-3 py-2 text-right">{l.name}</th>)}<th className="px-3 py-2 text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {qtyRows.map((r) => <tr key={String(r[0])}><td className="px-3 py-2 font-semibold">{r[0]}</td>{r.slice(1).map((c, i) => <td key={i} className="num px-3 py-2 text-right">{c}</td>)}<td className="num px-3 py-2 text-right font-bold">{(r.slice(1) as number[]).reduce((a, b) => a + b, 0)}</td></tr>)}
            </tbody>
          </table>
          <div className="border-t border-slate-200 px-3 py-2 text-right text-sm dark:border-slate-800">Inventory value (unit cost × on hand): <b>{money(value)}</b></div>
        </Card>
      ) : (
        <Card>
          {tx.length === 0 ? <p className="p-4 text-slate-500">No transactions yet.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {tx.slice(0, 200).map((t) => (
                <li key={t.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2"><Badge tone={t.type === 'transfer' ? 'blue' : 'amber'}>{t.type}</Badge><b>{t.type === 'transfer' ? `${n(t.fromLocationId)} → ${n(t.toLocationId)}` : n(t.fromLocationId || t.toLocationId)}</b></span>
                    <span className="text-slate-500">{fmtDateTime(t.at)} · {who(t.employeeId)}</span>
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-400">{t.lines.map((l) => `${l.qty} × ${pn(l.productId)}`).join(', ')}{t.reason && ` — ${t.reason}`}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}
