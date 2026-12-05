import { useMemo, useState } from 'react'
import { api, useCan, useDb, useMe } from '../api/store'
import { buildChecklist, checkoffDoneToday, discrepancy, lineStatus, minFor, suggestedQty, usable } from '../domain/checkoff'
import { canTransferFrom } from '../domain/ops'
import { activeLocations, locationById, lotsAt, onHand, productById } from '../domain/queries'
import type { Checkoff, CheckoffLine, CheckStatus, ID, Location } from '../domain/types'
import { daysUntil, fmtDate, fmtDateTime } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Card, ConfirmDialog, done, Empty, Icon, inputCls, Modal, PageHeader, type Tone } from '../ui/kit'
import { setTransferPreset } from './Transfers'
import { closetLabel, SECTIONS } from './InventoryLocations'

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
                    <div className="text-sm text-slate-500">{items} supplies</div>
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
        <h2 className="border-b border-slate-200 px-4 py-3 text-lg font-bold dark:border-slate-800">Open supply requests ({open.length})</h2>
        {open.length === 0 ? <p className="px-4 py-4 text-slate-500">None. A request is made when a finished checkoff finds supplies below par or expired.</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {open.map((r) => {
              const l = locationById(db, r.locationId)
              const src = locationById(db, r.sourceLocationId ?? 'loc-main')
              return (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">{l?.name} <span className="font-normal text-slate-500">requests from</span> {closetLabel(db, r.sourceLocationId)}</div>
                    <div className="text-sm text-slate-500">{who(r.employeeId)} · {fmtDateTime(r.createdAt)}</div>
                  </div>
                  <ul className="mt-1 text-sm">{r.lines.map((x) => <li key={x.productId}><b className="num">{x.qty}</b> × {productById(db, x.productId)?.name}</li>)}</ul>
                  {canManage && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {src && l && canTransferFrom(db, me.id, src) && <Button size="sm" variant="primary" icon="swap" onClick={() => { setTransferPreset(src.id, l.id); go('transfers') }}>Transfer from {closetLabel(db, src.id)}</Button>}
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
              <td className="num py-1.5 text-right">{l.mode === 'confirm' ? (l.found ? 'Present' : 'Absent') : l.found < 0 ? `0 (+${-l.found} extra)` : l.found}{discrepancy(l) !== 0 && <span className="block text-xs text-amber-600">{discrepancy(l) > 0 ? '+' : ''}{discrepancy(l)} vs system</span>}</td>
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
  const stock = buildChecklistAll(db, location.id)
  return (
    <Modal open onClose={onClose} wide title={`Configure checkoff: ${location.name}`} footer={<Button onClick={onClose}>Close</Button>}>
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
                {p.tracking === 'individual' && <option value="scan">Count</option>}
                <option value="confirm">Confirm present</option>
                <option value="skip">Not on checklist</option>
              </select>
            </li>
          )
        })}
        {stock.length === 0 && <li className="py-2 text-sm text-slate-500">No supplies assigned to {location.name} yet.</li>}
      </ul>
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
  const [finish, setFinish] = useState(false)
  const [leave, setLeave] = useState(false)

  if (!loc) return <Empty title="Location not found" />
  const set = (i: number, patch: Partial<CheckoffLine>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setTouched((t) => new Set(t).add(i))
  }
  const doneCount = touched.size
  const totalCount = lines.length
  const groups = groupBySection(lines)



  return (
    <div>
      <PageHeader
        back={() => (doneCount ? setLeave(true) : go('checkoffs'))}
        title={`${loc.name} checkoff`}
        subtitle={`${me.name} · started ${fmtDateTime(startedAt)}`}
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
              {g.idx.map((i) => <LineRow key={lines[i].productId} line={lines[i]} locationId={locationId} touched={touched.has(i)} set={(p) => set(i, p)} />)}
            </ul>
          </Card>
        ))}

      </div>

      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        {doneCount < totalCount ? (
          <Button size="lg" className="w-full shadow-lg" icon="chevron" onClick={() => document.querySelector('[data-unchecked]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
            {totalCount - doneCount} item{totalCount - doneCount > 1 ? 's' : ''} left — go to next
          </Button>
        ) : (
          <Button variant="success" size="lg" className="w-full shadow-lg" onClick={() => setFinish(true)}>Submit request</Button>
        )}
      </div>

      {finish && <FinishModal loc={loc} id={id} startedAt={startedAt} lines={lines} onClose={() => setFinish(false)} />}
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

function LineRow({ line, locationId, touched, set }: { line: CheckoffLine; locationId: ID; touched: boolean; set: (p: Partial<CheckoffLine>) => void }) {
  const db = useDb()
  const p = productById(db, line.productId)!
  const min = minFor(db, locationId, p.id)
  const status = lineStatus(line, min)
  // Medications: one simple count like everything else. Expired units on the truck are flagged
  // (counted first), so an expired vial still needs replacing even when the count is at par.
  const lots = p.tracking === 'individual' ? lotsAt(db, locationId, p.id) : []
  const expiredHere = lots.filter((g) => daysUntil(g.expiration) < 0).flatMap((g) => g.items.map((u) => u.id))
  const setFound = (found: number) => set(p.tracking === 'individual' ? { found, scannedItemIds: [], expiredItemIds: expiredHere.slice(0, Math.max(0, found)) } : { found })
  return (
    <li data-unchecked={touched ? undefined : ''} className={`px-4 py-3 ${touched ? '' : 'bg-amber-50/50 dark:bg-amber-950/10'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{p.name}</div>
          <div className="text-sm text-slate-500">{line.mode === 'confirm' ? 'Confirm present' : `Par ${line.par}`}</div>
        </div>
        <span className="flex flex-wrap justify-end gap-1">
          {touched && line.par > 0 && usable(line) > line.par && <Badge tone="blue">Over par +{usable(line) - line.par}</Badge>}
          {touched ? <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge> : <Badge>Not checked</Badge>}
        </span>
      </div>

      {(line.mode === 'count' || line.mode === 'scan') && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={touched && line.found === line.par ? 'success' : 'secondary'} icon="check" onClick={() => setFound(line.par)}>All present</Button>
          <div className="flex items-center gap-1">
            <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label="Fewer" onClick={() => setFound((touched ? line.found : line.par) - 1)}><Icon name="minus" /></button>
            <input inputMode="numeric" aria-label={`${p.name} count`} className={`num h-11 w-20 rounded-xl text-center text-lg font-bold ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600 ${line.found < 0 ? 'text-sky-700 dark:text-sky-300' : ''}`} value={touched ? String(line.found) : ''} placeholder="count" onChange={(e) => setFound(parseCount(e.target.value))} />
            <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label="More" onClick={() => setFound((touched ? line.found : line.par) + 1)}><Icon name="plus" /></button>
          </div>
          {touched && line.found < 0 && <span className="text-sm font-semibold text-sky-700 dark:text-sky-300">Requests {Math.max(line.par, min) - line.found} ({-line.found} extra above par)</span>}
        </div>
      )}

      {lots.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {lots.map((g) => {
            const exp = daysUntil(g.expiration) < 0
            return <span key={g.key} className={`rounded-lg px-2 py-1 ring-1 ${exp ? 'bg-red-50 font-semibold text-red-800 ring-red-200 dark:bg-red-950/30 dark:text-red-300 dark:ring-red-900' : 'text-slate-500 ring-slate-200 dark:ring-slate-700'}`}>Lot {g.lot} · Exp {fmtDate(g.expiration)} × {g.items.length}{exp ? ' — EXPIRED, replace' : ''}</span>
          })}
        </div>
      )}

      {line.mode === 'confirm' && (
        <div className="mt-2 flex gap-2">
          <Toggle on={touched && line.found === 1} tone="ok" onClick={() => set({ found: 1 })}>Present</Toggle>
          <Toggle on={touched && line.found === 0} tone="bad" onClick={() => set({ found: 0 })}>Missing</Toggle>
        </div>
      )}

    </li>
  )
}


/** Count typed by the user; a leading minus is allowed (negative = request extra above par). */
function parseCount(v: string) {
  const t = v.replace(/[^\d-]/g, '')
  const n = Number(t.replace(/-/g, '') || 0)
  return t.startsWith('-') ? -n : n
}

function FinishModal({ loc, id, startedAt, lines, onClose }: { loc: Location; id: ID; startedAt: string; lines: CheckoffLine[]; onClose: () => void }) {
  const equipment: { name: string; ok: boolean; note: string }[] = []
  const db = useDb()
  const me = useMe()
  const scored = useMemo(() => lines.map((l) => {
    const min = minFor(db, loc.id, l.productId)
    return { l, status: lineStatus(l, min), suggest: suggestedQty(l, min) }
  }), [db, lines, loc.id])
  const [repl, setRepl] = useState<Record<ID, number>>(() => Object.fromEntries(scored.filter((x) => x.suggest > 0).map((x) => [x.l.productId, x.suggest])))
  const [confirm, setConfirm] = useState(false)
  const issues = scored.filter((x) => x.status !== 'ok')
  const equipIssues = equipment.filter((e) => !e.ok)
  const [source, setSource] = useState<ID | null>(null)
  const requesting = Object.values(repl).some((q) => q > 0)
  const closets = SECTIONS.map((c) => locationById(db, c.id)).filter((c): c is Location => !!c && !c.archived)
  const shortAt = (cid: ID) => Object.entries(repl).filter(([pid, q]) => q > 0 && onHand(db, cid, pid) < q).length
  const submit = () => {
    const err = api.completeCheckoff({ id, locationId: loc.id, startedAt, signature: me.name, lines, equipment, notes: '', sourceLocationId: requesting ? source : null, replenish: Object.entries(repl).map(([productId, qty]) => ({ productId, qty })) })
    if (done(err, requesting ? `Supply request sent: ${closetLabel(db, source)} → ${loc.name}` : `${loc.name} checkoff completed`)) go('checkoffs')
  }
  return (
    <>
    <Modal open onClose={onClose} wide title={`Submit request: ${loc.name}`} footer={<><Button onClick={onClose}>Back</Button><Button variant="success" size="lg" icon="check" disabled={requesting && !source} onClick={() => setConfirm(true)}>Submit request</Button></>}>
      <div className="space-y-5">
        <div>
          <h3 className="mb-1 font-bold">Issues found ({issues.length + equipIssues.length})</h3>
          {issues.length + equipIssues.length === 0 ? <p className="text-emerald-700 dark:text-emerald-400">Everything checked OK.</p> : (
            <ul className="space-y-1 text-sm">
              {issues.map(({ l, status }) => <li key={l.productId} className="flex justify-between gap-2"><span>{productById(db, l.productId)?.name} <span className="text-slate-500">— found {Math.max(0, l.found)}{l.found < 0 ? `, ${-l.found} extra requested` : ''}{l.expiredItemIds.length ? `, ${l.expiredItemIds.length} expired` : ''}{l.note && ` · ${l.note}`}</span></span><Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge></li>)}
              {equipIssues.map((e) => <li key={e.name} className="flex justify-between gap-2"><span>{e.name} <span className="text-slate-500">— {e.note}</span></span><Badge tone="red">Equipment</Badge></li>)}
            </ul>
          )}
          {lines.some((l) => discrepancy(l) !== 0) && <p className="mt-2 text-sm text-slate-500">Count differences are saved with this checkoff for a supervisor to review. Inventory numbers are not changed automatically.</p>}
        </div>

        <div>
          <h3 className="mb-1 font-bold">Supply request</h3>
          {scored.filter((x) => x.l.mode !== 'confirm' || x.suggest).length === 0 ? <p className="text-sm text-slate-500">Nothing to request.</p> : (
            <ul className="space-y-1.5">
              {scored.map(({ l, suggest }) => (repl[l.productId] !== undefined || suggest > 0) && (
                <li key={l.productId} className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={(repl[l.productId] ?? 0) > 0} onChange={(e) => setRepl((r) => ({ ...r, [l.productId]: e.target.checked ? Math.max(1, suggest) : 0 }))} />{productById(db, l.productId)?.name}</label>
                  {source && requesting && (repl[l.productId] ?? 0) > 0 && <span className={`ml-auto text-xs ${onHand(db, source, l.productId) < (repl[l.productId] ?? 0) ? 'font-semibold text-amber-600' : 'text-slate-500'}`}>{onHand(db, source, l.productId)} at {closetLabel(db, source)}</span>}
                  <input inputMode="numeric" aria-label="Quantity requested" className="num h-10 w-20 rounded-lg text-center ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={String(repl[l.productId] ?? 0)} onChange={(e) => setRepl((r) => ({ ...r, [l.productId]: Number(e.target.value.replace(/\D/g, '') || 0) }))} />
                </li>
              ))}
            </ul>
          )}
          {requesting && (
            <div className="mt-3">
              <div className="mb-1.5 text-sm font-semibold">Request from <span className="text-red-700 dark:text-red-400">*</span></div>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Request from">
                {closets.map((c) => {
                  const short = shortAt(c.id)
                  const on = source === c.id
                  return (
                    <button key={c.id} role="radio" aria-checked={on} onClick={() => setSource(c.id)} className={`min-h-16 rounded-xl px-2 py-2 text-center ring-2 ${on ? 'bg-red-50 ring-red-700 dark:bg-red-950/40' : 'ring-slate-200 dark:ring-slate-700'}`}>
                      <span className="block font-bold leading-tight">{closetLabel(db, c.id)}</span>
                      <span className={`block text-xs ${short ? 'text-amber-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{short ? `short on ${short}` : 'has everything'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <p className="mt-2 text-xs text-slate-500">One request for this whole checkoff. Suggested amounts restock to par. Supply managers see open requests on the Daily Checkoffs page.</p>
        </div>

      </div>
    </Modal>
      <Modal open={confirm} center onClose={() => setConfirm(false)} title="Confirm supply request" footer={<><Button onClick={() => setConfirm(false)}>Go back</Button><Button variant="success" size="lg" icon="check" onClick={submit}>Yes, submit</Button></>}>
        {requesting ? (
          <div className="space-y-3">
            <p className="text-lg">You are requesting supplies</p>
            <div className="flex items-center justify-center gap-3 rounded-2xl bg-slate-100 p-4 text-center dark:bg-slate-800">
              <span><span className="block text-xs text-slate-500">FROM</span><span className="text-xl font-bold">{closetLabel(db, source)}</span></span>
              <Icon name="chevron" className="size-7 text-slate-400" />
              <span><span className="block text-xs text-slate-500">TO</span><span className="text-xl font-bold">{loc.name}</span></span>
            </div>
            <p className="text-center text-sm text-slate-500">{Object.values(repl).filter((q) => q > 0).length} items</p>
          </div>
        ) : <p className="text-lg">Nothing to request. Submit the {loc.name} checkoff?</p>}
      </Modal>
    </>
  )
}
