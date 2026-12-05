import {
  closestCenter,
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, useDb } from '../api/store'
import { activeLocations, layoutOf, onHand, productById } from '../domain/queries'
import type { ID, Location } from '../domain/types'
import { newId } from '../domain/util'
import { go } from '../router'
import { Badge, Button, ConfirmDialog, done, Field, Icon, inputCls, Modal, PageHeader, toast } from '../ui/kit'

const UN = 'unassigned'

interface Draft {
  sections: { id: ID; name: string }[]
  containers: Record<string, ID[]> // container id → productIds in order
  stockIds: Record<ID, ID | null> // productId → existing stock row (null = new on save)
}

function draftFrom(db: ReturnType<typeof useDb>, locationId: ID): Draft {
  const lay = layoutOf(db, locationId)
  const containers: Record<string, ID[]> = { [UN]: lay.unassigned.map((s) => s.productId) }
  const stockIds: Record<ID, ID | null> = {}
  for (const g of lay.sections) containers[g.section.id] = g.stock.map((s) => s.productId)
  for (const s of db.stock.filter((x) => x.locationId === locationId)) stockIds[s.productId] = s.id
  return { sections: lay.sections.map((g) => ({ id: g.section.id, name: g.section.name })), containers, stockIds }
}

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)

export default function LayoutEditor({ location }: { location: Location }) {
  const db = useDb()
  const initial = useMemo(() => draftFrom(db, location.id), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<Draft>(initial)
  const [history, setHistory] = useState<Draft[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [dragStart, setDragStart] = useState<Draft | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [productOpen, setProductOpen] = useState(false)
  const [leave, setLeave] = useState(false)
  const dirty = !sameDraft(draft, initial)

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

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const findContainer = (id: string, d = draft): string | undefined => {
    if (id.startsWith('c:')) return id.slice(2)
    if (id.startsWith('p:')) {
      const pid = id.slice(2)
      return Object.keys(d.containers).find((c) => d.containers[c].includes(pid))
    }
    return undefined
  }

  // Sections only collide with sections; supplies collide with supplies and section drop zones.
  const collision: CollisionDetection = (args) => {
    const id = String(args.active.id)
    if (id.startsWith('s:')) return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith('s:')) })
    return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith('s:')) })
  }

  const onDragStart = (e: DragStartEvent) => {
    setActive(String(e.active.id))
    setDragStart(draft)
  }

  const onDragOver = (e: DragOverEvent) => {
    const a = String(e.active.id)
    if (!a.startsWith('p:') || !e.over) return
    const from = findContainer(a)
    const to = findContainer(String(e.over.id))
    if (!from || !to || from === to) return
    setDraft((d) => {
      const pid = a.slice(2)
      const src = d.containers[from].filter((x) => x !== pid)
      const dst = [...d.containers[to]]
      const overId = String(e.over!.id)
      const idx = overId.startsWith('p:') ? dst.indexOf(overId.slice(2)) : dst.length
      dst.splice(idx < 0 ? dst.length : idx, 0, pid)
      return { ...d, containers: { ...d.containers, [from]: src, [to]: dst } }
    })
  }

  const onDragEnd = (e: DragEndEvent) => {
    const a = String(e.active.id)
    const over = e.over ? String(e.over.id) : null
    let next = draft
    if (over && a.startsWith('s:') && over.startsWith('s:') && a !== over) {
      const ids = draft.sections.map((s) => 's:' + s.id)
      next = { ...draft, sections: arrayMove(draft.sections, ids.indexOf(a), ids.indexOf(over)) }
    } else if (over && a.startsWith('p:') && over.startsWith('p:')) {
      const c = findContainer(a)
      if (c && c === findContainer(over)) {
        const list = draft.containers[c]
        const oi = list.indexOf(a.slice(2))
        const ni = list.indexOf(over.slice(2))
        if (oi !== ni) next = { ...draft, containers: { ...draft.containers, [c]: arrayMove(list, oi, ni) } }
      }
    }
    if (dragStart && !sameDraft(dragStart, next)) {
      setHistory((h) => [...h.slice(-49), dragStart])
    }
    setDraft(next)
    setActive(null)
    setDragStart(null)
  }

  const save = () => {
    const slots: { stockId: ID | null; productId: ID; sectionId: ID | null }[] = []
    for (const s of draft.sections) for (const pid of draft.containers[s.id] ?? []) slots.push({ stockId: draft.stockIds[pid] ?? null, productId: pid, sectionId: s.id })
    for (const pid of draft.containers[UN] ?? []) slots.push({ stockId: draft.stockIds[pid] ?? null, productId: pid, sectionId: null })
    if (done(api.saveLayout(location.id, { sections: draft.sections, slots }), 'Layout saved')) go(`loc-${location.id}`)
  }

  const addSection = (name: string) => {
    const id = newId()
    change({ ...draft, sections: [...draft.sections, { id, name }], containers: { ...draft.containers, [id]: [] } })
  }
  const rename = (id: ID, name: string) => setDraft({ ...draft, sections: draft.sections.map((s) => (s.id === id ? { ...s, name } : s)) })
  const remove = (id: ID) => {
    const c = { ...draft.containers }
    delete c[id]
    change({ ...draft, sections: draft.sections.filter((s) => s.id !== id), containers: c })
  }

  const copyFrom = (srcId: ID) => {
    const src = draftFrom(db, srcId)
    const placed = new Set<ID>()
    const containers: Record<string, ID[]> = {}
    const sections = src.sections.map((s) => {
      const id = newId()
      containers[id] = src.containers[s.id].filter((pid) => !placed.has(pid) && placed.add(pid))
      return { id, name: s.name }
    })
    const stockIds = { ...draft.stockIds }
    let added = 0
    for (const pid of placed) if (!(pid in stockIds)) { stockIds[pid] = null; added++ }
    // supplies here that the source layout doesn't have stay unassigned
    containers[UN] = Object.keys(stockIds).filter((pid) => !placed.has(pid))
    change({ sections, containers, stockIds })
    const srcName = db.locations.find((l) => l.id === srcId)?.name
    toast(`Copied ${sections.length} sections from ${srcName}${added ? ` (${added} products added with 0 on hand)` : ''}. Review, then Save.`)
  }

  const addProduct = (pid: ID) => {
    change({ ...draft, containers: { ...draft.containers, [UN]: [...draft.containers[UN], pid] }, stockIds: { ...draft.stockIds, [pid]: null } })
  }

  const notHere = db.products.filter((p) => !p.archived && !(p.id in draft.stockIds))
  const sectionIds = draft.sections.map((s) => 's:' + s.id)
  const activeProduct = active?.startsWith('p:') ? productById(db, active.slice(2)) : undefined
  const activeSection = active?.startsWith('s:') ? draft.sections.find((s) => 's:' + s.id === active) : undefined

  return (
    <div>
      <PageHeader
        back={() => (dirty ? setLeave(true) : go(`loc-${location.id}`))}
        title={<span className="flex flex-wrap items-center gap-2">Edit layout: {location.name} <Badge tone="amber">Editing mode</Badge></span>}
        subtitle="Drag the ⠿ handles to reorder sections and supplies. Quantities, lots and expirations are never changed by the layout."
      />

      <div className="sticky top-[57px] z-20 -mx-4 mb-4 flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur lg:-mx-8 lg:px-8 dark:border-slate-800 dark:bg-slate-950/95">
        <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>Add Section</Button>
        <Button icon="undo" onClick={undo} disabled={!history.length}>Undo</Button>
        {/* MICUs only: no two station supply closets are laid out the same (owner decision). */}
        {location.kind === 'ambulance' && <Button icon="copy" onClick={() => setCopyOpen(true)}>Copy layout from…</Button>}
        <Button icon="box" onClick={() => setProductOpen(true)} disabled={!notHere.length}>Add product</Button>
        <div className="flex-1" />
        <Button onClick={() => (dirty ? setLeave(true) : go(`loc-${location.id}`))}>Cancel</Button>
        <Button variant="success" icon="check" onClick={save} disabled={!dirty}>Save layout</Button>
      </div>

      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { if (dragStart) setDraft(dragStart); setActive(null) }}>
        <SortableContext items={sectionIds} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {draft.sections.map((s) => (
              <SortableSection key={s.id} id={s.id} name={s.name} count={draft.containers[s.id]?.length ?? 0} onRename={(n) => rename(s.id, n)} onRenameDone={(old) => old !== s.name && setHistory((h) => [...h, { ...draft, sections: draft.sections.map((x) => (x.id === s.id ? { ...x, name: old } : x)) }])} onDelete={() => remove(s.id)}>
                <ProductList containerId={s.id} pids={draft.containers[s.id] ?? []} locationId={location.id} />
              </SortableSection>
            ))}
          </div>
        </SortableContext>
        {draft.sections.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-500 dark:border-slate-700">
            No sections yet. Press <b>Add Section</b> and type a name like “Cabinet A”, “Drawer 1” or “Airway Bag”.
          </div>
        )}
        <div className="mt-5 rounded-2xl bg-slate-100 p-3 dark:bg-slate-900">
          <h3 className="mb-2 px-1 font-bold text-slate-600 dark:text-slate-300">Not assigned to a section ({draft.containers[UN]?.length ?? 0})</h3>
          <ProductList containerId={UN} pids={draft.containers[UN] ?? []} locationId={location.id} />
        </div>
        <DragOverlay>
          {activeProduct && <ProductCard name={activeProduct.name} qty={onHand(db, location.id, activeProduct.id)} overlay />}
          {activeSection && <div className="rounded-2xl bg-slate-800 px-4 py-3 font-bold text-white shadow-2xl">{activeSection.name}</div>}
        </DragOverlay>
      </DndContext>

      <AddSectionModal open={addOpen} onClose={() => setAddOpen(false)} existing={draft.sections.map((s) => s.name)} onAdd={addSection} />

      <Modal open={copyOpen} onClose={() => setCopyOpen(false)} title="Copy layout from another MICU">
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Replaces this draft's sections with a copy of another location's sections and product order. Nothing is saved until you press Save. After saving, the two layouts are independent.</p>
        <div className="space-y-2">
          {activeLocations(db).filter((l) => l.id !== location.id && l.kind === 'ambulance').map((l) => (
            <Button key={l.id} className="w-full justify-between" onClick={() => { copyFrom(l.id); setCopyOpen(false) }}>
              {l.name} <span className="text-sm font-normal text-slate-500">{db.sections.filter((s) => s.locationId === l.id).length} sections</span>
            </Button>
          ))}
        </div>
      </Modal>

      <Modal open={productOpen} onClose={() => setProductOpen(false)} title={`Add a product to ${location.name}`}>
        <p className="mb-3 text-sm text-slate-500">Adds the product to this location's layout with 0 on hand, so it shows on checklists and can be given a reorder point and par.</p>
        <div className="space-y-2">
          {notHere.map((p) => <Button key={p.id} className="w-full justify-start" onClick={() => { addProduct(p.id); setProductOpen(false) }}>{p.name}</Button>)}
        </div>
      </Modal>

      <ConfirmDialog open={leave} onClose={() => setLeave(false)} title="Discard changes?" body="You have unsaved layout changes. Leave without saving?" confirmLabel="Discard changes" danger onConfirm={() => go(`loc-${location.id}`)} />
    </div>
  )
}

