import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import type { Location } from '../domain/types'
import { go } from '../router'
import { Badge, Button, Card, done, Field, Icon, inputCls, Modal, PageHeader } from '../ui/kit'

type Edit = { id?: string; name: string; kind: Location['kind']; restricted: boolean }

/** Rooms / Unit management (owner request 2026-12-05) — built step by step with the owner. */
export default function UnitsPage() {
  const db = useDb()
  const canEdit = useCan('locations.manage')
  const [edit, setEdit] = useState<Edit | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const all = [...db.locations].sort((a, b) => a.sort - b.sort).filter((l) => showArchived || !l.archived)
  const groups: { kind: Location['kind']; title: string; add: string; icon: string }[] = [
    { kind: 'closet', title: 'Supply rooms', add: 'Add supply room', icon: 'closet' },
    { kind: 'ambulance', title: 'Units (MICUs)', add: 'Add unit', icon: 'ambulance' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader title="Rooms / Units" subtitle="Supply rooms and medic units." />
      {!canEdit && <Card className="bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">Only administrators can add or change rooms and units. Switch demo user in the menu to try it.</Card>}

      {groups.map((g) => {
        const list = all.filter((l) => l.kind === g.kind)
        return (
          <Card key={g.kind} className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-lg font-bold">{g.title} <span className="font-normal text-slate-500">({list.filter((l) => !l.archived).length})</span></h2>
              {canEdit && <Button size="sm" variant="primary" icon="plus" onClick={() => setEdit({ name: '', kind: g.kind, restricted: false })}>{g.add}</Button>}
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((l) => (
                <li key={l.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon name={g.icon} className="size-6 shrink-0 text-slate-400" />
                    <span className="text-lg font-semibold">{l.name}</span>
                    {l.restricted && <Badge tone="violet">Supply managers only</Badge>} {l.archived && <Badge>Archived</Badge>}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {!l.archived && <Button size="sm" onClick={() => go(l.kind === 'closet' ? `inv-${l.id}` : `loc-${l.id}`)}>{l.kind === 'closet' ? 'Supplies' : 'Shelf layout'}</Button>}
                    {canEdit && <>
                      <Button size="sm" icon="edit" onClick={() => setEdit({ id: l.id, name: l.name, kind: l.kind, restricted: l.restricted })}>Edit</Button>
                      <Button size="sm" variant={l.archived ? 'secondary' : 'danger'} onClick={() => done(api.setLocationArchived(l.id, !l.archived), l.archived ? `${l.name} restored` : `${l.name} archived`)}>{l.archived ? 'Restore' : 'Archive'}</Button>
                    </>}
                  </span>
                </li>
              ))}
              {list.length === 0 && <li className="px-4 py-3 text-slate-500">None yet.</li>}
            </ul>
          </Card>
        )
      })}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>

      <Modal open={!!edit} center onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name || 'location'}` : edit?.kind === 'closet' ? 'Add supply room' : 'Add unit'} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={() => edit && done(api.saveLocation(edit), `${edit.name.trim()} saved`) && setEdit(null)}>Save</Button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name"><input autoFocus className={inputCls} value={edit.name} placeholder={edit.kind === 'closet' ? 'e.g. Station 3' : 'e.g. M104'} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type">
              <select className={inputCls} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Location['kind'] })}>
                <option value="closet">Supply room</option>
                <option value="ambulance">Unit (MICU)</option>
              </select>
            </Field>
            {edit.kind === 'closet' && (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 size-5" checked={edit.restricted} onChange={(e) => setEdit({ ...edit, restricted: e.target.checked })} />
                <span><b>Restricted stockroom</b><span className="block text-sm text-slate-500">Only supply managers and administrators can transfer supplies out. Anyone may transfer in.</span></span>
              </label>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
