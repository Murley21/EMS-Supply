import { lotsAt } from '../domain/queries'
import type { DbState, ID } from '../domain/types'
import { fmtDate } from '../domain/util'
import type { SimSample } from './Scanner'

/** A GS1 2D code like the one printed on a vial: GTIN + expiration + lot. */
export function vialGs1(gtin: string, lot: string, expiration: string) {
  const [y, m, d] = expiration.split('-')
  return `01${gtin.padStart(14, '0')}17${y.slice(2)}${m}${d}10${lot}`
}

/** Codes offered in SIMULATED scan mode: bins, product barcodes and the manufacturer codes on vials. */
export function simSamples(db: DbState, locationId?: ID): SimSample[] {
  const out: SimSample[] = []
  const name = (pid: ID) => db.products.find((p) => p.id === pid)?.name ?? '?'
  const loc = (lid: ID) => db.locations.find((l) => l.id === lid)?.name ?? '?'
  for (const st of db.stock) {
    if (!st.binBarcode || (locationId && st.locationId !== locationId)) continue
    out.push({ label: `Bin: ${name(st.productId)}`, code: st.binBarcode, hint: loc(st.locationId) })
  }
  for (const p of db.products) {
    if (!p.barcode || p.archived) continue
    if (p.tracking === 'bulk') { out.push({ label: `Product barcode: ${p.name}`, code: p.barcode }); continue }
    out.push({ label: `Vial barcode: ${p.name}`, code: p.barcode, hint: 'Same on every vial — you confirm the lot' })
    if (!/^\d{8,14}$/.test(p.barcode)) continue
    const lots = locationId ? lotsAt(db, locationId, p.id) : lotsAt(db, '', p.id).concat(...db.locations.map((l) => lotsAt(db, l.id, p.id)))
    const seen = new Set<string>()
    for (const g of lots) {
      if (seen.has(g.key)) continue
      seen.add(g.key)
      out.push({ label: `Vial 2D code: ${p.name} lot ${g.lot}`, code: vialGs1(p.barcode, g.lot, g.expiration), hint: `Lot ${g.lot} · Exp ${fmtDate(g.expiration)}` })
    }
  }
  return out
}
