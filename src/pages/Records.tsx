import { useEffect, useState } from 'react'
import { api, useCan, useDb, useMe } from '../api/store'
import { recordCsv, unseenAlerts, visibleRecords } from '../domain/records'
import type { RecordKind, ReportRecord } from '../domain/types'
import { fmtDateTime } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, Empty, Icon, inputCls, PageHeader, toast } from '../ui/kit'
import { Tabs, useTab } from '../ui/Tabs'

/**
 * Administration → Records (owner 2026-12-08): every finished daily unit check, expiration audit and transfer is
 * saved here as a report that can't be changed. Admin, supply manager and FTO only (`records.view`).
 * A station supply room restocked from Main shows as NEW (red badge) until opened — the "bean counter" alert.
 */
const KINDS: { id: RecordKind; label: string }[] = [
  { id: 'checkoff', label: 'Daily unit checks' },
  { id: 'drug_audit', label: 'Expiration audits' },
  { id: 'transfer', label: 'Transfers' },
]
const fullTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const localDay = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function RecordsList() {
  const db = useDb()
  const me = useMe()
  const canView = useCan('records.view')
  const [kind, setKind] = useTab<RecordKind>('records', 'checkoff')
  const [unit, setUnit] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  if (!canView) return <Empty icon="lock" title="Records are for administrators, supply managers and FTOs" />
  const all = visibleRecords(db, me.id)
  const alerts = unseenAlerts(db, me.id)
  const isNew = (r: ReportRecord) => !!r.alert && !r.seenBy.includes(me.id)
  const shown = all.filter((r) => r.kind === kind && (!unit || r.locationIds.includes(unit)) && (!from || localDay(r.at) >= from) && (!to || localDay(r.at) <= to))
  const places = db.locations.filter((l) => !l.archived && all.some((r) => r.kind === kind && r.locationIds.includes(l.id)))
  return (
    <div className="space-y-4">
      {alerts.length > 0 && (
        <Card className="space-y-2 bg-red-50 p-4 ring-red-300 dark:bg-red-950/40">
          {alerts.map((r) => (
            <button key={r.id} onClick={() => go(`record-${r.id}`)} className="flex w-full items-center gap-3 text-left">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-red-700 text-white"><Icon name="truck" className="size-5" /></span>
              <span className="flex-1"><b className="block">{r.title}</b><span className="text-sm text-slate-600 dark:text-slate-300">{fmtDateTime(r.at)} by {r.by} — tap to see what was delivered</span></span>
              <Icon name="chevron" className="size-5 text-slate-400" />
            </button>
          ))}
        </Card>
      )}
      <Tabs value={kind} onChange={(k) => { setKind(k); setUnit('') }} tabs={KINDS.map((k) => ({ id: k.id, label: k.label, count: k.id === 'transfer' ? alerts.length : undefined }))} />
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-sm font-semibold">Unit / room
          <select aria-label="Unit or room" className={`${inputCls} mt-1`} value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">All</option>
            {places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">From<input aria-label="From date" type="date" className={`${inputCls} mt-1`} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="block text-sm font-semibold">To<input aria-label="To date" type="date" className={`${inputCls} mt-1`} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {shown.length === 0 ? (
        <Card><Empty icon="clipboard" title="No records yet">{all.some((r) => r.kind === kind) ? 'Nothing matches these filters.' : 'A report is saved here automatically every time one is finished.'}</Empty></Card>
      ) : (
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id}>
              <button onClick={() => go(`record-${r.id}`)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-800 dark:hover:bg-slate-800/50">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><b className="text-lg">{r.title}</b>{isNew(r) && <Badge tone="red">NEW</Badge>}</span>
                  <span className="block text-sm text-slate-500">{fmtDateTime(r.at)} · {r.by}</span>
                  <span className="block text-sm">{r.summary}</span>
                </span>
                <Icon name="chevron" className="size-5 text-slate-400" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">Saved reports can't be changed or deleted. E-mailing them out comes later, with the online database.</p>
    </div>
  )
}

const ROW_TONE = { bad: 'bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200', warn: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200' }

export function RecordView({ id }: { id: string }) {
  const db = useDb()
  const me = useMe()
  const canView = useCan('records.view')
  const r = canView ? db.records?.find((x) => x.id === id) : undefined
  const unseen = !!r && !r.seenBy.includes(me.id)
  useEffect(() => { if (unseen) api.markRecordSeen(id) }, [unseen, id])
  if (!r) return <div><PageHeader back={() => goBack('admin-records')} title="Record" /><Card><Empty icon="clipboard" title="Record not found" /></Card></div>
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recordCsv(r, fullTime(r.at)))
      toast('Copied — paste into Excel or Google Sheets')
    } catch {
      toast('Copy was blocked by the browser.', 'err')
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader back={() => goBack('admin-records')} title={r.title} subtitle="Records" actions={<><Button icon="copy" onClick={copy}>Copy for Excel</Button><Button icon="clipboard" onClick={() => window.print()}>Print / Save as PDF</Button></>} />
      <div className="print-area space-y-4 bg-white text-slate-900 dark:bg-transparent dark:text-inherit">
        <div className="hidden print:block"><h1 className="text-2xl font-bold">{r.title}</h1><p className="text-sm">MurleyTrac · fictional demonstration data</p></div>
        <Card className="p-4">
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
            <dt className="font-semibold text-slate-500">Finished</dt><dd>{fullTime(r.at)}</dd>
            {r.facts.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold text-slate-500">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Card>
        {r.tables.map((t) => (
          <Card key={t.title} className="overflow-x-auto">
            <h2 className="px-3 pt-3 text-lg font-bold">{t.title} <span className="text-sm font-normal text-slate-500">({t.rows.length})</span></h2>
            <table className="mt-2 w-full text-sm">
              <thead className="bg-slate-100 text-left dark:bg-slate-800"><tr>{t.columns.map((c, i) => <th key={i} className="px-3 py-2">{c}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {t.rows.map((row, i) => <tr key={i} className={row.tone ? ROW_TONE[row.tone] : ''}>{row.cells.map((c, j) => <td key={j} className="px-3 py-1.5">{c}</td>)}</tr>)}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
    </div>
  )
}
