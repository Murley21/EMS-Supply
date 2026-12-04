import { useMemo, useState } from 'react'
import { api, useCan, useDb, useMe } from '../api/store'
import { buildChecklist, checkoffDoneToday, discrepancy, lineStatus, minFor, suggestedQty } from '../domain/checkoff'
import { canTransferFrom } from '../domain/ops'
import { activeLocations, locationById, lotsAt, matchLot, productById, type LotGroup } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { Checkoff, CheckoffLine, CheckStatus, ID, Item, Location } from '../domain/types'
import { daysUntil, fmtDate, fmtDateTime } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Card, ConfirmDialog, done, Empty, Field, Icon, inputCls, Modal, PageHeader, toast, type Tone } from '../ui/kit'
import { Scanner } from '../ui/Scanner'
import { simSamples } from '../ui/samples'
import { setTransferPreset } from './Transfers'

const STATUS: Record<CheckStatus, { label: string; tone: Tone }> = {
  ok: { label: 'OK', tone: 'green' },
  short: { label: 'Below minimum', tone: 'amber' },
  missing: { label: 'Missing', tone: 'red' },
  expired: { label: 'Expired', tone: 'red' },
  damaged: { label: 'Damaged', tone: 'red' },
}

export default function CheckoffsPage({ route }: { route: string }) {
  if (route.startsWith('checkoff-')) return <CheckoffRun locationId={route.slice('checkoff-'.length)} />
  return <Overview />
}

