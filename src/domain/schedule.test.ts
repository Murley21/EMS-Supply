import { describe, expect, it } from 'vitest'
import { manualCount, transfer } from './ops'
import { onHand } from './queries'
import { countDue, defaultSchedule, latestDue, nextDue, requestRestockNow, restockLines, runSchedules, saveRestockSettings, type StationSchedule } from './schedule'
import { createSeed } from './seed'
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
