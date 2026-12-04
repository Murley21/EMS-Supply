import { parseGs1, sameBarcode, type Gs1Data } from './gs1'
import type { DbState, ID, Item, Product, Stock } from './types'

export type ScanResult =
  | { kind: 'item'; item: Item; product: Product }
  | { kind: 'bulk'; product: Product; stock?: Stock }
  | { kind: 'individual-product'; product: Product; gs1: Gs1Data | null }
  | { kind: 'unknown'; code: string; gs1: Gs1Data | null }

/** Internal medication QR labels encode just the unit id, e.g. "MED-7F3K2Q". */
export function itemUidFromCode(code: string): string | null {
  const m = code.trim().toUpperCase().match(/^(?:EMSINV:)?(MED-[2-9A-Z]{6})$/)
  return m ? m[1] : null
}

/**
 * Work out what a scanned code refers to. `locationId` gives context so a bin
 * barcode resolves to the bin at the location being worked on.
 */
export function resolveScan(s: DbState, raw: string, locationId?: ID): ScanResult {
  const code = raw.trim()
  const uid = itemUidFromCode(code)
  if (uid) {
    const item = s.items.find((i) => i.uid === uid)
    const product = item && s.products.find((p) => p.id === item.productId)
    if (item && product) return { kind: 'item', item, product }
  }

  const gs1 = parseGs1(code)

  // Manufacturer barcode that is unique to one unit (GS1 serial, or exact raw match)
  if (gs1?.serial) {
    const item = s.items.find((i) => i.serial === gs1.serial && (!gs1.gtin || productMatches(s, i.productId, gs1.gtin)))
    const product = item && s.products.find((p) => p.id === item.productId)
    if (item && product) return { kind: 'item', item, product }
  }
  const byRaw = s.items.filter((i) => i.manufacturerBarcode && i.manufacturerBarcode === code)
  if (byRaw.length === 1) {
    const product = s.products.find((p) => p.id === byRaw[0].productId)
    if (product) return { kind: 'item', item: byRaw[0], product }
  }

  // Bin barcode: prefer the bin at the current location
  const bins = s.stock.filter((x) => x.binBarcode && sameBarcode(x.binBarcode, code))
  const bin = bins.find((x) => x.locationId === locationId) ?? bins[0]
  if (bin) {
    const product = s.products.find((p) => p.id === bin.productId)
    if (product) return productResult(s, product, gs1, locationId)
  }

  const product = s.products.find(
    (p) => !p.archived && [p.barcode, ...p.barcodeAliases].some((b) => b && (sameBarcode(b, code) || (gs1?.gtin && sameBarcode(b, gs1.gtin)))),
  )
  if (product) return productResult(s, product, gs1, locationId)
  return { kind: 'unknown', code, gs1 }
}

function productMatches(s: DbState, productId: ID, gtin: string) {
  const p = s.products.find((x) => x.id === productId)
  return !!p && [p.barcode, ...p.barcodeAliases].some((b) => sameBarcode(b, gtin))
}

function productResult(s: DbState, product: Product, gs1: Gs1Data | null, locationId?: ID): ScanResult {
  if (product.tracking === 'individual') return { kind: 'individual-product', product, gs1 }
  const stock = s.stock.find((x) => x.productId === product.id && x.locationId === locationId)
  return { kind: 'bulk', product, stock }
}

/** Every product id a code is already assigned to (product barcodes, aliases, bins). */
export function productsUsingCode(s: DbState, code: string): ID[] {
  const ids = new Set<ID>()
  for (const p of s.products) if ([p.barcode, ...p.barcodeAliases].some((b) => b && sameBarcode(b, code))) ids.add(p.id)
  for (const x of s.stock) if (x.binBarcode && sameBarcode(x.binBarcode, code)) ids.add(x.productId)
  return [...ids]
}
