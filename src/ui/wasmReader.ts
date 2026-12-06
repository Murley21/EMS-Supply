import { parseGs1 } from '../domain/gs1'
/**
 * Stronger barcode reader (zxing-wasm, MIT, added 2026-12-06 with the owner's OK).
 * The older @zxing/library reader could not read real pharmacy GS1 DataBar barcodes
 * (e.g. a unit-dose vial photographed by the owner); this one did on the first try.
 * The .wasm file is inlined into the app so it never downloads anything from the internet.
 */
import wasmDataUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

let ready: Promise<typeof import('zxing-wasm/reader')> | null = null

function load() {
  ready ??= (async () => {
    const mod = await import('zxing-wasm/reader')
    // Decode the inlined data: URL by hand: the Claude preview's sandbox blocks fetch() of data: URLs.
    const b64 = wasmDataUrl.slice(wasmDataUrl.indexOf(',') + 1)
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const wasmBinary = bytes.buffer
    mod.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true })
    return mod
  })()
  return ready
}

/** Reads the first valid barcode in an image (photo file or camera frame). Null when none found. */
export async function readBarcode(image: Blob | ImageData): Promise<string | null> {
  const { readBarcodes } = await load()
  const res = await readBarcodes(image, {
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
    maxNumberOfSymbols: 4,
    formats: ['DataBar', 'DataBarLimited', 'DataBarExpanded', 'DataMatrix', 'QRCode', 'Code128', 'Code39', 'EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'ITF'],
  })
  // A vial often has a plain barcode (drug only) AND a 2D code (drug + lot + expiration): prefer the 2D one
  const hits = res.filter((r) => r.isValid && r.text).map((r) => r.text)
  const rank = (t: string) => { const g = parseGs1(t); return g?.expiration || g?.lot ? 2 : g?.gtin ? 1 : 0 }
  return hits.sort((a, b) => rank(b) - rank(a))[0] ?? null
}
