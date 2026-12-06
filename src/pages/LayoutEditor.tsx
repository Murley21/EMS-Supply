import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, useDb } from '../api/store'
import { activeLocations, layoutOf, onHand, productById } from '../domain/queries'
import type { ID, Location } from '../domain/types'
import { newId } from '../domain/util'
import { goBack } from '../router'
import { Badge, Button, ConfirmDialog, done, Field, Icon, inputCls, Modal, PageHeader, toast } from '../ui/kit'

/**
 * Edit layout (owner 2026-12-06): organized the same way as the checkoff / closet pages.
 *   MICU with areas: areas (Inside / Outside / Red Bag / Monitor) → cabinets → supplies
 *   Room: shelves → supplies
 * Drag ⠿ to put supplies (or cabinets / shelves) in order; "Move" sends a supply to another cabinet / shelf.
 * Nothing is saved until Save layout. Quantities, lots and expirations are never changed by the layout.
 */
const UN = 'unassigned'

interface Sec { id: ID; name: string; area?: string }
interface Draft {
  sections: Sec[]
  /** section id (or UN) → entries in order. Entry = productId, or "productId#k" for the supply's k-th other compartment (Stock.spots[k]). */
  containers: Record<string, string[]>
  stockIds: Record<ID, ID | null> // productId → existing stock row (null = new on save)
}
const pidOf = (key: string) => key.split('#')[0]
const spotOf = (key: string) => Number(key.split('#')[1] ?? 0)

function draftFrom(db: ReturnType<typeof useDb>, locationId: ID): Draft {
  const lay = layoutOf(db, locationId)
  const containers: Record<string, string[]> = { [UN]: lay.unassigned.map((s) => s.productId) }
  const stockIds: Record<ID, ID | null> = {}
  const here = db.stock.filter((x) => x.locationId === locationId)
  for (const g of lay.sections) {
    const rows = g.stock.map((s) => ({ key: s.productId, sort: s.spots?.[0]?.sort ?? s.sort }))
    for (const st of here) (st.spots ?? []).forEach((sp, k) => { if (k > 0 && sp.sectionId === g.section.id) rows.push({ key: `${st.productId}#${k}`, sort: sp.sort }) })
    containers[g.section.id] = rows.sort((a, b) => a.sort - b.sort).map((r) => r.key)
  }
  for (const s of here) stockIds[s.productId] = s.id
  return { sections: lay.sections.map((g) => ({ id: g.section.id, name: g.section.name, ...(g.section.area ? { area: g.section.area } : {}) })), containers, stockIds }
}

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)

