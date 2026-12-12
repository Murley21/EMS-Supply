import type { DbState, ID, Item, Location, Product, Section, Stock } from './types'
import { addMonths, daysUntil, todayLocal } from './util'

export const activeLocations = (s: DbState): Location[] =>
  s.locations.filter((l) => !l.archived).sort((a, b) => a.sort - b.sort)

export const productById = (s: DbState, id: ID): Product | undefined => s.products.find((p) => p.id === id)
/**
 * A drug's vials split over the compartments it is kept in (owner 2026-12-07: "the app already knows where things are on
 * the MICUs … how many calcium chlorides are in cabinet A and how many are in the red bag"). Vials have no compartment of
 * their own, so each compartment gets its par's worth in order; extra vials count in the first compartment.
 */
export function vialsBySpot(s: DbState, locationId: ID, productId: ID): { sectionId: ID | null; items: Item[] }[] {
  const all = itemsAt(s, locationId, productId)
  const secIds = new Set(s.sections.filter((x) => x.locationId === locationId).map((x) => x.id))
  const pinned = all.filter((i) => i.sectionId && secIds.has(i.sectionId)) // extra vials found on a drug audit stay where they were found
  const vials = all.filter((i) => !pinned.includes(i))
  const st = s.stock.find((x) => x.locationId === locationId && x.productId === productId)
  const spots = st?.spots?.length ? st.spots.map((x) => ({ sectionId: x.sectionId as ID | null, par: x.par })) : [{ sectionId: st?.sectionId ?? null, par: vials.length }]
  let i = 0
  const out = spots.map((sp) => { const items = vials.slice(i, i + Math.max(0, sp.par)); i += items.length; return { sectionId: sp.sectionId, items } })
  out[0].items.push(...vials.slice(i))
  for (const v of pinned) {
    const o = out.find((x) => x.sectionId === v.sectionId)
    if (o) o.items.push(v)
    else out.push({ sectionId: v.sectionId!, items: [v] })
  }
  return out.filter((x) => x.items.length)
}

export const locationById = (s: DbState, id: ID): Location | undefined => s.locations.find((l) => l.id === id)

export function itemsAt(s: DbState, locationId: ID, productId?: ID): Item[] {
  return s.items
    .filter((i) => i.status === 'in_stock' && i.locationId === locationId && (!productId || i.productId === productId))
    .sort((a, b) => (!a.expiration ? 1 : 0) - (!b.expiration ? 1 : 0) || a.expiration.localeCompare(b.expiration)) // earliest expiration first (FEFO); "not entered yet" last
}

/**
 * Medication expiration dates at a location that fall within the next 3 months (or already
 * passed), soonest first, with how many vials expire on each date. Later dates are not listed
 * (owner decision 2026-12-05).
 */
export function expiringSoon(s: DbState, locationId: ID, productId: ID, today = todayLocal()): { date: string; qty: number }[] {
  const cutoff = addMonths(today, 3)
  const out: { date: string; qty: number }[] = []
  for (const u of itemsAt(s, locationId, productId)) {
    if (!u.expiration || u.expiration > cutoff) break
    const last = out.at(-1)
    if (last?.date === u.expiration) last.qty++
    else out.push({ date: u.expiration, qty: 1 })
  }
  return out
}

/** Quantity on hand for one product at one location. */
// ---- Held supplies (owner decision 2026-12-06): a checkoff request ON HOLD locks what it will take.
// Nobody else can transfer or request them; only that request's "Mark filled" moves them.
/** Vial ids locked by holds (optionally ignoring one request's own hold). */
export function heldItemIds(s: DbState, exceptRequestId?: ID): Set<ID> {
  return new Set(s.replenishments.filter((r) => r.status === 'open' && r.pending && r.id !== exceptRequestId).flatMap((r) => r.pending!.itemIds))
}
/** How many of a product at a closet are locked by holds. */
export function heldAt(s: DbState, locationId: ID, productId: ID, exceptRequestId?: ID): number {
  const p = productById(s, productId)
  if (!p) return 0
  if (p.tracking === 'individual') {
    const held = heldItemIds(s, exceptRequestId)
    return itemsAt(s, locationId, productId).filter((i) => held.has(i.id)).length
  }
  return s.replenishments
    .filter((r) => r.status === 'open' && r.pending && r.id !== exceptRequestId && r.pending.fromLocationId === locationId)
    .reduce((a, r) => a + r.pending!.bulk.filter((l) => l.productId === productId).reduce((b, l) => b + l.qty, 0), 0)
}
/** On hand minus what's locked by holds. */
export function availableAt(s: DbState, locationId: ID, productId: ID, exceptRequestId?: ID): number {
  return Math.max(0, onHand(s, locationId, productId) - heldAt(s, locationId, productId, exceptRequestId))
}

