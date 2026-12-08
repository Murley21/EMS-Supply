import { describe, expect, it } from 'vitest'
import { buildChecklist } from './checkoff'
import { canTransferFrom, completeCheckoff, onAssignedUnit, setUnitAssignment, transfer } from './ops'
import { createTrainingData } from './training'

// Owner 2026-12-08: "If someone logs in and says they are on M102 they can't be doing inventory transfers to M101. Same with Daily Check Offs."
describe('Firefighter / Paramedics sign in on a unit', () => {
  const loc = (s: ReturnType<typeof createTrainingData>, id: string) => s.locations.find((l) => l.id === id)!
  const checkoff = (s: ReturnType<typeof createTrainingData>, emp: string, locId: string) =>
    completeCheckoff(s, { id: 'c-' + locId, employeeId: emp, locationId: locId, startedAt: new Date().toISOString(), signature: 'X', lines: buildChecklist(s, locId).map((l) => ({ ...l, found: l.par })), equipment: [], notes: '', replenish: [] })
  it('on M102: checkoff and supplies only for M102', () => {
    const s = setUnitAssignment(createTrainingData(), 'emp-medic', 'loc-m102')
    expect(onAssignedUnit(s, 'emp-medic', 'loc-m102')).toBe(true)
    expect(canTransferFrom(s, 'emp-medic', loc(s, 'loc-st2'), loc(s, 'loc-m102'))).toBe(true)
    expect(canTransferFrom(s, 'emp-medic', loc(s, 'loc-st2'), loc(s, 'loc-m101'))).toBe(false)
    expect(() => checkoff(s, 'emp-medic', 'loc-m101')).toThrow(/signed in on M102, not M101/)
    const bulk = s.stock.find((x) => x.locationId === 'loc-st2' && x.qty > 0 && s.products.find((p) => p.id === x.productId)?.tracking === 'bulk')!
    expect(() => transfer(s, { requestId: 'r1', employeeId: 'emp-medic', fromLocationId: 'loc-st2', toLocationId: 'loc-m101', bulk: [{ productId: bulk.productId, qty: 1 }], itemIds: [] })).toThrow(/signed in on M102, not M101/)
    expect(() => transfer(s, { requestId: 'r2', employeeId: 'emp-medic', fromLocationId: 'loc-st2', toLocationId: 'loc-m102', bulk: [{ productId: bulk.productId, qty: 1 }], itemIds: [] })).not.toThrow()
    expect(s.audit.at(-1)!.detail).toMatch(/signed in on M102/)
  })
  it('no unit today or not chosen: no MICU work; supervisors and admins are not bound', () => {
    const s = setUnitAssignment(createTrainingData(), 'emp-medic', null)
    expect(() => checkoff(s, 'emp-medic', 'loc-m102')).toThrow(/not signed in on a unit/)
    expect(onAssignedUnit(createTrainingData(), 'emp-medic', 'loc-m102')).toBe(false)
    expect(onAssignedUnit(s, 'emp-sup', 'loc-m101')).toBe(true)
    expect(onAssignedUnit(s, 'emp-admin', 'loc-m101')).toBe(true)
  })
})
