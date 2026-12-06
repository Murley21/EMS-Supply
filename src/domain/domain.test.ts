import { describe, expect, it } from 'vitest'
import { parseGs1, gs1Date, sameBarcode } from './gs1'
import { adjustQuantity, OpError, saveLayout, saveProduct, transfer, updateStock, setLocationArchived } from './ops'
import { createTrainingData } from './training'
import { itemsAt, layoutOf, lotsAt, lowStock, matchLot, onHand } from './queries'
import { resolveScan } from './scan'
import { createSeed } from './seed'

const ADMIN = 'emp-admin'
const MEDIC = 'emp-medic'
const SUPPLY = 'emp-supply'
const AUDITOR = 'emp-audit'
let n = 0
const rid = () => `req-${++n}`
/** Training data plus a finished M101 checkoff requesting 3 nasal cannula + 1 epi from Station 1. */
function trainingWithM101Request() {
  const s = createTrainingData()
  return completeCheckoff(s, { id: rid(), employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines: buildChecklist(s, 'loc-m101'), equipment: [], notes: '', replenish: [{ productId: 'prod-nc', qty: 3 }, { productId: 'prod-epi', qty: 1 }], sourceLocationId: 'loc-st1' })
}

describe('seed data', () => {
  it('has six locations and five products in the Main Closet', () => {
    const s = createSeed()
    expect(s.locations.map((l) => l.name)).toEqual(['Main Closet', 'Station 1', 'Station 2', 'M101', 'M102', 'M103'])
    expect(onHand(s, 'loc-main', 'prod-iv16')).toBe(100)
    expect(onHand(s, 'loc-main', 'prod-iv18')).toBe(100)
    expect(onHand(s, 'loc-main', 'prod-nc')).toBe(50)
    expect(onHand(s, 'loc-main', 'prod-zofran')).toBe(30)
    expect(onHand(s, 'loc-main', 'prod-epi')).toBe(20)
    expect(new Set(s.items.map((i) => i.uid)).size).toBe(50)
  })
})

describe('acceptance: layout', () => {
  it('creates sections, moves supplies, keeps quantities', () => {
    let s = createSeed()
    const st = s.stock.filter((x) => x.locationId === 'loc-main')
    s = saveLayout(s, ADMIN, 'loc-main', {
      sections: [{ id: 'sec-a', name: 'Cabinet A' }, { id: 'sec-b', name: 'Drawer B' }],
      slots: [
        { stockId: st[2].id, productId: st[2].productId, sectionId: 'sec-a' },
        { stockId: st[0].id, productId: st[0].productId, sectionId: 'sec-a' },
        { stockId: st[1].id, productId: st[1].productId, sectionId: 'sec-b' },
        { stockId: st[3].id, productId: st[3].productId, sectionId: 'sec-b' },
        { stockId: st[4].id, productId: st[4].productId, sectionId: null },
      ],
    })
    const lay = layoutOf(s, 'loc-main')
    expect(lay.sections.map((x) => x.section.name)).toEqual(['Cabinet A', 'Drawer B'])
    expect(lay.sections[0].stock.map((x) => x.productId)).toEqual(['prod-nc', 'prod-iv16'])
    expect(lay.unassigned.map((x) => x.productId)).toEqual(['prod-epi'])
    expect(onHand(s, 'loc-main', 'prod-iv16')).toBe(100)
    expect(onHand(s, 'loc-main', 'prod-zofran')).toBe(30)
  })

  it('refuses to delete a section that still holds supplies', () => {
    let s = createSeed()
    const st = s.stock.filter((x) => x.locationId === 'loc-main')
    s = saveLayout(s, ADMIN, 'loc-main', {
      sections: [{ id: 'sec-a', name: 'Cabinet A' }],
      slots: st.map((x) => ({ stockId: x.id, productId: x.productId, sectionId: 'sec-a' })),
    })
    expect(() => saveLayout(s, ADMIN, 'loc-main', { sections: [], slots: st.map((x) => ({ stockId: x.id, productId: x.productId, sectionId: 'sec-a' })) })).toThrow(OpError)
  })

  it('requires layout permission', () => {
    const s = createSeed()
    expect(() => saveLayout(s, MEDIC, 'loc-main', { sections: [], slots: [] })).toThrow(/permission/)
  })
})