export function onHand(s: DbState, locationId: ID, productId: ID): number {
  const p = productById(s, productId)
  if (!p) return 0
  if (p.tracking === 'individual') return itemsAt(s, locationId, productId).length
  return s.stock.find((x) => x.locationId === locationId && x.productId === productId)?.qty ?? 0
}

/**
 * OWNER 2026-12-12: "We don't care about the number on hand in the MICUs. We only care about the par count and how
 * many to transfer to them." MICU screens show Par + Transfer N (from the unit's open checkoff request), never on hand.
 */
export const isMicu = (l: Location | undefined | null) => l?.kind === 'ambulance'
export function toTransfer(s: DbState, locationId: ID, productId: ID): number {
  return s.replenishments
    .filter((r) => r.status === 'open' && r.locationId === locationId)
    .reduce((a, r) => a + r.lines.filter((l) => l.productId === productId).reduce((b, l) => b + l.qty, 0), 0)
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

/**
 * Supply-closet order (owner 2026-12-06): by shelf (section order), then position on the shelf.
 * Returns the shelf name for a stock line (null = not on a shelf) and a sort comparator.
 */
export function shelfOrder(s: DbState, locationId: ID) {
  const secs = s.sections.filter((x) => x.locationId === locationId).sort((a, b) => a.sort - b.sort)
  const pos = new Map(secs.map((x, i) => [x.id, i]))
  const rank = (st: Stock) => (st.sectionId != null && pos.has(st.sectionId) ? pos.get(st.sectionId)! : secs.length)
  return {
    hasShelves: secs.length > 0,
    shelf: (st: Stock) => (st.sectionId != null && pos.has(st.sectionId) ? secs[pos.get(st.sectionId)!].name : null),
    compare: (a: Stock, b: Stock) => rank(a) - rank(b) || a.sort - b.sort,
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

/** Units of one medication at a location, grouped by lot + expiration (earliest expiration first). */
export interface LotGroup { key: string; lot: string; expiration: string; items: Item[] }
export function lotsAt(s: DbState, locationId: ID, productId: ID, exclude: readonly ID[] = []): LotGroup[] {
  const m = new Map<string, LotGroup>()
  for (const it of itemsAt(s, locationId, productId)) {
    if (exclude.includes(it.id)) continue
    const key = `${it.lot}|${it.expiration}`
    const g = m.get(key) ?? { key, lot: it.lot, expiration: it.expiration, items: [] }
    g.items.push(it)
    m.set(key, g)
  }
  return [...m.values()]
}

/**
 * Which lot a scanned manufacturer barcode most likely refers to.
 * A 2D (GS1) code carries lot/expiration → that lot. A plain barcode only names the
 * product → earliest-expiring lot (FEFO); `ambiguous` tells the screen to let the user change it.
 */
export function matchLot(groups: LotGroup[], gs1: { lot?: string; expiration?: string } | null): { group?: LotGroup; ambiguous: boolean; notFound: boolean } {
  if (gs1?.lot || gs1?.expiration) {
    const g = groups.find((x) => (!gs1.lot || x.lot.toUpperCase() === gs1.lot.toUpperCase()) && (!gs1.expiration || x.expiration === gs1.expiration))
    return { group: g, ambiguous: false, notFound: !g }
  }
  return { group: groups[0], ambiguous: groups.length > 1, notFound: groups.length === 0 }
}

/** Owner 2026-12-07: Receiving is ONLY from the supplier (Bound Tree Medical) into the Main Closet. Everything else moves by transfer. */
export const SUPPLIER = 'Bound Tree Medical'
export function receivingLocation(s: DbState) {
  return s.locations.find((l) => !l.archived && l.kind === 'closet' && l.restricted) ?? s.locations.find((l) => l.id === 'loc-main')
}
