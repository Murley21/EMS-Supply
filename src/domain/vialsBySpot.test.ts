import { describe, expect, it } from 'vitest'
import { productById, vialsBySpot } from './queries'
import { createTrainingData } from './training'

describe('drug vials split by compartment (owner 2026-12-07)', () => {
  it('a drug kept in several M102 compartments: each compartment gets its par of vials, all vials counted once', () => {
    const s = createTrainingData('2026-12-07')
    const multi = s.stock.filter((x) => x.locationId === 'loc-m102' && x.spots && x.spots.length > 1 && productById(s, x.productId)?.tracking === 'individual')
    expect(multi.length).toBeGreaterThan(0)
    for (const st of multi) {
      const split = vialsBySpot(s, 'loc-m102', st.productId)
      const total = s.items.filter((i) => i.locationId === 'loc-m102' && i.productId === st.productId && i.status === 'in_stock').length
      expect(split.reduce((a, x) => a + x.items.length, 0)).toBe(total)
      expect(new Set(split.flatMap((x) => x.items.map((i) => i.id))).size).toBe(total)
      split.slice(1).forEach((sp) => expect(sp.items.length).toBeLessThanOrEqual(st.spots!.find((x) => x.sectionId === sp.sectionId)!.par))
    }
    const cal = multi.find((x) => x.productId === 'prod-calcium-chloride')
    if (cal) console.log('Calcium Chloride:', vialsBySpot(s, 'loc-m102', cal.productId).map((x) => `${s.sections.find((c) => c.id === x.sectionId)?.name}=${x.items.length}`).join(', '))
  })
})
