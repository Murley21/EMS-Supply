// MONTHLY DRUG EXPIRATION AUDIT for MICUs (owner 2026-12-07).
// "We need to make a monthly drug expiration audit for the MICUs to be performed on the last day of this week.
//  This needs to be something that can be turned off and on somewhere in admin. The drugs are to be scanned with a
//  barcode scanner. An option should be available to set all of one type of drug to the first drug date."
//
// Settings (Administration → Drug expiration audit): on/off + the first audit date (default: the last day of this
// week, Saturday). After that it is due every month on the same day. Each MICU's audit is shown on its Daily
// Checkoffs card. An audit counts for a due date when it is done in the 7 days before it, or any time after it
// (until the 7 days before the next one).
import { can } from './permissions'
import { OpError } from './ops'
import type { DbState, ID } from './types'
import { addDays, addMonths, newId, todayLocal } from './util'

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d)

export interface DrugAuditSettings {
  on: boolean
  start: string // first audit date (YYYY-MM-DD); then monthly on the same day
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

/** Last day of the current week (Saturday). */
export function endOfThisWeek(today = todayLocal()): string {
  const [y, m, d] = today.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 Sun … 6 Sat
  return addDays(today, 6 - dow)
}

export function drugAuditSettings(s: DbState, today = todayLocal()): DrugAuditSettings {
  return s.drugAuditSettings ?? { on: false, start: endOfThisWeek(today) }
}

export const EARLY_DAYS = 7 // an audit up to 7 days before the due date counts for it

/**
 * Where a MICU stands: the due date it is working toward and whether that one is done.
 * Only the current due date counts (a missed month doesn't pile up).
 */
export function drugAuditStatus(s: DbState, locationId: ID, today = todayLocal()): { on: boolean; due: string; done?: DrugAuditRecord; overdue: boolean; daysLeft: number; next: string } | null {
  const set = drugAuditSettings(s, today)
  if (!set.on || !isDate(set.start)) return null
  // current due date: the latest one on or before today (or the first one when it's still ahead)
  let k = 0
  while (addMonths(set.start, k + 1) <= today) k++
  const audits = (s.drugAudits ?? []).filter((a) => a.locationId === locationId)
  const doneFor = (kk: number) => {
    const from = addDays(addMonths(set.start, kk), -EARLY_DAYS)
    const to = addDays(addMonths(set.start, kk + 1), -EARLY_DAYS)
    return audits.filter((a) => a.date >= from && a.date < to).at(-1)
  }
  const days = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86400000)
  const due = addMonths(set.start, k)
  const cur = doneFor(k)
  if (cur) {
    // done for this month; within 7 days of the next one, show that one instead
    const next = addMonths(set.start, k + 1)
    if (days(next) <= EARLY_DAYS) return { on: true, due: next, done: doneFor(k + 1), overdue: false, daysLeft: days(next), next: addMonths(set.start, k + 2) }
    return { on: true, due, done: cur, overdue: false, daysLeft: days(due), next }
  }
  return { on: true, due, overdue: due < today, daysLeft: days(due), next: addMonths(set.start, k + 1) }
}

/** Administrator: turn the audit on/off and choose the first audit date. */
export function saveDrugAuditSettings(prev: DbState, employeeId: ID, next: DrugAuditSettings): DbState {
  const e = prev.employees.find((x) => x.id === employeeId && x.active)
  if (!e || !can(e.role, 'locations.manage')) throw new OpError('Only administrators can change the drug audit.')
  if (!isDate(next.start)) throw new OpError('Choose the first audit date.')
  const s = structuredClone(prev)
  s.drugAuditSettings = { on: !!next.on, start: next.start }
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId, action: 'drugaudit.settings', detail: `Monthly drug expiration audit ${next.on ? `ON, first ${next.start}, then monthly` : 'OFF'}` })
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
