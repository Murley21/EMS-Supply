import type { DbState, ID, Item, Location, Product, Section, Stock } from './types'
import { daysUntil } from './util'

export const activeLocations = (s: DbState): Location[] =>
  s.locations.filter((l) => !l.archived).sort((a, b) => a.sort - b.sort)

export const productById = (s: DbState, id: ID): Product | undefined => s.products.find((p) => p.id === id)
export const locationById = (s: DbState, id: ID): Location | undefined => s.locations.find((l) => l.id === id)

export function itemsAt(s: DbState, locationId: ID, productId?: ID): Item[] {
  return s.items
    .filter((i) => i.status === 'in_stock' && i.locationId === locationId && (!productId || i.productId === productId))
    .sort((a, b) => a.expiration.localeCompare(b.expiration)) // earliest expiration first (FEFO)
}

/** Quantity on hand for one product at one location. */
export function onHand(s: DbState, locationId: ID, productId: ID): number {
  const p = productById(s, productId)
  if (!p) return 0
  if (p.tracking === 'individual') return itemsAt(s, locationId, productId).length
  return s.stock.find((x) => x.locationId === locationId && x.productId === productId)?.qty ?? 0
}

export function stockAt(s: DbState, locationId: ID): Stock[] {
  return s.stock.filter((x) => x.locationId === locationId)
}

export interface LayoutView {
  sections: { section: Section; stock: Stock[] }[]
  unassigned: Stock[]
}

/** Sections in physical order, each with its products in physical order. Checklists follow this order. */
export function layoutOf(s: DbState, locationId: ID): LayoutView {
  const secs = s.sections.filter((x) => x.locationId === locationId).sort((a, b) => a.sort - b.sort)
  const st = stockAt(s, locationId).sort((a, b) => a.sort - b.sort)
  return {
    sections: secs.map((section) => ({ section, stock: st.filter((x) => x.sectionId === section.id) })),
    unassigned: st.filter((x) => !x.sectionId || !secs.some((c) => c.id === x.sectionId)),
  }
}

export interface LowStockRow {
  location: Location
  product: Product
  qty: number
  min: number
  max: number
}

export function lowStock(s: DbState): LowStockRow[] {
  const rows: LowStockRow[] = []
  for (const loc of activeLocations(s)) {
    for (const st of stockAt(s, loc.id)) {
      const product = productById(s, st.productId)
      if (!product || product.archived || st.min <= 0) continue
      const qty = onHand(s, loc.id, st.productId)
      if (qty < st.min) rows.push({ location: loc, product, qty, min: st.min, max: st.max })
    }
  }
  return rows
}

export type ExpBucket = 'expired' | '7' | '14' | '30' | '60' | '90' | 'ok'

export function expBucket(days: number): ExpBucket {
  if (days < 0) return 'expired'
  if (days <= 7) return '7'
  if (days <= 14) return '14'
  if (days <= 30) return '30'
  if (days <= 60) return '60'
  if (days <= 90) return '90'
  return 'ok'
}

export interface ExpRow {
  item: Item
  product: Product
  location: Location
  section: Section | undefined
  days: number
}

export function expirationRows(s: DbState, withinDays = 90): ExpRow[] {
  const rows: ExpRow[] = []
  for (const item of s.items) {
    if (item.status !== 'in_stock' || !item.expiration) continue
    const days = daysUntil(item.expiration)
    if (days > withinDays) continue
    const product = productById(s, item.productId)
    const location = locationById(s, item.locationId)
    if (!product || !location) continue
    const st = s.stock.find((x) => x.locationId === location.id && x.productId === product.id)
    rows.push({ item, product, location, section: s.sections.find((c) => c.id === st?.sectionId), days })
  }
  return rows.sort((a, b) => a.days - b.days)
}

export function locationSummary(s: DbState, locationId: ID) {
  const st = stockAt(s, locationId)
  let units = 0
  let low = 0
  for (const x of st) {
    const q = onHand(s, locationId, x.productId)
    units += q
    if (x.min > 0 && q < x.min) low++
  }
  const exp = itemsAt(s, locationId).map((i) => daysUntil(i.expiration))
  return {
    products: st.length,
    units,
    low,
    expired: exp.filter((d) => d < 0).length,
    expiringSoon: exp.filter((d) => d >= 0 && d <= 30).length,
    sections: s.sections.filter((c) => c.locationId === locationId).length,
  }
}