function Handle(props: { setRef: (el: HTMLElement | null) => void; listeners: object | undefined; attributes: object; label: string; light?: boolean }) {
  return (
    <button
      ref={props.setRef}
      {...props.attributes}
      {...props.listeners}
      aria-label={props.label}
      className={`grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-xl active:cursor-grabbing ${props.light ? 'text-white/80 hover:bg-white/10' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
    >
      <Icon name="grip" className="size-6 stroke-[3]" />
    </button>
  )
}

function SortableSection({ id, name, count, children, onRename, onRenameDone, onDelete }: { id: ID; name: string; count: number; children: ReactNode; onRename: (n: string) => void; onRenameDone: (old: string) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: 's:' + id })
  const [old, setOld] = useState(name)
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800 ${isDragging ? 'opacity-40' : ''}`}>
      <div className="flex items-center gap-1 bg-slate-800 py-1 pr-2 pl-1 text-white">
        <Handle setRef={setActivatorNodeRef} listeners={listeners} attributes={attributes} label={`Drag section ${name}`} light />
        <input
          value={name}
          onFocus={() => setOld(name)}
          onChange={(e) => onRename(e.target.value)}
          onBlur={() => onRenameDone(old)}
          className="min-h-10 min-w-0 flex-1 rounded-lg bg-transparent px-2 font-bold outline-none focus:bg-white/10"
          aria-label="Section name"
        />
        <span className="text-sm opacity-70">{count}</span>
        <button onClick={onDelete} disabled={count > 0} title={count ? 'Move supplies out before deleting' : 'Delete section'} className="grid size-10 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-30" aria-label="Delete section">
          <Icon name="trash" />
        </button>
      </div>
      <div className="p-2">{children}</div>
    </div>
  )
}