describe('acceptance: bulk transfer by bin barcode', () => {
  it('assigns a bin barcode, scans it and moves 5 catheters to M101', () => {
    let s = createSeed()
    const bin = s.stock.find((x) => x.locationId === 'loc-main' && x.productId === 'prod-iv16')!
    s = updateStock(s, ADMIN, bin.id, { binBarcode: 'BIN-IV16-TEST' })
    const r = resolveScan(s, 'BIN-IV16-TEST', 'loc-main')
    expect(r.kind).toBe('bulk')
    if (r.kind !== 'bulk') return
    expect(r.product.id).toBe('prod-iv16')
    s = transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 5 }], itemIds: [] })
    expect(onHand(s, 'loc-main', 'prod-iv16')).toBe(95)
    expect(onHand(s, 'loc-m101', 'prod-iv16')).toBe(5)
  })

  it('prevents negative inventory and duplicate requests', () => {
    let s = createSeed()
    expect(() => transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 101 }], itemIds: [] })).toThrow(/Only 100/)
    const id = rid()
    s = transfer(s, { requestId: id, employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })
    expect(() => transfer(s, { requestId: id, employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/already/)
    expect(onHand(s, 'loc-main', 'prod-iv16')).toBe(99)
  })

  it('blocks bulk quantity entry for medications', () => {
    const s = createSeed()
    expect(() => transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-zofran', qty: 5 }], itemIds: [] })).toThrow(/individually/)
  })

  it('fire medics may only transfer from a station closet to a MICU (to fill MICU requests)', () => {
    let s = transfer(createSeed(), { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st1', bulk: [{ productId: 'prod-iv16', qty: 10 }], itemIds: [] })
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-iv16', qty: 3 }], itemIds: [] })
    for (const who of [MEDIC, 'emp-emt']) {
      for (const [from, to] of [['loc-main', 'loc-m101'], ['loc-st1', 'loc-st2'], ['loc-st1', 'loc-main'], ['loc-m102', 'loc-m101'], ['loc-m102', 'loc-st1']])
        expect(() => transfer(s, { requestId: rid(), employeeId: who, fromLocationId: from, toLocationId: to, bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/station closet to a MICU/)
      s = transfer(s, { requestId: rid(), employeeId: who, fromLocationId: 'loc-st1', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 2 }], itemIds: [] })
    }
    expect([onHand(s, 'loc-st1', 'prod-iv16'), onHand(s, 'loc-m101', 'prod-iv16')]).toEqual([6, 4])
  })

  it('fire medics can complete a MICU request after transferring, but not cancel it or fill station restocks', () => {
    let s = trainingWithM101Request()
    const unitReq = s.replenishments.find((r) => r.status === 'open' && r.locationId === 'loc-m101')!
    const stationReq = s.replenishments.find((r) => r.status === 'open' && r.locationId === 'loc-st1')!
    expect(() => setReplenishmentStatus(s, MEDIC, unitReq.id, 'filled')).toThrow(/Transfer the supplies first/)
    expect(() => setReplenishmentStatus(s, MEDIC, unitReq.id, 'cancelled')).toThrow(/permission/)
    expect(() => setReplenishmentStatus(s, MEDIC, stationReq.id, 'filled')).toThrow(/permission/)
    s = transfer(s, { requestId: rid(), employeeId: MEDIC, fromLocationId: 'loc-st1', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-nc', qty: 3 }], itemIds: [], replenishmentId: unitReq.id })
    s = setReplenishmentStatus(s, MEDIC, unitReq.id, 'filled')
    expect(s.replenishments.find((r) => r.id === unitReq.id)!.status).toBe('filled')
  })

  it('only supply managers/admins can transfer out of the Main Closet', () => {
    let s = createSeed()
    expect(() => transfer(s, { requestId: rid(), employeeId: 'emp-sup', fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/Only supply managers/)
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 10 }], itemIds: [] })
    // FTOs can still move stock between other locations, and INTO the Main Closet
    s = transfer(s, { requestId: rid(), employeeId: 'emp-sup', fromLocationId: 'loc-m101', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-iv16', qty: 4 }], itemIds: [] })
    s = transfer(s, { requestId: rid(), employeeId: 'emp-sup', fromLocationId: 'loc-m101', toLocationId: 'loc-main', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })
    expect([onHand(s, 'loc-main', 'prod-iv16'), onHand(s, 'loc-m101', 'prod-iv16'), onHand(s, 'loc-m102', 'prod-iv16')]).toEqual([91, 5, 4])
  })

  it('blocks read-only auditors', () => {
    const s = createSeed()
    expect(() => transfer(s, { requestId: rid(), employeeId: AUDITOR, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/permission/)
  })

  it('is all-or-nothing: one bad line cancels the whole transfer', () => {
    const s = createSeed()
    const vial = itemsAt(s, 'loc-main', 'prod-zofran')[0]
    expect(() =>
      transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 5 }, { productId: 'prod-nc', qty: 999 }], itemIds: [vial.id] }),
    ).toThrow()
    expect(onHand(s, 'loc-main', 'prod-iv16')).toBe(100)
    expect(s.items.find((i) => i.id === vial.id)!.locationId).toBe('loc-main')
  })
})

describe('acceptance: individual medication transfer', () => {
  it('keeps lot, expiration and unique id; blocks transferring the same vial twice', () => {
    let s = createSeed()
    const vial = itemsAt(s, 'loc-main', 'prod-zofran')[0]
    const before = { ...vial }
    const r = resolveScan(s, vial.uid, 'loc-main')
    expect(r.kind).toBe('item')
    s = transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [], itemIds: [vial.id] })
    const after = s.items.find((i) => i.id === vial.id)!
    expect(after.locationId).toBe('loc-m101')
    expect(after.uid).toBe(before.uid)
    expect(after.lot).toBe(before.lot)
    expect(after.expiration).toBe(before.expiration)
    expect(onHand(s, 'loc-main', 'prod-zofran')).toBe(29)
    expect(onHand(s, 'loc-m101', 'prod-zofran')).toBe(1)
    // second attempt from Main Closet fails: the vial is not there anymore
    expect(() => transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [], itemIds: [vial.id] })).toThrow(/not at Main Closet/)
    // duplicate scan in a single transfer
    const v2 = itemsAt(s, 'loc-main', 'prod-zofran')[0]
    expect(() => transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [], itemIds: [v2.id, v2.id] })).toThrow(/more than once/)
  })

  it('product-level scan of a medication does not allow bulk entry', () => {
    let s = createSeed()
    const p = s.products.find((x) => x.id === 'prod-zofran')!
    s = saveProduct(s, ADMIN, { ...p, barcode: '00312345678906' })
    const r = resolveScan(s, '312345678906', 'loc-main') // UPC-A form of same GTIN
    expect(r.kind).toBe('individual-product')
  })
})

