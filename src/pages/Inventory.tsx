import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { activeLocations, isMicu, onHand } from '../domain/queries'
import type { Product } from '../domain/types'
import { parseGs1 } from '../domain/gs1'
import { money, newId } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, done, Field, Icon, inputCls, Modal, PageHeader } from '../ui/kit'
import { Scanner, sourceLabel } from '../ui/Scanner'

export default function InventoryPage() {
  const db = useDb()
  const canEdit = useCan('catalog.edit')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Product | null>(null)
  const locs = activeLocations(db)
  const products = db.products.filter((p) => !p.archived && `${p.name} ${p.category} ${p.barcode} ${p.vendorItem}`.toLowerCase().includes(q.toLowerCase()))

  const blank = (): Product => ({
    id: newId(), departmentId: db.department.id, name: '', category: '', manufacturer: '', manufacturerPart: '', vendor: 'Bound Tree Medical', vendorItem: '',
    barcode: '', barcodeAliases: [], photo: null, unitCost: 0, packageQty: 1, caseQty: 1, tracking: 'bulk', trackExpiration: false, trackLot: false, controlled: false, archived: false,
  })

  return (
    <div>
      <PageHeader back={() => goBack('admin')} title="Supply list" subtitle="Every supply the department uses (name, barcode, medication or not). Add a new supply here once, then stock it anywhere." actions={canEdit && <Button variant="primary" icon="plus" onClick={() => setEdit(blank())}>New product</Button>} />
      <input className={`${inputCls} mb-4`} placeholder="Search products, categories, barcodes…" value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="space-y-3">
        {products.map((p) => {
          const total = locs.filter((l) => !isMicu(l)).reduce((a, l) => a + onHand(db, l.id, p.id), 0) // supply rooms only: MICUs show par (owner 2026-12-12)
          return (
            <Card key={p.id} className="p-4">
              <div className="flex items-start gap-3">
                {p.photo ? <img src={p.photo} alt="" className="size-14 rounded-xl object-cover" /> : <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800"><Icon name="box" className="size-7" /></div>}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-lg font-bold">{p.name} {p.tracking === 'individual' ? <Badge tone="violet">Per unit</Badge> : <Badge>Bulk</Badge>}</div>
                  <div className="text-sm text-slate-500">{p.category || 'Uncategorized'} · {p.vendor || 'No vendor'} {p.vendorItem && `#${p.vendorItem}`} · {money(p.unitCost)}/unit</div>
                  <div className="mt-1 text-sm">{p.barcode ? <span className="font-mono">{p.barcode}</span> : <span className="text-amber-700 dark:text-amber-400">No barcode assigned</span>}{p.barcodeAliases.length > 0 && <span className="text-slate-500"> +{p.barcodeAliases.length} alias</span>}</div>
                </div>
                <div className="text-right"><div className="num text-3xl font-bold">{total}</div><div className="text-xs text-slate-500">in supply rooms</div></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {locs.map((l) => {
                  const st = db.stock.find((x) => x.locationId === l.id && x.productId === p.id)
                  if (!st) return null
                  const n = onHand(db, l.id, p.id)
                  return (
                    <button key={l.id} onClick={() => go(`manage-${l.id}`)} className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 ${!isMicu(l) && st.min && n < st.min ? 'bg-amber-50 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800' : 'ring-slate-200 dark:ring-slate-700'}`}>
                      {l.name}: {isMicu(l) ? <>par <span className="num">{st.max}</span></> : <span className="num">{n}</span>}
                    </button>
                  )
                })}
              </div>
              {canEdit && <Button size="sm" className="mt-3" icon="edit" onClick={() => setEdit(structuredClone(p))}>Edit product</Button>}
            </Card>
          )
        })}
      </div>
      {edit && <ProductEditor product={edit} isNew={!db.products.some((p) => p.id === edit.id)} onClose={() => setEdit(null)} />}
    </div>
  )
}

function resizeImage(file: File, max = 480): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      res(c.toDataURL('image/jpeg', 0.8))
    }
    img.onerror = rej
    img.src = url
  })
}

function ProductEditor({ product, isNew, onClose }: { product: Product; isNew: boolean; onClose: () => void }) {
  const [p, setP] = useState<Product>(product)
  const [scanFor, setScanFor] = useState<'primary' | 'alias' | null>(null)
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }))
  const num = (k: 'unitCost' | 'packageQty' | 'caseQty') => (
    <input inputMode="decimal" className={inputCls} value={String(p[k])} onChange={(e) => set(k, Number(e.target.value.replace(/[^\d.]/g, '')) || 0)} />
  )
  const text = (k: 'name' | 'category' | 'manufacturer' | 'manufacturerPart' | 'vendor' | 'vendorItem', ph = '') => (
    <input className={inputCls} value={p[k]} placeholder={ph} onChange={(e) => set(k, e.target.value)} />
  )

  return (
    <Modal open onClose={onClose} wide title={isNew ? 'New product' : `Edit ${product.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => done(api.saveProduct(p), 'Product saved') && onClose()}>Save product</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product name">{text('name', 'e.g. 20g IV catheter')}</Field>
          <Field label="Category">{text('category', 'e.g. IV supplies')}</Field>
          <Field label="Manufacturer">{text('manufacturer')}</Field>
          <Field label="Manufacturer part #">{text('manufacturerPart')}</Field>
          <Field label="Vendor">{text('vendor')}</Field>
          <Field label="Vendor item #">{text('vendorItem')}</Field>
          <Field label="Unit cost ($)">{num('unitCost')}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Package qty">{num('packageQty')}</Field>
            <Field label="Case qty">{num('caseQty')}</Field>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
          <div className="mb-2 font-semibold">Barcodes</div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-white px-3 py-2.5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">{p.barcode || <span className="text-slate-400">No primary barcode</span>}</code>
            {p.barcode && <Button size="sm" variant="ghost" onClick={() => set('barcode', '')}>Clear</Button>}
            <Button variant="primary" icon="scan" onClick={() => setScanFor('primary')}>Assign Barcode</Button>
          </div>
          <div className="mt-3 text-sm font-semibold text-slate-600 dark:text-slate-300">Additional barcode aliases (other packaging, other manufacturers)</div>
          <div className="mt-1 space-y-1">
            {p.barcodeAliases.map((a, i) => (
              <div key={a + i} className="flex items-center gap-2"><code className="flex-1 text-sm">{a}</code><Button size="sm" variant="ghost" icon="x" onClick={() => set('barcodeAliases', p.barcodeAliases.filter((_, j) => j !== i))}>Remove</Button></div>
            ))}
          </div>
          <Button size="sm" className="mt-2" icon="plus" onClick={() => setScanFor('alias')}>Add alias barcode</Button>
          <p className="mt-2 text-xs text-slate-500">Bin barcodes (the label on a supply bin) are assigned per location: open the location and tap the product.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tracking method" hint={p.tracking === 'individual' ? 'Every vial/syringe gets its own record and must be scanned individually.' : 'Counted by quantity; scan the bin and enter a number.'}>
            <select className={inputCls} value={p.tracking} onChange={(e) => {
              const t = e.target.value as Product['tracking']
              setP((x) => ({ ...x, tracking: t, trackExpiration: t === 'individual' ? true : x.trackExpiration, trackLot: t === 'individual' ? true : x.trackLot }))
            }}>
              <option value="bulk">Bulk quantity</option>
              <option value="individual">Individual unit (medications)</option>
            </select>
          </Field>
          <div className="space-y-2 pt-6">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={p.trackExpiration} disabled={p.tracking === 'individual'} onChange={(e) => set('trackExpiration', e.target.checked)} /> Track expiration dates</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={p.trackLot} disabled={p.tracking === 'individual'} onChange={(e) => set('trackLot', e.target.checked)} /> Track lot numbers</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={p.controlled} onChange={(e) => set('controlled', e.target.checked)} /> Controlled substance</label>
          </div>
        </div>
        {p.tracking === 'bulk' && (p.trackExpiration || p.trackLot) && <p className="text-sm text-amber-700 dark:text-amber-400">Note: lot/expiration tracking for bulk supplies is planned for Phase 2 (receiving). The setting is saved now.</p>}

        <Field label="Product photo">
          <div className="flex items-center gap-3">
            {p.photo ? <img src={p.photo} alt="" className="size-20 rounded-xl object-cover" /> : <div className="grid size-20 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800"><Icon name="image" className="size-8" /></div>}
            <span className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 font-semibold ring-1 ring-slate-300 dark:ring-slate-600">
              <Icon name="camera" /> {p.photo ? 'Replace photo' : 'Add photo'}
              <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) set('photo', await resizeImage(f)) }} />
            </span>
            {p.photo && <Button size="sm" variant="ghost" onClick={() => set('photo', null)}>Remove</Button>}
          </div>
        </Field>
      </div>

      <Scanner
        open={!!scanFor}
        onClose={() => setScanFor(null)}
        allowGenerate
        title={scanFor === 'alias' ? 'Scan alias barcode' : 'Assign product barcode'}
        onScan={(raw, src) => {
          // A medication's GS1 DataMatrix also holds lot/expiration/serial: keep only the product id (GTIN)
          const gtin = parseGs1(raw)?.gtin
          const code = gtin ?? raw
          if (scanFor === 'alias') { if (code !== p.barcode && !p.barcodeAliases.includes(code)) set('barcodeAliases', [...p.barcodeAliases, code]) }
          else set('barcode', code)
          done(null, `Barcode ${code} captured (${sourceLabel(src)}). Press Save product to keep it.`)
        }}
      />
    </Modal>
  )
}
