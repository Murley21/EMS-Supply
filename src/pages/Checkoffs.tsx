import { useMemo, useState } from 'react'
import { api, currentDb, useCan, useDb, useMe } from '../api/store'
import { buildChecklist, checkoffDoneToday, discrepancy, holdsExpired, lineMin, lineStatus, needsReplacing, suggestedQty, usable } from '../domain/checkoff'
import { activeLocations, availableAt, locationById, lotsAt, productById } from '../domain/queries'
import type { Checkoff, CheckoffLine, CheckStatus, ID, Location } from '../domain/types'
import { fmtDateTime } from '../domain/util'
import { ExpiringSoon } from '../ui/ExpiringSoon'
import { go, goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, done, Empty, Icon, inputCls, Modal, PageHeader, toast, type Tone } from '../ui/kit'
import { closetLabel, SECTIONS } from './InventoryLocations'
import { UnitRequest } from './OpenRequests'
import { PullExpired } from './PullExpired'
import { prefillFromRequest, setTransferPreset } from './Transfers'
import { assignedUnit, canTransferFrom, expiredToPull, notYourUnitMsg, onAssignedUnit } from '../domain/ops'
import { drugAuditStatus } from '../domain/drugAudit'
import { fmtDate } from '../domain/util'
import { drugAuditReports } from '../domain/records'

