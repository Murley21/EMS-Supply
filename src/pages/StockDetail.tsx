import { go } from '../router'
import { useEffect, useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { isMicu, itemsAt, onHand, productById, locationById, toTransfer } from '../domain/queries'
import type { Item, Stock } from '../domain/types'
import { daysUntil, fmtDate, fmtDateTime, lotExp } from '../domain/util'
import { Badge, Button, done, Field, inputCls, Modal, toast } from '../ui/kit'
import { QrCode } from '../ui/QrCode'
import { isStationCloset } from '../domain/schedule'
import { Scanner, sourceLabel } from '../ui/Scanner'
import { useClosetMovesHidden, visibleTransactions } from '../ui/visibility'

export function StockDetail({ stock, onClose }: { stock: Stock | null; onClose: () => void }) {
  const db = useDb()
  const canCatalog = useCan('catalog.edit')
  const canAdjust = useCan('inventory.adjust')
  const canLayout = useCan('layout.edit')
  const st = stock ? db.stock.find((x) => x.id === stock.id) ?? null : null
  const [min, setMin] = useState('0')
  const [max, setMax] = useState('0')
  const [scan, setScan] = useState(false)
  const [adjust, setAdjust] = useState(false)
  const [unit, setUnit] = useState<Item | null>(null)

  useEffect(() => {
    if (st) {
      setMin(String(st.min))
      setMax(String(st.max))
    }
  }, [st?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const hide = useClosetMovesHidden()
  if (!st) return null
  const p = productById(db, st.productId)!
  const loc = locationById(db, st.locationId)!
  const qty = onHand(db, loc.id, p.id)
  const units = p.tracking === 'individual' ? itemsAt(db, loc.id, p.id) : []
  const history = visibleTransactions(db, hide)
    .filter((t) => (t.fromLocationId === loc.id || t.toLocationId === loc.id) && t.lines.some((l) => l.productId === p.id))
    .slice(-8)
    .reverse()
  const name = (id: string | null) => (id ? db.locations.find((l) => l.id === id)?.name : '—')
  const who = (id: string) => db.employees.find((e) => e.id === id)?.name ?? '?'

  return (
    <Modal open onClose={onClose} title={p.name} wide>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          {isMicu(loc) ? <>
            {/* MICU: no on-hand (owner 2026-12-12) — par and how many to transfer */}
            <div className="num text-4xl font-bold">{st.max}</div>
            <div className="text-sm text-slate-500">par on {loc.name}{toTransfer(db, loc.id, p.id) > 0 && <> · <b className="text-sky-700 dark:text-sky-300">Transfer {toTransfer(db, loc.id, p.id)}</b></>}<br />{p.tracking === 'individual' ? 'Tracked per unit (each unit scanned)' : 'Bulk quantity'}</div>
          </> : <>
          <div className="num text-4xl font-bold">{qty}</div>
          <div className="text-sm text-slate-500">on hand at {loc.name}<br />{p.tracking === 'individual' ? 'Tracked per unit (each unit scanned)' : 'Bulk quantity'}</div>
          </>}
        </div>

        {(st.spots?.length ?? 0) > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800">
            <span>Par {st.max} in all — kept in {st.spots!.length} compartments, each with its own par.</span>
            {canCatalog && <Button size="sm" icon="chart" onClick={() => { onClose(); go(`par-${loc.id}`) }}>Edit par quantities</Button>}
          </div>
        ) : <div className="grid gap-3 sm:grid-cols-3">
          {!isStationCloset(loc) && <Field label="Reorder at" hint="Shows Low below this"><input inputMode="numeric" className={inputCls} value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} disabled={!canCatalog} /></Field>}
          <Field label="Par" hint="Fill back up to this"><input inputMode="numeric" className={inputCls} value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} disabled={!canCatalog} /></Field>
          <div className="flex items-end">
            <Button className="w-full" disabled={!canCatalog || (String(st.min) === min && String(st.max) === max)} onClick={() => done(api.updateStock(st.id, { min: Number(min), max: Number(max) }), 'Saved')}>{isStationCloset(loc) ? 'Save par' : 'Save reorder / par'}</Button>
          </div>
        </div>}

        {p.tracking === 'bulk' && (
          <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold">Bin barcode</div>
                <div className="text-sm text-slate-500">{st.binBarcode ? <code className="font-bold text-slate-800 dark:text-slate-200">{st.binBarcode}</code> : 'None assigned. Scan the label on the bin so staff can scan it to transfer.'}</div>
              </div>
              <div className="flex gap-2">
                {st.binBarcode && canCatalog && <Button size="sm" variant="danger" onClick={() => done(api.updateStock(st.id, { binBarcode: '' }), 'Bin barcode removed')}>Remove</Button>}
                <Button variant="primary" icon="scan" disabled={!canCatalog} onClick={() => setScan(true)}>Assign Barcode</Button>
              </div>
            </div>
          </div>
        )}

        <Field label="Daily checkoff" hint="How this item is verified on the daily checklist for this location.">
          <select className={`${inputCls} sm:max-w-xs`} value={st.checkMode} disabled={!canLayout} onChange={(e) => done(api.setCheckMode(st.id, e.target.value as Stock['checkMode']), 'Checkoff setting saved')}>
            {p.tracking === 'bulk' && <option value="count">Count quantity</option>}
            {p.tracking === 'individual' && <option value="scan">Count</option>}
            <option value="confirm">Confirm present</option>
            <option value="skip">Not on checklist</option>
          </select>
        </Field>

        {p.tracking === 'bulk' && canAdjust && !isMicu(loc) && <Button icon="edit" onClick={() => setAdjust(true)}>Adjust quantity (count correction)</Button>}

        {p.tracking === 'individual' && (
          <div>
            <h3 className="mb-2 font-bold">Units here ({units.length}) — earliest expiration first</h3>
            <div className="max-h-72 overflow-y-auto rounded-xl ring-1 ring-slate-200 dark:ring-slate-800">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-100 text-left text-xs text-slate-500 uppercase dark:bg-slate-800"><tr><th className="px-3 py-2">Unit ID</th><th className="px-3 py-2">Lot</th><th className="px-3 py-2">Expires</th><th /></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {units.map((u) => {
                    const d = daysUntil(u.expiration)
                    return (
                      <tr key={u.id}>
                        <td className="px-3 py-2 font-mono font-semibold">{u.uid}</td>
                        <td className="px-3 py-2">{u.lot}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{fmtDate(u.expiration)} {d < 0 ? <Badge tone="red">Expired</Badge> : d <= 30 ? <Badge tone="amber">{d}d</Badge> : null}</td>
                        <td className="px-2 py-1 text-right"><Button size="sm" variant="ghost" icon="qr" onClick={() => setUnit(u)}>Label</Button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {units.length === 0 && <p className="p-3 text-sm text-slate-500">No units at this location.</p>}
            </div>
          </div>
        )}

        <div>
          <h3 className="mb-2 font-bold">Recent activity here</h3>
          {history.length === 0 ? <p className="text-sm text-slate-500">No transactions yet.</p> : (
            <ul className="space-y-1 text-sm">
              {history.map((t) => {
                const line = t.lines.find((l) => l.productId === p.id)!
                return (
                  <li key={t.id} className="flex justify-between gap-2">
                    <span>{t.type === 'transfer' ? `Transfer ${name(t.fromLocationId)} → ${name(t.toLocationId)}` : `Adjustment: ${t.reason}`}</span>
                    <span className="shrink-0 text-slate-500"><b className="num text-slate-800 dark:text-slate-200">{t.toLocationId === loc.id ? '+' : '−'}{line.qty}</b> · {who(t.employeeId)} · {fmtDateTime(t.at)}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <Scanner
        open={scan}
        onClose={() => setScan(false)}
        title={`Assign bin barcode: ${p.name}`}
        allowGenerate
        onScan={(code, src) => done(api.updateStock(st.id, { binBarcode: code }), `Bin barcode ${code} assigned (${sourceLabel(src)})`)}
      />
      <AdjustModal open={adjust} onClose={() => setAdjust(false)} current={qty} onSave={(n, reason) => {
        const err = api.adjustQuantity({ requestId: api.newRequestId(), locationId: loc.id, productId: p.id, newQty: n, reason })
        if (done(err, 'Adjustment recorded')) setAdjust(false)
      }} />
      <Modal open={!!unit} onClose={() => setUnit(null)} title="Unit label">
        {unit && (
          <div className="print-area flex flex-col items-center gap-2 text-center">
            <QrCode value={unit.uid} size={180} />
            <div className="font-mono text-xl font-bold">{unit.uid}</div>
            <div className="font-semibold">{p.name}</div>
            <div className="text-sm">{lotExp(unit.lot, unit.expiration)}</div>
            <Button className="mt-2" icon="copy" onClick={() => { try { window.print() } catch { toast('Printing is not available in this preview.', 'warn') } }}>Print label</Button>
            <p className="text-xs text-slate-500">Label printing works when the app runs in a normal browser tab. It may be blocked inside the private preview.</p>
          </div>
        )}
      </Modal>
    </Modal>
  )
}

function AdjustModal({ open, onClose, current, onSave }: { open: boolean; onClose: () => void; current: number; onSave: (n: number, reason: string) => void }) {
  const [n, setN] = useState(String(current))
  const [reason, setReason] = useState('')
  useEffect(() => {
    if (open) {
      setN(String(current))
      setReason('')
    }
  }, [open, current])
  return (
    <Modal open={open} onClose={onClose} title="Adjust quantity" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!reason.trim() || n === '' || Number(n) === current} onClick={() => onSave(Number(n), reason)}>Record adjustment</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Currently {current}. Adjustments are permanently recorded with your name and reason.</p>
        <Field label="Counted quantity"><input inputMode="numeric" className={inputCls} value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Reason (required)">
          <select className={inputCls} value={['Physical count correction', 'Damaged / unusable', 'Used without documentation', 'Found stock'].includes(reason) ? reason : reason ? 'other' : ''} onChange={(e) => setReason(e.target.value === 'other' ? ' ' : e.target.value)}>
            <option value="">Choose a reason…</option>
            <option>Physical count correction</option>
            <option>Damaged / unusable</option>
            <option>Used without documentation</option>
            <option>Found stock</option>
            <option value="other">Other (type below)</option>
          </select>
        </Field>
        {!['', 'Physical count correction', 'Damaged / unusable', 'Used without documentation', 'Found stock'].includes(reason) && (
          <input className={inputCls} value={reason.trimStart()} onChange={(e) => setReason(e.target.value || ' ')} placeholder="Describe the reason" autoFocus />
        )}
      </div>
    </Modal>
  )
}
