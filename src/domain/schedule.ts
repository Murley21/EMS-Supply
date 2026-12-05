import { OpError } from './ops'
import { can } from './permissions'
import { onHand } from './queries'
import type { DbState, ID, Location } from './types'
import { addDays, daysUntil, newId, todayLocal } from './util'

// Scheduled restock of the station supply closets from Main Inventory (owner request 2026-12-05).
// Every X days a station asks Main Inventory for everything needed to get back up to par.
// A separate, optional count reminder every Y days asks the station to do a manual count
// (departments differ: some count weekly, some between refills, some never).

export const MAIN_ID = 'loc-main'
export const SYSTEM_ID = 'system' // "employee" recorded on automatic requests

export interface RepeatRule {
  on: boolean
  everyDays: number
  start: string // YYYY-MM-DD, first due date
}
export interface StationSchedule {
  restock: RepeatRule
  count: RepeatRule
}
export interface RestockSettings {
  /** true: one schedule for every station closet; false: each station has its own. */
  sameForAll: boolean
  all: StationSchedule
  perLocation: Record<ID, StationSchedule>
  /** Last scheduled due date already turned into a request, per station. */
  lastRestock: Record<ID, string>
}

export function defaultSchedule(today = todayLocal()): StationSchedule {
  return { restock: { on: false, everyDays: 14, start: today }, count: { on: false, everyDays: 14, start: addDays(today, 7) } }
}

export function defaultSettings(today = todayLocal()): RestockSettings {
  return { sameForAll: true, all: defaultSchedule(today), perLocation: {}, lastRestock: {} }
}

/** Station supply closets: every unrestricted, active closet (Station 1, Station 2, …). */
export const stationClosets = (s: DbState): Location[] => s.locations.filter((l) => l.kind === 'closet' && !l.restricted && !l.archived)

export const isStationCloset = (l: Location | undefined) => !!l && l.kind === 'closet' && !l.restricted

export function settingsOf(s: DbState): RestockSettings {
  return s.restock ?? defaultSettings()
}

export function scheduleFor(s: DbState, locationId: ID): StationSchedule {
  const st = settingsOf(s)
  return st.sameForAll ? st.all : st.perLocation[locationId] ?? st.all
}

/** Most recent due date on or before today, or null if none yet / turned off. */
export function latestDue(rule: RepeatRule, today = todayLocal()): string | null {
  if (!rule.on || rule.everyDays < 1 || !rule.start || rule.start > today) return null
  const elapsed = -daysUntil(rule.start, today)
  return addDays(rule.start, Math.floor(elapsed / rule.everyDays) * rule.everyDays)
}

/** Next due date strictly after today (for display). */
export function nextDue(rule: RepeatRule, today = todayLocal()): string | null {
  if (!rule.on || rule.everyDays < 1 || !rule.start) return null
  const last = latestDue(rule, today)
  return last ? addDays(last, rule.everyDays) : rule.start
}

/** The date to show as "next": today if due today and not yet handled (doneThrough), else the next date. */
export function upcoming(rule: RepeatRule, doneThrough: string, today = todayLocal()): string | null {
  const last = latestDue(rule, today)
  if (last === today && doneThrough < today) return today
  return nextDue(rule, today)
}

/** Everything a station needs from Main Inventory to get back up to par. */
export function restockLines(s: DbState, locationId: ID): { productId: ID; qty: number }[] {
  return s.stock
    .filter((st) => st.locationId === locationId && st.max > 0)
    .map((st) => {
      const p = s.products.find((x) => x.id === st.productId)
      if (!p || p.archived || p.controlled) return null
      const need = st.max - onHand(s, locationId, p.id)
      return need > 0 ? { productId: p.id, qty: need } : null
    })
    .filter((x) => x !== null)
}

/** Date of the scheduled count that is due and not yet done at this station, or null. */
export function countDue(s: DbState, locationId: ID, today = todayLocal()): string | null {
  const due = latestDue(scheduleFor(s, locationId).count, today)
  if (!due) return null
  const done = s.transactions.some((t) => t.reason === 'Manual count' && (t.fromLocationId === locationId || t.toLocationId === locationId) && todayLocal(new Date(t.at)) >= due)
  return done ? null : due
}

/** Creates (or refreshes) the open scheduled request for a station. Mutates s. */
function placeRequest(s: DbState, locationId: ID, employeeId: ID, note: string): boolean {
  const lines = restockLines(s, locationId)
  const open = s.replenishments.find((r) => r.status === 'open' && r.locationId === locationId && r.sourceLocationId === MAIN_ID && r.checkoffId === null)
  if (open) {
    open.lines = lines // refresh to what is needed now
    open.createdAt = new Date().toISOString()
    return true
  }
  if (!lines.length) return false
  s.replenishments.push({ id: newId(), locationId, employeeId, createdAt: new Date().toISOString(), checkoffId: null, sourceLocationId: MAIN_ID, lines, status: 'open', closedAt: null, closedBy: null, note })
  return true
}

