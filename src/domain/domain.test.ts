import { describe, expect, it } from 'vitest'
import { parseGs1, gs1Date, sameBarcode } from './gs1'
import { adjustQuantity, OpError, saveLayout, saveProduct, transfer, updateStock, setLocationArchived } from './ops'
import { itemsAt, layoutOf, lowStock, onHand } from './queries'
import { resolveScan } from './scan'
import { createSeed } from './seed'

const ADMIN = 'emp-admin'
const MEDIC = 'emp-medic'
const SUPPLY = 'emp-supply'
const AUDITOR = 'emp-audit'
let n = 0
const rid = () => `req-${++n}`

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

  it('only supply managers/admins can transfer out of the Main Closet', () => {
    let s = createSeed()
    expect(() => transfer(s, { requestId: rid(), employeeId: MEDIC, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/Only supply managers/)
    expect(() => transfer(s, { requestId: rid(), employeeId: 'emp-emt', fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/Only supply managers/)
    expect(() => transfer(s, { requestId: rid(), employeeId: 'emp-sup', fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })).toThrow(/Only supply managers/)
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-m101', bulk: [{ productId: 'prod-iv16', qty: 10 }], itemIds: [] })
    // paramedics can still move stock between other locations, and INTO the Main Closet
    s = transfer(s, { requestId: rid(), employeeId: MEDIC, fromLocationId: 'loc-m101', toLocationId: 'loc-m102', bulk: [{ productId: 'prod-iv16', qty: 4 }], itemIds: [] })
    s = transfer(s, { requestId: rid(), employeeId: MEDIC, fromLocationId: 'loc-m101', toLocationId: 'loc-main', bulk: [{ productId: 'prod-iv16', qty: 1 }], itemIds: [] })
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
