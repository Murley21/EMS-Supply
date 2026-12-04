import { itemsAt } from '../domain/queries'
import type { DbState, ID } from '../domain/types'
import { fmtDate } from '../domain/util'
import type { SimSample } from './Scanner'

/** Codes offered in SIMULATED scan mode: bins, product barcodes and medication unit labels. */
export function simSamples(db: DbState, locationId?: ID): SimSample[] {
  const out: SimSample[] = []
  const name = (pid: ID) => db.products.find((p) => p.id === pid)?.name ?? '?'
  const loc = (lid: ID) => db.locations.find((l) => l.id === lid)?.name ?? '?'
  for (const st of db.stock) {
    if (!st.binBarcode || (locationId && st.locationId !== locationId)) continue
    out.push({ label: `Bin: ${name(st.productId)}`, code: st.binBarcode, hint: loc(st.locationId) })
  }
  for (const p of db.products) {
    if (p.barcode) out.push({ label: `Product barcode: ${p.name}`, code: p.barcode, hint: p.tracking === 'individual' ? 'Not unique to one unit' : undefined })
  }
  const units = locationId ? itemsAt(db, locationId) : db.items.filter((i) => i.status === 'in_stock')
  for (const it of units.slice(0, 60)) {
    out.push({ label: `Unit: ${name(it.productId)}`, code: it.uid, hint: `Lot ${it.lot} · Exp ${fmtDate(it.expiration)} · ${loc(it.locationId)}` })
  }
  return out
}
