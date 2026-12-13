import { describe, expect, it } from 'vitest'
import { buildChecklist, needsReplacing, lineMin, lineStatus, suggestedQty } from './checkoff'
import { completeCheckoff, receive, saveLayout, setPars, setUnitAssignment } from './ops'
import { expiringSoon, onHand, itemsAt } from './queries'
import { createSeed } from './seed'
import { createTrainingData, keepLinkedBarcodes, keepVials } from './training'
import { SUPPLY_LISTS } from '../data/supplyLists'

describe("the department's real supply lists (M102 + Station 2)", () => {
  it('the 5 old demo-only supplies are gone; only M101, M102, Station 1 and Station 2 are stocked', () => {
    const s = createSeed()
    expect(s.products.length).toBe(SUPPLY_LISTS.products.length)
    expect(s.products.some((p) => p.name === 'Adult nasal cannula' || p.name === '16g IV catheter')).toBe(false)
    const stocked = new Set(s.stock.map((x) => x.locationId))
    expect([...stocked].sort()).toEqual(['loc-m101', 'loc-m102', 'loc-st1', 'loc-st2'])
    expect(s.items.every((i) => ['loc-m101', 'loc-m102', 'loc-st1', 'loc-st2'].includes(i.locationId))).toBe(true)
  })

  it('Station 1 = its own Supply Room Inventory report (owner 2026-12-13): A–Z, no shelves, on hand from the report, par = on hand (at least 1)', () => {
    const s = createSeed()
    const st = s.stock.filter((x) => x.locationId === 'loc-st1')
    expect(st.length).toBe(171)
    expect(s.sections.some((x) => x.locationId === 'loc-st1')).toBe(false)
    const name = (pid: string) => s.products.find((p) => p.id === pid)!.name
    const amio = st.find((x) => name(x.productId) === 'Amiodarone')!
    expect(onHand(s, 'loc-st1', amio.productId)).toBe(8)
    expect(amio.max).toBe(8)
    const syr = st.find((x) => name(x.productId) === '3 cc Syringe no needle')!
    expect(onHand(s, 'loc-st1', syr.productId)).toBe(0)
    expect(syr.max).toBe(1)
    expect(st.every((x) => x.min === 0 && x.max >= 1)).toBe(true)
    expect(SUPPLY_LISTS.station1.reduce((a, i) => a + i.onHand, 0)).toBe(st.reduce((a, x) => a + onHand(s, 'loc-st1', x.productId), 0))
  })

  it('Station 1 vials come from the report when older training data is kept (owner 2026-12-13)', () => {
    const fresh = createTrainingData()
    const old = { ...fresh, items: fresh.items.filter((i) => i.locationId !== 'loc-st1'), migrations: ['training-2026-12-12-micu-par'] }
    const next = keepVials(fresh, old)
    expect(next.items.filter((i) => i.locationId === 'loc-st1').length).toBe(fresh.items.filter((i) => i.locationId === 'loc-st1').length)
    expect(next.items.filter((i) => i.locationId === 'loc-st1').length).toBeGreaterThan(0)
  })

  // OWNER 2026-12-12: "Use the M101 inventory sheet but try to make the organization as similar as possible to M102 while keeping the supplies/inventories on the M101 sheet"
  it('M101 = its own sheet, organized like M102 (same areas and compartment order), "M101 Fridge"', () => {
    const s = createSeed()
    const secs = (id: string) => s.sections.filter((x) => x.locationId === id).sort((a, b) => a.sort - b.sort).map((x) => `${x.area}:${x.name}`)
    const m101 = secs('loc-m101'), m102 = secs('loc-m102')
    expect(m101).toContain('Inside:M101 Fridge')
    expect(m101.some((x) => x.includes('M102'))).toBe(false)
    expect(m101.map((x) => x.replace('M101', 'M102'))).toEqual(m102.filter((x) => !x.endsWith('Slide Out Drawer'))) // M101's sheet has no Slide Out Drawer
    const st = (loc: string, name: string) => s.stock.find((x) => x.locationId === loc && s.products.find((p) => p.id === x.productId)?.name === name)
    expect(s.sections.find((c) => c.id === st('loc-m101', 'Butterfly IQ Sono')!.sectionId)?.name).toBe('Work Table') // M101's sheet: Work Table (M102: Slide Out Drawer)
    const syr = st('loc-m101', 'Syringe 1cc')!
    expect(syr.max).toBe(st('loc-m102', 'Syringe 1cc')!.max) // same pars as M102
    expect(syr.spots?.find((x) => s.sections.find((c) => c.id === x.sectionId)?.name === 'Cabinet A')?.par).toBe(10)
    expect(syr.qty).toBe(syr.max) // owner 2026-12-12: MICUs start full (on hand = par)
    const nrb = st('loc-m101', 'Nonrebreather - Adult')!
    expect(nrb.spots?.map((x) => s.sections.find((c) => c.id === x.sectionId)?.name)).toContain('H) Inside Universal Cell')
    expect(s.items.filter((i) => i.locationId === 'loc-m101' && i.productId === 'prod-zofran')).toHaveLength(SUPPLY_LISTS.m101.flatMap((g) => g.items).filter((x) => x.productId === 'prod-zofran').reduce((a, x) => a + x.par, 0)) // drug vials = par (start full)
  })

  it('M102 follows the compartments of the list; a supply in 3 compartments is listed 3 times with each par', () => {
    const s = createSeed()
    const cl = buildChecklist(s, 'loc-m102')
    expect(cl[0]).toMatchObject({ sectionName: 'Cabinet A', productId: 'prod-3-way-stop-cock', par: 1 })
    const c18 = cl.filter((l) => l.productId === 'prod-iv18')
    expect(c18.map((l) => [l.area, l.sectionName, l.par])).toEqual([['Inside', 'Cabinet B', 5], ['Inside', 'New IV Tray', 3], ['Red Bag', 'F) Inside IV Cell', 2]])
    // OWNER 2026-12-12: MICUs start full — on hand = par (5 + 3 + 2)
    expect(onHand(s, 'loc-m102', 'prod-iv18')).toBe(10)
    expect(c18.map((l) => l.expected)).toEqual([5, 3, 2])
    expect(s.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-iv18')!.max).toBe(10)
    // M102 drugs = par (owner 2026-12-12: start full), expiration not entered yet
    expect(itemsAt(s, 'loc-m102', 'prod-zofran').length).toBe(s.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-zofran')!.max)
    expect(s.items.filter((i) => i.locationId === 'loc-m102').every((i) => !i.expiration && !i.lot)).toBe(true)
    expect(cl.length).toBe(SUPPLY_LISTS.m102.reduce((a, g) => a + g.items.length, 0) - 0)
  })

  it('a short compartment requests only what it is missing; the request adds compartments up', () => {
    const s = createTrainingData()
    const cl = buildChecklist(s, 'loc-m102').map((l) => ({ ...l, found: l.par }))
    const i = cl.findIndex((l) => l.productId === 'prod-iv18' && l.sectionName === 'New IV Tray')
    const j = cl.findIndex((l) => l.productId === 'prod-iv18' && l.sectionName === 'Cabinet B')
    cl[i].found = 1 // 2 short
    cl[j].found = 4 // 1 short
    expect(lineStatus(cl[i], lineMin(s, 'loc-m102', cl[i]))).toBe('short')
    expect(suggestedQty(cl[i], lineMin(s, 'loc-m102', cl[i])) + suggestedQty(cl[j], lineMin(s, 'loc-m102', cl[j]))).toBe(3)
    const t = completeCheckoff(setUnitAssignment(s, 'emp-medic', 'loc-m102'), { id: 'c1', employeeId: 'emp-medic', locationId: 'loc-m102', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines: cl, equipment: [], notes: '', replenish: [{ productId: 'prod-iv18', qty: 3 }], sourceLocationId: 'loc-st2' })
    expect(t.checkoffs.at(-1)!.lines.filter((l) => l.status !== 'ok').length).toBeGreaterThanOrEqual(2)
  })

  it("Station 2's real drug vials (sheet counts, expiration not entered yet) are kept through the training reset with the dates people entered", () => {
    const old = createTrainingData()
    const st2 = old.items.filter((i) => i.locationId === 'loc-st2')
    expect(st2.length).toBeGreaterThan(0)
    expect(st2.every((i) => i.expiration === '' && i.lot === '')).toBe(true)
    expect(old.items.some((i) => /DEMO/.test(i.lot))).toBe(false)
    const z = itemsAt(old, 'loc-st2', 'prod-zofran-odt')
    z[0].expiration = '2027-04-30' // typed from a label
    old.items = old.items.filter((i) => i.id !== z[1].id) // one vial used
    const fresh = keepVials(createTrainingData(), old)
    expect(itemsAt(fresh, 'loc-st2', 'prod-zofran-odt').length).toBe(z.length - 1)
    expect(itemsAt(fresh, 'loc-st2', 'prod-zofran-odt')[0].expiration).toBe('2027-04-30')
    // vials with no date are listed last and never count as expired / expiring
    expect(needsReplacing('')).toBe(false)
    expect(expiringSoon(fresh, 'loc-st2', 'prod-zofran-odt').every((x) => x.date)).toBe(true)
    // Receiving only goes into the Main Closet (owner 2026-12-07)
    const rec = (locationId: string) => receive(fresh, { requestId: 'r-' + locationId, employeeId: 'emp-admin', locationId, reference: '', bulk: [], units: [{ productId: 'prod-zofran', count: 1, lot: '', expiration: '2027-04-30', serial: '', manufacturerBarcode: '' }], placements: {} })
    expect(() => rec('loc-st2')).toThrow(/Main Closet only/)
    expect(rec('loc-main').transactions.at(-1)!.reason).toContain('Bound Tree Medical')
    // data from an older version (practice vials) is not carried over
    const older = { ...old, migrations: [] }
    expect(keepVials(createTrainingData(), older).items.length).toBe(createTrainingData().items.length)
  })

  it("Station 2 keeps the sheet's on-hand numbers on its 6 shelves", () => {
    const s = createSeed()
    expect(s.sections.filter((x) => x.locationId === 'loc-st2').map((x) => x.name)).toEqual(['Closet 1 · Shelf 1', 'Closet 1 · Shelf 2', 'Closet 1 · Shelf 3', 'Closet 1 · Shelf 4', 'Closet 1 · Shelf 5', 'Closet 1 · Shelf 6'])
    expect(onHand(s, 'loc-st2', 'prod-prefilled-saline-syringe')).toBe(194)
    expect(onHand(s, 'loc-st2', 'prod-zofran-odt')).toBe(55) // real vials from the sheet
  })

  it('moving a supply in the layout editor keeps its other compartments in place', () => {
    const s = createSeed()
    const secs = s.sections.filter((x) => x.locationId === 'loc-m102').sort((a, b) => a.sort - b.sort)
    const stock = s.stock.filter((x) => x.locationId === 'loc-m102').sort((a, b) => a.sort - b.sort)
    const t = saveLayout(s, 'emp-admin', 'loc-m102', { sections: secs.map((x) => ({ id: x.id, name: x.name })), slots: stock.map((x) => ({ stockId: x.id, productId: x.productId, sectionId: x.sectionId })) })
    const before = buildChecklist(s, 'loc-m102').map((l) => `${l.sectionName}|${l.productId}`)
    const after = buildChecklist(t, 'loc-m102').map((l) => `${l.sectionName}|${l.productId}`)
    expect(after).toEqual(before)
    expect(() => saveLayout(s, 'emp-admin', 'loc-m102', { sections: secs.filter((x) => x.name !== 'New IV Tray').map((x) => ({ id: x.id, name: x.name })), slots: stock.map((x) => ({ stockId: x.id, productId: x.productId, sectionId: x.sectionId })) })).toThrow(/still has supplies/)
  })

  it("the editor can move one of a supply's other compartments; never twice into the same compartment", () => {
    const s = createSeed()
    const secs = s.sections.filter((x) => x.locationId === 'loc-m102').sort((a, b) => a.sort - b.sort)
    const stock = s.stock.filter((x) => x.locationId === 'loc-m102').sort((a, b) => a.sort - b.sort)
    const sec = (n: string) => secs.find((x) => x.name === n)!.id
    const iv18 = stock.find((x) => x.productId === 'prod-iv18')!
    const red = iv18.spots!.findIndex((x) => x.sectionId === sec('F) Inside IV Cell'))
    const base = { sections: secs.map((x) => ({ id: x.id, name: x.name })), slots: stock.map((x) => ({ stockId: x.id, productId: x.productId, sectionId: x.sectionId })) }
    const t = saveLayout(s, 'emp-admin', 'loc-m102', { ...base, spots: [{ productId: 'prod-iv18', spot: red, sectionId: sec('Cabinet A'), sort: -1 }] })
    const lines = buildChecklist(t, 'loc-m102').filter((l) => l.productId === 'prod-iv18').map((l) => l.sectionName)
    expect(lines).toContain('Cabinet A')
    expect(lines).not.toContain('F) Inside IV Cell')
    expect(buildChecklist(t, 'loc-m102').find((l) => l.sectionName === 'Cabinet A')?.productId).toBe('prod-iv18') // sort -1 = top
    expect(t.sections.filter((x) => x.locationId === 'loc-m102').every((x) => x.area)).toBe(true)
    expect(() => saveLayout(s, 'emp-admin', 'loc-m102', { ...base, spots: [{ productId: 'prod-iv18', spot: red, sectionId: sec('Cabinet B'), sort: 1 }] })).toThrow(/same compartment twice/)
  })

  it('Edit par quantities: per compartment for M102 (total = sum), plain par for Station 2; Admin/supply manager only', () => {
    const s = createSeed()
    const st = s.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-iv18')!
    const t = setPars(s, 'emp-admin', 'loc-m102', [{ stockId: st.id, spot: 1, par: st.spots![1].par + 4 }])
    const u = t.stock.find((x) => x.id === st.id)!
    expect(u.spots![1].par).toBe(st.spots![1].par + 4)
    expect(u.max).toBe(st.max + 4)
    expect(u.min).toBe(u.max) // MICU reorder follows par
    const bb = s.stock.find((x) => x.locationId === 'loc-st2')!
    expect(setPars(s, 'emp-admin', 'loc-st2', [{ stockId: bb.id, par: 9 }]).stock.find((x) => x.id === bb.id)!.max).toBe(9)
    expect(() => setPars(s, 'emp-admin', 'loc-st2', [{ stockId: bb.id, par: -1 }])).toThrow(/whole number/)
    expect(() => setPars(s, 'emp-medic', 'loc-st2', [{ stockId: bb.id, par: 3 }])).toThrow()
    expect(t.audit.at(-1)?.action).toBe('stock.par')
  })

  it('training reset keeps linked barcodes but puts the stock back', () => {
    const old = createTrainingData()
    const adeno = old.products.find((p) => p.name === 'Adenosine')!
    adeno.barcodeAliases.push('0123456789012')
    adeno.fdaKey = 'adenosine 3mg/ml | 2ml vial'
    old.stock.find((x) => x.locationId === 'loc-st2' && x.productId === adeno.id)
    const fresh = keepLinkedBarcodes(createTrainingData(), old)
    const a = fresh.products.find((p) => p.id === adeno.id)!
    expect(a.barcodeAliases).toContain('0123456789012')
    expect(a.fdaKey).toBe('adenosine 3mg/ml | 2ml vial')
    expect(fresh.stock.length).toBe(createTrainingData().stock.length) // stock is back
    // a code that would sit on two supplies is dropped from the second
    const other = old.products.find((p) => p.name === 'Narcan')!
    other.barcodeAliases.push('0123456789012')
    const f2 = keepLinkedBarcodes(createTrainingData(), old)
    const owners = f2.products.filter((p) => p.barcode === '0123456789012' || p.barcodeAliases.includes('0123456789012'))
    expect(owners.length).toBe(1)
  })
})

describe('loading M101 keeps what was entered before (owner 2026-12-12)', () => {
  it('saved data from the earlier training version keeps its M102 / Station 2 vials and dates, and gets M101 from the sheet', async () => {
    const { keepVials } = await import('./training')
    const fresh = createSeed()
    const old = structuredClone(fresh)
    old.items = old.items.filter((i) => i.locationId !== 'loc-m101') // before M101 was loaded
    const dated = old.items.find((i) => i.locationId === 'loc-m102')!
    dated.expiration = '2027-05-31'
    old.migrations = [...(old.migrations ?? []), 'training-2026-12-07-m102-real-vials']
    const next = keepVials({ ...fresh, migrations: [...(fresh.migrations ?? []), 'training-2026-12-12-m101'] }, old)
    expect(next.items.find((i) => i.id === dated.id)?.expiration).toBe('2027-05-31')
    expect(next.items.filter((i) => i.locationId === 'loc-m101').length).toBe(fresh.items.filter((i) => i.locationId === 'loc-m101').length)
    expect(next.items.length).toBe(fresh.items.length)
  })

  it('MICUs start full; a version change tops MICU drugs up to par without touching vials already there', async () => {
    const { keepVials, TRAINING_DATA_VERSION } = await import('./training')
    const fresh = { ...createSeed(), migrations: [...(createSeed().migrations ?? []), TRAINING_DATA_VERSION] }
    const old = structuredClone(fresh)
    const z = old.items.filter((i) => i.locationId === 'loc-m102' && i.productId === 'prod-zofran')
    z[0].expiration = '2027-01-31'
    old.items = old.items.filter((i) => i.id !== z[1].id) // one short
    old.migrations = (old.migrations ?? []).filter((m) => m !== TRAINING_DATA_VERSION).concat('training-2026-12-12-m101')
    const up = keepVials(fresh, old)
    const zz = up.items.filter((i) => i.locationId === 'loc-m102' && i.productId === 'prod-zofran')
    expect(zz.length).toBe(z.length) // topped up to par
    expect(zz.find((i) => i.id === z[0].id)?.expiration).toBe('2027-01-31')
    // same version (every sign-in): no top-up — a vial removed stays removed
    old.migrations = [...(old.migrations ?? []), TRAINING_DATA_VERSION]
    expect(keepVials(fresh, old).items.filter((i) => i.locationId === 'loc-m102' && i.productId === 'prod-zofran').length).toBe(z.length - 1)
  })
})