describe('manufacturer barcodes on medications (no internal labels)', () => {
  it('plain vial barcode resolves to the product; lots are grouped earliest-expiring first', () => {
    const s = createSeed()
    const r = resolveScan(s, '200000001018', 'loc-main')
    expect(r.kind).toBe('individual-product')
    const lots = lotsAt(s, 'loc-main', 'prod-zofran')
    expect(lots.map((g) => [g.lot, g.items.length])).toEqual([['ZF-DEMO-4471', 15], ['ZF-DEMO-5820', 15]])
    const m = matchLot(lots, null)
    expect(m.group!.lot).toBe('ZF-DEMO-4471')
    expect(m.ambiguous).toBe(true)
  })
  it('a 2D code picks its own lot; an unknown lot is reported', () => {
    const s = createSeed()
    const lots = lotsAt(s, 'loc-main', 'prod-zofran')
    const exp = lots[1].expiration
    const code = `0100200000001018` + `17${exp.slice(2, 4)}${exp.slice(5, 7)}${exp.slice(8, 10)}` + '10ZF-DEMO-5820'
    const r = resolveScan(s, code, 'loc-main')
    expect(r.kind).toBe('individual-product')
    const m = matchLot(lots, r.kind === 'individual-product' ? r.gs1 : null)
    expect(m.group!.lot).toBe('ZF-DEMO-5820')
    expect(m.ambiguous).toBe(false)
    expect(matchLot(lots, { lot: 'NOPE' }).notFound).toBe(true)
  })
  it('units already on a transfer are excluded so the same vial cannot be taken twice', () => {
    const s = createSeed()
    const first = lotsAt(s, 'loc-main', 'prod-zofran')[0]
    const left = lotsAt(s, 'loc-main', 'prod-zofran', first.items.map((u) => u.id))
    expect(left.map((g) => g.lot)).toEqual(['ZF-DEMO-5820'])
  })
})

describe('adjustments, low stock, locations', () => {
  it('requires a reason and records a transaction', () => {
    let s = createSeed()
    expect(() => adjustQuantity(s, { requestId: rid(), employeeId: ADMIN, locationId: 'loc-main', productId: 'prod-nc', newQty: 10, reason: ' ' })).toThrow(/reason/)
    s = adjustQuantity(s, { requestId: rid(), employeeId: ADMIN, locationId: 'loc-main', productId: 'prod-nc', newQty: 10, reason: 'Count correction' })
    expect(onHand(s, 'loc-main', 'prod-nc')).toBe(10)
    expect(s.transactions.at(-1)!.reason).toBe('Count correction')
    expect(lowStock(s).some((r) => r.product.id === 'prod-nc')).toBe(true)
  })

  it('cannot archive a location holding inventory', () => {
    const s = createSeed()
    expect(() => setLocationArchived(s, ADMIN, 'loc-main', true)).toThrow(/holds inventory/)
    expect(setLocationArchived(s, ADMIN, 'loc-m103', true).locations.find((l) => l.id === 'loc-m103')!.archived).toBe(true)
  })

  it('rejects a barcode already used by another product', () => {
    let s = createSeed()
    const iv16 = s.products.find((x) => x.id === 'prod-iv16')!
    const iv18 = s.products.find((x) => x.id === 'prod-iv18')!
    s = saveProduct(s, ADMIN, { ...iv16, barcode: '0123456789012' })
    expect(() => saveProduct(s, ADMIN, { ...iv18, barcode: '0123456789012' })).toThrow(/already assigned/)
  })
})

describe('GS1 parsing', () => {
  it('parses raw DataMatrix with group separators', () => {
    const d = parseGs1('0100312345678906172712311' + '0LOT42\u001d21SN0001')
    expect(d).toMatchObject({ gtin: '00312345678906', expiration: '2027-12-31', lot: 'LOT42', serial: 'SN0001' })
  })
  it('parses human readable form', () => {
    expect(parseGs1('(01)00312345678906(17)280600(10)AB12')).toMatchObject({ gtin: '00312345678906', expiration: '2028-06-30', lot: 'AB12' })
  })
  it('handles symbology prefix and rejects non-GS1', () => {
    expect(parseGs1(']d201003123456789061728013110XY')?.lot).toBe('XY')
    expect(parseGs1('MED-ABCDEF')).toBeNull()
    expect(gs1Date('271300')).toBeUndefined()
  })
  it('matches UPC to GTIN-14', () => {
    expect(sameBarcode('312345678906', '00312345678906')).toBe(true)
    expect(sameBarcode('ABC', 'abc')).toBe(false)
  })
})

import { receive, completeCheckoff, setReplenishmentStatus, setCheckMode, saveEquipmentChecks, holdForPickup, expireHolds } from './ops'
import { buildChecklist, lineStatus, suggestedQty, checkoffDoneToday } from './checkoff'

