import { useMemo, useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { layoutOf, locationById, onHand, productById } from '../domain/queries'
import type { ID } from '../domain/types'
import { goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, done, Empty, Icon, PageHeader } from '../ui/kit'
import { ShelfButton } from './InventoryLocations'

/**
 * Edit par quantities of a room / MICU (owner 2026-12-06: Rooms / Units → Edit → Edit par quantities).
 * Same organization as the checkoff: MICU with areas → cabinets → supplies; room → shelves → supplies.
 * A supply kept in several compartments has its own par in each (the supply's par is the sum).
 * Changes are kept while moving between pages; nothing is saved until Save par.
 */
interface Line { key: string; stockId: ID; spot?: number; productId: ID; par: number; sort: number }
interface Group { id: string; name: string; area?: string; lines: Line[] }

export default function ParEditor({ locationId }: { locationId: ID }) {
  const db = useDb()
  const canEdit = useCan('catalog.edit')
  const loc = locationById(db, locationId)
  const [draft, setDraft] = useState<Record<string, number>>({})
  const [area, setArea] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [leave, setLeave] = useState(false)

  const groups = useMemo<Group[]>(() => {
    const lay = layoutOf(db, locationId)
    const stock = db.stock.filter((x) => x.locationId === locationId && productById(db, x.productId) && !productById(db, x.productId)!.archived)
    const lineOf = (sectionId: ID | null): Line[] => stock.flatMap((st) =>
      st.spots?.length
        ? st.spots.map((sp, k) => ({ sp, k })).filter(({ sp }) => sp.sectionId === sectionId).map(({ sp, k }) => ({ key: `${st.id}#${k}`, stockId: st.id, spot: k, productId: st.productId, par: sp.par, sort: sp.sort }))
        : st.sectionId === sectionId || (sectionId === null && !lay.sections.some((g) => g.section.id === st.sectionId)) ? [{ key: st.id, stockId: st.id, productId: st.productId, par: st.max, sort: st.sort }] : [],
    ).sort((a, b) => a.sort - b.sort)
    const g: Group[] = lay.sections.map(({ section }) => ({ id: section.id, name: section.name, area: section.area, lines: lineOf(section.id) }))
    const un = lineOf(null)
    if (un.length) g.push({ id: 'un', name: lay.sections.length ? 'Not on a shelf' : 'All supplies', lines: un })
    return g.filter((x) => x.lines.length)
  }, [db, locationId])

  if (!loc) return <Empty title="Location not found" />
  const micu = loc.kind === 'ambulance'
  const word = micu ? 'cabinet' : 'shelf'
  const back = () => goBack('units')
  if (!canEdit) {
    return (
      <div>
        <PageHeader back={back} title={`Par quantities: ${loc.name}`} />
        <Empty icon="lock" title="Not allowed">Only administrators and supply managers can change par.</Empty>
      </div>
    )
  }

  const value = (l: Line) => draft[l.key] ?? l.par
  const all = groups.flatMap((g) => g.lines)
  const changed = all.filter((l) => value(l) !== l.par)
  const set = (l: Line, n: number) => setDraft((d) => ({ ...d, [l.key]: Math.max(0, n) }))
  const changesIn = (lines: Line[]) => lines.filter((l) => value(l) !== l.par).length

  const areas = [...new Set(groups.map((g) => g.area ?? ''))]
  const useAreas = groups.length > 1 && groups.every((g) => g.area) && areas.length > 1
  const paged = groups.length > 1
  const shown = open !== null ? groups.find((g) => g.id === open) : !paged ? groups[0] : undefined
  const listed = useAreas ? (area ? groups.filter((g) => g.area === area) : []) : groups
  const nextGroup = shown && paged ? (useAreas ? groups : listed)[(useAreas ? groups : listed).indexOf(shown) + 1] : undefined
  const scrollTop = () => window.scrollTo({ top: 0 })
  const goTo = (id: string | null, a: string | null = area) => { setOpen(id); setArea(a); scrollTop() }
  const pageBack = () => {
    if (open !== null) return useAreas && area && groups.filter((g) => g.area === area).length > 1 ? goTo(null) : goTo(null, null)
    if (area !== null) return goTo(null, null)
    return changed.length ? setLeave(true) : back()
  }
  const save = () => {
    if (done(api.setPars(loc.id, changed.map((l) => ({ stockId: l.stockId, ...(l.spot !== undefined ? { spot: l.spot } : {}), par: value(l) }))), `Par saved for ${loc.name}`)) { setDraft({}); back() }
  }
  const title = shown && paged ? shown.name : area ?? `Par quantities: ${loc.name}`

  return (
    <div>
      <PageHeader back={pageBack} title={title}
        subtitle={shown && paged ? `Par quantities: ${loc.name}${shown.area ? ` · ${shown.area}` : ''}` : area ? `Par quantities: ${loc.name}` : `How many of each supply should be in each ${word}. ${micu ? 'The checkoff asks for what is missing below par.' : 'Restock requests fill back up to par.'}`} />

      {groups.length === 0 && <Card><Empty icon="box" title="Nothing stocked here yet">Add supplies with Edit layout or a transfer first.</Empty></Card>}

      {!shown && useAreas && !area && (
        <ul className="space-y-2">
          {areas.map((a) => {
            const gs = groups.filter((g) => g.area === a)
            const n = changesIn(gs.flatMap((g) => g.lines))
            return <ShelfButton key={a} name={a} sub={`${gs.length} ${gs.length === 1 ? word : micu ? 'cabinets' : 'shelves'}`} badge={n ? <Badge tone="amber">{n} changed</Badge> : undefined}
              onClick={() => (gs.length === 1 ? goTo(gs[0].id, a) : goTo(null, a))} />
          })}
        </ul>
      )}
      {!shown && paged && (!useAreas || area) && (
        <ul className="space-y-2">
          {listed.map((g) => {
            const n = changesIn(g.lines)
            return <ShelfButton key={g.id} name={g.name} sub={`${g.lines.length} supplies`} badge={n ? <Badge tone="amber">{n} changed</Badge> : undefined} onClick={() => goTo(g.id)} />
          })}
        </ul>
      )}

      {shown && (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.lines.map((l) => {
              const p = productById(db, l.productId)!
              const v = value(l)
              return (
                <li key={l.key} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${v !== l.par ? 'bg-amber-50 dark:bg-amber-950/40' : ''}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{p.name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
                      Par was {l.par}{!micu && <> · {onHand(db, loc.id, p.id)} on hand</>}
                      {v !== l.par && <Badge tone={v < l.par ? 'red' : 'blue'}>{v > l.par ? '+' : ''}{v - l.par}</Badge>}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label={`Lower par ${p.name}`} onClick={() => set(l, v - 1)}><Icon name="minus" /></button>
                    <input inputMode="numeric" aria-label={`${p.name} par`} className="num h-11 w-20 rounded-xl text-center text-lg font-bold ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={String(v)} onChange={(e) => set(l, Number(e.target.value.replace(/\D/g, '') || 0))} />
                    <button className="grid size-11 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800" aria-label={`Raise par ${p.name}`} onClick={() => set(l, v + 1)}><Icon name="plus" /></button>
                  </span>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      {shown && paged && (
        <div className="mt-4">
          {nextGroup
            ? <Button size="lg" className="w-full" icon="chevron" onClick={() => goTo(nextGroup.id, nextGroup.area ?? null)}>Next: {nextGroup.area && nextGroup.area !== shown.area ? `${nextGroup.area} — ` : ''}{nextGroup.name}</Button>
            : <Button size="lg" className="w-full" onClick={() => goTo(null, null)}>Back to all {micu ? 'areas' : 'shelves'}</Button>}
        </div>
      )}

      <div className="sticky bottom-20 z-20 mt-4 lg:bottom-4">
        <Card className="flex items-center gap-3 p-3 shadow-lg">
          <span className="flex-1 text-sm font-semibold">{changed.length === 0 ? 'No changes yet' : `${changed.length} par ${changed.length === 1 ? 'change' : 'changes'}`}</span>
          <Button onClick={() => (changed.length ? setLeave(true) : back())}>Cancel</Button>
          <Button variant="primary" icon="check" disabled={!changed.length} onClick={save}>Save par</Button>
        </Card>
      </div>
      <ConfirmDialog open={leave} onClose={() => setLeave(false)} title="Discard par changes?" body="Your par changes are not saved yet." confirmLabel="Discard changes" danger onConfirm={back} />
    </div>
  )
}
