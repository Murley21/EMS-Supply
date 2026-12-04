import { useState } from 'react'
import { api, backendInfo, useCan, useDb, useMe } from '../api/store'
import { ROLE_PERMISSIONS } from '../domain/permissions'
import { ROLE_LABELS, type Location, type Role } from '../domain/types'
import { fmtDateTime } from '../domain/util'
import { Badge, Button, Card, ConfirmDialog, done, Field, inputCls, Modal, PageHeader } from '../ui/kit'

export default function AdminPage() {
  const db = useDb()
  const me = useMe()
  const canLoc = useCan('locations.manage')
  const canEmp = useCan('employees.manage')
  const canReset = useCan('data.reset')
  const [edit, setEdit] = useState<{ id?: string; name: string; kind: Location['kind']; restricted: boolean } | null>(null)
  const [reset, setReset] = useState(false)
  const info = backendInfo()
  const who = (id: string) => db.employees.find((e) => e.id === id)?.name ?? '?'

  return (
    <div className="space-y-6">
      <PageHeader title="Administration" subtitle={`Signed in as ${me.name} (${ROLE_LABELS[me.role]})`} />

      {!canLoc && <Card className="bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">Most settings require the Administrator role. Switch demo user in the menu to test.</Card>}

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Locations</h2>
          {canLoc && <Button size="sm" variant="primary" icon="plus" onClick={() => setEdit({ name: '', kind: 'ambulance', restricted: false })}>Add location</Button>}
        </div>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {[...db.locations].sort((a, b) => a.sort - b.sort).map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="flex-1 font-semibold">{l.name} <span className="font-normal text-slate-500">· {l.kind === 'ambulance' ? 'Ambulance' : 'Supply closet'}</span> {l.restricted && <Badge tone="violet">Supply managers only</Badge>} {l.archived && <Badge>Archived</Badge>}</span>
              {canLoc && <>
                <Button size="sm" onClick={() => setEdit({ id: l.id, name: l.name, kind: l.kind, restricted: l.restricted })}>Edit</Button>
                <Button size="sm" variant={l.archived ? 'secondary' : 'danger'} onClick={() => done(api.setLocationArchived(l.id, !l.archived), l.archived ? 'Location restored' : 'Location archived')}>{l.archived ? 'Restore' : 'Archive'}</Button>
              </>}
            </li>
          ))}
        </ul>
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

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit location' : 'Add location'} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={() => edit && done(api.saveLocation(edit), 'Location saved') && setEdit(null)}>Save</Button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name"><input autoFocus className={inputCls} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type">
              <select className={inputCls} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Location['kind'] })}>
                <option value="closet">Supply closet</option>
                <option value="ambulance">Ambulance</option>
              </select>
            </Field>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1 size-5" checked={edit.restricted} onChange={(e) => setEdit({ ...edit, restricted: e.target.checked })} />
              <span><b>Restricted stockroom</b><span className="block text-sm text-slate-500">Only supply managers and administrators can transfer supplies out of this location. Anyone may transfer supplies in.</span></span>
            </label>
          </div>
        )}
      </Modal>
      <ConfirmDialog open={reset} onClose={() => setReset(false)} danger title="Reset all test data?" confirmLabel="Reset data" body="This erases every change (layouts, transfers, barcodes) and restores the original six locations and five fictional products." onConfirm={() => done(api.resetDemoData(), 'Test data reset')} />
    </div>
  )
}
