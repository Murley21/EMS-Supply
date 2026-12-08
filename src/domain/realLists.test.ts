import { describe, expect, it } from 'vitest'
import { buildChecklist, needsReplacing, lineMin, lineStatus, suggestedQty } from './checkoff'
import { completeCheckoff, receive, saveLayout, setPars, setUnitAssignment } from './ops'
import { expiringSoon, onHand, itemsAt } from './queries'
import { createSeed } from './seed'
import { createTrainingData, keepLinkedBarcodes, keepVials } from './training'
import { SUPPLY_LISTS } from '../data/supplyLists'

describe("the department's real supply lists (M102 + Station 2)", () => {
  it('the 5 old demo-only supplies are gone; only M102 and Station 2 are stocked', () => {
    const s = createSeed()
    expect(s.products.length).toBe(SUPPLY_LISTS.products.length)
    expect(s.products.some((p) => p.name === 'Adult nasal cannula' || p.name === '16g IV catheter')).toBe(false)
    const stocked = new Set(s.stock.map((x) => x.locationId))
    expect([...stocked].sort()).toEqual(['loc-m102', 'loc-st2'])
    expect(s.items.every((i) => i.locationId === 'loc-m102' || i.locationId === 'loc-st2')).toBe(true)
  })

  it('M102 follows the compartments of the list; a supply in 3 compartments is listed 3 times with each par', () => {
    const s = createSeed()
    const cl = buildChecklist(s, 'loc-m102')
    expect(cl[0]).toMatchObject({ sectionName: 'Cabinet A', productId: 'prod-3-way-stop-cock', par: 1 })
    const c18 = cl.filter((l) => l.productId === 'prod-iv18')
    expect(c18.map((l) => [l.area, l.sectionName, l.par])).toEqual([['Inside', 'Cabinet B', 5], ['Inside', 'New IV Tray', 3], ['Red Bag', 'F) Inside IV Cell', 2]])
    // on hand from the sheet: 4 + 3 + 2
    expect(onHand(s, 'loc-m102', 'prod-iv18')).toBe(9)
    expect(c18.map((l) => l.expected)).toEqual([5, 3, 1])
    expect(s.stock.find((x) => x.locationId === 'loc-m102' && x.productId === 'prod-iv18')!.max).toBe(10)
    // M102 drugs = the PDF's on-hand (owner 2026-12-07), expiration not entered yet: Zofran drug box 4 + red bag 1 = 5 on the truck
    expect(itemsAt(s, 'loc-m102', 'prod-zofran').length).toBe(5)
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
