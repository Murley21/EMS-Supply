// GS1 barcode parsing (GS1 DataMatrix / GS1-128 / GS1 QR).
// Extracts product id (GTIN), expiration, lot and serial when they are encoded.

export interface Gs1Data {
  gtin?: string
  expiration?: string // YYYY-MM-DD
  lot?: string
  serial?: string
  raw: string
}

const GS = '\u001d'

// Application identifiers we understand. len = fixed length, otherwise variable (max).
const AIS: Record<string, { len?: number; max?: number }> = {
  '00': { len: 18 },
  '01': { len: 14 },
  '02': { len: 14 },
  '10': { max: 20 },
  '11': { len: 6 },
  '13': { len: 6 },
  '15': { len: 6 },
  '16': { len: 6 },
  '17': { len: 6 },
  '21': { max: 20 },
  '30': { max: 8 },
  '240': { max: 30 },
  '710': { max: 20 },
  '711': { max: 20 },
  '712': { max: 20 },
  '713': { max: 20 },
  '714': { max: 20 },
}

/** GS1 YYMMDD → ISO date. Day "00" means the last day of that month. */
export function gs1Date(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined
  const y = 2000 + Number(yymmdd.slice(0, 2))
  const m = Number(yymmdd.slice(2, 4))
  let d = Number(yymmdd.slice(4, 6))
  if (m < 1 || m > 12) return undefined
  if (d === 0) d = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function matchAi(s: string, i: number): string | undefined {
  for (const n of [2, 3]) {
    const ai = s.slice(i, i + n)
    if (AIS[ai]) return ai
  }
  return undefined
}

/** Returns parsed GS1 data, or null when the input is not a GS1 element string. */
export function parseGs1(input: string): Gs1Data | null {
  // Some readers write the group separator as the text "<GS>" (zxing-wasm does for codes that use ASCII 29)
  let s = input.trim().replace(/<GS>/gi, GS)
  // Symbology identifiers sent by scanners: ]d2 (DataMatrix), ]C1 (GS1-128), ]Q3 (QR), ]e0
  s = s.replace(/^\][A-Za-z]\d/, '')
  if (!s) return null

  const fields: Record<string, string> = {}

  if (s.startsWith('(')) {
    // Human readable form: (01)00312345678906(17)271231(10)ABC
    const re = /\((\d{2,4})\)([^(]*)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(s))) fields[m[1]] = m[2].trim()
    if (!Object.keys(fields).length) return null
  } else {
    if (s.startsWith(GS)) s = s.slice(1)
    if (!/^(0[0-2]|1[0-7]|21)/.test(s)) return null
    let i = 0
    while (i < s.length) {
      if (s[i] === GS) { i++; continue }
      const ai = matchAi(s, i)
      if (!ai) return Object.keys(fields).length ? finish(fields, input) : null
      i += ai.length
      const spec = AIS[ai]
      if (spec.len) {
        fields[ai] = s.slice(i, i + spec.len)
        i += spec.len
      } else {
        const end = s.indexOf(GS, i)
        const stop = end === -1 ? s.length : end
        fields[ai] = s.slice(i, Math.min(stop, i + (spec.max ?? 90)))
        i = stop
      }
    }
  }
  return finish(fields, input)
}

function finish(f: Record<string, string>, raw: string): Gs1Data | null {
  const out: Gs1Data = { raw }
  if (f['01'] && /^\d{14}$/.test(f['01'])) out.gtin = f['01']
  if (f['17']) out.expiration = gs1Date(f['17'])
  if (f['10']) out.lot = f['10']
  if (f['21']) out.serial = f['21']
  if (!out.gtin && !out.lot && !out.serial && !out.expiration) return null
  return out
}

/** Normalise UPC-A / EAN-8 / EAN-13 / GTIN-14 to GTIN-14 so they can be compared. */
export function toGtin14(code: string): string | null {
  const c = code.trim()
  if (!/^\d+$/.test(c)) return null
  if (![8, 12, 13, 14].includes(c.length)) return null
  return c.padStart(14, '0')
}

/** True when two barcodes identify the same product (exact, or same GTIN). */
export function sameBarcode(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a.trim() === b.trim()) return true
  const ga = toGtin14(a)
  const gb = toGtin14(b)
  return !!ga && ga === gb
}
