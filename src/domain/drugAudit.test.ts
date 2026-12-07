import { describe, expect, it } from 'vitest'
import { completeDrugAudit, drugAuditStatus, endOfMonthOf, saveDrugAuditSettings } from './drugAudit'
import { itemsAt } from './queries'
import { createTrainingData, keepDrugAudit } from './training'

describe('monthly drug expiration audit (owner 2026-12-07)', () => {
  it('due the LAST DAY OF EVERY MONTH (owner: "I meant last day of the month"); on by default in the training data', () => {
    expect(endOfMonthOf('2026-12-07')).toBe('2026-12-31')
    expect(endOfMonthOf('2027-02-03')).toBe('2027-02-28')
    const s = createTrainingData('2026-12-07')
    expect(s.drugAuditSettings).toEqual({ on: true, start: '2026-12-31' })
  })

  it('due dates: last day of the month; Start shows 7 days before; overdue after; months before it was turned on never count', () => {
    let s = createTrainingData('2026-12-07')
    // Dec 7: first one Dec 31, November never counts
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-07')).toMatchObject({ due: '2026-12-31', daysLeft: 24, overdue: false, done: undefined })
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-24')).toMatchObject({ due: '2026-12-31', daysLeft: 7 })
    // not done → overdue in January (until the 7 days before Jan 31)
    expect(drugAuditStatus(s, 'loc-m102', '2027-01-05')).toMatchObject({ due: '2026-12-31', overdue: true, next: '2027-01-31' })
    const vial = itemsAt(s, 'loc-m102')[0]
    s = completeDrugAudit(s, 'emp-medic', 'loc-m102', [{ itemId: vial.id, expiration: '2027-04-30' }], '2026-12-28')
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-30')).toMatchObject({ due: '2026-12-31', done: { date: '2026-12-28' }, next: '2027-01-31' })
    expect(drugAuditStatus(s, 'loc-m102', '2027-01-05')).toMatchObject({ done: { date: '2026-12-28' }, overdue: false, next: '2027-01-31' })
    expect(drugAuditStatus(s, 'loc-m101', '2027-01-05')).toMatchObject({ overdue: true }) // other MICU not done
    // within 7 days of Jan 31: due again
    expect(drugAuditStatus(s, 'loc-m102', '2027-01-25')).toMatchObject({ due: '2027-01-31', done: undefined, daysLeft: 6 })
    // a missed month doesn't pile up: in March only February's counts (Feb 28)
    expect(drugAuditStatus(s, 'loc-m102', '2027-03-03')).toMatchObject({ due: '2027-02-28', overdue: true })
    // off = nothing shown
    s = saveDrugAuditSettings(s, 'emp-admin', { on: false, start: '2026-12-31' })
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-13')).toBeNull()
  })

  it('finishing an audit saves the dates read from the vials; only admins change the setting', () => {
    const s = createTrainingData('2026-12-07')
    const vials = itemsAt(s, 'loc-m102', 'prod-zofran')
    expect(vials.length).toBeGreaterThan(1)
    const t = completeDrugAudit(s, 'emp-medic', 'loc-m102', vials.map((v, i) => ({ itemId: v.id, expiration: i ? '2027-04-30' : '2026-11-30', setAll: i > 0 })), '2026-12-12')
    expect(itemsAt(t, 'loc-m102', 'prod-zofran').map((v) => v.expiration).sort()).toEqual(['2026-11-30', ...Array(vials.length - 1).fill('2027-04-30')])
    expect(t.drugAudits!.at(-1)).toMatchObject({ locationId: 'loc-m102', checked: vials.length, setAll: vials.length - 1, expired: 1 })
    expect(() => completeDrugAudit(s, 'emp-medic', 'loc-st2', [{ itemId: itemsAt(s, 'loc-st2')[0].id, expiration: '2027-01-31' }])).toThrow(/MICUs only/)
    expect(() => saveDrugAuditSettings(s, 'emp-medic', { on: false, start: '2026-12-12' })).toThrow(/administrators/)
    // setting + finished audits survive the training reset
    const off = saveDrugAuditSettings(t, 'emp-admin', { on: false, start: '2027-01-15' })
    const fresh = keepDrugAudit(createTrainingData('2026-12-07'), off)
    expect(fresh.drugAuditSettings).toEqual({ on: false, start: '2027-01-31' })
    expect(fresh.drugAudits!.length).toBe(1)
  })
})