describe('receiving', () => {
  it('receives bulk quantity and individually registered medication units sharing a lot', () => {
    let s = createSeed()
    const rq = rid()
    s = receive(s, {
      requestId: rq, employeeId: SUPPLY, locationId: 'loc-main', reference: 'PS-1001',
      bulk: [{ productId: 'prod-nc', qty: 50 }],
      units: [{ productId: 'prod-zofran', count: 10, lot: 'ZF-NEW-1', expiration: '2028-03-31', serial: '', manufacturerBarcode: '' }],
      placements: {},
    })
    expect(onHand(s, 'loc-main', 'prod-nc')).toBe(100)
    expect(onHand(s, 'loc-main', 'prod-zofran')).toBe(40)
    const tx = s.transactions.find((t) => t.requestId === rq)!
    const ids = tx.lines.find((l) => l.productId === 'prod-zofran')!.itemIds
    expect(ids).toHaveLength(10)
    const units = s.items.filter((i) => ids.includes(i.id))
    expect(new Set(units.map((u) => u.uid)).size).toBe(10)
    expect(units.every((u) => u.lot === 'ZF-NEW-1' && u.expiration === '2028-03-31')).toBe(true)
    expect(() => receive(s, { requestId: rq, employeeId: SUPPLY, locationId: 'loc-main', reference: '', bulk: [{ productId: 'prod-nc', qty: 1 }], units: [], placements: {} })).toThrow(/already received/)
  })

  it('requires lot and expiration for medications, blocks wrong tracking and duplicate serials', () => {
    let s = createSeed()
    const base = { employeeId: SUPPLY, locationId: 'loc-main', reference: '', placements: {} }
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-epi', count: 1, lot: '', expiration: '2028-01-31', serial: '', manufacturerBarcode: '' }] })).toThrow(/lot/)
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-epi', count: 1, lot: 'X', expiration: '2028-02-30', serial: '', manufacturerBarcode: '' }] })).toThrow(/invalid expiration/)
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [{ productId: 'prod-epi', qty: 5 }], units: [] })).toThrow(/per unit/)
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-iv16', count: 5, lot: '', expiration: '', serial: '', manufacturerBarcode: '' }] })).toThrow(/bulk item/)
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-epi', count: 2, lot: 'X', expiration: '2028-01-31', serial: 'S1', manufacturerBarcode: '' }] })).toThrow(/exactly one/)
    s = receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-epi', count: 1, lot: 'X', expiration: '2028-01-31', serial: 'S1', manufacturerBarcode: '' }] })
    expect(() => receive(s, { ...base, requestId: rid(), bulk: [], units: [{ productId: 'prod-epi', count: 1, lot: 'X', expiration: '2028-01-31', serial: 'S1', manufacturerBarcode: '' }] })).toThrow(/already registered/)
    expect(() => receive(s, { ...base, employeeId: MEDIC, requestId: rid(), bulk: [{ productId: 'prod-nc', qty: 1 }], units: [] })).toThrow(/permission/)
  })
})

