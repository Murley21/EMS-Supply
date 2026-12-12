import { useState } from 'react'
import { useDb } from '../api/store'
import { onHand, activeLocations, isMicu } from '../domain/queries'
import { resolveScan, type ScanResult } from '../domain/scan'
import { describeDrug } from '../domain/ndc'
import { daysUntil, fmtDate } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Modal } from '../ui/kit'
import { Scanner, sourceLabel, type ScanSource } from '../ui/Scanner'
import { simSamples } from '../ui/samples'

/** Header "Scan" button: scan anything and see what it is and where it is. */
export function LookupScanner({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDb()
  const [res, setRes] = useState<{ r: ScanResult; source: ScanSource } | null>(null)

  return (
    <>
      <Scanner open={open} onClose={onClose} title="Scan to look up" samples={simSamples(db)} onScan={(code, source) => setRes({ r: resolveScan(db, code), source })} />
      <Modal open={!!res} onClose={() => setRes(null)} title="Scan result">
        {res && <ResultView r={res.r} source={res.source} close={() => setRes(null)} />}
      </Modal>
    </>
  )
}

function ResultView({ r, source, close }: { r: ScanResult; source: ScanSource; close: () => void }) {
  const db = useDb()
  const src = <Badge tone={source === 'simulated' ? 'amber' : 'blue'}>{sourceLabel(source)}</Badge>
  if (r.kind === 'unknown')
    return (
      <div className="space-y-3">
        {src}
        <p>No product, bin or medication unit uses <code className="font-bold">{r.code}</code>.</p>
        {r.gs1 && <p className="text-sm text-slate-500">GS1 data found: GTIN {r.gs1.gtin ?? '—'}, lot {r.gs1.lot ?? '—'}, exp {r.gs1.expiration ? fmtDate(r.gs1.expiration) : '—'}, serial {r.gs1.serial ?? '—'}</p>}
        {r.fda && <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-950 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-100 dark:ring-sky-900"><b>FDA drug list:</b> {describeDrug(r.fda)}</p>}
        <p className="text-sm text-slate-500">To use it, scan it in Receiving and pick the matching product.</p>
      </div>
    )
  if (r.kind === 'item') {
    const loc = db.locations.find((l) => l.id === r.item.locationId)
    const d = daysUntil(r.item.expiration)
    return (
      <div className="space-y-3">
        {src}
        <div className="text-xl font-bold">{r.product.name}</div>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-slate-500">Unit ID</dt><dd className="font-mono font-bold">{r.item.uid}</dd>
          <dt className="text-slate-500">Lot</dt><dd className="font-semibold">{r.item.lot}</dd>
          <dt className="text-slate-500">Expiration</dt><dd className="font-semibold">{fmtDate(r.item.expiration)} {d < 0 ? <Badge tone="red">Expired</Badge> : d <= 30 ? <Badge tone="amber">{d} days</Badge> : null}</dd>
          <dt className="text-slate-500">Location</dt><dd className="font-semibold">{r.item.status === 'in_stock' ? loc?.name : `Not in stock (${r.item.status})`}</dd>
        </dl>
        {r.item.status === 'in_stock' && loc && <Button className="w-full" onClick={() => { close(); go(`loc-${loc.id}`) }}>Open {loc.name}</Button>}
      </div>
    )
  }
  const p = r.product
  return (
    <div className="space-y-3">
      {src}
      <div className="text-xl font-bold">{p.name}</div>
      {r.kind === 'individual-product' && r.fda && <p className="text-sm text-sky-800 dark:text-sky-300">Recognized from the FDA drug list: {describeDrug(r.fda)}</p>}
      {r.kind === 'individual-product' && <p className="text-sm text-amber-700 dark:text-amber-400">Manufacturer barcode for this medication. When you transfer or check it, you'll confirm the lot.</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {activeLocations(db).map((l) => (
          <li key={l.id} className="flex justify-between py-2"><span>{l.name}</span><span className="num font-bold">{isMicu(l) ? `par ${db.stock.find((x) => x.locationId === l.id && x.productId === p.id)?.max ?? 0}` : onHand(db, l.id, p.id)}</span></li>
        ))}
      </ul>
    </div>
  )
}
