import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { containerOf, describeDrug, fdaMatchOk, makeNdcLookup, perMl } from './ndc'
import { FDA_MATCH } from './seed'
import { createTrainingData } from './training'
import { resolveScan, setNdcLookup } from './scan'

const packages = JSON.parse(readFileSync(new URL('../data/ems-ndc.json', import.meta.url), 'utf8')).packages
const lookup = makeNdcLookup(packages)
const all = Object.keys(packages).map((k) => lookup(k)!)

describe('any strength of a drug scans as the supply of that name (owner 2026-12-06)', () => {
  it('every drug on the list (except Oral Glucose, Tetracaine) matches real FDA vials; no vial matches two supplies', () => {
    const hits: Record<string, number> = {}
    for (const d of all) {
      const ids = Object.entries(FDA_MATCH).filter(([, m]) => fdaMatchOk(m, d)).map(([id]) => id)
      expect(ids.length, `${describeDrug(d)} → ${ids.join(', ')}`).toBeLessThanOrEqual(1)
      for (const id of ids) hits[id] = (hits[id] ?? 0) + 1
    }
    for (const id of Object.keys(FDA_MATCH)) expect(hits[id] ?? 0, id).toBeGreaterThan(0)
  })

  it('keeps Epi 1:1000 / 1:10000 / 1 mL vials, Zofran / Zofran ODT and D10 / D50 apart; combinations never match', () => {
    const find = (f: (d: (typeof all)[number]) => boolean) => all.find(f)!
    const who = (d: (typeof all)[number]) => Object.entries(FDA_MATCH).filter(([, m]) => fdaMatchOk(m, d)).map(([id]) => id)
    const epis = all.filter((d) => d.ingredients.length === 1 && /^epinephrine$/i.test(d.ingredients[0][0]) && d.form.includes('injection'))
    for (const d of epis) {
      const c = containerOf(d.unit), st = perMl(d.ingredients[0][1])
      const want = st === '0.1mg/ml' ? ['prod-epi'] : st === '1mg/ml' ? (c.startsWith('1ml vial') ? ['prod-epi-1-1-vial-25-pack'] : c.startsWith('0.3ml') || c.startsWith('0.15ml') ? [] : ['prod-epi-1-1000']) : []
      expect(who(d), describeDrug(d)).toEqual(want)
    }
    const d50 = all.find((d) => d.ingredients.length === 1 && /^dextrose/i.test(d.ingredients[0][0]) && perMl(d.ingredients[0][1]) === '500mg/ml')
    if (d50) expect(who(d50)).toEqual([])
    const odt = find((d) => d.ingredients.length === 1 && /ondansetron/i.test(d.ingredients[0][0]) && d.form.includes('orally disintegrating'))
    expect(who(odt)).toEqual(['prod-zofran-odt'])
    const combo = find((d) => d.ingredients.length > 1 && d.ingredients.some(([n]) => /^lidocaine/i.test(n)))
    expect(who(combo)).toEqual([])
  })

  it('a real Adenosine vial of any strength scans as our Adenosine', () => {
    setNdcLookup(lookup)
    const s = createTrainingData()
    const ndcs = Object.entries(packages).filter(([, r]) => (r as any)[5].length === 1 && /^adenosine$/i.test((r as any)[5][0][0]) && /injection/.test((r as any)[4])).map(([k]) => k)
    const strengths = new Set<string>()
    for (const n of ndcs.slice(0, 20)) {
      const r = resolveScan(s, `0103${n}0`.replace(/^01/, '(01)0')) // GS1 2D code: (01) GTIN-14 = 0 03 NDC check
      expect(r.kind === 'individual-product' && r.product.id).toBe('prod-adenosine')
      strengths.add(lookup(n)!.unit)
    }
    expect(strengths.size).toBeGreaterThan(1) // different vial sizes, same supply
    setNdcLookup(null)
  })
})

describe('2D vial codes as the photo reader returns them', () => {
  it('reads lot + expiration when the separator comes back as the text <GS>', async () => {
    const { parseGs1 } = await import('./gs1')
    const { ndcFromBarcode } = await import('./ndc')
    const a = parseGs1('<GS>010036369123456110ABC123<GS>17270600<GS>21SN99')!
    expect(a).toMatchObject({ gtin: '00363691234561', lot: 'ABC123', expiration: '2027-06-30', serial: 'SN99' })
    const b = parseGs1('01003636912345611728013110LOT7<GS>21SN1')!
    expect(b).toMatchObject({ lot: 'LOT7', expiration: '2028-01-31', serial: 'SN1' })
    expect(ndcFromBarcode('<GS>010036369123456110ABC123')).toBe('6369123456')
    expect(parseGs1('(01)00363691234561(17)271231(10)X1')).toMatchObject({ lot: 'X1', expiration: '2027-12-31' })
  })
})