const STATUS: Record<CheckStatus, { label: string; tone: Tone }> = {
  ok: { label: 'OK', tone: 'green' },
  short: { label: 'Below minimum', tone: 'amber' },
  missing: { label: 'Missing', tone: 'red' },
  expired: { label: 'Expired / expiring', tone: 'red' },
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
  const canConfig = useCan('layout.edit')
  const canPerform = useCan('checkoff.perform')
  const [config, setConfig] = useState<Location | null>(null)
  const [view, setView] = useState<Checkoff | null>(null)
  const [issuesOf, setIssuesOf] = useState<Checkoff | null>(null)
  // Units only — no tabs, no supply-closet toggle, no history list (owner request 2026-12-06).
  // Supply requests live under Inventory → Supply requests.
  const locs = activeLocations(db).filter((l) => l.kind === 'ambulance')

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Checkoffs" subtitle="Checklists follow each unit's saved layout: section by section, shelf order." />
      <section>
        <h2 className="mb-3 text-lg font-bold">Today</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {locs.map((l) => {
            const d = checkoffDoneToday(db, l.id)
            const items = buildChecklist(db, l.id).length
            const expiring = expiredToPull(db, l.id).length // notice only, not a button (owner 2026-12-06)
            const issues = d ? d.lines.filter((x) => x.status !== 'ok').length + d.equipment.filter((e) => !e.ok).length : 0
            return (
              <Card key={l.id} className="p-4">
                <div className="flex items-center gap-3">
                  <Icon name={l.kind === 'ambulance' ? 'ambulance' : 'closet'} className="size-8 text-red-700 dark:text-red-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xl font-bold">{l.name}</div>
                    <div className="text-sm text-slate-500">{items} supplies</div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                  {d ? (issues && db.replenishments.find((x) => x.id === d.replenishmentId)?.status === 'filled'
                    ? <button onClick={() => setIssuesOf(d)} aria-label="Show restocked issues" className="rounded-full focus-visible:outline-2 focus-visible:outline-red-600"><Badge tone="green" className="cursor-pointer underline decoration-dotted underline-offset-2">Done · restocked ⓘ</Badge></button>
                    : issues
                    ? <button onClick={() => setIssuesOf(d)} aria-label={`Show ${issues} issue${issues > 1 ? 's' : ''}`} className="rounded-full focus-visible:outline-2 focus-visible:outline-red-600"><Badge tone="amber" className="cursor-pointer underline decoration-dotted underline-offset-2">Done · {issues} issue{issues > 1 ? 's' : ''} ⓘ</Badge></button>
                    : <Badge tone="green">Done</Badge>) : <Badge tone="red">Not done today</Badge>}
                    {expiring > 0 && <Badge tone="red">{expiring} expiring drug{expiring > 1 ? 's' : ''}</Badge>}
                  </div>
                </div>
                {d && <button className="mt-2 text-left text-sm text-slate-500 underline" onClick={() => setView(d)}>By {d.signature} at {fmtDateTime(d.completedAt)}</button>}
                <UnitRequest locationId={l.id} />
                <DrugAuditLine locationId={l.id} canPerform={canPerform} />
                <div className="mt-3 flex flex-wrap gap-2">
                  {canPerform && (onAssignedUnit(db, me.id, l.id)
                    ? <Button variant={d ? 'secondary' : 'primary'} icon="clipboard" onClick={() => go(`checkoff-${l.id}`)}>{d ? 'Check again' : 'Start checkoff'}</Button>
                    : <span className="text-sm text-slate-500">You're signed in on {db.locations.find((x) => x.id === assignedUnit(db, me.id))?.name ?? 'no unit'} — checkoff only for your unit.</span>)}
                  {canConfig && <Button variant="ghost" icon="gear" onClick={() => setConfig(l)}>Configure</Button>}
                </div>
              </Card>
            )
          })}
        </div>
      </section>

      {config && <ConfigModal location={config} onClose={() => setConfig(null)} />}
      {view && <CheckoffDetail c={view} onClose={() => setView(null)} />}
      {issuesOf && <IssuesBubble c={issuesOf} onClose={() => setIssuesOf(null)} />}
    </div>
  )
}

/** Tapping "Done · N issues" pops up what the issues were (owner request 2026-12-06). */
function IssuesBubble({ c, onClose }: { c: Checkoff; onClose: () => void }) {
  const db = useDb()
  const lines = c.lines.filter((l) => l.status !== 'ok')
  const equip = c.equipment.filter((e) => !e.ok)
  const n = lines.length + equip.length
  const filled = db.replenishments.find((x) => x.id === c.replenishmentId && x.status === 'filled')
  const detail = (l: CheckoffLine) => {
    if (l.mode === 'confirm') return l.found ? 'Present' : 'Not present'
    if (l.found < 0) return `0 found, ${-l.found} extra requested`
    return `${l.found} found${l.expected ? ` (par ${l.expected})` : ''}`
  }
  return (
    <Modal center open onClose={onClose} title={`${locationById(db, c.locationId)?.name}: ${n} issue${n > 1 ? 's' : ''}`} footer={<Button onClick={onClose}>Close</Button>}>
      <ul className="space-y-2">
        {lines.map((l) => (
          <li key={`${l.productId}-${l.sectionName}`} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <div className="flex items-start justify-between gap-2"><b>{productById(db, l.productId)?.name}</b><Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge></div>
            <div className="text-sm text-slate-500">{detail(l)}{l.note && ` · ${l.note}`}</div>
          </li>
        ))}
        {equip.map((e) => (
          <li key={e.name} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <div className="flex items-start justify-between gap-2"><b>{e.name}</b><Badge tone="red">Problem</Badge></div>
            {e.note && <div className="text-sm text-slate-500">{e.note}</div>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">Checked by {c.signature} · {fmtDateTime(c.completedAt)}</p>
      {filled && <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">Restocked — marked filled by {db.employees.find((e) => e.id === filled.closedBy)?.name ?? '?'} · {fmtDateTime(filled.closedAt!)}</p>}
    </Modal>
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
            <tr key={`${l.productId}-${l.sectionName}`}>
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
  // Lines start unchecked; "Set all to All present" fills every line in one tap (owner 2026-12-06).
  const [lines, setLines] = useState<CheckoffLine[]>(() => buildChecklist(db, locationId))
  const [touched, setTouched] = useState<Set<number>>(new Set())
  const [changed, setChanged] = useState(false)
  const [finish, setFinish] = useState(false)
  const [leave, setLeave] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [area, setArea] = useState<string | null>(null)

  if (!loc) return <Empty title="Location not found" />
  if (loc.kind === 'ambulance' && !onAssignedUnit(db, me.id, loc.id)) return <Empty icon="lock" title="Not your unit">{notYourUnitMsg(db, me.id, loc)}</Empty>
  const set = (i: number, patch: Partial<CheckoffLine>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setTouched((t) => new Set(t).add(i))
    setChanged(true)
  }
  // Vials pulled during this checkoff ("Expiring Drugs" / "Remove") are gone: drop them from the
  // line's expired list. The count stays as entered, so a short drug is still requested.
  const live = lines.map((l) => (l.expiredItemIds.length ? { ...l, expiredItemIds: l.expiredItemIds.filter((id) => db.items.some((it) => it.id === id && it.status === 'in_stock' && it.locationId === locationId)) } : l))
  // Removing a vial takes it off the truck, so a count already entered drops by the same number (owner 2026-12-06).
  const onRemoved = (vials: { productId: ID }[]) => setLines((ls) => ls.map((l, i) => {
    const n = holdsExpired(l) ? vials.filter((v) => v.productId === l.productId).length : 0
    return n && touched.has(i) && l.mode !== 'confirm' && l.found > 0 ? { ...l, found: Math.max(0, l.found - n) } : l
  }))
  const doneCount = touched.size
  const totalCount = lines.length
  const groups = groupBySection(lines)
  // One page per compartment (owner 2026-12-06): a unit with several compartments opens on the
  // list of compartments; tapping one shows only that compartment's supplies.
  const paged = groups.length > 1
  const shown = paged ? (open === null ? null : groups[open]) : groups[0] ?? null
  const setAll = (idx: number[]) => {
    setLines((ls) => ls.map((l, i) => (idx.includes(i) ? allPresent(db, locationId, l) : l)))
    setTouched((t) => new Set([...t, ...idx]))
    setChanged(true)
  }
  const left = (g: { idx: number[] }) => g.idx.filter((i) => !touched.has(i)).length
  const issuesIn = (g: { idx: number[] }) => g.idx.filter((i) => touched.has(i) && lineStatus(live[i], lineMin(db, locationId, live[i])) !== 'ok').length
  const openGroup = (gi: number | null) => { setOpen(gi); setArea(gi === null ? null : groups[gi].area ?? null); window.scrollTo({ top: 0 }) }
  // Areas (owner 2026-12-06): M102 → Inside / Outside / Red Bag / Monitor → compartment → supplies
  const areas = [...new Set(groups.map((g) => g.area ?? ''))]
  const useAreas = paged && groups.every((g) => g.area) && areas.length > 1
  const inArea = (a: string) => groups.map((g, gi) => ({ g, gi })).filter((x) => x.g.area === a)
  const areaIdx = (a: string) => inArea(a).flatMap((x) => x.g.idx)
  const openArea = (a: string | null) => {
    const list = a ? inArea(a) : []
    if (list.length === 1) return openGroup(list[0].gi) // one compartment (Monitor): straight to its supplies
    setOpen(null); setArea(a); window.scrollTo({ top: 0 })
  }
  const back = () => {
    if (paged && open !== null) return useAreas && area && inArea(area).length > 1 ? (setOpen(null), window.scrollTo({ top: 0 })) : openGroup(null)
    if (useAreas && area) return openArea(null)
    return changed ? setLeave(true) : goBack('checkoffs')
  }
  const scope = shown && paged ? shown.idx : useAreas && area ? areaIdx(area) : null // lines on this page (null = whole unit)
  const nextOpen = (from: number) => {
    for (let k = 1; k <= groups.length; k++) {
      const gi = (from + k) % groups.length
      if (left(groups[gi])) return gi
    }
    return null
  }

  return (
    <div>
      <PageHeader
        back={back}
        title={paged && shown ? shown.name : useAreas && area ? area : `${loc.name} checkoff`}
        subtitle={paged && shown ? `${loc.name} checkoff${shown.area ? ` · ${shown.area}` : ''}` : useAreas && area ? `${loc.name} checkoff` : `${me.name} · started ${fmtDateTime(startedAt)}`}
      />
      <div className="sticky top-[57px] z-20 -mx-4 mb-4 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur lg:-mx-8 lg:px-8 dark:border-slate-800 dark:bg-slate-950/95">
        <div className="flex items-center gap-3 text-sm font-semibold">
          {(() => {
            const d = scope ? scope.filter((i) => touched.has(i)).length : doneCount
            const t = scope ? scope.length : totalCount
            return <><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><div className="h-full bg-emerald-600 transition-all" style={{ width: `${t ? (d / t) * 100 : 100}%` }} /></div>{d}/{t} checked</>
          })()}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {/* Set all only inside a compartment, never for the whole truck (owner 2026-12-06) */}
          {shown && shown.idx.length > 0 ? (
            <Button size="sm" variant="secondary" icon="check" className="whitespace-nowrap" onClick={() => setAll(shown.idx)}>Set all to All present</Button>
          ) : <span />}
          {/* in a compartment: only when that compartment holds an expiring drug, and only those drugs */}
          <PullExpired locationId={locationId} kind="header" onRemoved={onRemoved} productIds={scope ? scope.filter((i) => holdsExpired(lines[i])).map((i) => lines[i].productId) : undefined} />
        </div>
      </div>

      {lines.length === 0 && <Card className="mb-4"><Empty title="No supplies on this checklist">Assign supplies to {loc.name} (transfer or Edit layout), or change their check mode in Configure.</Empty></Card>}

      {paged && !shown && useAreas && !area && (
        <ul className="space-y-2">
          {areas.map((a) => {
            const idx = areaIdx(a)
            const n = idx.filter((i) => !touched.has(i)).length
            return <PlaceButton key={a} big name={a} done={idx.length - n} total={idx.length} issues={issuesIn({ idx })} sub={`${inArea(a).length} compartment${inArea(a).length > 1 ? 's' : ''}`} onClick={() => openArea(a)} />
          })}
        </ul>
      )}
      {paged && !shown && (!useAreas || area) && (
        <ul className="space-y-2">
          {groups.map((g, gi) => ({ g, gi })).filter((x) => !useAreas || x.g.area === area).map(({ g, gi }, k) => (
            <PlaceButton key={`${g.area}-${g.name}`} n={k + 1} name={g.name} done={g.idx.length - left(g)} total={g.idx.length} issues={issuesIn(g)} onClick={() => openGroup(gi)} />
          ))}
        </ul>
      )}

      {shown && (
        <Card className="overflow-hidden">
          {!paged && groups.length === 1 && <h2 className="bg-slate-800 px-4 py-2.5 font-bold text-white">{shown.name}</h2>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.idx.map((i) => <LineRow key={`${lines[i].productId}-${i}`} line={live[i]} locationId={locationId} touched={touched.has(i)} set={(p) => set(i, p)} onRemoved={onRemoved} />)}
          </ul>
        </Card>
      )}

      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        {paged && shown ? (
          left(shown) > 0 ? (
            <Button size="lg" className="w-full shadow-lg" icon="chevron" onClick={() => document.querySelector('[data-unchecked]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
              {left(shown)} item{left(shown) > 1 ? 's' : ''} left in {shown.name}
            </Button>
          ) : (() => {
            const nx = nextOpen(open!)
            return nx === null
              ? <Button variant="success" size="lg" className="w-full shadow-lg" icon="check" onClick={() => openGroup(null)}>All compartments checked — back to list</Button>
              : <Button variant="success" size="lg" className="w-full shadow-lg" icon="chevron" onClick={() => openGroup(nx)}>Next: {groups[nx].area && groups[nx].area !== shown.area ? `${groups[nx].area} — ` : ''}{groups[nx].name}</Button>
          })()
        ) : doneCount < totalCount ? (
          <Button size="lg" className="w-full shadow-lg" icon="chevron" onClick={() => {
            if (paged) { const nx = nextOpen(-1); if (nx !== null) openGroup(nx) }
            else document.querySelector('[data-unchecked]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }}>
            {totalCount - doneCount} item{totalCount - doneCount > 1 ? 's' : ''} left — go to next
          </Button>
        ) : (
          <Button variant="success" size="lg" className="w-full shadow-lg" onClick={() => setFinish(true)}>Submit request</Button>
        )}
      </div>

      {finish && <FinishModal loc={loc} id={id} startedAt={startedAt} lines={live} onClose={() => setFinish(false)} />}
      <ConfirmDialog open={leave} onClose={() => setLeave(false)} title="Leave this checkoff?" body="Your progress on this checkoff will be lost." confirmLabel="Leave" danger onConfirm={() => go('checkoffs')} />
    </div>
  )
}

/** One area or compartment on the checkoff list: progress, issues badge, tap to open. */
function PlaceButton({ name, n, big, done, total, issues, sub, onClick }: { name: string; n?: number; big?: boolean; done: number; total: number; issues: number; sub?: string; onClick: () => void }) {
  const all = done === total
  return (
    <li>
      <button onClick={onClick} className={`flex w-full items-center gap-3 rounded-2xl px-4 text-left shadow-sm ring-1 ${big ? 'min-h-20 py-4' : 'min-h-16 py-3'} ${all ? 'bg-emerald-50 ring-emerald-300 dark:bg-emerald-950/30 dark:ring-emerald-800' : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800'}`}>
        {all ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-white"><Icon name="check" className="size-5" /></span> : n !== undefined ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-200 text-sm font-bold dark:bg-slate-700">{n}</span> : null}
        <span className="min-w-0 flex-1"><span className={`block font-bold ${big ? 'text-xl' : 'text-lg'}`}>{name}</span><span className="block text-sm text-slate-500">{done}/{total} checked{sub ? ` · ${sub}` : ''}</span></span>
        {issues > 0 && <Badge tone="red">{issues} issue{issues > 1 ? 's' : ''}</Badge>}
        <Icon name="chevron" className="size-5 text-slate-400" />
      </button>
    </li>
  )
}

function groupBySection(lines: CheckoffLine[]) {
  const out: { name: string; area?: string; idx: number[] }[] = []
  lines.forEach((l, i) => {
    const g = out.at(-1)
    if (g && g.name === l.sectionName && g.area === l.area) g.idx.push(i)
    else out.push({ name: l.sectionName, area: l.area, idx: [i] })
  })
  return out
}

function Toggle({ on, tone, onClick, children }: { on: boolean; tone: 'ok' | 'bad'; onClick: () => void; children: React.ReactNode }) {
  const active = tone === 'ok' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-red-700 text-white ring-red-700'
  return <button onClick={onClick} className={`min-h-11 min-w-24 rounded-xl px-4 font-semibold ring-1 ${on ? active : 'ring-slate-300 dark:ring-slate-600'}`}>{children}</button>
}

/** A checklist line filled in as "All present" (par, or Present); expired vials still need replacing. */
function allPresent(db: ReturnType<typeof useDb>, locationId: ID, line: CheckoffLine): CheckoffLine {
  if (line.mode === 'confirm') return { ...line, found: 1 }
  const p = productById(db, line.productId)
  if (p?.tracking !== 'individual' || !holdsExpired(line)) return { ...line, found: line.par }
  const expired = lotsAt(db, locationId, line.productId).filter((g) => needsReplacing(g.expiration)).flatMap((g) => g.items.map((u) => u.id))
  return { ...line, found: line.par, scannedItemIds: [], expiredItemIds: expired.slice(0, Math.max(0, line.par)) }
}

function LineRow({ line, locationId, touched, set, onRemoved }: { line: CheckoffLine; locationId: ID; touched: boolean; set: (p: Partial<CheckoffLine>) => void; onRemoved: (vials: { productId: ID }[]) => void }) {
  const db = useDb()
  const p = productById(db, line.productId)!
  const min = lineMin(db, locationId, line)
  const status = lineStatus(line, min)
  // Medications: one simple count like everything else. Expired units on the truck are flagged
  // (counted first), so an expired vial still needs replacing even when the count is at par.
  // a drug kept in several compartments shows its dates / Remove only on its first compartment
  const lots = p.tracking === 'individual' && holdsExpired(line) ? lotsAt(db, locationId, p.id) : []
  const expiredHere = lots.filter((g) => needsReplacing(g.expiration)).flatMap((g) => g.items.map((u) => u.id))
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

      {lots.length > 0 && <div className="mt-2 flex items-start gap-2"><div className="min-w-0"><ExpiringSoon locationId={locationId} productId={p.id} /></div><PullExpired locationId={locationId} productId={p.id} kind="line" className="shrink-0" onRemoved={onRemoved} /></div>}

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
  const scoredLines = useMemo(() => lines.map((l) => {
    const min = lineMin(db, loc.id, l)
    return { l, status: lineStatus(l, min), suggest: suggestedQty(l, min) }
  }), [db, lines, loc.id])
  // one request line per supply: a supply in several compartments adds up what each compartment needs
  const scored = useMemo(() => {
    const out: typeof scoredLines = []
    for (const x of scoredLines) {
      const have = out.find((o) => o.l.productId === x.l.productId)
      if (have) have.suggest += x.suggest
      else out.push({ ...x })
    }
    return out
  }, [scoredLines])
  const [repl, setRepl] = useState<Record<ID, number>>(() => Object.fromEntries(scored.filter((x) => x.suggest > 0).map((x) => [x.l.productId, x.suggest])))
  const [confirm, setConfirm] = useState(false)
  const issues = scoredLines.filter((x) => x.status !== 'ok')
  const equipIssues = equipment.filter((e) => !e.ok)
  const [source, setSource] = useState<ID | null>(null)
  const requesting = Object.values(repl).some((q) => q > 0)
  const closets = SECTIONS.map((c) => locationById(db, c.id)).filter((c): c is Location => !!c && !c.archived)
  // what a closet can give (minus supplies on hold for OTHER requests; this unit's own old hold is replaced)
  const ownReq = db.replenishments.find((x) => x.status === 'open' && x.locationId === loc.id)?.id
  const avail = (cid: ID, pid: ID) => availableAt(db, cid, pid, ownReq)
  const shortAt = (cid: ID) => Object.entries(repl).filter(([pid, q]) => q > 0 && avail(cid, pid) < q).length
  const submit = () => {
    const err = api.completeCheckoff({ id, locationId: loc.id, startedAt, signature: me.name, lines, equipment, notes: '', sourceLocationId: requesting ? source : null, replenish: Object.entries(repl).map(([productId, qty]) => ({ productId, qty })) })
    if (!done(err, requesting ? `Supply request sent: ${closetLabel(db, source)} → ${loc.name}` : `${loc.name} checkoff completed`)) return
    // Submitting the request also moves the supplies (owner request 2026-12-06): supplies move now,
    // drug vials are scanned first. The request stays open until Mark filled (on the ambulance).
    const s = currentDb()
    const r = s.replenishments.find((x) => x.status === 'open' && x.locationId === loc.id)
    const src = source ? locationById(s, source) : undefined
    if (r && src && canTransferFrom(s, me.id, src, loc)) {
      const { bulk, itemIds, short } = prefillFromRequest(s, r, src.id)
      const shortMsg = short.length ? ` Not enough at ${closetLabel(s, src.id)}: ${short.map((x) => `${productById(s, x.productId)?.name} (${x.got} of ${x.want})`).join(', ')}.` : ''
      if (itemIds.length) {
        if (shortMsg) toast(shortMsg.trim(), 'warn')
        setTransferPreset(src.id, loc.id, r.id, true)
        return go('transfers', true)
      }
      if (Object.keys(bulk).length) {
        const herr = api.holdForPickup({ replenishmentId: r.id, bulk: Object.entries(bulk).map(([productId, qty]) => ({ productId, qty })), itemIds: [], vialChecks: [] })
        if (!herr) toast(`On hold at ${closetLabel(s, src.id)} for ${loc.name}. Tap Mark filled once it's on the ambulance (within 2 hours).${shortMsg}`, shortMsg ? 'warn' : 'ok')
        else toast(herr, 'err')
      } else if (shortMsg) toast(shortMsg.trim(), 'warn')
    }
    go('checkoffs')
  }
  return (
    <>
    <Modal open onClose={onClose} wide title={`Submit request: ${loc.name}`} footer={<><Button onClick={onClose}>Back</Button><Button variant="success" size="lg" icon="check" disabled={requesting && !source} onClick={() => setConfirm(true)}>Submit request</Button></>}>
      <div className="space-y-5">
        <div>
          <h3 className="mb-1 font-bold">Issues found ({issues.length + equipIssues.length})</h3>
          {issues.length + equipIssues.length === 0 ? <p className="text-emerald-700 dark:text-emerald-400">Everything checked OK.</p> : (
            <ul className="space-y-1 text-sm">
              {issues.map(({ l, status }) => <li key={`${l.productId}-${l.sectionName}`} className="flex justify-between gap-2"><span>{productById(db, l.productId)?.name}{l.spot !== undefined && <span className="text-slate-500"> ({l.area ? `${l.area} — ` : ''}{l.sectionName})</span>} <span className="text-slate-500">— found {Math.max(0, l.found)}{l.found < 0 ? `, ${-l.found} extra requested` : ''}{l.expiredItemIds.length ? `, ${l.expiredItemIds.length} expired or expiring, replace` : ''}{l.note && ` · ${l.note}`}</span></span><Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge></li>)}
              {equipIssues.map((e) => <li key={e.name} className="flex justify-between gap-2"><span>{e.name} <span className="text-slate-500">— {e.note}</span></span><Badge tone="red">Equipment</Badge></li>)}
            </ul>
          )}
          {lines.some((l) => discrepancy(l) !== 0) && <p className="mt-2 text-sm text-slate-500">Count differences are saved with this checkoff. When the request is marked filled, the unit's supply counts are set to what you found plus what was delivered.</p>}
        </div>

        <div>
          <h3 className="mb-1 font-bold">Supply request</h3>
          {scored.filter((x) => x.l.mode !== 'confirm' || x.suggest).length === 0 ? <p className="text-sm text-slate-500">Nothing to request.</p> : (
            <ul className="space-y-1.5">
              {scored.map(({ l, suggest }) => (repl[l.productId] !== undefined || suggest > 0) && (
                <li key={l.productId} className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={(repl[l.productId] ?? 0) > 0} onChange={(e) => setRepl((r) => ({ ...r, [l.productId]: e.target.checked ? Math.max(1, suggest) : 0 }))} />{productById(db, l.productId)?.name}</label>
                  {source && requesting && (repl[l.productId] ?? 0) > 0 && <span className={`ml-auto text-xs ${avail(source, l.productId) < (repl[l.productId] ?? 0) ? 'font-semibold text-amber-600' : 'text-slate-500'}`}>{avail(source, l.productId)} at {closetLabel(db, source)}</span>}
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
          <p className="mt-2 text-xs text-slate-500">One request for this whole checkoff. Suggested amounts restock to par. Submitting puts the supplies on hold at the closet you pick (drug vials are scanned first). They move when you tap Mark filled on the unit's card — within 2 hours, or they go back to the closet.</p>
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


/** Monthly drug expiration audit on a MICU card (owner 2026-12-07; on/off in Administration). */
function DrugAuditLine({ locationId, canPerform }: { locationId: ID; canPerform: boolean }) {
  const db = useDb()
  const me = useMe()
  const st = drugAuditStatus(db, locationId)
  if (!st) return null
  // owner 2026-12-31: a way to view the drug date audit report (admin, supply manager, FTO — the Records viewers)
  const last = drugAuditReports(db, me.id, locationId)[0]
  const view = last && <Button size="sm" variant="ghost" icon="clipboard" onClick={() => go(`record-${last.id}`)}>View {st.done ? 'audit report' : `last audit report (${fmtDate(last.at.slice(0, 10))})`}</Button>
  if (st.done) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-emerald-700 dark:text-emerald-400">✓ Drug audit done {fmtDate(st.done.date)} · next due {fmtDate(st.next)}</span>
        {view}
      </div>
    )
  }
  const soon = st.daysLeft <= 7
  const tone = st.overdue ? 'text-red-700 dark:text-red-400 font-bold' : soon ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-slate-500'
  const when = st.overdue ? `OVERDUE since ${fmtDate(st.due)}` : st.daysLeft === 0 ? 'due TODAY' : `due ${fmtDate(st.due)}${soon ? ` (in ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'})` : ''}`
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className={`text-sm ${tone}`}>Monthly drug audit {when}</span>
      {canPerform && soon && <Button size="sm" icon="scan" onClick={() => go(`drugaudit-${locationId}`)}>Start drug audit</Button>}
      {/* owner 2026-12-07: "add a button so I can test it now" — an early audit saves the vial dates but doesn't count for the due date */}
      {canPerform && !soon && <Button size="sm" variant="ghost" icon="scan" onClick={() => go(`drugaudit-${locationId}`)}>Try drug audit now (early — doesn't count for {fmtDate(st.due)})</Button>}
      {view}
    </div>
  )
}