export default function LayoutEditor({ location }: { location: Location }) {
  const db = useDb()
  const initial = useMemo(() => draftFrom(db, location.id), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<Draft>(initial)
  const [history, setHistory] = useState<Draft[]>([])
  const [area, setArea] = useState<string | null>(null) // area page shown
  const [open, setOpen] = useState<string | null>(null) // section id (or UN) shown
  const [moving, setMoving] = useState<string | null>(null) // entry (supply / compartment) being sent to another cabinet / shelf
  const [addOpen, setAddOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [productOpen, setProductOpen] = useState(false)
  const [leave, setLeave] = useState(false)
  const dirty = !sameDraft(draft, initial)
  const micu = location.kind === 'ambulance'
  const word = micu ? 'cabinet' : 'shelf'
  const Word = micu ? 'Cabinet' : 'Shelf'

  const change = (next: Draft) => {
    setHistory((h) => [...h.slice(-49), draft])
    setDraft(next)
  }
  const undo = () => {
    if (!history.length) return
    setDraft(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  // Areas: only when every section has one (M102). Other units / rooms: a plain list of cabinets / shelves.
  const areas = [...new Set(draft.sections.map((s) => s.area ?? ''))]
  const useAreas = draft.sections.length > 0 && draft.sections.every((s) => s.area) && areas.length > 1
  const shownSecs = useAreas ? (area ? draft.sections.filter((s) => s.area === area) : []) : draft.sections
  const openSec = open === null ? undefined : open === UN ? { id: UN, name: 'Not assigned' } as Sec : draft.sections.find((s) => s.id === open)

  const scrollTop = () => window.scrollTo({ top: 0 })
  const leaveEditor = () => goBack(`loc-${location.id}`)
  const back = () => {
    if (open !== null) { setOpen(null); return scrollTop() }
    if (area !== null) { setArea(null); return scrollTop() }
    return dirty ? setLeave(true) : leaveEditor()
  }

  const save = () => {
    // Supplies get position = their index in slots (saveLayout). An extra compartment entry sits just after the
    // supply above it in the same running order (last + 0.001 · k), so each cabinet keeps the order shown here.
    const slots: { stockId: ID | null; productId: ID; sectionId: ID | null }[] = []
    const spots: { productId: ID; spot: number; sectionId: ID; sort: number }[] = []
    let last = -1
    let k = 0
    for (const s of draft.sections) {
      for (const key of draft.containers[s.id] ?? []) {
        if (spotOf(key)) spots.push({ productId: pidOf(key), spot: spotOf(key), sectionId: s.id, sort: last + ++k / 1000 })
        else { last = slots.push({ stockId: draft.stockIds[key] ?? null, productId: key, sectionId: s.id }) - 1; k = 0 }
      }
    }
    for (const pid of draft.containers[UN] ?? []) slots.push({ stockId: draft.stockIds[pid] ?? null, productId: pid, sectionId: null })
    if (done(api.saveLayout(location.id, { sections: draft.sections, slots, spots }), 'Layout saved')) leaveEditor()
  }

  const addSection = (name: string) => {
    const id = newId()
    const sec: Sec = { id, name, ...(useAreas && area ? { area } : {}) }
    const secs = [...draft.sections]
    const lastInArea = useAreas && area ? secs.map((s) => s.area).lastIndexOf(area) : -1
    secs.splice(lastInArea >= 0 ? lastInArea + 1 : secs.length, 0, sec)
    change({ ...draft, sections: secs, containers: { ...draft.containers, [id]: [] } })
  }
  const rename = (id: ID, name: string) => setDraft({ ...draft, sections: draft.sections.map((s) => (s.id === id ? { ...s, name } : s)) })
  const remove = (id: ID) => {
    const c = { ...draft.containers }
    delete c[id]
    change({ ...draft, sections: draft.sections.filter((s) => s.id !== id), containers: c })
    setOpen(null)
  }
  const reorderSections = (from: ID, to: ID) => {
    const ids = draft.sections.map((s) => s.id)
    change({ ...draft, sections: arrayMove(draft.sections, ids.indexOf(from), ids.indexOf(to)) })
  }
  const reorderSupplies = (c: string, from: ID, to: ID) => {
    const list = draft.containers[c]
    change({ ...draft, containers: { ...draft.containers, [c]: arrayMove(list, list.indexOf(from), list.indexOf(to)) } })
  }
  const moveTo = (key: string, to: string) => {
    const pid = key
    const from = Object.keys(draft.containers).find((c) => draft.containers[c].includes(pid))
    if (!from || from === to) return
    change({ ...draft, containers: { ...draft.containers, [from]: draft.containers[from].filter((x) => x !== pid), [to]: [...(draft.containers[to] ?? []), pid] } })
    const dest = to === UN ? 'Not assigned' : draft.sections.find((s) => s.id === to)?.name
    toast(`${productById(db, pidOf(pid))?.name} moved to ${dest}. Save layout to keep it.`)
  }

  const copyFrom = (srcId: ID) => {
    const src = draftFrom(db, srcId)
    const placed = new Set<ID>()
    const containers: Record<string, ID[]> = {}
    const sections = src.sections.map((s) => {
      const id = newId()
      // copies each supply once (its first compartment); extra compartments belong to the other MICU's list
      containers[id] = src.containers[s.id].filter((key) => !spotOf(key) && !placed.has(key) && placed.add(key))
      return { ...s, id }
    })
    const stockIds = { ...draft.stockIds }
    let added = 0
    for (const pid of placed) if (!(pid in stockIds)) { stockIds[pid] = null; added++ }
    // supplies here that the source layout doesn't have stay unassigned
    containers[UN] = Object.keys(stockIds).filter((pid) => !placed.has(pid))
    change({ sections, containers, stockIds })
    setArea(null); setOpen(null)
    const srcName = db.locations.find((l) => l.id === srcId)?.name
    toast(`Copied ${sections.length} sections from ${srcName}${added ? ` (${added} products added with 0 on hand)` : ''}. Review, then Save.`)
  }
  const addProduct = (pid: ID) => {
    const to = open ?? UN
    change({ ...draft, containers: { ...draft.containers, [to]: [...(draft.containers[to] ?? []), pid] }, stockIds: { ...draft.stockIds, [pid]: null } })
  }

  const notHere = db.products.filter((p) => !p.archived && !(p.id in draft.stockIds)).sort((a, b) => a.name.localeCompare(b.name))
  const count = (id: string) => draft.containers[id]?.length ?? 0
  // a supply's other compartments (Stock.spots) are shown, greyed, where they are; they keep their place
  const nameOf = (key: string) => productById(db, pidOf(key))?.name ?? '?'
  const where = (key: string) => Object.keys(draft.containers).find((c) => draft.containers[c].includes(key))
  // sections already holding this supply (any of its compartments) — it can't be in one compartment twice
  const holding = (key: string) => Object.keys(draft.containers).filter((c) => c !== where(key) && draft.containers[c].some((x) => pidOf(x) === pidOf(key)))
  const title = openSec ? openSec.name || `(unnamed ${word})` : area ?? `Edit ${micu ? 'MICU' : 'room'} layout: ${location.name}`

  return (
    <div>
      <PageHeader
        back={back}
        title={<span className="flex flex-wrap items-center gap-2">{title} <Badge tone="amber">Editing</Badge></span>}
        subtitle={openSec || area ? `Edit layout: ${location.name}${openSec && area ? ` · ${area}` : ''}` : `Drag ⠿ to put things in order. Tap a ${word} to arrange its supplies or send one to another ${word}. Nothing changes until you Save.`}
      />

      <div className="sticky top-[57px] z-20 -mx-4 mb-4 flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur lg:-mx-8 lg:px-8 dark:border-slate-800 dark:bg-slate-950/95">
        {!openSec && (!useAreas || area) && <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>Add {word}</Button>}
        <Button icon="undo" onClick={undo} disabled={!history.length}>Undo</Button>
        {/* MICUs only: no two station supply closets are laid out the same (owner decision). */}
        {micu && !openSec && !area && <Button icon="copy" onClick={() => setCopyOpen(true)}>Copy layout from…</Button>}
        {openSec && <Button icon="box" onClick={() => setProductOpen(true)} disabled={!notHere.length}>Add product</Button>}
        <div className="flex-1" />
        <Button onClick={() => (dirty ? setLeave(true) : leaveEditor())}>Cancel</Button>
        <Button variant="success" icon="check" onClick={save} disabled={!dirty}>Save layout</Button>
      </div>

      {/* Areas (M102) */}
      {!openSec && useAreas && !area && (
        <ul className="space-y-2">
          {areas.map((a) => {
            const secs = draft.sections.filter((s) => s.area === a)
            return <NavRow key={a} big name={a} sub={`${secs.length} ${secs.length === 1 ? word : micu ? 'cabinets' : 'shelves'} · ${secs.reduce((n, s) => n + count(s.id), 0)} supplies`} onClick={() => { setArea(a); scrollTop() }} />
          })}
        </ul>
      )}

      {/* Cabinets / shelves: drag to order, tap to open */}
      {!openSec && (!useAreas || area) && (
        <>
          {shownSecs.length === 0 && (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-500 dark:border-slate-700">
              No {micu ? 'cabinets' : 'shelves'} yet. Press <b>Add {word}</b> and type a name like “{micu ? 'Cabinet A' : 'Shelf 1'}”.
            </div>
          )}
          <Sortable ids={shownSecs.map((s) => s.id)} onMove={reorderSections} overlay={(id) => <div className="rounded-2xl bg-slate-800 px-4 py-4 font-bold text-white shadow-2xl">{draft.sections.find((s) => s.id === id)?.name}</div>}>
            {(id, handle) => {
              const s = draft.sections.find((x) => x.id === id)!
              return <NavRow name={s.name || `(unnamed ${word})`} sub={`${count(id)} supplies`} handle={handle} onClick={() => { setOpen(id); scrollTop() }} />
            }}
          </Sortable>
          {!area && count(UN) > 0 && (
            <ul className="mt-4"><NavRow name="Not assigned" sub={`${count(UN)} supplies not on a ${word} yet`} muted onClick={() => { setOpen(UN); scrollTop() }} /></ul>
          )}
        </>
      )}

      {/* One cabinet / shelf: rename, drag supplies, Move */}
      {openSec && (
        <div className="space-y-3">
          {open !== UN && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1"><Field label={`${Word} name`}>
                <input aria-label="Section name" className={inputCls} value={openSec.name} onFocus={() => setHistory((h) => [...h.slice(-49), draft])} onChange={(e) => rename(openSec.id, e.target.value)} />
              </Field></div>
              <Button variant="danger" icon="trash" disabled={count(openSec.id) > 0} title="Move supplies out before deleting" onClick={() => remove(openSec.id)}>Delete {word}</Button>
            </div>
          )}
          {count(openSec.id) === 0 && <div className="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-500 dark:border-slate-700">Nothing here. Use <b>Move</b> on a supply in another {word}, or Add product.</div>}
          <Sortable ids={draft.containers[openSec.id] ?? []} onMove={(a, b) => reorderSupplies(openSec.id, a, b)} overlay={(key) => <ProductCard name={nameOf(key)} qty={onHand(db, location.id, pidOf(key))} overlay />}>
            {(key, handle) => (
              <ProductCard name={nameOf(key)} qty={onHand(db, location.id, pidOf(key))} handle={handle}
                action={<Button size="sm" icon="swap" aria-label={`Move ${nameOf(key)}`} onClick={() => setMoving(key)}>Move</Button>} />
            )}
          </Sortable>
        </div>
      )}

      <MoveModal open={moving !== null} onClose={() => setMoving(null)} name={moving ? nameOf(moving) : ''} word={word}
        sections={draft.sections} current={moving ? where(moving) : undefined} taken={moving ? holding(moving) : []} canUnassign={!!moving && !spotOf(moving) && holding(moving).length === 0} count={count}
        onPick={(to) => { if (moving) moveTo(moving, to); setMoving(null) }} />

      <AddSectionModal open={addOpen} onClose={() => setAddOpen(false)} word={word} micu={micu} existing={draft.sections.map((s) => s.name)} onAdd={addSection} />

      <Modal open={copyOpen} onClose={() => setCopyOpen(false)} title="Copy layout from another MICU">
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Replaces this draft's cabinets with a copy of another MICU's cabinets and supply order. Nothing is saved until you press Save. After saving, the two layouts are independent.</p>
        <div className="space-y-2">
          {activeLocations(db).filter((l) => l.id !== location.id && l.kind === 'ambulance').map((l) => (
            <Button key={l.id} className="w-full justify-between" onClick={() => { copyFrom(l.id); setCopyOpen(false) }}>
              {l.name} <span className="text-sm font-normal text-slate-500">{db.sections.filter((s) => s.locationId === l.id).length} sections</span>
            </Button>
          ))}
        </div>
      </Modal>

      <Modal open={productOpen} onClose={() => setProductOpen(false)} title={`Add a product to ${openSec?.name ?? location.name}`}>
        <p className="mb-3 text-sm text-slate-500">Adds the product to this {word} with 0 on hand, so it shows on checklists and can be given a par.</p>
        <div className="space-y-2">
          {notHere.map((p) => <Button key={p.id} className="w-full justify-start" onClick={() => { addProduct(p.id); setProductOpen(false) }}>{p.name}</Button>)}
        </div>
      </Modal>

      <ConfirmDialog open={leave} onClose={() => setLeave(false)} title="Discard changes?" body="You have unsaved layout changes. Leave without saving?" confirmLabel="Discard changes" danger onConfirm={leaveEditor} />
    </div>
  )
}

/** A vertical list you can put in order by dragging the ⠿ handle (mouse, finger or keyboard). */
function Sortable({ ids, onMove, overlay, children }: { ids: ID[]; onMove: (from: ID, to: ID) => void; overlay: (id: ID) => ReactNode; children: (id: ID, handle: ReactNode) => ReactNode }) {
  const [active, setActive] = useState<ID | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const end = (e: DragEndEvent) => {
    setActive(null)
    if (e.over && e.active.id !== e.over.id) onMove(String(e.active.id), String(e.over.id))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={(e: DragStartEvent) => setActive(String(e.active.id))} onDragEnd={end} onDragCancel={() => setActive(null)}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="space-y-2">
          {ids.map((id) => <SortableItem key={id} id={id}>{(handle) => children(id, handle)}</SortableItem>)}
        </ul>
      </SortableContext>
      <DragOverlay>{active && overlay(active)}</DragOverlay>
    </DndContext>
  )
}

function SortableItem({ id, children }: { id: ID; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? 'opacity-30' : ''}>
      {children(<Handle setRef={setActivatorNodeRef} listeners={listeners} attributes={attributes} />)}
    </li>
  )
}

function Handle(props: { setRef: (el: HTMLElement | null) => void; listeners: object | undefined; attributes: object }) {
  return (
    <span ref={props.setRef} {...props.attributes} {...props.listeners} aria-label="Drag to reorder" role="button"
      className="grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-xl text-slate-400 hover:bg-slate-100 active:cursor-grabbing dark:hover:bg-slate-800">
      <Icon name="grip" className="size-6 stroke-[3]" />
    </span>
  )
}

function NavRow({ name, sub, handle, big, muted, onClick }: { name: string; sub: string; handle?: ReactNode; big?: boolean; muted?: boolean; onClick: () => void }) {
  const Row = handle ? 'div' : 'li'
  return (
    <Row className={`flex items-center gap-1 rounded-2xl pr-2 pl-1 shadow-sm ring-1 ${muted ? 'bg-slate-100 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800' : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800'}`}>
      {handle}
      <button onClick={onClick} className={`flex min-w-0 flex-1 items-center gap-3 py-3 text-left ${handle ? '' : 'pl-3'} ${big ? 'min-h-20' : 'min-h-16'}`}>
        <span className="min-w-0 flex-1"><span className={`block font-bold ${big ? 'text-xl' : 'text-lg'}`}>{name}</span><span className="block text-sm text-slate-500">{sub}</span></span>
        <Icon name="chevron" className="size-5 text-slate-400" />
      </button>
    </Row>
  )
}

function ProductCard({ name, qty, handle, action, overlay }: { name: string; qty: number; handle?: ReactNode; action?: ReactNode; overlay?: boolean }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl bg-white py-1 pr-2 pl-1 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700 ${overlay ? 'shadow-2xl ring-2 ring-red-400' : ''}`}>
      {handle ?? <span className="grid size-11 place-items-center text-slate-400"><Icon name="grip" className="size-6 stroke-[3]" /></span>}
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{name}</span><span className="num block text-xs text-slate-500">{qty} on hand</span></span>
      {action}
    </div>
  )
}

function MoveModal({ open, onClose, name, word, sections, current, taken, canUnassign, count, onPick }: { open: boolean; onClose: () => void; name: string; word: string; sections: Sec[]; current?: string; taken: string[]; canUnassign: boolean; count: (id: string) => number; onPick: (to: string) => void }) {
  const areas = [...new Set(sections.map((s) => s.area ?? ''))]
  return (
    <Modal open={open} onClose={onClose} title={`Move ${name} to…`}>
      <p className="mb-3 text-sm text-slate-500">Pick the {word} it now lives in. It goes to the bottom of that {word}; drag it into place there.</p>
      <div className="space-y-4">
        {areas.map((a) => (
          <div key={a}>
            {a && <h3 className="mb-1.5 text-sm font-bold tracking-wide text-slate-500 uppercase">{a}</h3>}
            <div className="space-y-1.5">
              {sections.filter((s) => (s.area ?? '') === a).map((s) => (
                <Button key={s.id} className="w-full justify-between" disabled={s.id === current || taken.includes(s.id)} onClick={() => onPick(s.id)}>
                  {s.name || `(unnamed ${word})`} <span className="text-sm font-normal text-slate-500">{s.id === current ? 'here now' : taken.includes(s.id) ? 'already has it' : `${count(s.id)} supplies`}</span>
                </Button>
              ))}
            </div>
          </div>
        ))}
        {current !== UN && canUnassign && <Button className="w-full" variant="ghost" onClick={() => onPick(UN)}>Not assigned (take it off the {word}s)</Button>}
      </div>
    </Modal>
  )
}

function AddSectionModal({ open, onClose, onAdd, existing, word, micu }: { open: boolean; onClose: () => void; onAdd: (name: string) => void; existing: string[]; word: string; micu: boolean }) {
  const [name, setName] = useState('')
  const dup = existing.some((e) => e.trim().toLowerCase() === name.trim().toLowerCase())
  const submit = () => {
    if (!name.trim() || dup) return
    onAdd(name.trim())
    setName('')
    onClose()
  }
  const ideas = micu ? ['Cabinet A', 'Drawer 1', 'Airway Bag', 'Drug Box'] : ['Shelf 1', 'Shelf 2', 'Bin A', 'Cabinet A']
  return (
    <Modal open={open} onClose={onClose} title={`Add ${word}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit} disabled={!name.trim() || dup}>Add</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={`${word[0].toUpperCase()}${word.slice(1)} name`} hint={dup ? 'That name is already used here.' : `Any name: ${ideas.slice(0, 3).join(', ')}…`}>
          <input autoFocus aria-label="New section name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={`e.g. ${ideas[0]}`} />
        </Field>
        <div className="mt-3 flex flex-wrap gap-2">
          {ideas.filter((s) => !existing.includes(s)).map((s) => (
            <button key={s} type="button" onClick={() => setName(s)} className="rounded-full px-3 py-1.5 text-sm ring-1 ring-slate-300 dark:ring-slate-600">{s}</button>
          ))}
        </div>
      </form>
    </Modal>
  )
}
