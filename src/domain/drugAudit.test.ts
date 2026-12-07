import { describe, expect, it } from 'vitest'
import { completeDrugAudit, drugAuditStatus, endOfMonthOf, fixAuditEpi, linkDrugBarcode, saveDrugAuditSettings, unlinkDrugBarcode } from './drugAudit'
import { itemsAt, vialsBySpot } from './queries'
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

describe('drug audit round 4 (owner 2026-12-07)', () => {
  it('medics can link an unknown barcode to a drug (alias only), not to a non-drug, not one already used', () => {
    const s = createTrainingData('2026-12-07')
    const t = linkDrugBarcode(s, 'emp-medic', 'prod-afrin', '00312345678906')
    const afrin = t.products.find((p) => p.id === 'prod-afrin')!
    expect(afrin.barcodeAliases).toContain('00312345678906')
    expect(afrin.barcode).toBe(s.products.find((p) => p.id === 'prod-afrin')!.barcode)
    expect(() => linkDrugBarcode(t, 'emp-medic', 'prod-atropine', '00312345678906')).toThrow(/already assigned to Afrin/)
    const bulk = s.products.find((p) => p.tracking === 'bulk')!
    expect(() => linkDrugBarcode(s, 'emp-medic', bulk.id, '00399999999999')).toThrow(/Only drugs/)
  })
  it('a barcode saved to the wrong drug on the audit can be taken back (only audit-linked ones)', () => {
    const s = createTrainingData('2026-12-07')
    const t = linkDrugBarcode(s, 'emp-medic', 'prod-afrin', '00312345678906')
    const u = unlinkDrugBarcode(t, 'emp-medic', 'prod-afrin', '00312345678906')
    expect(u.products.find((p) => p.id === 'prod-afrin')!.barcodeAliases).not.toContain('00312345678906')
    expect(u.audit.at(-1)!.action).toBe('catalog.unlink_barcode')
    const real = s.products.find((p) => p.id === 'prod-afrin')!.barcode
    expect(() => unlinkDrugBarcode(u, 'emp-medic', 'prod-afrin', real)).toThrow(/not saved from the drug audit/)
  })
  it('extra vials found on the audit are added where found; par is not changed', () => {
    const s = createTrainingData('2026-12-07')
    const before = s.items.filter((i) => i.locationId === 'loc-m102' && i.productId === 'prod-afrin').length
    const par = JSON.stringify(s.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-afrin'))
    const sec = s.sections.find((x) => x.locationId === 'loc-m102' && x.name === 'Drug Box')!
    const t = completeDrugAudit(s, 'emp-medic', 'loc-m102', [], '2026-12-07', [{ productId: 'prod-afrin', sectionId: sec.id, expiration: '2027-06-30' }])
    expect(t.items.filter((i) => i.locationId === 'loc-m102' && i.productId === 'prod-afrin').length).toBe(before + 1)
    expect(JSON.stringify(t.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-afrin'))).toBe(par)
    expect(vialsBySpot(t, 'loc-m102', 'prod-afrin').find((x) => x.sectionId === sec.id)?.items.length).toBe(1)
    expect(t.drugAudits!.at(-1)).toMatchObject({ added: 1, checked: 1 })
  })
})

describe('never add a drug to a unit (owner 2026-12-07)', () => {
  it('extra vials only for drugs the unit already carries; wrongly added Epi 1:1 vials become Epi 1:1000', () => {
    const s = createTrainingData('2026-12-07')
    const sec = s.sections.find((x) => x.locationId === 'loc-m102' && x.name === 'Drug Box')!
    expect(s.stock.some((x) => x.locationId === 'loc-m102' && x.productId === 'prod-epi-1-1-vial-25-pack')).toBe(false)
    expect(() => completeDrugAudit(s, 'emp-medic', 'loc-m102', [], '2026-12-07', [{ productId: 'prod-epi-1-1-vial-25-pack', sectionId: sec.id, expiration: '2027-06-30' }])).toThrow(/isn't carried on M102/)
    const t = structuredClone(s)
    t.items.push({ ...t.items.find((i) => i.locationId === 'loc-m102' && i.productId === 'prod-epi-1-1000')!, id: 'x1', uid: 'X1', productId: 'prod-epi-1-1-vial-25-pack', sectionId: sec.id })
    fixAuditEpi(t)
    expect(t.items.find((i) => i.id === 'x1')!.productId).toBe('prod-epi-1-1000')
    expect(t.items.filter((i) => i.locationId === 'loc-st2' && i.productId === 'prod-epi-1-1-vial-25-pack').length).toBe(s.items.filter((i) => i.locationId === 'loc-st2' && i.productId === 'prod-epi-1-1-vial-25-pack').length)
  })
})
