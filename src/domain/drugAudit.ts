// MONTHLY DRUG EXPIRATION AUDIT for MICUs (owner 2026-12-07).
// "We need to make a monthly drug expiration audit for the MICUs to be performed on the last day of this week.
//  This needs to be something that can be turned off and on somewhere in admin. The drugs are to be scanned with a
//  barcode scanner. An option should be available to set all of one type of drug to the first drug date."
//
// OWNER CHANGE 2026-12-07: "I meant last day of the month" — the audit is due on the LAST DAY OF EVERY MONTH.
// Settings (Administration → Drug expiration audit): on/off only. `start` = the first due date (the last day of the
// month it was turned on), so months before it never show as missed. Each MICU's audit is shown on its Daily Checkoffs
// card. An audit counts for a month's due date when it is done in the 7 days before it, or after it (until the 7 days
// before the next month's).
import { can } from './permissions'
import { OpError } from './ops'
import type { DbState, ID } from './types'
import { addDays, addMonths, newId, todayLocal } from './util'

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d)

export interface DrugAuditSettings {
  on: boolean
  start: string // first due date (YYYY-MM-DD, a month's last day); then the last day of every month
}
export interface DrugAuditRecord {
  id: ID
  locationId: ID
  employeeId: ID
  at: string // ISO time
  date: string // local day it was done
  vials: number // vials on the unit in the app
  checked: number // vials with a date from this audit (scanned or "set all")
  setAll: number // of those, filled in with "Set all"
  expired: number // vials found expired / due for replacement
}
export interface DrugAuditCheck { itemId: ID; expiration: string; setAll?: boolean }

/** Last day of the month of a date. */
export function endOfMonthOf(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return `${iso.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}
/** Last day of the month n months after the month of `iso`. */
const monthEnd = (iso: string, n: number) => endOfMonthOf(addMonths(iso.slice(0, 7) + '-01', n))

export function drugAuditSettings(s: DbState, today = todayLocal()): DrugAuditSettings {
  return s.drugAuditSettings ?? { on: false, start: endOfMonthOf(today) }
}

export const EARLY_DAYS = 7 // an audit up to 7 days before the due date counts for it

/**
 * Where a MICU stands: the due date it is working toward and whether that one is done.
 * Only the current due date counts (a missed month doesn't pile up).
 */
export function drugAuditStatus(s: DbState, locationId: ID, today = todayLocal()): { on: boolean; due: string; done?: DrugAuditRecord; overdue: boolean; daysLeft: number; next: string } | null {
  const set = drugAuditSettings(s, today)
  if (!set.on || !isDate(set.start)) return null
  const first = endOfMonthOf(set.start)
  const audits = (s.drugAudits ?? []).filter((a) => a.locationId === locationId)
  // an audit counts for due date `d` when done in [d − 7 days, next month's due − 7 days)
  const doneFor = (d: string) => {
    const from = addDays(d, -EARLY_DAYS)
    const to = addDays(monthEnd(d, 1), -EARLY_DAYS)
    return audits.filter((a) => a.date >= from && a.date < to).at(-1)
  }
  const days = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86400000)
  const thisMonth = monthEnd(today, 0)
  const lastMonth = monthEnd(today, -1)
  // last 7 days of the month (or the first due date is still ahead): this month's audit
  if (days(thisMonth) <= EARLY_DAYS || lastMonth < first) {
    const due = thisMonth < first ? first : thisMonth
    return { on: true, due, done: doneFor(due), overdue: false, daysLeft: days(due), next: monthEnd(due, 1) }
  }
  // earlier in the month: last month's audit, if it wasn't done it's overdue (only last month counts — no pile-up)
  const done = doneFor(lastMonth)
  return { on: true, due: lastMonth, done, overdue: !done, daysLeft: days(lastMonth), next: thisMonth }
}

/** Administrator: turn the audit on/off. Turning it on starts with this month's last day. */
export function saveDrugAuditSettings(prev: DbState, employeeId: ID, next: DrugAuditSettings): DbState {
  const e = prev.employees.find((x) => x.id === employeeId && x.active)
  if (!e || !can(e.role, 'locations.manage')) throw new OpError('Only administrators can change the drug audit.')
  if (!isDate(next.start)) throw new OpError('Choose the first audit date.')
  const s = structuredClone(prev)
  const start = endOfMonthOf(next.start)
  s.drugAuditSettings = { on: !!next.on, start }
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId, action: 'drugaudit.settings', detail: `Monthly drug expiration audit ${next.on ? `ON, first ${start}, then the last day of every month` : 'OFF'}` })
  return s
}

/**
 * Finish a MICU's drug audit: the dates read from the vials replace the records. Vials that weren't
 * scanned keep their old date (and are counted as not checked).
 */
export function completeDrugAudit(prev: DbState, employeeId: ID, locationId: ID, checks: DrugAuditCheck[], today = todayLocal()): DbState {
  const e = prev.employees.find((x) => x.id === employeeId && x.active)
  if (!e || !can(e.role, 'checkoff.perform')) throw new OpError('You do not have permission to do that.')
  const loc = prev.locations.find((l) => l.id === locationId && !l.archived)
  if (!loc || loc.kind !== 'ambulance') throw new OpError('The drug audit is for MICUs only.')
  if (!checks.length) throw new OpError('Scan at least one vial.')
  const s = structuredClone(prev)
  const vials = s.items.filter((i) => i.locationId === locationId && i.status === 'in_stock' && s.products.find((p) => p.id === i.productId)?.tracking === 'individual')
  const seen = new Set<ID>()
  let expired = 0
  for (const c of checks) {
    const it = vials.find((i) => i.id === c.itemId)
    if (!it) throw new OpError('A vial on this audit is no longer on the unit. Start the audit again.')
    if (seen.has(it.id)) throw new OpError('A vial was checked twice.')
    if (!isDate(c.expiration)) throw new OpError('Every checked vial needs its expiration date.')
    seen.add(it.id)
    it.expiration = c.expiration
    if (c.expiration <= addDays(today, 1)) expired++
  }
  const rec: DrugAuditRecord = { id: newId(), locationId, employeeId, at: new Date().toISOString(), date: today, vials: vials.length, checked: checks.length, setAll: checks.filter((c) => c.setAll).length, expired }
  s.drugAudits = [...(s.drugAudits ?? []), rec]
  s.audit.push({ id: newId(), at: rec.at, employeeId, action: 'drugaudit.done', detail: `${loc.name} drug expiration audit: ${rec.checked} of ${rec.vials} vials checked (${rec.setAll} by "Set all"), ${expired} expired / expiring` })
  return s
}
