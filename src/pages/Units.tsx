import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import type { Location } from '../domain/types'
import { go, goBack } from '../router'
import { Badge, Button, Card, done, Field, Icon, inputCls, Modal, PageHeader } from '../ui/kit'

type Edit = { id?: string; name: string; kind: Location['kind']; restricted: boolean }

/** Rooms / Unit management (owner request 2026-12-05) — built step by step with the owner. */
export default function UnitsPage() {
  const db = useDb()
  const canEdit = useCan('locations.manage')
  const canLayout = useCan('layout.edit')
  const canPar = useCan('catalog.edit')
  const [menu, setMenu] = useState<Location | null>(null) // Edit → choose what to edit (owner 2026-12-06)
  const [edit, setEdit] = useState<Edit | null>(null)
  const all = [...db.locations].sort((a, b) => a.sort - b.sort).filter((l) => !l.archived)
  const groups: { kind: Location['kind']; title: string; add: string; icon: string }[] = [
    { kind: 'closet', title: 'Supply rooms', add: 'Add supply room', icon: 'closet' },
    { kind: 'ambulance', title: 'Units (MICUs)', add: 'Add unit', icon: 'ambulance' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader back={() => goBack('admin')} title="Rooms / Units" subtitle="Supply rooms and medic units." />
      {!canEdit && <Card className="bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">Only administrators can add or change rooms and units. Switch demo user in the menu to try it.</Card>}

      {groups.map((g) => {
        const list = all.filter((l) => l.kind === g.kind)
        return (
          <Card key={g.kind} className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-lg font-bold">{g.title} <span className="font-normal text-slate-500">({list.length})</span></h2>
              {canEdit && <Button size="sm" variant="primary" icon="plus" onClick={() => setEdit({ name: '', kind: g.kind, restricted: false })}>{g.add}</Button>}
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((l) => (
                <li key={l.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon name={g.icon} className="size-6 shrink-0 text-slate-400" />
                    <span className="text-lg font-semibold">{l.name}</span>
                    {l.restricted && <Badge tone="violet">Supply managers only</Badge>}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => go(l.kind === 'closet' ? `inv-${l.id}` : `loc-${l.id}`)}>Supplies</Button>
                    {(canEdit || canLayout || canPar) && <Button size="sm" icon="edit" onClick={() => setMenu(l)}>Edit</Button>}
                  </span>
                </li>
              ))}
              {list.length === 0 && <li className="px-4 py-3 text-slate-500">None yet.</li>}
            </ul>
          </Card>
        )
      })}

      <Modal open={!!menu} center onClose={() => setMenu(null)} title={`Edit ${menu?.name ?? ''}`}>
        {menu && (
          <div className="space-y-2">
            {canLayout && <EditChoice icon="grip" title={menu.kind === 'closet' ? 'Edit room layout' : 'Edit MICU layout'} sub={menu.kind === 'closet' ? 'Shelves and where each supply sits; drag to arrange.' : 'Areas, cabinets and where each supply sits; drag to arrange.'} onClick={() => { setMenu(null); go(`layout-${menu.id}`) }} />}
            {canPar && <EditChoice icon="chart" title="Edit par quantities" sub={`How many of each supply ${menu.kind === 'closet' ? 'on each shelf' : 'in each cabinet'}.`} onClick={() => { setMenu(null); go(`par-${menu.id}`) }} />}
            {canEdit && <EditChoice icon="edit" title={menu.kind === 'closet' ? 'Edit room name and type' : 'Edit unit name and type'} sub="Name, supply room or MICU, restricted stockroom." onClick={() => { setEdit({ id: menu.id, name: menu.name, kind: menu.kind, restricted: menu.restricted }); setMenu(null) }} />}
          </div>
        )}
      </Modal>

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

function EditChoice({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:ring-slate-700 dark:hover:bg-slate-700/60">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"><Icon name={icon} className="size-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-lg font-bold">{title}</span><span className="block text-sm text-slate-500">{sub}</span></span>
      <Icon name="chevron" className="size-5 text-slate-400" />
    </button>
  )
}
