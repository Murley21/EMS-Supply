import { useState } from 'react'
import { api, backendInfo, useCan, useDb, useMe } from '../api/store'
import { ROLE_PERMISSIONS } from '../domain/permissions'
import { ROLE_LABELS, type Role } from '../domain/types'
import { addMonths, fmtDate, fmtDateTime, todayLocal } from '../domain/util'
import { go, goBack } from '../router'
import { RestockScheduleCard } from './RestockSchedule'
import { drugAuditSettings, endOfMonthOf } from '../domain/drugAudit'
import { RecordsList } from './Records'
import { drugAuditReports, unseenAlerts } from '../domain/records'
import { Badge as Pill, Button, Card, ConfirmDialog, done, Icon, inputCls, PageHeader } from '../ui/kit'

/**
 * Administration (owner 2026-12-06: unclutter) = a short list of buttons; each option is its own page
 * (`#units`, `#catalog`, `#admin-restock`, `#admin-people`, `#admin-audit`, `#admin-data`), Back returns here.
 */
const OPTIONS: { route: string; icon: string; title: string; sub: string }[] = [
  { route: 'admin-records', icon: 'clipboard', title: 'Records', sub: 'Saved reports of every daily unit check, expiration audit and transfer.' },
  { route: 'units', icon: 'closet', title: 'Rooms / Units', sub: 'Add or rename supply rooms and MICUs, open a shelf layout.' },
  { route: 'admin-restock', icon: 'clock', title: 'Scheduled restock', sub: 'How often stations restock from Main Inventory, count reminders.' },
  { route: 'admin-drug-audit', icon: 'flask', title: 'Drug expiration audit', sub: 'Monthly scan of every drug on the MICUs: turn on or off, and view the audit reports.' },
  { route: 'catalog', icon: 'box', title: 'Supply list', sub: 'Add a new supply or fix its name or barcode.' },
  { route: 'admin-people', icon: 'user', title: 'Employees & roles', sub: 'Who has which role, and what each role can do.' },
  { route: 'admin-audit', icon: 'clipboard', title: 'Audit log', sub: 'Every setting change, with who and when.' },
  { route: 'admin-data', icon: 'gear', title: 'Data storage', sub: 'Where the data is kept; reset the test data.' },
]

