import { useState } from 'react'
import { ExpiryInput } from '../ui/VialDate'
import { api, useCan, useDb } from '../api/store'
import type { Gs1Data } from '../domain/gs1'
import { activeLocations, locationById, productById } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import { describeDrug, drugKey, type FdaDrug } from '../domain/ndc'
import type { ID, Item, Product } from '../domain/types'
import { daysUntil, fmtDate } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Card, done, Empty, Field, Icon, inputCls, Modal, PageHeader, QtyStepper, toast } from '../ui/kit'
import { QrCode } from '../ui/QrCode'
import { Scanner, type ScanSource } from '../ui/Scanner'
import { simSamples } from '../ui/samples'

interface Batch {
  key: string
  productId: ID
  count: number
  lot: string
  expiration: string
  serial: string
  manufacturerBarcode: string
}

type Sheet =
  | { kind: 'bulk'; productId: ID; qty: number }
  | { kind: 'units'; productId: ID; count: number; lot: string; expiration: string; serial: string; mfr: string; fromBarcode: boolean }
  | { kind: 'unknown'; code: string; gs1: Gs1Data | null; fda: FdaDrug | null }

let keyN = 0

export default function ReceivingPage() {
  const db = useDb()
  const allowed = useCan('inventory.receive')
  const canCatalog = useCan('catalog.edit')
  const locs = activeLocations(db)
  const [locationId, setLocationId] = useState(() => locs.find((l) => l.id === 'loc-main')?.id ?? locs[0]?.id)
  const [reference, setReference] = useState('')
  const [bulk, setBulk] = useState<Record<ID, number>>({})
  const [batches, setBatches] = useState<Batch[]>([])
  const [placements, setPlacements] = useState<Record<ID, ID>>({})
  const [last, setLast] = useState<Record<ID, { lot: string; expiration: string }>>({}) // reuse lot/exp per product
  const [scanOpen, setScanOpen] = useState(false)
  const [pickOpen, setPickOpen] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [showLabels, setShowLabels] = useState(false)
  const [requestId, setRequestId] = useState(() => api.newRequestId())
  const [receivedTx, setReceivedTx] = useState<string | null>(null)

  const loc = locationById(db, locationId)
  const unitCount = batches.reduce((a, b) => a + b.count, 0)
  const total = Object.values(bulk).reduce((a, b) => a + b, 0) + unitCount
  const cartProducts = [...new Set([...Object.keys(bulk), ...batches.map((b) => b.productId)])]
  const sections = db.sections.filter((c) => c.locationId === locationId).sort((a, b) => a.sort - b.sort)

  const openFor = (p: Product, gs1: Gs1Data | null, raw = '') => {
    if (p.tracking === 'bulk') return setSheet({ kind: 'bulk', productId: p.id, qty: bulk[p.id] ? 1 : Math.max(1, p.packageQty) })
    const prev = last[p.id]
    const lot = gs1?.lot ?? prev?.lot ?? ''
    const expiration = gs1?.expiration ?? prev?.expiration ?? ''
    const serial = gs1?.serial ?? ''
    // A GS1 code with lot, expiration and serial fully identifies one unit: add it straight away.
    if (gs1?.serial && gs1.lot && gs1.expiration) {
      if (batches.some((b) => b.productId === p.id && b.serial === serial)) return toast(`Serial ${serial} is already on this shipment.`, 'warn')
      addBatch({ productId: p.id, count: 1, lot, expiration, serial, manufacturerBarcode: raw })
      return toast(`Added 1 × ${p.name} · Lot ${lot} · Exp ${fmtDate(expiration)} · SN ${serial}`)
    }
    setSheet({ kind: 'units', productId: p.id, count: serial ? 1 : 1, lot, expiration, serial, mfr: serial ? raw : '', fromBarcode: !!(gs1?.lot || gs1?.expiration) })
  }

  const addBatch = (b: Omit<Batch, 'key'>) => {
    setBatches((x) => [...x, { ...b, key: String(++keyN) }])
    setLast((x) => ({ ...x, [b.productId]: { lot: b.lot, expiration: b.expiration } }))
  }

  const onScan = (code: string, _src: ScanSource) => {
    const r = resolveScan(db, code, locationId)
    setScanOpen(false)
    if (r.kind === 'item') return toast(`${r.item.uid} is already registered (${r.product.name}).`, 'err')
    if (r.kind === 'bulk') return openFor(r.product, null, code)
    if (r.kind === 'individual-product') {
      if (r.fda) toast(`Recognized from the FDA drug list: ${describeDrug(r.fda)}`)
      return openFor(r.product, r.gs1, code)
    }
    setSheet({ kind: 'unknown', code: r.gs1?.gtin ?? code, gs1: r.gs1, fda: r.fda ?? null })
  }

  const assignUnknown = (p: Product, code: string, gs1: Gs1Data | null, fda: FdaDrug | null) => {
    const linked = p.barcode ? { ...p, barcodeAliases: [...p.barcodeAliases, code] } : { ...p, barcode: code }
    // First real drug linked to this product: remember its FDA identity, so other makers' identical vials are recognized too.
    const next = fda && !p.fdaKey ? { ...linked, fdaKey: drugKey(fda) } : linked
    if (!done(api.saveProduct(next), `Barcode ${code} saved to ${p.name}`)) return
    setSheet(null)
    openFor({ ...p, ...next }, gs1, gs1?.raw ?? code)
  }

  const complete = () => {
    const err = api.receive({
      requestId, locationId: locationId!, reference,
      bulk: Object.entries(bulk).map(([productId, qty]) => ({ productId, qty })),
      units: batches.map(({ key: _k, ...b }) => b),
      placements,
    })
    if (!done(err, `Received ${total} units into ${loc?.name}`)) return
    setBulk({}); setBatches([]); setPlacements({}); setReference('')
    setReceivedTx(requestId); setShowLabels(false)
    setRequestId(api.newRequestId())
  }

  if (!allowed) return (
    <div><PageHeader title="Receiving" /><Card><Empty icon="lock" title="Receiving is done by supply managers and administrators">Switch demo user in the menu to try it.</Empty></Card></div>
  )

  // ------------------------------------------------ done: labels
  const tx = receivedTx ? db.transactions.find((t) => t.requestId === receivedTx) : undefined
  if (tx) {
    const units = tx.lines.flatMap((l) => l.itemIds).map((id) => db.items.find((i) => i.id === id)!).filter(Boolean)
    return (
      <div>
        <PageHeader title="Shipment received" subtitle={`${locationById(db, tx.toLocationId!)?.name}${tx.reason ? ` · ${tx.reason}` : ''}`} />
        <Card className="mb-4 p-4">
          <ul className="space-y-1">{tx.lines.map((l) => <li key={l.productId} className="flex justify-between"><span>{productById(db, l.productId)?.name}</span><b className="num">+{l.qty}</b></li>)}</ul>
        </Card>
        {units.length > 0 && !showLabels && (
          <Card className="p-4">
            <p className="text-sm text-slate-500">{units.length} medication units recorded with their lot and expiration. Scan the manufacturer barcode on the vial when you transfer or check them — no extra labels needed.</p>
            <Button size="sm" className="mt-2" icon="qr" onClick={() => setShowLabels(true)}>Optional: our own QR labels (for vials with no readable barcode)</Button>
          </Card>
        )}
        {units.length > 0 && showLabels && (
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="text-lg font-bold">Optional QR labels for {units.length} units</h2><p className="text-sm text-slate-500">Only needed if a vial's own barcode can't be read. Scanning one brings up its lot and expiration.</p></div>
              <Button icon="qr" onClick={() => { try { window.print() } catch { toast('Printing is blocked in this preview — it works in a normal browser tab.', 'warn') } }}>Print labels</Button>
            </div>
            <Labels units={units} />
          </Card>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" size="lg" onClick={() => setReceivedTx(null)}>Receive another shipment</Button>
          <Button size="lg" onClick={() => go(`loc-${tx.toLocationId}`)}>View {locationById(db, tx.toLocationId!)?.name}</Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHeader title="Receiving" subtitle="Scan the manufacturer barcode on incoming products and enter a quantity. Medications also need their lot and expiration (2D barcodes fill these in automatically)." />

      <Card className="mb-4 p-4">
        <div className="mb-2 font-bold">Receiving into</div>
        <div className="flex flex-wrap gap-2">
          {locs.map((l) => (
            <button key={l.id} disabled={total > 0 && l.id !== locationId} onClick={() => { setLocationId(l.id); setPlacements({}) }} className={`min-h-11 rounded-xl px-4 font-semibold ring-1 disabled:opacity-30 ${l.id === locationId ? 'bg-red-700 text-white ring-red-700' : 'ring-slate-300 dark:ring-slate-600'}`}>{l.name}</button>
          ))}
        </div>
        <div className="mt-3 max-w-sm"><Field label="Packing slip / invoice # (optional)"><input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. BT-448812" /></Field></div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Button variant="primary" size="lg" icon="scan" className="min-h-20 text-xl" onClick={() => setScanOpen(true)}>Scan incoming item</Button>
        <Button size="lg" icon="box" onClick={() => setPickOpen(true)}>Add without scanning</Button>
      </div>

      <Card className="mt-4">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="font-bold">This shipment</h2><span className="text-sm text-slate-500">{total} units</span>
        </div>
        {total === 0 ? <Empty icon="truck" title="Nothing added yet">Scan a product barcode — or a medication's GS1 DataMatrix to fill in lot, expiration and serial automatically.</Empty> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {cartProducts.map((pid) => {
              const p = productById(db, pid)!
              const st = db.stock.find((x) => x.locationId === locationId && x.productId === pid)
              const placedIn = st?.sectionId ? db.sections.find((c) => c.id === st.sectionId)?.name : null
              return (
                <li key={pid} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-semibold">{p.name} {p.tracking === 'individual' && <Badge tone="violet">Per unit</Badge>}</div>
                    {bulk[pid] !== undefined && (
                      <div className="flex items-center gap-1">
                        <button className="num min-w-16 rounded-xl bg-slate-100 px-3 py-2 text-xl font-bold dark:bg-slate-800" onClick={() => setSheet({ kind: 'bulk', productId: pid, qty: bulk[pid] })}>{bulk[pid]}</button>
                        <button className="rounded-lg p-2 text-slate-400 hover:text-red-600" aria-label="Remove" onClick={() => setBulk((b) => { const n = { ...b }; delete n[pid]; return n })}><Icon name="x" /></button>
                      </div>
                    )}
                  </div>
                  {batches.filter((b) => b.productId === pid).map((b) => (
                    <div key={b.key} className="mt-1.5 flex items-center gap-2 rounded-lg bg-slate-50 py-1 pr-1 pl-3 text-sm dark:bg-slate-800/60">
                      <b className="num">{b.count} ×</b>
                      <span className="flex-1">Lot {b.lot || '—'} · Exp {b.expiration ? fmtDate(b.expiration) : '—'}{b.serial && ` · SN ${b.serial}`}</span>
                      {b.expiration && daysUntil(b.expiration) < 0 && <Badge tone="red">Expired</Badge>}
                      <button className="rounded p-1.5 text-slate-400 hover:text-red-600" aria-label="Remove" onClick={() => setBatches((x) => x.filter((y) => y.key !== b.key))}><Icon name="x" className="size-4" /></button>
                    </div>
                  ))}
                  {p.tracking === 'individual' && <Button size="sm" variant="ghost" icon="plus" className="mt-1" onClick={() => openFor(p, null)}>More units of {p.name}</Button>}
                  <div className="mt-2 text-sm">
                    {placedIn ? <span className="text-slate-500">Goes to section: <b>{placedIn}</b></span> : sections.length ? (
                      <label className="flex items-center gap-2"><span className="text-slate-500">Put in section:</span>
                        <select className="rounded-lg bg-transparent px-2 py-1 ring-1 ring-slate-300 dark:ring-slate-600" value={placements[pid] ?? ''} onChange={(e) => setPlacements((x) => ({ ...x, [pid]: e.target.value }))}>
                          <option value="">Not assigned</option>
                          {sections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </label>
                    ) : <span className="text-slate-400">No sections at {loc?.name} yet</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        <Button variant="success" size="lg" className="w-full shadow-lg" disabled={!total} onClick={complete}>Complete receiving ({total})</Button>
      </div>
      <p className="mt-3 text-sm text-slate-500">Receiving against purchase orders and partial shipments arrive with Purchasing (Phase 3).</p>

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} title={`Receive into ${loc?.name}`} samples={[...simSamples(db).filter((x) => !x.code.startsWith('MED-')), ...gs1Samples(db.products)]} onScan={onScan} />

      <Modal open={pickOpen} onClose={() => setPickOpen(false)} title="Choose product">
        <div className="space-y-2">
          {db.products.filter((p) => !p.archived).map((p) => (
            <Button key={p.id} className="w-full justify-between" onClick={() => { setPickOpen(false); openFor(p, null) }}>{p.name} {p.tracking === 'individual' && <Badge tone="violet">Per unit</Badge>}</Button>
          ))}
        </div>
      </Modal>

      {sheet && <SheetView sheet={sheet} setSheet={setSheet} canCatalog={canCatalog} assignUnknown={assignUnknown} onAddBulk={(pid, q, replace) => { setBulk((b) => ({ ...b, [pid]: replace ? q : (b[pid] ?? 0) + q })); setSheet(null) }} onAddUnits={(b) => { addBatch(b); setSheet(null); toast(`Added ${b.count} × ${productById(db, b.productId)?.name}`) }} existingBulk={bulk} />}
    </div>
  )
}

/** Simulated GS1 DataMatrix codes for testing: only for products that have a GTIN barcode. */
function gs1Samples(products: Product[]) {
  const out: { label: string; code: string; hint?: string }[] = []
  for (const p of products) {
    if (p.tracking !== 'individual' || !/^\d{12,14}$/.test(p.barcode)) continue
    const gtin = p.barcode.padStart(14, '0')
    const sn = Math.random().toString(36).slice(2, 8).toUpperCase()
    out.push({ label: `Vial 2D code: ${p.name} (new lot)`, code: `01${gtin}17281231` + `10LOTSIM1`, hint: 'Lot LOTSIM1 · Exp 2028-12-31' })
    out.push({ label: `Vial 2D code with serial: ${p.name}`, code: `01${gtin}17281231` + `10LOTSIM1\u001d21${sn}`, hint: `Lot LOTSIM1 · Exp 2028-12-31 · SN ${sn} (rare on vials)` })
  }
  return out
}

function SheetView({ sheet, setSheet, canCatalog, assignUnknown, onAddBulk, onAddUnits, existingBulk }: {
  sheet: Sheet; setSheet: (s: Sheet | null) => void; canCatalog: boolean; existingBulk: Record<ID, number>
  assignUnknown: (p: Product, code: string, gs1: Gs1Data | null, fda: FdaDrug | null) => void
  onAddBulk: (pid: ID, qty: number, replace: boolean) => void
  onAddUnits: (b: Omit<Batch, 'key'>) => void
}) {
  const db = useDb()
  const close = () => setSheet(null)
  if (sheet.kind === 'unknown') return (
    <Modal open onClose={close} title="Unknown barcode">
      <p className="mb-1">No product uses <code className="font-bold">{sheet.code}</code> yet.</p>
      {sheet.gs1 && <p className="mb-3 text-sm text-slate-500">Read from barcode: lot {sheet.gs1.lot ?? '—'}, exp {sheet.gs1.expiration ? fmtDate(sheet.gs1.expiration) : '—'}, serial {sheet.gs1.serial ?? '—'}</p>}
      {sheet.fda && (
        <div className="mb-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-950 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-100 dark:ring-sky-900">
          <b>FDA drug list:</b> {describeDrug(sheet.fda)}
          <span className="mt-1 block text-xs opacity-80">From the FDA's public drug list. Check it against the label.</span>
        </div>
      )}
      {canCatalog ? <>
        <p className="mb-2 font-semibold">Which product is it? The barcode will be saved to that product.</p>
        <div className="space-y-2">{suggestFor(db.products.filter((p) => !p.archived), sheet.fda).map(({ p, suggested, other }) => (
          <Button key={p.id} className="w-full justify-start text-left" onClick={() => assignUnknown(p, sheet.code, sheet.gs1, sheet.fda)}>
            <span>{p.name}{suggested && <Badge tone="green" className="ml-2">Suggested</Badge>}{other && <span className="block text-xs font-normal text-amber-700 dark:text-amber-300">Different strength or vial size than this product</span>}</span>
          </Button>
        ))}</div>
        <p className="mt-3 text-sm text-slate-500">Brand-new product? Create it first in Inventory → New product.</p>
      </> : <p className="text-slate-500">Ask a supply manager to add this barcode to a product.</p>}
    </Modal>
  )
  const p = productById(db, sheet.productId)!
  if (sheet.kind === 'bulk') {
    const editing = existingBulk[p.id] !== undefined && existingBulk[p.id] === sheet.qty
    const quick = [1, 10, ...(p.packageQty > 1 ? [p.packageQty] : []), ...(p.caseQty > 1 && p.caseQty !== p.packageQty ? [p.caseQty] : [])].slice(0, 4)
    return (
      <Modal open onClose={close} title={p.name} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" size="lg" disabled={sheet.qty < 1} onClick={() => onAddBulk(p.id, sheet.qty, editing)}>{existingBulk[p.id] !== undefined ? 'Update' : 'Add to shipment'}</Button></>}>
        <div className="mb-1 text-sm font-semibold">Quantity received (individual units)</div>
        <QtyStepper value={sheet.qty} onChange={(n) => setSheet({ ...sheet, qty: n })} quick={quick.length < 4 ? [...quick, 25, 50].slice(0, 4) : quick} />
        <p className="mt-2 text-sm text-slate-500">Package = {p.packageQty} · Case = {p.caseQty}</p>
      </Modal>
    )
  }
  const s = sheet
  const valid = s.count > 0 && (!p.trackLot || s.lot.trim()) && (!p.trackExpiration || s.expiration)
  return (
    <Modal open onClose={close} title={`Register units: ${p.name}`} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" size="lg" disabled={!valid} onClick={() => onAddUnits({ productId: p.id, count: s.count, lot: s.lot.trim(), expiration: s.expiration, serial: s.serial.trim(), manufacturerBarcode: s.mfr })}>Add {s.count} unit{s.count === 1 ? '' : 's'}</Button></>}>
      <div className="space-y-4">
        {s.fromBarcode && <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">Filled in from the barcode. Check against the package.</div>}
        {!s.fromBarcode && <div className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">This barcode has no lot or expiration in it. Type them from the label.</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Lot number${p.trackLot ? '' : ' (optional)'}`}><input className={inputCls} value={s.lot} onChange={(e) => setSheet({ ...s, lot: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>
          <Field label={`Expiration${p.trackExpiration ? '' : ' (optional)'}`}><ExpiryInput value={s.expiration} onChange={(expiration) => setSheet({ ...s, expiration })} /></Field>
        </div>
        {!s.fromBarcode && (s.lot || s.expiration) && <p className="-mt-2 text-xs text-slate-500">Lot and expiration are remembered from the last batch of this product — change them if this batch is different.</p>}
        {s.serial ? <Field label="Serial number"><input className={inputCls} value={s.serial} onChange={(e) => setSheet({ ...s, serial: e.target.value })} /></Field> : (
          <div>
            <div className="mb-1 text-sm font-semibold">How many units with this lot and expiration?</div>
            <QtyStepper value={s.count} onChange={(n) => setSheet({ ...s, count: Math.min(500, n) })} quick={[1, 5, 10, 25]} />
            <p className="mt-2 text-sm text-slate-500">Each vial is recorded with this lot and expiration — no extra labels needed.</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

function Labels({ units }: { units: Item[] }) {
  const db = useDb()
  return (
    <div className="print-area grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {units.map((u) => (
        <div key={u.id} className="flex flex-col items-center gap-1 rounded-xl p-3 text-center ring-1 ring-slate-200 dark:ring-slate-700" style={{ breakInside: 'avoid' }}>
          <QrCode value={u.uid} size={96} />
          <div className="font-mono text-sm font-bold">{u.uid}</div>
          <div className="text-xs leading-tight">{productById(db, u.productId)?.name}</div>
          <div className="text-xs text-slate-500">Lot {u.lot || '—'} · Exp {u.expiration ? fmtDate(u.expiration) : '—'}</div>
        </div>
      ))}
    </div>
  )
}

/** Products ordered for linking a scanned drug: same ingredient first ("Suggested"); flags a strength / size mismatch. */
function suggestFor(products: Product[], fda: FdaDrug | null) {
  if (!fda) return products.map((p) => ({ p, suggested: false, other: false }))
  const word = fda.generic.trim().split(/\s+/)[0].toLowerCase()
  const key = drugKey(fda)
  const rows = products.map((p) => {
    const same = p.name.toLowerCase().includes(word)
    return { p, suggested: same && (!p.fdaKey || p.fdaKey === key), other: same && !!p.fdaKey && p.fdaKey !== key }
  })
  return [...rows.filter((r) => r.suggested), ...rows.filter((r) => !r.suggested)]
}
