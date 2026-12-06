import { useEffect, useRef, useState } from 'react'
import { useDb } from '../api/store'
import { needsReplacing } from '../domain/checkoff'
import { locationById, productById } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { ID } from '../domain/types'
import { fmtDate } from '../domain/util'
import { expTone } from '../ui/ExpiringSoon'
import { Badge, Button, Card, Field, inputCls, Modal, PageHeader, toast } from '../ui/kit'
import { Scanner, sourceLabel, type SimSample } from '../ui/Scanner'

export type VialCheck = { lot: string; expiration: string }

/**
 * Step 4 of a transfer (owner decision 2026-12-05): every drug vial on the transfer is scanned
 * before it leaves. The scan gives the vial's real expiration (and lot, from a 2D code); that is
 * what gets saved, so the expiration rules apply to what was actually sent.
 */
export function VerifyDrugs({ from, to, itemIds, checks, setChecks, onBack, onReview, autoFinish }: {
  from: ID; to: ID; itemIds: ID[]; checks: Record<ID, VialCheck>; setChecks: (f: (c: Record<ID, VialCheck>) => Record<ID, VialCheck>) => void; onBack: () => void; onReview: () => void
  autoFinish?: boolean // checkoff request: move everything as soon as the last vial is scanned
}) {
  const db = useDb()
  // The scanner opens by itself and stays open until every vial is scanned (owner request 2026-12-06).
  const [scanOpen, setScanOpen] = useState(true)
  const [manual, setManual] = useState<{ itemId: ID; lot: string; expiration: string; was: string } | null>(null)
  const items = itemIds.map((id) => db.items.find((x) => x.id === id)!).filter(Boolean)
  const products = [...new Set(items.map((i) => i.productId))]
  const left = items.filter((i) => !checks[i.id]).length
  // When the last vial is scanned (by code or by typing its date): close the scanner, and in the
  // checkoff flow move everything right away.
  const prevLeft = useRef(left)
  useEffect(() => {
    const was = prevLeft.current
    prevLeft.current = left
    if (left !== 0 || was === 0) return
    setScanOpen(false)
    if (autoFinish) onReview()
    else toast('All drug vials scanned — ready to review.')
  }, [left]) // eslint-disable-line react-hooks/exhaustive-deps

  const record = (itemId: ID, c: VialCheck, tag: string) => {
    setChecks((x) => ({ ...x, [itemId]: c }))
    const p = productById(db, items.find((i) => i.id === itemId)!.productId)
    const msg = `${p?.name}${tag} · Lot ${c.lot} · Exp ${fmtDate(c.expiration)}`
    const after = left - (checks[itemId] ? 0 : 1)
    const next = after > 0 ? ` — ${after} to go` : ''
    if (needsReplacing(c.expiration)) toast(`${msg} — EXPIRED / EXPIRING. Don't send it unless you mean to.${next}`, 'err')
    else if (expTone(c.expiration) !== 'plain') toast(`${msg} — expires soon${next}`, 'warn')
    else toast(`${msg}${next}`)
  }

  const onScan = (code: string, source: Parameters<typeof sourceLabel>[0]) => {
    const tag = source === 'simulated' ? ' (simulated)' : ''
    const r = resolveScan(db, code, from)
    if (r.kind === 'item') {
      if (!itemIds.includes(r.item.id)) return toast(`${r.product.name} ${r.item.uid} is not on this transfer.`, 'err')
      if (checks[r.item.id]) return toast(`${r.item.uid} was already scanned.`, 'warn')
      return record(r.item.id, { lot: r.item.lot, expiration: r.item.expiration }, tag)
    }
    if (r.kind !== 'individual-product') return toast(r.kind === 'unknown' ? `Barcode ${code} is not a drug on this transfer.` : `${r.product.name} is not a drug — only drug vials are scanned here.`, 'err')
    const open = items.filter((i) => i.productId === r.product.id && !checks[i.id])
    if (!items.some((i) => i.productId === r.product.id)) return toast(`${r.product.name} is not on this transfer.`, 'err')
    if (!open.length) return toast(`All ${r.product.name} vials are already scanned.`, 'warn')
    const pick = open.find((i) => r.gs1?.lot && i.lot === r.gs1.lot) ?? open[0]
    if (r.gs1?.expiration) return record(pick.id, { lot: r.gs1.lot || pick.lot, expiration: r.gs1.expiration }, tag)
    // Plain barcode: same on every vial and has no date — read it off the vial.
    setScanOpen(false)
    setManual({ itemId: pick.id, lot: r.gs1?.lot || pick.lot, expiration: '', was: pick.expiration }) // blank: they read it off the vial (a pre-filled record date got saved by mistake)
  }

  // Simulated scans (camera is blocked in the preview): only each drug's plain vial barcode
  // (owner request 2026-12-06). Real 2D codes with lot + date still work when scanned for real.
  const samples: SimSample[] = products.flatMap((pid) => {
    const p = productById(db, pid)!
    return p.barcode ? [{ label: `Vial barcode (no date): ${p.name}`, code: p.barcode, hint: 'You type the expiration' }] : []
  })

  const status = (
    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
      <div className="mb-1 font-bold">{left > 0 ? `${left} of ${items.length} vials left — scan the next one` : 'All vials scanned'}</div>
      <ul className="space-y-0.5 text-sm">
        {products.map((pid) => {
          const mine = items.filter((i) => i.productId === pid)
          const n = mine.filter((i) => checks[i.id]).length
          return <li key={pid} className="flex justify-between gap-2"><span className="truncate">{productById(db, pid)?.name}</span><Badge tone={n === mine.length ? 'green' : 'amber'}>{n} of {mine.length}</Badge></li>
        })}
      </ul>
    </div>
  )

  return (
    <div>
      <PageHeader back={onBack} title={<span>{locationById(db, from)?.name} → {locationById(db, to)?.name}</span>} subtitle="4. Scan every drug vial. The scan reads its expiration date; that is what gets saved." />
      <Button variant="primary" size="lg" icon="scan" className="mb-4 min-h-20 w-full text-xl" disabled={left === 0} onClick={() => setScanOpen(true)}>{left === 0 ? 'All vials scanned' : 'Scan vial'}</Button>
      <div className="space-y-3">
        {products.map((pid) => {
          const mine = items.filter((i) => i.productId === pid)
          const done = mine.filter((i) => checks[i.id])
          return (
            <Card key={pid} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <b>{productById(db, pid)?.name}</b>
                <Badge tone={done.length === mine.length ? 'green' : 'amber'}>{done.length} of {mine.length} scanned</Badge>
              </div>
              {done.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {done.map((i) => {
                    const c = checks[i.id]
                    const tone = expTone(c.expiration)
                    const changed = c.expiration !== i.expiration || c.lot !== i.lot
                    return (
                      <li key={i.id} className="flex items-center gap-2 rounded-lg bg-slate-50 py-1 pr-1 pl-3 dark:bg-slate-800/60">
                        <span className="flex-1">Lot <b>{c.lot}</b> · <span className={tone === 'red' ? 'font-bold text-red-700 dark:text-red-400' : tone === 'amber' ? 'font-bold text-amber-700 dark:text-amber-300' : ''}>Exp {fmtDate(c.expiration)}</span>{changed && <span className="text-xs text-slate-500"> (updated from scan)</span>}</span>
                        <button className="rounded p-1.5 text-xs font-semibold text-slate-500 hover:text-red-600" onClick={() => setChecks((x) => { const n = { ...x }; delete n[i.id]; return n })}>Undo</button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          )
        })}
      </div>
      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        <Button variant="success" size="lg" className="w-full shadow-lg" disabled={left > 0} onClick={onReview}>{left > 0 ? `Scan ${left} more vial${left > 1 ? 's' : ''}` : 'Review transfer'}</Button>
      </div>

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} keepOpen title="Scan each drug vial" status={status} samples={samples} onScan={onScan} />

      <Modal center open={!!manual} onClose={() => setManual(null)} title="Read the date on the vial" footer={<><Button onClick={() => setManual(null)}>Cancel</Button><Button variant="primary" disabled={!manual?.expiration} onClick={() => { record(manual!.itemId, { lot: manual!.lot.trim(), expiration: manual!.expiration }, ''); setManual(null); if (left > 1) setScanOpen(true) }}>Save vial</Button></>}>
        {manual && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500">This barcode is the same on every vial and has no date. Enter what's printed on this vial.</p>
            <p className="text-sm text-slate-500" data-was={manual.was}>The app's record says Exp {fmtDate(manual.was)} — type what the vial actually says.</p>
            <Field label="Expiration date"><input type="date" aria-label="Vial expiration date" className={inputCls} value={manual.expiration} onChange={(e) => setManual({ ...manual, expiration: e.target.value })} /></Field>
            <Field label="Lot"><input aria-label="Vial lot" className={inputCls} value={manual.lot} onChange={(e) => setManual({ ...manual, lot: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </div>
  )
}
