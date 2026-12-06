import { describe, expect, it } from 'vitest'
import { manualCount, transfer } from './ops'
import { onHand } from './queries'
import { countDue, defaultSchedule, syncOpenRestocks, latestDue, nextDue, requestRestockNow, restockLines, runSchedules, saveRestockSettings, type StationSchedule } from './schedule'
import { createFixtureSeed as createSeed } from './fixture'
import { addDays, todayLocal } from './util'

const ADMIN = 'emp-admin'
const MEDIC = 'emp-medic'
const today = todayLocal()
let n = 0
const rid = () => `s-${++n}`
const sched = (restockStart: string, every = 14, countStart?: string, countEvery = 14): StationSchedule => ({
  restock: { on: true, everyDays: every, start: restockStart },
  count: countStart ? { on: true, everyDays: countEvery, start: countStart } : { ...defaultSchedule().count, on: false },
})
const openRestocks = (s: ReturnType<typeof createSeed>, loc?: string) => s.replenishments.filter((r) => r.status === 'open' && r.checkoffId === null && (!loc || r.locationId === loc))

describe('repeat dates', () => {
  it('every X days from a start date', () => {
    const r = { on: true, everyDays: 14, start: '2026-12-01' }
    expect(latestDue(r, '2026-11-30')).toBeNull()
    expect(latestDue(r, '2026-12-01')).toBe('2026-12-01')
    expect(latestDue(r, '2026-12-14')).toBe('2026-12-01')
    expect(latestDue(r, '2026-12-15')).toBe('2026-12-15')
    expect(nextDue(r, '2026-12-05')).toBe('2026-12-15')
    expect(nextDue(r, '2026-11-01')).toBe('2026-12-01')
    expect(latestDue({ ...r, on: false }, '2026-12-20')).toBeNull()
  })
})

describe('scheduled restock: station closets → Main Inventory', () => {
  it('requests everything needed to get back up to par', () => {
    let s = createSeed()
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st1', bulk: [{ productId: 'prod-nc', qty: 14 }], itemIds: [] })
    s = saveRestockSettings(s, ADMIN, { sameForAll: true, all: sched(today), perLocation: {} })
    s = runSchedules(s, today)
    const r = openRestocks(s, 'loc-st1')[0]
    expect(r.sourceLocationId).toBe('loc-main')
    expect(r.lines.find((l) => l.productId === 'prod-nc')!.qty).toBe(6) // par 20, on hand 14
    expect(r.lines.find((l) => l.productId === 'prod-epi')!.qty).toBe(6) // par 6, on hand 0
    expect(openRestocks(s, 'loc-st2')).toHaveLength(1) // same schedule for all
  })

  it('does nothing when not due, and never makes a duplicate the same day', () => {
    let s = createSeed()
    expect(runSchedules(s, today)).toBe(s) // no schedule set
    s = saveRestockSettings(s, ADMIN, { sameForAll: true, all: sched(addDays(today, 3)), perLocation: {} })
    expect(runSchedules(s, today)).toBe(s) // starts later
    const later = runSchedules(s, addDays(today, 3))
    expect(openRestocks(later)).toHaveLength(2)
    expect(runSchedules(later, addDays(today, 3))).toBe(later)
    // next period: the still-open request is refreshed, not duplicated
    const again = runSchedules(later, addDays(today, 17))
    expect(openRestocks(again)).toHaveLength(2)
  })

  it('separate schedule per station', () => {
    let s = createSeed()
    s = saveRestockSettings(s, ADMIN, { sameForAll: false, all: sched(today), perLocation: { 'loc-st1': sched(today), 'loc-st2': sched(addDays(today, 7)) } })
    s = runSchedules(s, today)
    expect(openRestocks(s, 'loc-st1')).toHaveLength(1)
    expect(openRestocks(s, 'loc-st2')).toHaveLength(0)
    expect(openRestocks(runSchedules(s, addDays(today, 7)), 'loc-st2')).toHaveLength(1)
  })

  it('a schedule whose start already passed waits for the next date (no surprise backlog)', () => {
    let s = createSeed()
    s = saveRestockSettings(s, ADMIN, { sameForAll: true, all: sched(addDays(today, -3)), perLocation: {} })
    s = runSchedules(s, today)
    expect(openRestocks(s)).toHaveLength(0)
    expect(openRestocks(runSchedules(s, addDays(today, 11)))).toHaveLength(2)
  })

  it('only administrators change schedules; numbers are checked', () => {
    const s = createSeed()
    expect(() => saveRestockSettings(s, MEDIC, { sameForAll: true, all: sched(today), perLocation: {} })).toThrow(/administrators/)
    expect(() => saveRestockSettings(s, ADMIN, { sameForAll: true, all: sched(today, 0), perLocation: {} })).toThrow(/1 to 365/)
  })

  it('request now, and nothing is requested when already at par', () => {
    let s = createSeed()
    s = requestRestockNow(s, ADMIN, 'loc-st2')
    expect(openRestocks(s, 'loc-st2')).toHaveLength(1)
    expect(() => requestRestockNow(s, ADMIN, 'loc-main')).toThrow(/station/)
    expect(restockLines(s, 'loc-m101').length).toBeGreaterThan(0) // MICUs aren't stations, but have pars
  })
})

