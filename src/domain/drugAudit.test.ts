import { describe, expect, it } from 'vitest'
import { completeDrugAudit, drugAuditStatus, endOfThisWeek, saveDrugAuditSettings } from './drugAudit'
import { itemsAt } from './queries'
import { createTrainingData, keepDrugAudit } from './training'

describe('monthly drug expiration audit (owner 2026-12-07)', () => {
  it('first audit = the last day of this week (Saturday), on by default in the training data', () => {
    expect(endOfThisWeek('2026-12-07')).toBe('2026-12-12') // Monday → Saturday
    expect(endOfThisWeek('2026-12-12')).toBe('2026-12-12')
    expect(endOfThisWeek('2026-12-13')).toBe('2026-12-19') // Sunday starts a new week
    const s = createTrainingData('2026-12-07')
    expect(s.drugAuditSettings).toEqual({ on: true, start: '2026-12-12' })
  })

  it('due dates: monthly on the same day; can be done up to 7 days early; overdue after', () => {
    let s = createTrainingData('2026-12-07')
    s.drugAuditSettings = { on: true, start: '2026-12-12' }
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-07')).toMatchObject({ due: '2026-12-12', daysLeft: 5, overdue: false })
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-13')).toMatchObject({ due: '2026-12-12', overdue: true })
    const vial = itemsAt(s, 'loc-m102')[0]
    s = completeDrugAudit(s, 'emp-medic', 'loc-m102', [{ itemId: vial.id, expiration: '2027-04-30' }], '2026-12-10')
    expect(drugAuditStatus(s, 'loc-m102', '2026-12-13')).toMatchObject({ done: { date: '2026-12-10' }, next: '2027-01-12' })
    expect(drugAuditStatus(s, 'loc-m101', '2026-12-13')).toMatchObject({ overdue: true }) // other MICU not done
    // within 7 days of the January one: due again
    expect(drugAuditStatus(s, 'loc-m102', '2027-01-06')).toMatchObject({ due: '2027-01-12', done: undefined, daysLeft: 6 })
    // a missed month doesn't pile up: in February only February's counts
    expect(drugAuditStatus(s, 'loc-m102', '2027-02-14')).toMatchObject({ due: '2027-02-12', overdue: true })
    // off = nothing shown
    s = saveDrugAuditSettings(s, 'emp-admin', { on: false, start: '2026-12-12' })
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
    const off = saveDrugAuditSettings(t, 'emp-admin', { on: false, start: '2026-12-19' })
    const fresh = keepDrugAudit(createTrainingData('2026-12-07'), off)
    expect(fresh.drugAuditSettings).toEqual({ on: false, start: '2026-12-19' })
    expect(fresh.drugAudits!.length).toBe(1)
  })
})