export default function AdminPage({ route = 'admin' }: { route?: string }) {
  const me = useMe()
  const canLoc = useCan('locations.manage')
  const canRecords = useCan('records.view')
  const db = useDb()
  const alerts = unseenAlerts(db, me.id).length
  const sub = OPTIONS.find((o) => o.route === route)
  if (sub) {
    return (
      <div className="space-y-6">
        <PageHeader back={() => goBack('admin')} title={sub.title} subtitle="Administration" />
        {route === 'admin-records' && <RecordsList />}
        {route === 'admin-restock' && <RestockScheduleCard />}
        {route === 'admin-drug-audit' && <DrugAuditSettingsCard />}
        {route === 'admin-people' && <People />}
        {route === 'admin-audit' && <Audit />}
        {route === 'admin-data' && <DataStorage />}
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Administration" subtitle={`Signed in as ${me.name} (${ROLE_LABELS[me.role]})`} />
      {!canLoc && <Card className="bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">Most settings require the Administrator role.</Card>}
      <ul className="space-y-2">
        {OPTIONS.filter((o) => o.route !== 'admin-records' || canRecords).map((o) => (
          <li key={o.route}>
            <button onClick={() => go(o.route)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-800 dark:hover:bg-slate-800/50">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"><Icon name={o.icon} className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-lg font-bold">{o.title}{o.route === 'admin-records' && alerts > 0 && <Pill tone="red">{alerts} NEW</Pill>}</span><span className="block text-sm text-slate-500">{o.sub}</span></span>
              <Icon name="chevron" className="size-5 text-slate-400" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function People() {
  const db = useDb()
  const canEmp = useCan('employees.manage')
  return (
    <Card className="p-4">
      <p className="mb-3 text-sm text-slate-500">Demo accounts. Real sign-in arrives with the online database.</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {db.employees.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 py-2.5">
            <span className="flex-1 font-semibold">{e.name}</span>
            <select aria-label={`${e.name} role`} className={`${inputCls} w-auto`} value={e.role} disabled={!canEmp} onChange={(ev) => done(api.setEmployeeRole(e.id, ev.target.value as Role), 'Role updated')}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </li>
        ))}
      </ul>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold">What each role can do</summary>
        <table className="mt-2 w-full">
          <tbody>
            {(Object.keys(ROLE_PERMISSIONS) as Role[]).map((r) => (
              <tr key={r} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1.5 pr-3 font-semibold whitespace-nowrap">{ROLE_LABELS[r]}</td><td className="py-1.5 text-slate-500">{ROLE_PERMISSIONS[r].join(', ') || 'View only'}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-slate-500">Custom per-department permission editing comes with the online database.</p>
      </details>
    </Card>
  )
}

function Audit() {
  const db = useDb()
  const who = (id: string) => db.employees.find((e) => e.id === id)?.name ?? '?'
  return (
    <Card className="p-4">
      <ul className="space-y-1 text-sm">
        {[...db.audit].reverse().slice(0, 200).map((a) => (
          <li key={a.id} className="flex justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0 dark:border-slate-800"><span><b>{a.action}</b> {a.detail}</span><span className="shrink-0 text-slate-500">{who(a.employeeId)} · {fmtDateTime(a.at)}</span></li>
        ))}
      </ul>
      {db.audit.length === 0 && <p className="text-sm text-slate-500">Nothing recorded yet.</p>}
      <p className="mt-2 text-xs text-slate-500">Inventory movements are in Reports → Transaction history.</p>
    </Card>
  )
}

function DataStorage() {
  const canReset = useCan('data.reset')
  const [reset, setReset] = useState(false)
  const info = backendInfo()
  return (
    <Card className="p-4">
      <p className="font-semibold">{info.name}</p>
      <p className="text-sm text-slate-500">{info.description}</p>
      <p className="mt-2 text-sm text-slate-500">All data is fictional demonstration data. Do not enter patient information.</p>
      {canReset && <Button className="mt-4" variant="danger" icon="undo" onClick={() => setReset(true)}>Reset fictional test data</Button>}
      <ConfirmDialog open={reset} onClose={() => setReset(false)} danger title="Reset all test data?" confirmLabel="Reset data" body="This erases every change (layouts, transfers, counts, barcodes) and restores the starting demo data." onConfirm={() => done(api.resetDemoData(), 'Test data reset')} />
    </Card>
  )
}

/** Administration → Drug expiration audit (owner 2026-12-07): on/off; due the last day of every month ("I meant last day of the month"). */
function DrugAuditSettingsCard() {
  const db = useDb()
  const canEdit = useCan('locations.manage')
  const cur = drugAuditSettings(db)
  const [on, setOn] = useState(cur.on)
  const changed = on !== cur.on
  // turning it on (again) starts with this month; saving while on keeps the first due date
  const start = cur.on ? cur.start : endOfMonthOf(todayLocal())
  const save = () => done(api.saveDrugAuditSettings({ on, start }), on ? `Drug audit on — due the last day of every month, first ${fmtDate(start)}` : 'Drug audit turned off')
  return (<>
    <Card className="space-y-4 p-5">
      <p className="text-sm text-slate-500">Once a month every drug vial on each MICU is scanned and its expiration date checked. When it's on, each MICU's card on Daily Checkoffs shows when the audit is due, with a button to start it.</p>
      <label className="flex items-center gap-3 text-lg font-semibold">
        <input type="checkbox" className="size-6 accent-red-700" checked={on} disabled={!canEdit} onChange={(e) => setOn(e.target.checked)} aria-label="Monthly drug expiration audit on" />
        Monthly drug expiration audit {on ? 'ON' : 'OFF'}
      </label>
      {on && <p className="text-sm text-slate-600 dark:text-slate-300">Due the <b>last day of every month</b> ({[0, 1, 2].map((k) => fmtDate(endOfMonthOf(addMonths(start.slice(0, 7) + '-01', k)))).join(', ')} …). The Start button shows up 7 days before.</p>}
      {canEdit ? <Button variant="primary" disabled={!changed} onClick={save}>Save</Button> : <p className="text-sm text-slate-500">Only administrators can change this.</p>}
    </Card>
    <AuditReports />
    </>
  )
}

/** Finished drug audits, newest first, each opening its saved report (owner 2026-12-31: "Give me a way to view the drug date audit report"). */
function AuditReports() {
  const db = useDb()
  const me = useMe()
  const canView = useCan('records.view')
  if (!canView) return null
  const list = drugAuditReports(db, me.id)
  return (
    <Card className="mt-4 overflow-hidden">
      <h2 className="bg-slate-800 px-4 py-2.5 font-bold text-white">Audit reports</h2>
      {list.length === 0 ? <p className="px-4 py-4 text-sm text-slate-500">No drug audits finished yet. Each finished audit saves a report here (and in Records).</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.map((r) => (
            <li key={r.id}>
              <button onClick={() => go(`record-${r.id}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{r.title}</span><span className="block text-sm text-slate-500">{fmtDateTime(r.at)} · {r.by} · {r.summary}</span></span>
                <Icon name="chevron" className="size-5 text-slate-400" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
