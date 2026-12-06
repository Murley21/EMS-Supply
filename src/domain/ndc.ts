/**
 * Recognizing real drugs from their barcode (owner request 2026-12-06).
 *
 * A US drug barcode carries the drug's NDC (National Drug Code):
 *   GTIN-14 "1 03 6050561300 4"  →  NDC 60505-6130-0   (indicator, "03", 10-digit NDC, check digit)
 *   UPC-A   "3 6050561300 x"     →  same NDC
 * The FDA's public NDC directory (bundled for EMS drugs, see scripts/build-ems-ndc.py) says what
 * that NDC is. A product in the app is recognized when the scanned drug has EXACTLY the same
 * ingredient, concentration and container size as the product's `fdaKey` — any manufacturer.
 * Owner 2026-12-06: any strength of a drug counts under the supply's one name — `fdaMatchOk` below. Strength / form /
 * container only separate supplies that share an ingredient on the department's list (Epi 1:1000 vs 1:10000).
 */
export interface FdaDrug {
  ndc: string // with dashes, e.g. 60505-6130-0
  generic: string
  brand: string
  labeler: string
  form: string
  ingredients: [string, string][] // [name, strength]
  unit: string // e.g. "2 mL in 1 VIAL, SINGLE-USE"
}

export type NdcLookup = (ndc10: string) => FdaDrug | null

/** The 10-digit NDC (no dashes) inside a drug barcode, or null. */
export function ndcFromBarcode(raw: string): string | null {
  const code = raw.replace(/<GS>/gi, '\x1d')
  const d = code.replace(/^\][A-Za-z]\d/, '').replace(/\(01\)/, '').trim()
  if (!/^\d+$/.test(d)) {
    const m = code.match(/(?:\(01\)|^01|\x1d01)(\d{14})/)
    return m ? ndcFromBarcode(m[1]) : null
  }
  if (d.length === 14 && d.slice(1, 3) === '03') return d.slice(3, 13)
  if (d.length === 13 && d.startsWith('03')) return d.slice(2, 12)
  if (d.length === 12 && d.startsWith('3')) return d.slice(1, 11)
  if (d.length === 10) return d
  return null
}

const num = (s: string) => Number(s.startsWith('.') ? '0' + s : s)
const round = (n: number) => String(Number(n.toPrecision(6)))

/** "1 mg/10 mL" → "0.1mg/ml" (amount per mL, mg for weights). Unparseable strengths stay as text. */
export function perMl(strength: string): string {
  const m = strength.trim().match(/^([\d.]+)\s*(mg|g|ug|mcg|meq|units?|iu|\[iu\]|mmol)\s*\/\s*([\d.]*)\s*(ml|l)$/i)
  if (!m) return strength.toLowerCase().replace(/\s+/g, '')
  let amt = num(m[1])
  let unit = m[2].toLowerCase()
  if (unit === 'g') { amt *= 1000; unit = 'mg' }
  if (unit === 'ug' || unit === 'mcg') { amt /= 1000; unit = 'mg' }
  if (unit.startsWith('unit') || unit.includes('iu')) unit = 'units'
  let vol = m[3] ? num(m[3]) : 1
  if (m[4].toLowerCase() === 'l') vol *= 1000
  return `${round(amt / vol)}${unit}/ml`
}

/** "2 mL in 1 VIAL, SINGLE-USE" → "2ml vial". */
export function containerOf(unit: string): string {
  const m = unit.match(/^([\d.]+)\s*(mL|L)\s+in\s+1\s+([A-Z ,-]+)/i)
  if (!m) return unit.toLowerCase().replace(/\s+/g, ' ').trim()
  const vol = num(m[1]) * (m[2].toLowerCase() === 'l' ? 1000 : 1)
  const c = m[3].toUpperCase()
  const kind = /SYRINGE|CARTRIDGE|INJECTOR/.test(c) ? 'syringe' : /AMPULE|AMPOULE/.test(c) ? 'ampule' : /VIAL/.test(c) ? 'vial' : /BAG/.test(c) ? 'bag' : /BOTTLE/.test(c) ? 'bottle' : c.split(/[ ,]/)[0].toLowerCase()
  return `${round(vol)}ml ${kind}`
}

/** What makes two drugs the same stock item: ingredients + concentration + container size. */
export function drugKey(d: Pick<FdaDrug, 'ingredients' | 'unit'>): string {
  const ing = d.ingredients.map(([n, st]) => `${n.trim().split(/\s+/)[0].toLowerCase()} ${perMl(st)}`).sort().join(' + ')
  return `${ing} | ${containerOf(d.unit)}`
}

/** One line for people: "Ondansetron 2 mg/mL · 2 mL vial · Apotex Corp. · NDC 60505-6130-0" */
export function describeDrug(d: FdaDrug): string {
  const st = d.ingredients.map(([, s]) => s).join(' + ')
  return `${d.generic}${d.brand && d.brand.toLowerCase() !== d.generic.toLowerCase() ? ` (${d.brand})` : ''} ${st} · ${d.unit} · ${d.labeler} · NDC ${d.ndc}`
}

/** Turns the bundled table (scripts/build-ems-ndc.py) into a lookup. */
export function makeNdcLookup(packages: Record<string, [string, string, string, string, string, [string, string][], string]>): NdcLookup {
  return (ndc10) => {
    const r = packages[ndc10]
    return r ? { ndc: r[0], generic: r[1], brand: r[2], labeler: r[3], form: r[4], ingredients: r[5], unit: r[6] } : null
  }
}

/** Does this FDA drug count as a supply with this match rule? Single-ingredient drugs only (no combinations). */
export function fdaMatchOk(m: import('./types').FdaMatch, d: FdaDrug): boolean {
  if (d.ingredients.length !== 1) return false
  const [name, strength] = d.ingredients[0]
  if (!name.toLowerCase().startsWith(m.ingredient)) return false
  const form = d.form.toLowerCase()
  if (m.forms && !m.forms.some((f) => form.includes(f))) return false
  if (m.notForms?.some((f) => form.includes(f))) return false
  if (m.perMl && perMl(strength) !== m.perMl) return false
  const c = containerOf(d.unit)
  if (m.container && !c.startsWith(m.container)) return false
  if (m.notContainer?.some((x) => c.startsWith(x))) return false
  return true
}
