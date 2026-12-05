import { useState } from 'react'
import { api, backendInfo, useCan, useDb, useMe } from '../api/store'
import { ROLE_PERMISSIONS } from '../domain/permissions'
import { ROLE_LABELS, type Role } from '../domain/types'
import { fmtDateTime } from '../domain/util'
import { go } from '../router'
import { RestockScheduleCard } from './RestockSchedule'
import { Button, Card, ConfirmDialog, done, inputCls, PageHeader } from '../ui/kit'

export default function AdminPage() {
  const db = useDb()
  const me = useMe()
  const canLoc = useCan('locations.manage')
  const canEmp = useCan('employees.manage')
  const canReset = useCan('data.reset')
  const [reset, setReset] = useState(false)
  const info = backendInfo()
  const who = (id: string) => db.employees.find((e) => e.id === id)?.name ?? '?'

  return (
    <div className="space-y-6">
      <PageHeader title="Administration" subtitle={`Signed in as ${me.name} (${ROLE_LABELS[me.role]})`} />

      {!canLoc && <Card className="bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">Most settings require the Administrator role. Switch demo user in the menu to test.</Card>}

      <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
        <span><b>Rooms / Units</b><span className="block text-sm text-slate-500">Add or rename supply rooms and MICUs, open a MICU's shelf layout.</span></span>
        <Button icon="closet" onClick={() => go('units')}>Open Rooms / Units</Button>
      </Card>

      <RestockScheduleCard />

      <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
        <span><b>Supply list</b><span className="block text-sm text-slate-500">Add a new supply or fix its name or barcode.</span></span>
        <Button icon="box" onClick={() => go('catalog')}>Open Supply list</Button>
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-lg font-bold">Employees & roles</h2>
        <p className="mb-3 text-sm text-slate-500">Demo accounts. Real sign-in (email/password via Supabase Auth) arrives in Phase 2.</p>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {db.employees.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="flex-1 font-semibold">{e.name}</span>
              <select className={`${inputCls} w-auto`} value={e.role} disabled={!canEmp} onChange={(ev) => done(api.setEmployeeRole(e.id, ev.target.value as Role), 'Role updated')}>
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
          <p className="mt-2 text-slate-500">Custom per-department permission editing comes with the Supabase backend.</p>
        </details>
      </Card>

      <Card className="p-4">
        <h2 className="mb-2 text-lg font-bold">Audit log</h2>
        <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
          {[...db.audit].reverse().slice(0, 100).map((a) => (
            <li key={a.id} className="flex justify-between gap-3"><span><b>{a.action}</b> {a.detail}</span><span className="shrink-0 text-slate-500">{who(a.employeeId)} · {fmtDateTime(a.at)}</span></li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Inventory movements are in Reports → Transaction history.</p>
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-lg font-bold">Data storage</h2>
        <p className="font-semibold">{info.name}</p>
        <p className="text-sm text-slate-500">{info.description}</p>
        <p className="mt-2 text-sm text-slate-500">All data is fictional demonstration data. Do not enter patient information.</p>
        {canReset && <Button className="mt-4" variant="danger" icon="undo" onClick={() => setReset(true)}>Reset fictional test data</Button>}
      </Card>

      <ConfirmDialog open={reset} onClose={() => setReset(false)} danger title="Reset all test data?" confirmLabel="Reset data" body="This erases every change (layouts, transfers, barcodes) and restores the original six locations and five fictional products." onConfirm={() => done(api.resetDemoData(), 'Test data reset')} />
    </div>
  )
}