/**
 * Turns due schedules into restock requests. Pure: returns the SAME object when nothing is due,
 * so callers can skip saving. Only the latest due date counts (no backlog of old requests).
 */
export function runSchedules(prev: DbState, today = todayLocal()): DbState {
  const due = stationClosets(prev)
    .map((l) => ({ l, d: latestDue(scheduleFor(prev, l.id).restock, today) }))
    .filter(({ l, d }) => d && (settingsOf(prev).lastRestock[l.id] ?? '') < d)
  if (!due.length) return prev
  const s = structuredClone(prev)
  s.restock = structuredClone(settingsOf(prev))
  for (const { l, d } of due) {
    const made = placeRequest(s, l.id, SYSTEM_ID, 'Scheduled restock')
    s.restock.lastRestock[l.id] = d!
    s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: SYSTEM_ID, action: 'restock.scheduled', detail: `${l.name}: ${made ? 'request to Main Inventory' : 'already at par, nothing requested'} (due ${d})` })
  }
  return s
}

/**
 * Keeps open station restock requests in step with the station's real numbers (owner request
 * 2026-12-05): each one always asks for par − on hand, so a manual count or a transfer updates it.
 * When nothing is needed any more it closes itself: "filled" if a transfer was made for it,
 * otherwise "cancelled" (not needed). Returns the SAME object when nothing changed.
 */
export function syncOpenRestocks(prev: DbState): DbState {
  const open = prev.replenishments.filter((r) => r.status === 'open' && r.checkoffId === null && r.sourceLocationId === MAIN_ID)
  const updates = open
    .map((r) => ({ r, lines: restockLines(prev, r.locationId) }))
    .filter(({ r, lines }) => JSON.stringify(lines) !== JSON.stringify(r.lines) || lines.length === 0)
  if (!updates.length) return prev
  const s = structuredClone(prev)
  for (const { r, lines } of updates) {
    const t = s.replenishments.find((x) => x.id === r.id)!
    t.lines = lines
    if (!lines.length) {
      const filled = !!t.transferIds?.length
      Object.assign(t, { status: filled ? 'filled' : 'cancelled', closedAt: new Date().toISOString(), closedBy: SYSTEM_ID, note: filled ? t.note : 'Not needed — station back at par' })
      const name = s.locations.find((l) => l.id === t.locationId)?.name
      s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: SYSTEM_ID, action: `replenishment.${t.status}`, detail: `${name}: back at par` })
    }
  }
  return s
}

export class ScheduleError extends OpError {}

/** Save the schedule settings (Administrator). */
export function saveRestockSettings(prev: DbState, employeeId: ID, next: Omit<RestockSettings, 'lastRestock'>): DbState {
  const e = prev.employees.find((x) => x.id === employeeId)
  if (!e || !can(e.role, 'locations.manage')) throw new ScheduleError('Only administrators can change restock schedules.')
  const check = (r: RepeatRule, what: string) => {
    if (!Number.isInteger(r.everyDays) || r.everyDays < 1 || r.everyDays > 365) throw new ScheduleError(`${what}: enter a number of days from 1 to 365.`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.start)) throw new ScheduleError(`${what}: choose a start date.`)
  }
  const label = (id: ID) => prev.locations.find((l) => l.id === id)?.name ?? 'Station'
  check(next.all.restock, 'Restock')
  check(next.all.count, 'Count')
  for (const [id, sc] of Object.entries(next.perLocation)) {
    check(sc.restock, `${label(id)} restock`)
    check(sc.count, `${label(id)} count`)
  }
  const s = structuredClone(prev)
  const old = settingsOf(prev)
  s.restock = { ...structuredClone(next), lastRestock: { ...old.lastRestock } }
  // A changed restock schedule starts fresh: don't fire for a due date that already passed before today.
  for (const l of stationClosets(s)) {
    const before = JSON.stringify((old.sameForAll ? old.all : old.perLocation[l.id] ?? old.all).restock)
    const after = scheduleFor(s, l.id).restock
    if (before !== JSON.stringify(after)) {
      const d = latestDue(after)
      if (d && d < todayLocal()) s.restock.lastRestock[l.id] = d
      else delete s.restock.lastRestock[l.id]
    }
  }
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId, action: 'restock.settings', detail: next.sameForAll ? 'One schedule for all station closets' : 'Separate schedule per station' })
  return s
}

/** "Request now": makes the restock request immediately, outside the schedule. */
export function requestRestockNow(prev: DbState, employeeId: ID, locationId: ID): DbState {
  const e = prev.employees.find((x) => x.id === employeeId)
  if (!e || !can(e.role, 'locations.manage')) throw new ScheduleError('Only administrators can do this.')
  const s = structuredClone(prev)
  const l = s.locations.find((x) => x.id === locationId)
  if (!isStationCloset(l)) throw new ScheduleError('Only station supply closets restock from Main Inventory.')
  if (!placeRequest(s, locationId, employeeId, 'Restock (requested now)')) throw new ScheduleError(`${l!.name} is already at par — nothing to request.`)
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId, action: 'restock.now', detail: l!.name })
  return s
}
