import { describe, expect, it } from 'vitest'
import { fixCountForTransfer } from './ops'
import { createTrainingData } from './training'

// Owner 2026-12-07: "there are 5 physical ones in the closet but somehow the count got messed up"
describe('fix a closet count during a transfer', () => {
  const st2 = (s: ReturnType<typeof createTrainingData>, pid: string) => s.items.filter((i) => i.locationId === 'loc-st2' && i.productId === pid && i.status === 'in_stock')
  it('medic raises a drug count at Station 2: vials added with dates not entered yet, recorded with the name', () => {
    let s = createTrainingData('2026-12-07')
    for (const i of st2(s, 'prod-droperidol')) i.status = 'removed'
    s = fixCountForTransfer(s, { requestId: 'r1', employeeId: 'emp-medic', locationId: 'loc-st2', productId: 'prod-droperidol', qty: 5 })
    expect(st2(s, 'prod-droperidol')).toHaveLength(5)
    expect(st2(s, 'prod-droperidol').every((i) => i.expiration === '')).toBe(true)
    const tx = s.transactions.at(-1)!
    expect(tx.reason).toBe('Count fixed during a transfer')
    expect(tx.employeeId).toBe('emp-medic')
    expect(s.audit.at(-1)!.action).toBe('inventory.fix_count')
  })
  it('only up (lowering is a Manual count); not the Main Closet for medics; not narcotics', () => {
    const s = createTrainingData('2026-12-07')
    const n = st2(s, 'prod-droperidol').length
    expect(() => fixCountForTransfer(s, { requestId: 'r2', employeeId: 'emp-medic', locationId: 'loc-st2', productId: 'prod-droperidol', qty: n })).toThrow(/bigger number/)
    expect(() => fixCountForTransfer(s, { requestId: 'r3', employeeId: 'emp-medic', locationId: 'loc-main', productId: 'prod-droperidol', qty: 99 })).toThrow(/cannot transfer out of/)
    const narc = s.products.find((p) => p.controlled)
    if (narc) expect(() => fixCountForTransfer(s, { requestId: 'r4', employeeId: 'emp-admin', locationId: 'loc-st2', productId: narc.id, qty: 99 })).toThrow(/Narcotics/)
  })
})