describe('count reminders', () => {
  it('a scheduled count is due until a manual count is saved (even when everything matches)', () => {
    let s = createSeed()
    s = saveRestockSettings(s, ADMIN, { sameForAll: true, all: { ...sched(addDays(today, 7)), count: { on: true, everyDays: 14, start: today } }, perLocation: {} })
    expect(countDue(s, 'loc-st1', today)).toBe(today)
    s = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-nc', qty: onHand(s, 'loc-st1', 'prod-nc') }] })
    expect(countDue(s, 'loc-st1', today)).toBeNull()
    expect(countDue(s, 'loc-st2', today)).toBe(today)
    expect(countDue(s, 'loc-st1', addDays(today, 14))).toBe(addDays(today, 14)) // due again next time
  })
})

describe('open restock requests follow the station count', () => {
  const ncLine = (s: ReturnType<typeof createSeed>) => openRestocks(s, 'loc-st1')[0]?.lines.find((l) => l.productId === 'prod-nc')?.qty
  it('a manual count changes what the request asks for', () => {
    let s = createSeed()
    s = requestRestockNow(s, ADMIN, 'loc-st1')
    expect(ncLine(s)).toBe(20)
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st1', bulk: [{ productId: 'prod-nc', qty: 15 }], itemIds: [] })
    s = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st1', counts: [{ productId: 'prod-nc', qty: 12 }] })
    s = syncOpenRestocks(s)
    expect(ncLine(s)).toBe(8)
    expect(syncOpenRestocks(s)).toBe(s) // nothing more to change
  })

  it('closes itself when the station is back at par', () => {
    let s = createSeed()
    s = requestRestockNow(s, ADMIN, 'loc-st1')
    const id = openRestocks(s, 'loc-st1')[0].id
    // fill it with a linked transfer of everything needed
    const need = openRestocks(s, 'loc-st1')[0].lines
    const bulk = need.filter((l) => !l.productId.match(/zofran|epi/)).map((l) => ({ productId: l.productId, qty: l.qty }))
    const vials = need.filter((l) => l.productId.match(/zofran|epi/)).flatMap((l) => s.items.filter((i) => i.locationId === 'loc-main' && i.productId === l.productId && i.status === 'in_stock' && i.expiration > today).slice(0, l.qty).map((i) => i.id))
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st1', bulk, itemIds: vials, replenishmentId: id })
    s = syncOpenRestocks(s)
    expect(s.replenishments.find((r) => r.id === id)!.status).toBe('filled')
  })

  it('a request no longer needed (counted back at par, no transfer) is cancelled', () => {
    let s = createSeed()
    s = transfer(s, { requestId: rid(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: 'loc-st2', bulk: [{ productId: 'prod-iv16', qty: 15 }], itemIds: [] })
    s = { ...s, stock: s.stock.map((x) => (x.locationId === 'loc-st2' && x.productId !== 'prod-iv16' ? { ...x, max: 0 } : x)) }
    s = requestRestockNow(s, ADMIN, 'loc-st2')
    s = manualCount(s, { requestId: rid(), employeeId: MEDIC, locationId: 'loc-st2', counts: [{ productId: 'prod-iv16', qty: 20 }] })
    s = syncOpenRestocks(s)
    expect(s.replenishments.at(-1)!.status).toBe('cancelled')
  })
})

import { createFixtureTraining as createTrainingData } from './fixture'
import { syncOpenRestocks as sync } from './schedule'

describe('training data (fresh at every sign-in)', () => {
  it('has open requests, partly stocked stations and a count due', () => {
    const s = sync(createTrainingData())
    const open = s.replenishments.filter((r) => r.status === 'open')
    expect(open.filter((r) => r.checkoffId === null && r.sourceLocationId === 'loc-main').map((r) => r.locationId).sort()).toEqual(['loc-st1', 'loc-st2'])
    expect(s.checkoffs).toEqual([]) // every MICU starts "Not done today"
    expect(open.some((r) => r.checkoffId)).toBe(false)
    expect(onHand(s, 'loc-st1', 'prod-iv16')).toBe(12)
    expect(open.find((r) => r.locationId === 'loc-st1' && r.checkoffId === null)!.lines.find((l) => l.productId === 'prod-iv16')!.qty).toBe(8)
    expect(countDue(s, 'loc-st1')).toBe(todayLocal())
  })
})
