// Saved reports — Administration → Records (owner 2026-12-08: "generate reports for daily unit checks, expiration
// date audits, inventory transfers and have them saved in a records location under admin").
// A record is a SNAPSHOT made the moment the work is finished: names, counts and dates are copied in, so it never
// changes afterwards. Made centrally (`addNewRecords`, run after every api call) so no screen can forget one.
// Later: the same records are what gets e-mailed (needs a sending service + the owner's OK).

import { can } from './permissions'
import { needsReplacing } from './checkoff'
import { addDays, fmtDate, newId, todayLocal } from './util'
import type { Checkoff, DbState, ID, RecordRow, ReportRecord, Transaction } from './types'
import type { DrugAuditRecord } from './drugAudit'

export const FIX_REASON = 'Count fixed during a transfer'
const STATUS: Record<string, string> = { ok: 'OK', short: 'Short', missing: 'Missing', expired: 'Expired', damaged: 'Damaged' }

const nameOf = (s: DbState, id: ID | null | undefined) => (id ? s.employees.find((e) => e.id === id)?.name ?? 'Unknown' : 'Unknown')
const placeOf = (s: DbState, id: ID | null | undefined) => (id ? s.locations.find((l) => l.id === id)?.name ?? 'Unknown' : '—')
const productName = (s: DbState, id: ID) => s.products.find((p) => p.id === id)?.name ?? 'Unknown supply'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "14 min" / "1 h 05 min" between two ISO times ('' when unknown). */
export function duration(from?: string, to?: string): string {
  if (!from || !to) return ''
  const m = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

/** Things added at the end of a list since `prev` (nothing when the list was replaced, e.g. the training reset). */
function appended<T extends { id: ID }>(prev: T[] | undefined, next: T[] | undefined): T[] {
  const p = prev ?? [], n = next ?? []
  if (p.length && n[0]?.id !== p[0]?.id) return []
  const seen = new Set(p.map((x) => x.id))
  return n.filter((x) => !seen.has(x.id))
}

function base(s: DbState, kind: ReportRecord['kind'], sourceId: ID, at: string, employeeId: ID, locationIds: ID[]): Omit<ReportRecord, 'title' | 'summary' | 'facts' | 'tables'> {
  return { id: newId(), kind, sourceId, at, employeeId, by: nameOf(s, employeeId), locationIds, seenBy: [employeeId] }
}

export function checkoffRecord(s: DbState, c: Checkoff): ReportRecord {
  const unit = placeOf(s, c.locationId)
  const where = (l: Checkoff['lines'][number]) => [l.area, l.sectionName].filter(Boolean).join(' · ')
  const problems = c.lines.filter((l) => l.status !== 'ok' || l.damaged || l.note)
  const row = (l: Checkoff['lines'][number]): RecordRow => ({
    cells: [where(l), productName(s, l.productId), String(l.par), String(l.found), `${STATUS[l.status] ?? l.status}${l.damaged && l.status !== 'damaged' ? ', damaged' : ''}${l.note ? ` — ${l.note}` : ''}`],
    ...(l.status === 'ok' && !l.damaged ? {} : { tone: l.status === 'short' ? 'warn' : 'bad' }),
  })
  const r = c.replenishmentId ? s.replenishments.find((x) => x.id === c.replenishmentId) : undefined
  const tables: ReportRecord['tables'] = []
  if (problems.length) tables.push({ title: 'Problems found', columns: ['Compartment', 'Supply', 'Par', 'Found', 'Status'], rows: problems.map(row) })
  if (r && r.status === 'open' && r.lines.length) tables.push({ title: `Requested from ${placeOf(s, r.sourceLocationId)}`, columns: ['Supply', 'Qty'], rows: r.lines.map((l) => ({ cells: [productName(s, l.productId), String(l.qty)] })) })
  tables.push({ title: 'Everything checked', columns: ['Compartment', 'Supply', 'Par', 'Found', 'Status'], rows: c.lines.map(row) })
  const took = duration(c.startedAt, c.completedAt)
  return {
    ...base(s, 'checkoff', c.id, c.completedAt, c.employeeId, [c.locationId]),
    title: `${unit} daily check`,
    summary: `${plural(c.lines.length, 'line')} checked · ${problems.length ? plural(problems.length, 'problem') : 'no problems'}${r && r.status === 'open' ? ` · ${plural(r.lines.length, 'supply', 'supplies')} requested` : ''}`,
    facts: [['Unit', unit], ['Done by', `${nameOf(s, c.employeeId)}${c.signature ? ` (signed "${c.signature}")` : ''}`], ...(took ? [['Time taken', took] as [string, string]] : []), ...(c.notes ? [['Notes', c.notes] as [string, string]] : [])],
    tables,
  }
}

export function drugAuditRecord(s: DbState, a: DrugAuditRecord, today = todayLocal()): ReportRecord {
  const unit = placeOf(s, a.locationId)
  const dated = new Set(a.itemIds ?? [])
  const items = s.items.filter((i) => dated.has(i.id))
  items.sort((x, y) => productName(s, x.productId).localeCompare(productName(s, y.productId)) || x.expiration.localeCompare(y.expiration))
  const tone = (exp: string): RecordRow['tone'] => (needsReplacing(exp, today) ? 'bad' : exp <= addDays(today, 31) ? 'warn' : undefined)
  const label = (exp: string) => (needsReplacing(exp, today) ? 'EXPIRED / replace' : exp <= addDays(today, 31) ? 'Expires within a month' : '')
  // vials of each drug on the unit that got no date on this audit
  const onUnit = s.items.filter((i) => i.locationId === a.locationId && i.status === 'in_stock' && s.products.find((p) => p.id === i.productId)?.tracking === 'individual' && !s.products.find((p) => p.id === i.productId)?.controlled)
  const missed = new Map<ID, number>()
  for (const i of onUnit) if (!dated.has(i.id)) missed.set(i.productId, (missed.get(i.productId) ?? 0) + 1)
  const tables: ReportRecord['tables'] = []
  const bad = items.filter((i) => tone(i.expiration))
  if (bad.length) tables.push({ title: 'Expired or expiring soon', columns: ['Drug', 'Expiration', ''], rows: bad.map((i) => ({ cells: [productName(s, i.productId), fmtDate(i.expiration), label(i.expiration)], tone: tone(i.expiration) })) })
  if (a.itemIds) tables.push({ title: 'Every medication checked', columns: ['Drug', 'Expiration', ''], rows: items.map((i) => ({ cells: [productName(s, i.productId), fmtDate(i.expiration), label(i.expiration)], ...(tone(i.expiration) ? { tone: tone(i.expiration) } : {}) })) })
  if (a.itemIds && missed.size) tables.push({ title: 'Not checked on this audit', columns: ['Drug', 'How many'], rows: [...missed].sort((x, y) => productName(s, x[0]).localeCompare(productName(s, y[0]))).map(([pid, n]) => ({ cells: [productName(s, pid), String(n)], tone: 'warn' })) })
  const took = duration(a.startedAt, a.at)
  const nBad = a.itemIds ? items.filter((i) => tone(i.expiration) === 'bad').length : a.expired
  const nSoon = items.filter((i) => tone(i.expiration) === 'warn').length
  return {
    ...base(s, 'drug_audit', a.id, a.at, a.employeeId, [a.locationId]),
    title: `${unit} expiration audit`,
    summary: `${a.checked} of ${a.vials} meds checked · ${nBad ? `${nBad} expired` : 'none expired'}${nSoon ? ` · ${nSoon} expire within a month` : ''}${a.added ? ` · ${a.added} extra found` : ''}`,
    facts: [['Unit', unit], ['Done by', nameOf(s, a.employeeId)], ...(took ? [['Time taken', took] as [string, string]] : []), ['Meds checked', `${a.checked} of ${a.vials}${a.setAll ? ` (${a.setAll} with "Set all")` : ''}`], ['Expired (replace now)', String(nBad)], ['Expire within a month', String(nSoon)], ...(a.added ? [['Extra meds found and added', String(a.added)] as [string, string]] : [])],
    tables,
  }
}

/** A transfer; `fixes` = counts the same person fixed in the sending closet just before it (`fixCountForTransfer`). */
export function transferRecord(s: DbState, t: Transaction, fixes: Transaction[] = []): ReportRecord {
  const from = s.locations.find((l) => l.id === t.fromLocationId), to = s.locations.find((l) => l.id === t.toLocationId)
  const total = t.lines.reduce((n, l) => n + l.qty, 0)
  const exps = (itemIds: ID[]) => {
    const dates = itemIds.map((id) => s.items.find((i) => i.id === id)?.expiration ?? '')
    const by = new Map<string, number>()
    for (const d of dates) by.set(d, (by.get(d) ?? 0) + 1)
    return [...by].sort((x, y) => (x[0] || '9').localeCompare(y[0] || '9')).map(([d, n]) => `${d ? fmtDate(d) : 'not entered'}${n > 1 ? ` ×${n}` : ''}`).join(', ')
  }
  const tables: ReportRecord['tables'] = [{ title: 'What was moved', columns: ['Supply', 'Qty', 'Expiration'], rows: t.lines.map((l) => ({ cells: [productName(s, l.productId), String(l.qty), l.itemIds.length ? exps(l.itemIds) : ''] })) }]
  const fixLines = fixes.flatMap((f) => f.lines.map((l) => ({ cells: [productName(s, l.productId), `+${l.qty}`], tone: 'warn' as const })))
  if (fixLines.length) tables.push({ title: `Counts fixed in ${from?.name ?? 'the supply room'} during this transfer`, columns: ['Supply', 'Added to the count'], rows: fixLines })
  const stationFill = !!from?.restricted && to?.kind === 'closet'
  const r = s.replenishments.find((x) => x.transferIds?.includes(t.id))
  return {
    ...base(s, 'transfer', t.id, t.at, t.employeeId, [t.fromLocationId, t.toLocationId].filter((x): x is ID => !!x)),
    title: stationFill ? `${to!.name} supply room restocked` : `${from?.name ?? '?'} → ${to?.name ?? '?'}`,
    summary: `${plural(total, 'item')} · ${plural(t.lines.length, 'supply', 'supplies')}${fixLines.length ? ` · ${plural(fixLines.length, 'count')} fixed` : ''}`,
    facts: [['From', from?.name ?? '?'], ['To', to?.name ?? '?'], ['Done by', nameOf(s, t.employeeId)], ...(r ? [['For', `${placeOf(s, r.locationId)} supply request`] as [string, string]] : []), ...(t.reason ? [['Note', t.reason] as [string, string]] : [])],
    tables,
    ...(stationFill ? { alert: true } : {}),
  }
}

/** Makes the records for every checkoff, drug audit and transfer finished between `prev` and `next`. */
export function addNewRecords(prev: DbState, next: DbState): DbState {
  if (next === prev) return next
  const made: ReportRecord[] = []
  for (const c of appended(prev.checkoffs, next.checkoffs)) made.push(checkoffRecord(next, c))
  for (const a of appended(prev.drugAudits, next.drugAudits)) made.push(drugAuditRecord(next, a))
  const newTx = appended(prev.transactions, next.transactions)
  for (const t of newTx) {
    if (t.type !== 'transfer') continue
    // counts fixed in the sending closet by the same person since their last transfer out of it (at most 3 hours back)
    const earlier = next.transactions.filter((x) => x.type === 'transfer' && x.employeeId === t.employeeId && x.fromLocationId === t.fromLocationId && x.at < t.at && x.id !== t.id)
    const since = earlier.length ? earlier[earlier.length - 1].at : ''
    const fixes = next.transactions.filter((x) => x.reason === FIX_REASON && x.employeeId === t.employeeId && x.toLocationId === t.fromLocationId && x.at <= t.at && x.at > since && Date.parse(t.at) - Date.parse(x.at) < 3 * 3600_000)
    made.push(transferRecord(next, t, fixes))
  }
  if (!made.length) return next
  return { ...next, records: [...(next.records ?? []), ...made] }
}

/** Records the person may see (admin, supply manager, FTO) — newest first. */
export function visibleRecords(s: DbState, employeeId: ID): ReportRecord[] {
  const e = s.employees.find((x) => x.id === employeeId)
  if (!e || !can(e.role, 'records.view')) return []
  return [...(s.records ?? [])].reverse()
}

/**
 * Drug expiration audit reports (owner 2026-12-31: "Give me a way to view the drug date audit report"), newest first;
 * only for people who may see Records. locationId narrows to one unit.
 */
export function drugAuditReports(s: DbState, employeeId: ID, locationId?: ID): ReportRecord[] {
  return visibleRecords(s, employeeId).filter((r) => r.kind === 'drug_audit' && (!locationId || r.locationIds.includes(locationId)))
}

/** Station supply room restocks this person hasn't opened yet (red badge on Administration / Records). */
export const unseenAlerts = (s: DbState, employeeId: ID) => visibleRecords(s, employeeId).filter((r) => r.alert && !r.seenBy.includes(employeeId))

/** The person opened a record (clears its NEW badge for them). Records are never otherwise changed. */
export function markRecordSeen(prev: DbState, employeeId: ID, recordId: ID): DbState {
  const r = prev.records?.find((x) => x.id === recordId)
  if (!r || r.seenBy.includes(employeeId)) return prev
  return { ...prev, records: prev.records!.map((x) => (x.id === recordId ? { ...x, seenBy: [...x.seenBy, employeeId] } : x)) }
}

/** The saved records survive the training reset (like finished drug audits). */
export function keepRecords(fresh: DbState, old: DbState | null | undefined): DbState {
  return old?.records?.length ? { ...fresh, records: old.records.map((r) => ({ ...r })) } : fresh
}

/** A record as CSV text (paste into Excel / Google Sheets). */
export function recordCsv(r: ReportRecord, when: string): string {
  const q = (c: string) => `"${c.replace(/"/g, '""')}"`
  const lines: string[][] = [[r.title], ['Finished', when], ...r.facts.map(([k, v]) => [k, v])]
  for (const t of r.tables) lines.push([], [t.title], t.columns, ...t.rows.map((x) => x.cells))
  return lines.map((l) => l.map(q).join(',')).join('\n')
}