describe('daily checkoffs', () => {
  function stocked() {
    let s = createSeed()
    s = transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 4 }, { productId: 'prod-nc', qty: 2 }], itemIds: itemsAt(s, 'loc-main', 'prod-epi').slice(0, 3).map((i) => i.id) })
    const st = s.stock.filter((x) => x.locationId === 'loc-m101')
    s = saveLayout(s, ADMIN, 'loc-m101', { sections: [{ id: 'm1-a', name: 'Airway Bag' }, { id: 'm1-b', name: 'Drug Box' }], slots: [
      { stockId: st.find((x) => x.productId === 'prod-nc')!.id, productId: 'prod-nc', sectionId: 'm1-a' },
      { stockId: st.find((x) => x.productId === 'prod-iv16')!.id, productId: 'prod-iv16', sectionId: 'm1-a' },
      { stockId: st.find((x) => x.productId === 'prod-epi')!.id, productId: 'prod-epi', sectionId: 'm1-b' },
      ...st.filter((x) => !['prod-nc', 'prod-iv16', 'prod-epi'].includes(x.productId)).map((x) => ({ stockId: x.id, productId: x.productId, sectionId: null })),
    ] })
    for (const x of s.stock.filter((y) => y.locationId === 'loc-m101')) s = updateStock(s, ADMIN, x.id, { min: 2, max: 4 })
    return s
  }

  it('checklist follows the layout order and uses the right check mode', () => {
    const s = stocked()
    const cl = buildChecklist(s, 'loc-m101')
    expect(cl.map((l) => [l.sectionName, l.productId, l.mode])).toEqual([
      ['Airway Bag', 'prod-nc', 'count'], ['Airway Bag', 'prod-iv16', 'count'], ['Drug Box', 'prod-epi', 'scan'],
      // every catalog supply is on the checklist, even when the unit isn't stocked with it
      ['Not assigned to a section', 'prod-iv18', 'count'], ['Not assigned to a section', 'prod-zofran', 'scan'],
    ])
    // a supply this unit isn't stocked with at all still appears (expected 0)
    const s2 = createSeed()
    s2.stock = s2.stock.filter((x) => !(x.locationId === 'loc-m102' && x.productId === 'prod-nc'))
    expect(buildChecklist(s2, 'loc-m102').find((l) => l.productId === 'prod-nc')).toMatchObject({ sectionName: 'Not stocked on this unit yet', expected: 0 })
  })

  it('scores lines, suggests replenishment and saves a signed checkoff', () => {
    let s = stocked()
    const cl = buildChecklist(s, 'loc-m101')
    const epiUnits = itemsAt(s, 'loc-m101', 'prod-epi')
    const lines = cl.map((l) => {
      if (l.productId === 'prod-nc') return { ...l, found: 1 } // short (min 2)
      if (l.productId === 'prod-iv16') return { ...l, found: 4 } // ok
      return { ...l, found: epiUnits.length, scannedItemIds: epiUnits.map((u) => u.id), expiredItemIds: epiUnits.filter((u) => u.lot === 'EP-DEMO-1093').map((u) => u.id) }
    })
    expect(lineStatus(lines[0], 2)).toBe('short')
    expect(lineStatus(lines[1], 2)).toBe('ok')
    expect(lineStatus(lines[2], 2)).toBe('expired') // seed's first epi units are the expired lot
    expect(suggestedQty(lines[0], 2)).toBe(3)
    expect(() => completeCheckoff(s, { id: 'c1', employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: ' ', lines, equipment: [], notes: '', replenish: [] })).toThrow(/Sign/)
    expect(() => completeCheckoff(s, { id: 'c1', employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines, equipment: [{ name: 'Suction', ok: false, note: '' }], notes: '', replenish: [] })).toThrow(/Describe/)
    const base = { id: 'c1', employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines, equipment: [], notes: '', replenish: [{ productId: 'prod-nc', qty: 3 }] }
    expect(() => completeCheckoff(s, base)).toThrow(/which supply closet/)
    expect(() => completeCheckoff(s, { ...base, sourceLocationId: 'loc-m101' })).toThrow(/itself/)
    s = completeCheckoff(s, { ...base, sourceLocationId: 'loc-st1' })
    expect(checkoffDoneToday(s, 'loc-m101')?.signature).toBe('Riley Medic')
    expect(checkoffDoneToday(s, 'loc-m102')).toBeUndefined()
    const r = s.replenishments[0]
    expect(r).toMatchObject({ locationId: 'loc-m101', sourceLocationId: 'loc-st1', status: 'open', lines: [{ productId: 'prod-nc', qty: 3 }] })
    expect(s.replenishments.filter((x) => x.checkoffId === 'c1')).toHaveLength(1) // one request per checkoff
    expect(onHand(s, 'loc-m101', 'prod-nc')).toBe(2) // a checkoff never silently changes inventory
    expect(() => setReplenishmentStatus(s, MEDIC, r.id, 'filled')).toThrow(/Transfer the supplies first/) // medics may fill MICU requests, but only after the transfer
    expect(() => setReplenishmentStatus(s, MEDIC, r.id, 'cancelled')).toThrow(/permission/)
    expect(() => setReplenishmentStatus(s, SUPPLY, r.id, 'filled')).toThrow(/Transfer the supplies first/)
    expect(() => transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-nc', qty: 3 }], itemIds: [], replenishmentId: r.id })).toThrow(/for M101/)
    s = transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-nc', qty: 3 }], itemIds: [], replenishmentId: r.id })
    expect(s.replenishments[0].transferIds).toHaveLength(1)
    s = setReplenishmentStatus(s, SUPPLY, r.id, 'filled')
    expect(s.replenishments[0].status).toBe('filled')
    expect(() => completeCheckoff(s, { id: 'c1', employeeId: MEDIC, locationId: 'loc-m101', startedAt: '', signature: 'x', lines: [], equipment: [], notes: '', replenish: [] })).toThrow(/already submitted/)
  })

  it('demo data: MICU par 5 for supplies and 2 for medications; below par is short and restocks to 5', () => {
    const s = createSeed()
    for (const loc of ['loc-m101', 'loc-m102', 'loc-m103'])
      expect(s.stock.filter((x) => x.locationId === loc).map((x) => [x.productId, x.max]).sort()).toEqual([['prod-epi', 2], ['prod-iv16', 5], ['prod-iv18', 5], ['prod-nc', 5], ['prod-zofran', 2]])
    const line = { ...buildChecklist(s, 'loc-m101').find((l) => l.productId === 'prod-iv16')!, found: 3 }
    expect(line.par).toBe(5)
    expect(lineStatus(line, 5)).toBe('short')
    expect(suggestedQty(line, 5)).toBe(2)
  })

  it('a negative count requests extra above par (par 5, count -2 → request 7)', () => {
    const s = createSeed()
    const line = { ...buildChecklist(s, 'loc-m101').find((l) => l.productId === 'prod-nc')!, found: -2 }
    expect(line.mode).toBe('count')
    expect(suggestedQty(line, 5)).toBe(7)
    expect(suggestedQty({ ...line, found: 5 }, 5)).toBe(0) // "All present" = par → nothing to request
    const lines = buildChecklist(s, 'loc-m101').map((l) => (l.productId === 'prod-nc' ? line : { ...l, found: l.mode === 'scan' ? 0 : 5 }))
    const done = completeCheckoff(s, { id: 'neg', employeeId: MEDIC, locationId: 'loc-m101', startedAt: '', signature: 'Riley Medic', lines, equipment: [], notes: '', sourceLocationId: 'loc-main', replenish: [{ productId: 'prod-nc', qty: 7 }] })
    expect(done.replenishments[0].lines).toEqual([{ productId: 'prod-nc', qty: 7 }])
    // medications use the same simple count now (no scanning on checkoffs): par 2, count -1 → request 3
    const med = buildChecklist(s, 'loc-m101').find((l) => l.productId === 'prod-zofran')!
    expect(med.par).toBe(2)
    expect(suggestedQty({ ...med, found: -1 }, 2)).toBe(3)
    const conf = { ...med, mode: 'confirm' as const, found: -1 }
    expect(() => completeCheckoff(s, { id: 'neg2', employeeId: MEDIC, locationId: 'loc-m101', startedAt: '', signature: 'x', lines: [conf], equipment: [], notes: '', replenish: [] })).toThrow(/whole numbers/)
  })

  it('overstocking a medic unit above par is allowed and is not flagged or restocked', () => {
    let s = stocked()
    const st = s.stock.find((x) => x.locationId === 'loc-m101' && x.productId === 'prod-iv16')!
    s = updateStock(s, ADMIN, st.id, { min: 2, max: 5 })
    const before = onHand(s, 'loc-m101', 'prod-iv16')
    s = transfer(s, { requestId: rid(), employeeId: SUPPLY, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 20 }], itemIds: [] })
    expect(onHand(s, 'loc-m101', 'prod-iv16')).toBe(before + 20)
    const line = buildChecklist(s, 'loc-m101').find((l) => l.productId === 'prod-iv16')!
    const counted = { ...line, found: line.expected }
    expect(counted.found).toBeGreaterThan(5)
    expect(lineStatus(counted, 2)).toBe('ok')
    expect(suggestedQty(counted, 2)).toBe(0)
    expect(lowStock(s).some((r) => r.location.id === 'loc-m101' && r.product.id === 'prod-iv16')).toBe(false)
  })

  it('check modes and equipment lists are configurable', () => {
    let s = stocked()
    const nc = s.stock.find((x) => x.locationId === 'loc-m101' && x.productId === 'prod-nc')!
    const epi = s.stock.find((x) => x.locationId === 'loc-m101' && x.productId === 'prod-epi')!
    s = setCheckMode(s, ADMIN, nc.id, 'confirm')
    expect(() => setCheckMode(s, ADMIN, epi.id, 'count')).toThrow(/scanning/)
    s = setCheckMode(s, ADMIN, epi.id, 'skip')
    expect(buildChecklist(s, 'loc-m101').map((l) => [l.productId, l.mode])).toEqual([['prod-nc', 'confirm'], ['prod-iv16', 'count'], ['prod-iv18', 'count'], ['prod-zofran', 'scan']])
    s = saveEquipmentChecks(s, ADMIN, 'loc-m101', ['Monitor', ' Suction ', ''])
    expect(s.locations.find((l) => l.id === 'loc-m101')!.equipmentChecks).toEqual(['Monitor', 'Suction'])
  })
})

