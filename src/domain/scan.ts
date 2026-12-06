import { parseGs1, sameBarcode, type Gs1Data } from './gs1'
import { drugKey, fdaMatchOk, ndcFromBarcode, type FdaDrug, type NdcLookup } from './ndc'
import type { DbState, ID, Item, Product, Stock } from './types'

export type ScanResult =
  | { kind: 'item'; item: Item; product: Product }
  | { kind: 'bulk'; product: Product; stock?: Stock }
  | { kind: 'individual-product'; product: Product; gs1: Gs1Data | null; fda?: FdaDrug }
  | { kind: 'unknown'; code: string; gs1: Gs1Data | null; fda?: FdaDrug | null }

// The FDA drug table is big, so the app loads it in the background and registers it here.
let ndcLookup: NdcLookup | null = null
export function setNdcLookup(fn: NdcLookup | null) { ndcLookup = fn }

/** What the FDA list says a drug barcode is (null if not a drug code, not an EMS drug, or the list isn't loaded yet). */
export function fdaDrugFor(code: string, gs1?: Gs1Data | null): FdaDrug | null {
  if (!ndcLookup) return null
  const ndc = ndcFromBarcode(gs1?.gtin ?? code) ?? ndcFromBarcode(code)
  return ndc ? ndcLookup(ndc) : null
}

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

  // Manufacturer 2D code with a serial number = one specific unit (needed later for narcotics)
  if (gs1?.serial) {
    const item = s.items.find((i) => i.serial === gs1.serial && (!gs1.gtin || productMatches(s, i.productId, gs1.gtin)))
    const product = item && s.products.find((p) => p.id === item.productId)
    if (item && product) return { kind: 'item', item, product }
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

  // Not linked yet: ask the FDA list. Same ingredient + concentration + container as exactly ONE
  // product = that product (e.g. another maker's ondansetron 2 mg/mL, 2 mL vial = our Zofran).
  const fda = fdaDrugFor(code, gs1)
  if (fda) {
    const key = drugKey(fda)
    let same = s.products.filter((p) => !p.archived && p.fdaKey === key)
    // Owner 2026-12-06: otherwise any strength of the drug counts under the supply's name (Product.fdaMatch)
    if (same.length !== 1) same = s.products.filter((p) => !p.archived && p.fdaMatch && fdaMatchOk(p.fdaMatch, fda))
    if (same.length === 1) {
      const r = productResult(s, same[0], gs1, locationId)
      return r.kind === 'individual-product' ? { ...r, fda } : r
    }
  }
  return { kind: 'unknown', code, gs1, fda }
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