// ======================================================================= overview
function Overview() {
  const db = useDb()
  const me = useMe()
  const canManage = useCan('replenishment.manage')
  const canConfig = useCan('layout.edit')
  const canPerform = useCan('checkoff.perform')
  const [showAll, setShowAll] = useState(false)
  const [config, setConfig] = useState<Location | null>(null)
  const [view, setView] = useState<Checkoff | null>(null)
  const locs = activeLocations(db).filter((l) => showAll || l.kind === 'ambulance')
  const open = db.replenishments.filter((r) => r.status === 'open')
  const history = [...db.checkoffs].reverse().slice(0, 20)
  const main = db.locations.find((l) => l.id === 'loc-main' && !l.archived)
  const who = (id: ID) => db.employees.find((e) => e.id === id)?.name ?? '?'

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Checkoffs" subtitle="Checklists follow each unit's saved layout: section by section, shelf order." />

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Today</h2>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show supply closets too</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {locs.map((l) => {
            const d = checkoffDoneToday(db, l.id)
            const items = buildChecklist(db, l.id).length
            const issues = d ? d.lines.filter((x) => x.status !== 'ok').length + d.equipment.filter((e) => !e.ok).length : 0
            return (
              <Card key={l.id} className="p-4">
                <div className="flex items-center gap-3">
                  <Icon name={l.kind === 'ambulance' ? 'ambulance' : 'closet'} className="size-8 text-red-700 dark:text-red-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xl font-bold">{l.name}</div>
                    <div className="text-sm text-slate-500">{items} items · {l.equipmentChecks.length} equipment checks</div>
                  </div>
                  {d ? <Badge tone={issues ? 'amber' : 'green'}>{issues ? `Done · ${issues} issue${issues > 1 ? 's' : ''}` : 'Done'}</Badge> : <Badge tone="red">Not done today</Badge>}
                </div>
                {d && <button className="mt-2 text-left text-sm text-slate-500 underline" onClick={() => setView(d)}>By {d.signature} at {fmtDateTime(d.completedAt)}</button>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {canPerform && <Button variant={d ? 'secondary' : 'primary'} icon="clipboard" onClick={() => go(`checkoff-${l.id}`)}>{d ? 'Check again' : 'Start checkoff'}</Button>}
                  {canConfig && <Button variant="ghost" icon="gear" onClick={() => setConfig(l)}>Configure</Button>}
                </div>
              </Card>
            )
          })}
        </div>
      </section>

      <Card>
        <h2 className="border-b border-slate-200 px-4 py-3 text-lg font-bold dark:border-slate-800">Open replenishment requests ({open.length})</h2>
        {open.length === 0 ? <p className="px-4 py-4 text-slate-500">None. Requests are created when a checkoff finds items below minimum, missing, expired or damaged.</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {open.map((r) => {
              const l = locationById(db, r.locationId)
              return (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">{l?.name}</div>
                    <div className="text-sm text-slate-500">{who(r.employeeId)} · {fmtDateTime(r.createdAt)}</div>
                  </div>
                  <ul className="mt-1 text-sm">{r.lines.map((x) => <li key={x.productId}><b className="num">{x.qty}</b> × {productById(db, x.productId)?.name}</li>)}</ul>
                  {canManage && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {main && l && canTransferFrom(db, me.id, main) && <Button size="sm" variant="primary" icon="swap" onClick={() => { setTransferPreset(main.id, l.id); go('transfers') }}>Transfer from {main.name}</Button>}
                      <Button size="sm" variant="success" icon="check" onClick={() => done(api.setReplenishmentStatus(r.id, 'filled'), 'Marked as filled')}>Mark filled</Button>
                      <Button size="sm" variant="ghost" onClick={() => done(api.setReplenishmentStatus(r.id, 'cancelled'), 'Request cancelled')}>Cancel request</Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="border-b border-slate-200 px-4 py-3 text-lg font-bold dark:border-slate-800">Completed checkoffs</h2>
        {history.length === 0 ? <p className="px-4 py-4 text-slate-500">None yet.</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((c) => {
              const issues = c.lines.filter((x) => x.status !== 'ok').length + c.equipment.filter((e) => !e.ok).length
              return (
                <li key={c.id}>
                  <button className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60" onClick={() => setView(c)}>
                    <span><b>{locationById(db, c.locationId)?.name}</b><span className="block text-sm text-slate-500">{c.signature} · {fmtDateTime(c.completedAt)}</span></span>
                    <Badge tone={issues ? 'amber' : 'green'}>{issues ? `${issues} issue${issues > 1 ? 's' : ''}` : 'All OK'}</Badge>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {config && <ConfigModal location={config} onClose={() => setConfig(null)} />}
      {view && <CheckoffDetail c={view} onClose={() => setView(null)} />}
    </div>
  )
}

function CheckoffDetail({ c, onClose }: { c: Checkoff; onClose: () => void }) {
  const db = useDb()
  return (
    <Modal open onClose={onClose} title={`${locationById(db, c.locationId)?.name} checkoff`} wide>
      <p className="mb-3 text-sm text-slate-500">Signed “{c.signature}” ({db.employees.find((e) => e.id === c.employeeId)?.name}) · started {fmtDateTime(c.startedAt)} · completed {fmtDateTime(c.completedAt)}</p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500 uppercase"><tr><th className="py-1">Item</th><th className="py-1 text-right">Expected</th><th className="py-1 text-right">Found</th><th className="py-1 text-right">Status</th></tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {c.lines.map((l) => (
            <tr key={l.productId}>
              <td className="py-1.5"><span className="font-semibold">{productById(db, l.productId)?.name}</span><span className="block text-xs text-slate-500">{l.sectionName}{l.note && ` · ${l.note}`}</span></td>
              <td className="num py-1.5 text-right">{l.mode === 'confirm' ? '—' : l.expected}</td>
              <td className="num py-1.5 text-right">{l.mode === 'confirm' ? (l.found ? 'Present' : 'Absent') : l.found}{discrepancy(l) !== 0 && <span className="block text-xs text-amber-600">{discrepancy(l) > 0 ? '+' : ''}{discrepancy(l)} vs system</span>}</td>
              <td className="py-1.5 text-right"><Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
      {c.equipment.length > 0 && (
        <div className="mt-4"><h3 className="mb-1 font-bold">Equipment</h3>
          <ul className="space-y-1 text-sm">{c.equipment.map((e) => <li key={e.name} className="flex justify-between gap-2"><span>{e.name}{e.note && <span className="text-slate-500"> — {e.note}</span>}</span><Badge tone={e.ok ? 'green' : 'red'}>{e.ok ? 'OK' : 'Problem'}</Badge></li>)}</ul>
        </div>
      )}
      {c.notes && <p className="mt-3 text-sm"><b>Notes:</b> {c.notes}</p>}
    </Modal>
  )
}

function ConfigModal({ location, onClose }: { location: Location; onClose: () => void }) {
  const db = useDb()
  const [names, setNames] = useState(location.equipmentChecks.join('\n'))
  const stock = buildChecklistAll(db, location.id)
  return (
    <Modal open onClose={onClose} wide title={`Configure checkoff: ${location.name}`} footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={() => done(api.saveEquipmentChecks(location.id, names.split('\n')), 'Equipment checks saved') && onClose()}>Save equipment checks</Button></>}>
      <h3 className="mb-1 font-bold">Supplies — how each one is checked</h3>
      <p className="mb-2 text-sm text-slate-500">Order follows the layout. Change the order in Edit layout. Changes here save immediately.</p>
      <ul className="mb-5 divide-y divide-slate-100 dark:divide-slate-800">
        {stock.map(({ st, section }) => {
          const p = productById(db, st.productId)!
          return (
            <li key={st.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><span className="font-semibold">{p.name}</span><span className="block text-xs text-slate-500">{section}</span></span>
              <select className={`${inputCls} w-auto`} value={st.checkMode} onChange={(e) => done(api.setCheckMode(st.id, e.target.value as typeof st.checkMode))}>
                {p.tracking === 'bulk' && <option value="count">Count quantity</option>}
                {p.tracking === 'individual' && <option value="scan">Count by lot (scan or tap)</option>}
                <option value="confirm">Confirm present</option>
                <option value="skip">Not on checklist</option>
              </select>
            </li>
          )
        })}
        {stock.length === 0 && <li className="py-2 text-sm text-slate-500">No supplies assigned to {location.name} yet.</li>}
      </ul>
      <Field label="Equipment readiness checks (one per line)" hint="Each one is marked OK or Problem on the checkoff; a problem needs a description.">
        <textarea className={`${inputCls} min-h-48 py-2`} value={names} onChange={(e) => setNames(e.target.value)} />
      </Field>
    </Modal>
  )
}

function buildChecklistAll(db: ReturnType<typeof useDb>, locationId: ID) {
  const secs = db.sections.filter((c) => c.locationId === locationId).sort((a, b) => a.sort - b.sort)
  const st = db.stock.filter((x) => x.locationId === locationId).sort((a, b) => a.sort - b.sort)
  return [...secs.flatMap((c) => st.filter((x) => x.sectionId === c.id).map((x) => ({ st: x, section: c.name }))), ...st.filter((x) => !secs.some((c) => c.id === x.sectionId)).map((x) => ({ st: x, section: 'Not assigned to a section' }))]
}

// ======================================================================= run a checkoff
function CheckoffRun({ locationId }: { locationId: ID }) {
  const db = useDb()
  const me = useMe()
  const loc = locationById(db, locationId)
  const [id] = useState(() => api.newRequestId())
  const [startedAt] = useState(() => new Date().toISOString())
  const [lines, setLines] = useState<CheckoffLine[]>(() => buildChecklist(db, locationId))
  const [touched, setTouched] = useState<Set<number>>(new Set())
  const [equipment, setEquipment] = useState(() => (loc?.equipmentChecks ?? []).map((name) => ({ name, ok: null as boolean | null, note: '' })))
  const [scanFor, setScanFor] = useState<number | 'any' | null>(null)
  const [finish, setFinish] = useState(false)
  const [leave, setLeave] = useState(false)

  if (!loc) return <Empty title="Location not found" />
  const set = (i: number, patch: Partial<CheckoffLine>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setTouched((t) => new Set(t).add(i))
  }
  const doneCount = touched.size + equipment.filter((e) => e.ok !== null).length
  const totalCount = lines.length + equipment.length
  const groups = groupBySection(lines)

  const onScan = (code: string) => {
    const r = resolveScan(db, code, locationId)
    if (r.kind === 'unknown') return toast(`Barcode ${code} is not assigned to any product.`, 'err')
    if (r.kind === 'bulk') return toast(`${r.product.name} is counted, not scanned — enter the count on its line.`, 'warn')
    const pid = r.product.id
    const i = lines.findIndex((l) => l.productId === pid && l.mode === 'scan')
    if (i < 0) return toast(`${r.product.name} is not on this checklist as a lot count.`, 'warn')
    const l = lines[i]
    const lots = lotsAt(db, locationId, pid)
    let pick: Item | undefined
    if (r.kind === 'item') {
      const it = r.item
      if (it.status !== 'in_stock') return toast(`That unit is no longer in stock (${it.status}).`, 'err')
      if (it.locationId !== locationId) return toast(`That unit belongs to ${locationById(db, it.locationId)?.name}, not ${loc.name}. Transfer it to record the move.`, 'warn')
      if (l.scannedItemIds.includes(it.id)) return toast('That unit was already counted.', 'warn')
      pick = it
    } else {
      const remaining = lots.map((g) => ({ ...g, items: g.items.filter((u) => !l.scannedItemIds.includes(u.id)) })).filter((g) => g.items.length)
      const m = matchLot(remaining, r.gs1)
      if (m.notFound) return toast(r.gs1?.lot ? `Lot ${r.gs1.lot}: the system shows no more of this lot on ${loc.name}. Add a note.` : `All ${l.expected} ${r.product.name} are already counted. Extra vials? Add a note.`, 'warn')
      pick = m.group!.items[0]
      if (m.ambiguous) toast(`Counted under lot ${pick.lot} (earliest expiration). If the vial shows another lot, fix it with − / + on that lot.`, 'warn')
    }
    const scanned = [...l.scannedItemIds, pick.id]
    const expiredIds = scanned.filter((id) => { const u = db.items.find((x) => x.id === id); return !!u && daysUntil(u.expiration) < 0 })
    set(i, { scannedItemIds: scanned, found: scanned.length, expiredItemIds: expiredIds })
    const expired = daysUntil(pick.expiration) < 0
    toast(`${r.product.name} lot ${pick.lot} ✓ (${scanned.length}/${l.expected})${expired ? ' — EXPIRED' : ''}`, expired ? 'err' : 'ok')
  }


  return (
    <div>
      <PageHeader
        back={() => (doneCount ? setLeave(true) : go('checkoffs'))}
        title={`${loc.name} checkoff`}
        subtitle={`${me.name} · started ${fmtDateTime(startedAt)}`}
        actions={<Button variant="primary" icon="scan" onClick={() => setScanFor('any')}>Scan</Button>}
      />
      <div className="sticky top-[57px] z-20 -mx-4 mb-4 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur lg:-mx-8 lg:px-8 dark:border-slate-800 dark:bg-slate-950/95">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><div className="h-full bg-emerald-600 transition-all" style={{ width: `${totalCount ? (doneCount / totalCount) * 100 : 100}%` }} /></div>
          {doneCount}/{totalCount} checked
        </div>
      </div>

      {lines.length === 0 && <Card className="mb-4"><Empty title="No supplies on this checklist">Assign supplies to {loc.name} (transfer or Edit layout), or change their check mode in Configure.</Empty></Card>}

      <div className="space-y-4">
        {groups.map((g) => (
          <Card key={g.name} className="overflow-hidden">
            <h2 className="bg-slate-800 px-4 py-2.5 font-bold text-white">{g.name}</h2>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {g.idx.map((i) => <LineRow key={lines[i].productId} line={lines[i]} locationId={locationId} touched={touched.has(i)} set={(p) => set(i, p)} onScan={() => setScanFor(i)} />)}
            </ul>
          </Card>
        ))}

        {equipment.length > 0 && (
          <Card className="overflow-hidden">
            <h2 className="bg-slate-800 px-4 py-2.5 font-bold text-white">Equipment readiness</h2>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {equipment.map((e, i) => (
                <li key={e.name} data-unchecked={e.ok === null ? '' : undefined} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{e.name}</span>
                    <div className="flex gap-2">
                      <Toggle on={e.ok === true} tone="ok" onClick={() => setEquipment((x) => x.map((y, j) => (j === i ? { ...y, ok: true } : y)))}>OK</Toggle>
                      <Toggle on={e.ok === false} tone="bad" onClick={() => setEquipment((x) => x.map((y, j) => (j === i ? { ...y, ok: false } : y)))}>Problem</Toggle>
                    </div>
                  </div>
                  {e.ok === false && <input className={`${inputCls} mt-2`} placeholder="Describe the problem (required)" value={e.note} onChange={(ev) => setEquipment((x) => x.map((y, j) => (j === i ? { ...y, note: ev.target.value } : y)))} />}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        {doneCount < totalCount ? (
          <Button size="lg" className="w-full shadow-lg" icon="chevron" onClick={() => document.querySelector('[data-unchecked]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
            {totalCount - doneCount} item{totalCount - doneCount > 1 ? 's' : ''} left — go to next
          </Button>
        ) : (
          <Button variant="success" size="lg" className="w-full shadow-lg" onClick={() => setFinish(true)}>Review & sign</Button>
        )}
      </div>

      <Scanner open={scanFor !== null} keepOpen onClose={() => setScanFor(null)} title={typeof scanFor === 'number' ? `Scan ${productById(db, lines[scanFor].productId)?.name} vials` : `Scan vials on ${loc.name}`} samples={simSamples(db, locationId).filter((x) => x.label.startsWith('Vial'))} onScan={onScan} />
      {finish && <FinishModal loc={loc} id={id} startedAt={startedAt} lines={lines} equipment={equipment.map((e) => ({ ...e, ok: !!e.ok }))} onClose={() => setFinish(false)} />}
      <ConfirmDialog open={leave} onClose={() => setLeave(false)} title="Leave this checkoff?" body="Your progress on this checkoff will be lost." confirmLabel="Leave" danger onConfirm={() => go('checkoffs')} />
    </div>
  )
}

function groupBySection(lines: CheckoffLine[]) {
  const out: { name: string; idx: number[] }[] = []
  lines.forEach((l, i) => {
    const g = out.at(-1)
    if (g && g.name === l.sectionName) g.idx.push(i)
    else out.push({ name: l.sectionName, idx: [i] })
  })
  return out
}

function Toggle({ on, tone, onClick, children }: { on: boolean; tone: 'ok' | 'bad'; onClick: () => void; children: React.ReactNode }) {
  const active = tone === 'ok' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-red-700 text-white ring-red-700'
  return <button onClick={onClick} className={`min-h-11 min-w-24 rounded-xl px-4 font-semibold ring-1 ${on ? active : 'ring-slate-300 dark:ring-slate-600'}`}>{children}</button>
}

function LineRow({ line, locationId, touched, set, onScan }: { line: CheckoffLine; locationId: ID; touched: boolean; set: (p: Partial<CheckoffLine>) => void; onScan: () => void }) {
  const db = useDb()
  const p = productById(db, line.productId)!
  const min = minFor(db, locationId, p.id)
  const status = lineStatus(line, min)
  const lots = line.mode === 'scan' ? lotsAt(db, locationId, p.id) : []
  const counts = lots.map((g) => g.items.filter((u) => line.scannedItemIds.includes(u.id)).length)
  return (
    <li data-unchecked={touched ? undefined : ''} className={`px-4 py-3 ${touched ? '' : 'bg-amber-50/50 dark:bg-amber-950/10'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{p.name}</div>
          <div className="text-sm text-slate-500">{line.mode === 'confirm' ? 'Confirm present' : `System: ${line.expected} · Min ${min} · Par ${line.par}`}</div>
        </div>
        {touched ? <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge> : <Badge>Not checked</Badge>}
      </div>

      {line.mode === 'count' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={touched && line.found === line.expected ? 'success' : 'secondary'} icon="check" onClick={() => set({ found: line.expected })}>All {line.expected} present</Button>
          <div className="flex items-center gap-1">
            <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label="Fewer" onClick={() => set({ found: Math.max(0, (touched ? line.found : line.expected) - 1) })}><Icon name="minus" /></button>
            <input inputMode="numeric" aria-label={`${p.name} count`} className="num h-11 w-20 rounded-xl text-center text-lg font-bold ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={touched ? String(line.found) : ''} placeholder="count" onChange={(e) => set({ found: Number(e.target.value.replace(/\D/g, '') || 0) })} />
            <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label="More" onClick={() => set({ found: (touched ? line.found : line.expected) + 1 })}><Icon name="plus" /></button>
          </div>
          {touched && discrepancy(line) !== 0 && <span className="text-sm font-semibold text-amber-600">{discrepancy(line) > 0 ? '+' : ''}{discrepancy(line)} vs system</span>}
        </div>
      )}

      {line.mode === 'scan' && (
        <div className="mt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={touched && line.found === line.expected ? 'success' : 'secondary'} icon="check" onClick={() => set(withLots(db, line, lots, lots.map((g) => g.items.length)))}>{line.expected ? `All ${line.expected} present` : 'None here — confirm'}</Button>
            <Button size="sm" icon="scan" onClick={onScan}>Scan vials</Button>
            {touched && line.found < line.expected && <span className="text-sm font-semibold text-amber-600">{line.expected - line.found} not found</span>}
          </div>
          <ul className="mt-2 space-y-1.5">
            {lots.map((g, gi) => {
              const n = counts[gi]
              const exp = daysUntil(g.expiration) < 0
              const setN = (k: number) => set(withLots(db, line, lots, counts.map((c, j) => (j === gi ? Math.max(0, Math.min(g.items.length, k)) : c))))
              return (
                <li key={g.key} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 ring-1 ${exp ? 'bg-red-50 ring-red-200 dark:bg-red-950/30 dark:ring-red-900' : 'ring-slate-200 dark:ring-slate-700'}`}>
                  <span className="min-w-0 flex-1 text-sm"><b>Lot {g.lot}</b> · Exp {fmtDate(g.expiration)} {exp && <Badge tone="red">Expired</Badge>}<span className="block text-slate-500">System: {g.items.length}</span></span>
                  <span className="flex items-center gap-1">
                    <button className="grid size-10 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label={`Fewer lot ${g.lot}`} onClick={() => setN(n - 1)}><Icon name="minus" /></button>
                    <span className="num w-10 text-center text-lg font-bold" aria-label={`Lot ${g.lot} count`}>{touched ? n : '–'}</span>
                    <button className="grid size-10 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label={`More lot ${g.lot}`} onClick={() => setN((touched ? n : 0) + 1)}><Icon name="plus" /></button>
                  </span>
                </li>
              )
            })}
          </ul>
          {lots.length > 0 && <p className="mt-1 text-xs text-slate-500">Found extra vials the system doesn't know about? Add a note — a supervisor can adjust inventory.</p>}
        </div>
      )}

      {line.mode === 'confirm' && (
        <div className="mt-2 flex gap-2">
          <Toggle on={touched && line.found === 1} tone="ok" onClick={() => set({ found: 1 })}>Present</Toggle>
          <Toggle on={touched && line.found === 0} tone="bad" onClick={() => set({ found: 0 })}>Missing</Toggle>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5"><input type="checkbox" className="size-4" checked={line.damaged} onChange={(e) => set({ damaged: e.target.checked })} /> Damaged</label>
        {(line.damaged || line.note) && <input className="min-h-9 flex-1 rounded-lg px-2 ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" placeholder="Note" value={line.note} onChange={(e) => set({ note: e.target.value })} />}
      </div>
    </li>
  )
}

/** Count per lot → the matching units (first N of each lot) so expired units are flagged. */
function withLots(db: ReturnType<typeof useDb>, line: CheckoffLine, lots: LotGroup[], counts: number[]): Partial<CheckoffLine> {
  const lotIds = new Set(lots.flatMap((g) => g.items.map((u) => u.id)))
  const ids = [...line.scannedItemIds.filter((id) => !lotIds.has(id)), ...lots.flatMap((g, i) => g.items.slice(0, counts[i]).map((u) => u.id))]
  const expired = ids.filter((id) => { const u = db.items.find((x) => x.id === id); return !!u && daysUntil(u.expiration) < 0 })
  return { scannedItemIds: ids, found: ids.length, expiredItemIds: expired }
}

function FinishModal({ loc, id, startedAt, lines, equipment, onClose }: { loc: Location; id: ID; startedAt: string; lines: CheckoffLine[]; equipment: { name: string; ok: boolean; note: string }[]; onClose: () => void }) {
  const db = useDb()
  const me = useMe()
  const scored = useMemo(() => lines.map((l) => {
    const min = minFor(db, loc.id, l.productId)
    return { l, status: lineStatus(l, min), suggest: suggestedQty(l, min) }
  }), [db, lines, loc.id])
  const [repl, setRepl] = useState<Record<ID, number>>(() => Object.fromEntries(scored.filter((x) => x.suggest > 0).map((x) => [x.l.productId, x.suggest])))
  const [signature, setSignature] = useState('')
  const [certify, setCertify] = useState(false)
  const [notes, setNotes] = useState('')
  const issues = scored.filter((x) => x.status !== 'ok')
  const equipIssues = equipment.filter((e) => !e.ok)
  const submit = () => {
    const err = api.completeCheckoff({ id, locationId: loc.id, startedAt, signature, lines, equipment, notes, replenish: Object.entries(repl).map(([productId, qty]) => ({ productId, qty })) })
    if (done(err, `${loc.name} checkoff completed`)) go('checkoffs')
  }
  return (
    <Modal open onClose={onClose} wide title={`Review & sign: ${loc.name}`} footer={<><Button onClick={onClose}>Back</Button><Button variant="success" size="lg" icon="check" disabled={!signature.trim() || !certify} onClick={submit}>Complete checkoff</Button></>}>
      <div className="space-y-5">
        <div>
          <h3 className="mb-1 font-bold">Issues found ({issues.length + equipIssues.length})</h3>
          {issues.length + equipIssues.length === 0 ? <p className="text-emerald-700 dark:text-emerald-400">Everything checked OK.</p> : (
            <ul className="space-y-1 text-sm">
              {issues.map(({ l, status }) => <li key={l.productId} className="flex justify-between gap-2"><span>{productById(db, l.productId)?.name} <span className="text-slate-500">— found {l.found}{l.expiredItemIds.length ? `, ${l.expiredItemIds.length} expired` : ''}{l.note && ` · ${l.note}`}</span></span><Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge></li>)}
              {equipIssues.map((e) => <li key={e.name} className="flex justify-between gap-2"><span>{e.name} <span className="text-slate-500">— {e.note}</span></span><Badge tone="red">Equipment</Badge></li>)}
            </ul>
          )}
          {lines.some((l) => discrepancy(l) !== 0) && <p className="mt-2 text-sm text-slate-500">Count differences are saved with this checkoff for a supervisor to review. Inventory numbers are not changed automatically.</p>}
        </div>

        <div>
          <h3 className="mb-1 font-bold">Request replenishment</h3>
          {scored.filter((x) => x.l.mode !== 'confirm' || x.suggest).length === 0 ? <p className="text-sm text-slate-500">Nothing to request.</p> : (
            <ul className="space-y-1.5">
              {scored.map(({ l, suggest }) => (repl[l.productId] !== undefined || suggest > 0) && (
                <li key={l.productId} className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={(repl[l.productId] ?? 0) > 0} onChange={(e) => setRepl((r) => ({ ...r, [l.productId]: e.target.checked ? Math.max(1, suggest) : 0 }))} />{productById(db, l.productId)?.name}</label>
                  <input inputMode="numeric" aria-label="Quantity requested" className="num h-10 w-20 rounded-lg text-center ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={String(repl[l.productId] ?? 0)} onChange={(e) => setRepl((r) => ({ ...r, [l.productId]: Number(e.target.value.replace(/\D/g, '') || 0) }))} />
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-xs text-slate-500">Suggested amounts restock to par. Supply managers see open requests on the Daily Checkoffs page.</p>
        </div>

        <Field label="Notes (optional)"><textarea className={`${inputCls} min-h-20 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>

        <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
          <Field label="Signature — type your full name"><input className={`${inputCls} font-serif text-xl italic`} value={signature} onChange={(e) => setSignature(e.target.value)} placeholder={me.name} autoComplete="name" /></Field>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-5" checked={certify} onChange={(e) => setCertify(e.target.checked)} /> I personally checked {loc.name} and this checkoff is accurate.</label>
          <p className="mt-2 text-xs text-slate-500">Saved with {me.name}'s account and the date and time. (Prototype: no login yet.)</p>
        </div>
      </div>
    </Modal>
  )
}