import { manualCount, canManualCount } from './ops'

describe('manual count (fire medics fix Station closet discrepancies)', () => {
  const stocked = () => {
    let s = createSeed()
    const epi = itemsAt(s, 'loc-main', 'prod-epi')
    const expired = epi.filter((i) => i.lot === 'EP-DEMO-1093').slice(0, 2)
    const good = epi.filter((i) => i.lot === 'EP-DEMO-2210').slice(0, 2)
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st1', bulk: [{ productId: 'prod-nc', qty: 10 }], itemIds: [...expired, ...good].map((i) => i.id) })
    return s
  }
  const loc = (s: ReturnType<typeof createSeed>, id: string) => s.locations.find((l) => l.id === id)!

  it('medic can count every supply closet (incl. Main Inventory) but not a MICU', () => {
    const s = createSeed()
    expect(canManualCount(s, MEDIC, loc(s, 'loc-st1'))).toBe(true)
    expect(canManualCount(s, MEDIC, loc(s, 'loc-st2'))).toBe(true)
    expect(canManualCount(s, MEDIC, loc(s, 'loc-main'))).toBe(true)
    expect(canManualCount(s, MEDIC, loc(s, 'loc-m101'))).toBe(false)
    expect(canManualCount(s, ADMIN, loc(s, 'loc-main'))).toBe(true)
    expect(canManualCount(s, AUDITOR, loc(s, 'loc-st1'))).toBe(false)
    expect(() => manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-m101', counts: [{ productId: 'prod-nc', qty: 1 }] })).toThrow(/supply closets/)
    expect(onHand(manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-main', counts: [{ productId: 'prod-nc', qty: 48 }] }), 'loc-main', 'prod-nc')).toBe(48)
  })

  it('sets supply quantities and records each change', () => {
    let s = stocked()
    const before = s.transactions.length
    s = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-nc', qty: 7 }, { productId: 'prod-iv16', qty: 3 }] })
    expect(onHand(s, 'loc-st1', 'prod-nc')).toBe(7)
    expect(onHand(s, 'loc-st1', 'prod-iv16')).toBe(3)
    const tx = s.transactions.slice(before)
    expect(tx).toHaveLength(2)
    expect(tx.every((t) => t.reason === 'Manual count' && t.employeeId === MEDIC)).toBe(true)
  })

  it('medication counts can only go down, removing expired units first', () => {
    let s = stocked()
    expect(() => manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-epi', qty: 5 }] })).toThrow(/receive or transfer/)
    s = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-epi', qty: 2 }] })
    const left = itemsAt(s, 'loc-st1', 'prod-epi')
    expect(left).toHaveLength(2)
    expect(left.every((i) => i.lot === 'EP-DEMO-2210')).toBe(true)
  })

  it('records an all-matching count and refuses negative numbers', () => {
    const s = stocked()
    const v = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-nc', qty: 10 }] })
    expect(v.transactions.at(-1)!.lines).toEqual([]) // count recorded as done, nothing changed
    expect(() => manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-nc', qty: -1 }] })).toThrow(/whole numbers/)
  })
})

import { expiringSoon } from './queries'
import { addDays, addMonths } from './util'

describe('medication expirations within 3 months', () => {
  it('lists each date within 3 months with its vial count, soonest first', () => {
    const today = '2026-10-01'
    let s = createSeed(today)
    const mk = (exp: string) => ({ ...s.items[0], id: `t-${Math.random()}`, uid: `T${Math.random()}`, locationId: 'loc-st1', productId: 'prod-zofran', status: 'in_stock' as const, expiration: exp })
    s = { ...s, items: [...s.items, mk('2026-10-27'), mk('2026-11-27'), mk('2026-12-27'), mk('2026-12-27'), mk('2027-02-01')] }
    expect(expiringSoon(s, 'loc-st1', 'prod-zofran', today)).toEqual([
      { date: '2026-10-27', qty: 1 }, { date: '2026-11-27', qty: 1 }, { date: '2026-12-27', qty: 2 },
    ])
    expect(expiringSoon(s, 'loc-m101', 'prod-zofran', today)).toEqual([])
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

import { needsReplacing } from './checkoff'

describe('checkoff replaces vials 1 day before expiration', () => {
  it('flags expired and expiring-tomorrow vials, not 2 days out', () => {
    expect(needsReplacing('2028-02-25', '2028-02-26')).toBe(true) // expired
    expect(needsReplacing('2028-02-26', '2028-02-26')).toBe(true) // expires today
    expect(needsReplacing('2028-02-27', '2028-02-26')).toBe(true) // expires tomorrow
    expect(needsReplacing('2028-02-28', '2028-02-26')).toBe(false)
  })
})

describe('Station 1 / 2 par (no reorder number)', () => {
  it('every product is stocked at the stations with a demo par, quantities untouched', () => {
    const s = createSeed()
    for (const loc of ['loc-st1', 'loc-st2']) {
      const nc = s.stock.find((x) => x.locationId === loc && x.productId === 'prod-nc')!
      const epi = s.stock.find((x) => x.locationId === loc && x.productId === 'prod-epi')!
      expect([nc.min, nc.max, nc.qty]).toEqual([0, 20, 0])
      expect([epi.min, epi.max]).toEqual([0, 6])
    }
    expect(() => updateStock(s, ADMIN, s.stock.find((x) => x.locationId === 'loc-st1')!.id, { min: 30, max: 20 })).toThrow(/higher than par/)
    expect(() => updateStock(s, MEDIC, s.stock.find((x) => x.locationId === 'loc-st1')!.id, { min: 5, max: 20 })).toThrow()
  })
})

describe('no duplicate supply requests', () => {
  it('checking a unit again updates its open request instead of adding a second one', () => {
    let s = trainingWithM101Request()
    const open = () => s.replenishments.filter((r) => r.locationId === 'loc-m101' && r.status === 'open')
    expect(open().length).toBe(1)
    const first = open()[0].id
    const base = { employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines: buildChecklist(s, 'loc-m101'), equipment: [], notes: '', sourceLocationId: 'loc-st1' }
    s = completeCheckoff(s, { ...base, id: 'again-1', replenish: [{ productId: 'prod-nc', qty: 4 }] })
    expect(open().map((r) => [r.id, r.lines])).toEqual([[first, [{ productId: 'prod-nc', qty: 4 }]]])
    // nothing needed any more: the open request is closed, not left hanging
    s = completeCheckoff(s, { ...base, id: 'again-2', replenish: [] })
    expect(open().length).toBe(0)
  })
})

describe('checkoff request on hold until Mark filled (2-hour limit)', () => {
  it('nothing moves on hold; Mark filled moves everything; the hold expires after 2 hours', () => {
    let s = trainingWithM101Request()
    const r = s.replenishments.find((x) => x.locationId === 'loc-m101' && x.status === 'open')!
    const before = [onHand(s, 'loc-st1', 'prod-nc'), onHand(s, 'loc-m101', 'prod-nc')]
    expect(() => holdForPickup(s, { employeeId: MEDIC, replenishmentId: r.id, bulk: [{ productId: 'prod-nc', qty: 999 }], itemIds: [], vialChecks: [] })).toThrow(/available/)
    const held = holdForPickup(s, { employeeId: MEDIC, replenishmentId: r.id, bulk: [{ productId: 'prod-nc', qty: 3 }], itemIds: [], vialChecks: [] })
    expect([onHand(held, 'loc-st1', 'prod-nc'), onHand(held, 'loc-m101', 'prod-nc')]).toEqual(before) // in limbo: nothing moved
    // under 2 hours: still on hold
    expect(expireHolds(held, new Date(Date.now() + 119 * 60_000))).toBe(held)
    // Mark filled: now it moves
    s = setReplenishmentStatus(held, MEDIC, r.id, 'filled')
    // unit ends at what the checkoff found (0 in this helper) + the 3 delivered
    expect([onHand(s, 'loc-st1', 'prod-nc'), onHand(s, 'loc-m101', 'prod-nc')]).toEqual([before[0] - 3, 3])
    expect(s.replenishments.find((x) => x.id === r.id)!.status).toBe('filled')
    // not marked within 2 hours: back to the closet, request closed
    const late = expireHolds(held, new Date(Date.now() + 121 * 60_000))
    const lr = late.replenishments.find((x) => x.id === r.id)!
    expect([lr.status, lr.pending, onHand(late, 'loc-st1', 'prod-nc')]).toEqual(['cancelled', undefined, before[0]])
  })
})

describe('held supplies are locked', () => {
  it('nobody else can take what is on hold; Mark filled still can', () => {
    let s = trainingWithM101Request()
    const r = s.replenishments.find((x) => x.locationId === 'loc-m101' && x.status === 'open')!
    const nc = onHand(s, 'loc-st1', 'prod-nc') // 8
    const zof = itemsAt(s, 'loc-st1', 'prod-zofran')[0]
    s = holdForPickup(s, { employeeId: MEDIC, replenishmentId: r.id, bulk: [{ productId: 'prod-nc', qty: 6 }], itemIds: [zof.id], vialChecks: [{ itemId: zof.id, lot: zof.lot, expiration: zof.expiration }] })
    // another transfer can only take what's left (2), and not the held vial
    expect(() => transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-st1', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-nc', qty: 3 }], itemIds: [] })).toThrow(/Only 2 .*6 on hold/)
    expect(() => transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-st1', toLocationId: 'loc-m102', bulk: [], itemIds: [zof.id] })).toThrow(/on hold for M101/)
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-st1', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-nc', qty: 2 }], itemIds: [] })
    // the hold itself still goes through
    s = setReplenishmentStatus(s, MEDIC, r.id, 'filled')
    expect([onHand(s, 'loc-st1', 'prod-nc'), nc - 8]).toEqual([0, 0])
    expect(s.items.find((i) => i.id === zof.id)!.locationId).toBe('loc-m101')
  })
})

describe('Mark filled restocks the unit to par', () => {
  it('unit supply count = what the checkoff found + what was delivered', () => {
    let s = createTrainingData()
    expect(onHand(s, 'loc-m101', 'prod-nc')).toBe(2) // system says 2, crew actually finds 1
    const lines = buildChecklist(s, 'loc-m101').map((l) => (l.productId === 'prod-nc' ? { ...l, found: 1 } : l))
    s = completeCheckoff(s, { id: rid(), employeeId: MEDIC, locationId: 'loc-m101', startedAt: new Date().toISOString(), signature: 'Riley Medic', lines, equipment: [], notes: '', replenish: [{ productId: 'prod-nc', qty: 4 }], sourceLocationId: 'loc-st1' })
    const r = s.replenishments.find((x) => x.locationId === 'loc-m101' && x.status === 'open')!
    s = holdForPickup(s, { employeeId: MEDIC, replenishmentId: r.id, bulk: [{ productId: 'prod-nc', qty: 4 }], itemIds: [], vialChecks: [] })
    s = setReplenishmentStatus(s, MEDIC, r.id, 'filled')
    expect(onHand(s, 'loc-m101', 'prod-nc')).toBe(5) // par
    expect(s.transactions.some((t) => t.type === 'adjust' && t.reason.includes('Mark filled'))).toBe(true)
  })
})

describe('Pull expired drugs', () => {
  it('removes every expired vial from a location and records who did it', async () => {
    const { pullExpired, expiredToPull } = await import('./ops')
    let s = createSeed()
    const before = expiredToPull(s, 'loc-main')
    expect(before.length).toBe(5)
    expect(before.every((i) => i.lot === 'EP-DEMO-1093')).toBe(true)
    const epiBefore = itemsAt(s, 'loc-main', 'prod-epi').length
    s = pullExpired(s, { requestId: 'pull-1', employeeId: MEDIC, locationId: 'loc-main' })
    expect(expiredToPull(s, 'loc-main').length).toBe(0)
    expect(itemsAt(s, 'loc-main', 'prod-epi').length).toBe(epiBefore - 5)
    const tx = s.transactions.at(-1)!
    expect(tx.reason).toBe('Expired — removed')
    expect(tx.employeeId).toBe(MEDIC)
    expect(() => pullExpired(s, { requestId: 'pull-2', employeeId: MEDIC, locationId: 'loc-main' })).toThrow(/No expired drugs/)
    expect(() => pullExpired(s, { requestId: 'pull-1', employeeId: MEDIC, locationId: 'loc-main' })).toThrow(/Already saved/) // same tap twice = no double record
    expect(() => pullExpired(createSeed(), { requestId: 'pull-3', employeeId: AUDITOR, locationId: 'loc-main' })).toThrow(OpError)
    // pick only some vials
    let t = createSeed()
    const two = expiredToPull(t, 'loc-main').slice(0, 2).map((i) => i.id)
    t = pullExpired(t, { requestId: 'pull-4', employeeId: MEDIC, locationId: 'loc-main', itemIds: two })
    expect(expiredToPull(t, 'loc-main').length).toBe(3)
    expect(() => pullExpired(t, { requestId: 'pull-5', employeeId: MEDIC, locationId: 'loc-main', itemIds: two })).toThrow(/no longer/)
    expect(() => pullExpired(t, { requestId: 'pull-6', employeeId: MEDIC, locationId: 'loc-main', itemIds: [] })).toThrow(/at least one/)
  })
})

describe('Recognizing real drugs by NDC (FDA list)', async () => {
  const fs = await import('node:fs')
  const { makeNdcLookup, ndcFromBarcode, drugKey, perMl, containerOf } = await import('./ndc')
  const { setNdcLookup } = await import('./scan')
  const packages = JSON.parse(fs.readFileSync('src/data/ems-ndc.json', 'utf8')).packages
  it('reads the NDC inside drug barcodes', () => {
    expect(ndcFromBarcode('(01)10360505613004')).toBe('6050561300') // owner's real vial (GS1 DataBar)
    expect(ndcFromBarcode('10360505613004')).toBe('6050561300')
    expect(ndcFromBarcode('360505613004')).toBe('6050561300') // UPC-A
    expect(ndcFromBarcode('200000001018')).toBe(null) // demo barcode is not a drug code
  })
  it('normalizes strength and container', () => {
    expect(perMl('1 mg/10 mL')).toBe('0.1mg/ml')
    expect(perMl('.1 mg/mL')).toBe('0.1mg/ml')
    expect(perMl('1 mg/mL')).toBe('1mg/ml')
    expect(containerOf('2 mL in 1 VIAL, SINGLE-USE')).toBe('2ml vial')
    expect(containerOf('10 mL in 1 SYRINGE')).toBe('10ml syringe')
  })
  it("recognizes the owner's Apotex ondansetron vial as the demo Zofran, and never confuses epi strengths", () => {
    setNdcLookup(makeNdcLookup(packages))
    const s = createTrainingData()
    const r = resolveScan(s, '(01)10360505613004', 'loc-st1')
    expect(r.kind).toBe('individual-product')
    expect(r.kind === 'individual-product' && r.product.id).toBe('prod-zofran')
    // every epinephrine package in the list: only 0.1 mg/mL 10 mL syringes may match the demo epi
    const lookup = makeNdcLookup(packages)
    for (const ndc of Object.keys(packages)) {
      const d = lookup(ndc)!
      if (!/epinephrine/i.test(d.generic)) continue
      const key = drugKey(d)
      if (key === 'epinephrine 0.1mg/ml | 10ml syringe') expect(d.ingredients.length).toBe(1)
      if (/^epinephrine 1mg\/ml/.test(key)) expect(key).not.toBe('epinephrine 0.1mg/ml | 10ml syringe')
    }
    setNdcLookup(null)
  })
})