function ProductList({ containerId, pids, locationId }: { containerId: string; pids: ID[]; locationId: ID }) {
  const db = useDb()
  const { setNodeRef, isOver } = useDroppable({ id: 'c:' + containerId })
  return (
    <SortableContext items={pids.map((p) => 'p:' + p)} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className={`min-h-14 space-y-1.5 rounded-xl p-1 transition ${isOver ? 'bg-red-50 ring-2 ring-red-300 dark:bg-red-950/40' : ''}`}>
        {pids.length === 0 && <div className="grid min-h-12 place-items-center text-sm text-slate-400">Drag supplies here</div>}
        {pids.map((pid) => (
          <SortableProduct key={pid} pid={pid} name={productById(db, pid)?.name ?? '?'} qty={onHand(db, locationId, pid)} />
        ))}
      </div>
    </SortableContext>
  )
}

function SortableProduct({ pid, name, qty }: { pid: ID; name: string; qty: number }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: 'p:' + pid })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? 'opacity-30' : ''}>
      <ProductCard name={name} qty={qty} handle={<Handle setRef={setActivatorNodeRef} listeners={listeners} attributes={attributes} label={`Drag ${name}`} />} />
    </div>
  )
}

function ProductCard({ name, qty, handle, overlay }: { name: string; qty: number; handle?: ReactNode; overlay?: boolean }) {
  return (
    <div className={`flex items-center gap-1 rounded-xl bg-white py-1 pr-3 pl-1 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700 ${overlay ? 'shadow-2xl ring-2 ring-red-400' : ''}`}>
      {handle ?? <span className="grid size-11 place-items-center text-slate-400"><Icon name="grip" className="size-6 stroke-[3]" /></span>}
      <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
      <span className="num text-sm text-slate-500">{qty} on hand</span>
    </div>
  )
}

function AddSectionModal({ open, onClose, onAdd, existing }: { open: boolean; onClose: () => void; onAdd: (name: string) => void; existing: string[] }) {
  const [name, setName] = useState('')
  const dup = existing.some((e) => e.trim().toLowerCase() === name.trim().toLowerCase())
  const submit = () => {
    if (!name.trim() || dup) return
    onAdd(name.trim())
    setName('')
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Add section" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit} disabled={!name.trim() || dup}>Add</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label="Section name" hint={dup ? 'A section with this name already exists here.' : 'Any name: Cabinet A, Drawer 1, Shelf 2, Airway Bag…'}>
          <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Cabinet A" />
        </Field>
        <div className="mt-3 flex flex-wrap gap-2">
          {['Cabinet A', 'Drawer B', 'Shelf 1', 'Airway Bag', 'Med Box'].filter((s) => !existing.includes(s)).map((s) => (
            <button key={s} type="button" onClick={() => setName(s)} className="rounded-full px-3 py-1.5 text-sm ring-1 ring-slate-300 dark:ring-slate-600">{s}</button>
          ))}
        </div>
      </form>
    </Modal>
  )
}
