import { describe, expect, it } from 'vitest'
import { buildChecklist } from './checkoff'
import { completeDrugAudit } from './drugAudit'
import { createFixtureSeed } from './fixture'
import { completeCheckoff, fixCountForTransfer, transfer } from './ops'
import { addNewRecords, keepRecords, markRecordSeen, unseenAlerts, visibleRecords } from './records'
import { createTrainingData } from './training'
import type { DbState } from './types'

// Owner 2026-12-08: "generate reports for daily unit checks, expiration date audits, inventory transfers and have them
// saved in a records location under admin" + let the bean counter know the station supply room restock was done.
const step = (s: DbState, fn: (s: DbState) => DbState) => addNewRecords(s, fn(s))

describe('saved records', () => {
  it('a transfer from Main to a station supply room = a NEW alert for admin / supply manager / FTO, not for the person who did it', () => {
    const s = step(createFixtureSeed(), (x) => transfer(x, { requestId: 'r1', employeeId: 'emp-supply', fromLocationId: 'loc-main', toLocationId: 'loc-st2', bulk: [{ productId: 'prod-iv16', qty: 5 }], itemIds: [] }))
    const r = s.records!.at(-1)!
    expect(r.kind).toBe('transfer')
    expect(r.title).toBe('Station 2 supply room restocked')
    expect(r.by).toBe('Sam Supply')
    expect(r.tables[0].rows[0].cells).toEqual(['16g IV catheter', '5', ''])
    expect(unseenAlerts(s, 'emp-admin')).toHaveLength(1)
    expect(unseenAlerts(s, 'emp-sup')).toHaveLength(1)
    expect(unseenAlerts(s, 'emp-supply')).toHaveLength(0) // did it
    expect(visibleRecords(s, 'emp-medic')).toHaveLength(0) // medics don't see records
    const seen = markRecordSeen(s, 'emp-admin', r.id)
    expect(unseenAlerts(seen, 'emp-admin')).toHaveLength(0)
    expect(unseenAlerts(seen, 'emp-sup')).toHaveLength(1)
  })

  it('a daily unit check saves every line, the problems and the request', () => {
    const s0 = createFixtureSeed()
    const lines = buildChecklist(s0, 'loc-m101').map((l, i) => ({ ...l, found: i === 0 ? 0 : l.par, status: i === 0 ? ('missing' as const) : ('ok' as const) }))
    const s = step(s0, (x) => completeCheckoff(x, { id: 'c1', employeeId: 'emp-medic', locationId: 'loc-m101', startedAt: new Date(Date.now() - 14 * 60000).toISOString(), signature: 'Riley Medic', lines, equipment: [], notes: '', replenish: [{ productId: 'prod-nc', qty: 3 }], sourceLocationId: 'loc-st1' }))
    const r = s.records!.at(-1)!
    expect(r.kind).toBe('checkoff')
    expect(r.title).toBe('M101 daily check')
    expect(r.facts).toContainEqual(['Time taken', '14 min'])
    expect(r.tables.map((t) => t.title)).toEqual(['Problems found', 'Requested from Station 1', 'Everything checked'])
    expect(r.tables[0].rows[0].tone).toBe('bad')
    expect(r.tables[2].rows).toHaveLength(lines.length)
    expect(r.alert).toBeUndefined()
  })

  it('an expiration audit saves every dated med and flags expired ones', () => {
    const s0 = createTrainingData('2026-12-08')
    const vials = s0.items.filter((i) => i.locationId === 'loc-m102' && i.status === 'in_stock' && s0.products.find((p) => p.id === i.productId)?.tracking === 'individual')
    expect(vials.length).toBeGreaterThan(1)
    const checks = vials.map((v, i) => ({ itemId: v.id, expiration: i === 0 ? '2026-12-01' : '2028-06-30' }))
    const s = step(s0, (x) => completeDrugAudit(x, 'emp-medic', 'loc-m102', checks, '2026-12-08', [], new Date(Date.now() - 20 * 60000).toISOString()))
    const r = s.records!.at(-1)!
    expect(r.title).toBe('M102 expiration audit')
    expect(r.tables[0].title).toBe('Expired or expiring soon')
    expect(r.tables[0].rows).toHaveLength(1)
    expect(r.tables.find((t) => t.title === 'Every medication checked')!.rows).toHaveLength(vials.length)
    expect(r.facts).toContainEqual(['Time taken', '20 min'])
    expect(r.facts).toContainEqual(['Expired (replace now)', '1'])
  })

  it('counts fixed during a transfer show on that transfer', () => {
    let s = createTrainingData('2026-12-08')
    const stock = s.stock.find((x) => x.locationId === 'loc-st2' && s.products.find((p) => p.id === x.productId)?.tracking === 'bulk' && s.stock.some((m) => m.locationId === 'loc-m102' && m.productId === x.productId))!
    s = step(s, (x) => fixCountForTransfer(x, { requestId: 'f1', employeeId: 'emp-sup', locationId: 'loc-st2', productId: stock.productId, qty: stock.qty + 4 }))
    s = step(s, (x) => transfer(x, { requestId: 't1', employeeId: 'emp-sup', fromLocationId: 'loc-st2', toLocationId: 'loc-m102', bulk: [{ productId: stock.productId, qty: 2 }], itemIds: [] }))
    const r = s.records!.at(-1)!
    expect(r.title).toBe('Station 2 → M102')
    expect(r.tables[1].title).toBe('Counts fixed in Station 2 during this transfer')
    expect(r.tables[1].rows[0].cells[1]).toBe('+4')
    expect(s.records).toHaveLength(1) // a count fix alone is not a record
  })

  it('records survive the training reset; a replaced data set makes no records', () => {
    const s = step(createFixtureSeed(), (x) => transfer(x, { requestId: 'r1', employeeId: 'emp-supply', fromLocationId: 'loc-main', toLocationId: 'loc-st2', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] }))
    const fresh = createTrainingData()
    expect(addNewRecords(s, fresh).records ?? []).toHaveLength(0)
    expect(keepRecords(fresh, s).records).toHaveLength(1)
  })
})
