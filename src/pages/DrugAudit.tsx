import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { drugAuditStatus, type DrugAuditCheck } from '../domain/drugAudit'
import { needsReplacing } from '../domain/checkoff'
import { expiredToPull } from '../domain/ops'
import { itemsAt, layoutOf, locationById, productById, vialsBySpot } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { ID, Item } from '../domain/types'
import { fmtDate } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, Empty, Modal, PageHeader, toast } from '../ui/kit'
import { simSamples } from '../ui/samples'
import { Scanner } from '../ui/Scanner'
import { ExpiryInput } from '../ui/VialDate'
import { PullExpired } from './PullExpired'

/**
 * Monthly drug expiration audit of one MICU (owner 2026-12-07; `#drugaudit-<id>`). Scan each drug vial with the
 * barcode scanner and type the date on its label (2D codes with a date need no typing). "Set all" gives every
 * other vial of that drug on the unit the same date (e.g. 5 Adenosine with one expiration: scan one, set all).
 * Nothing is saved until "Finish audit"; then the dates read replace the records.
 * Owner 2026-12-07 (2nd/3rd round): goes COMPARTMENT BY COMPARTMENT — a list of the compartments holding drugs, tap one → audit
 * only that compartment's drugs (a drug kept in two compartments counts its vials in each, from the M102 list); scanning a vial pops up
 * EVERY vial of that drug in its compartment, with "Set all to <date>" and then each vial's date editable
 * ("if there are 4 3/27's and 1 5/27 you can set all and then edit one").
 */
type Check = { expiration: string; setAll?: boolean }
export function DrugAudit({ locationId }: { locationId: ID }) {
  const db = useDb()
  const allowed = useCan('checkoff.perform')
  const loc = locationById(db, locationId)
  const [checks, setChecks] = useState<Record<ID, Check>>({})
  const [scanOpen, setScanOpen] = useState(false)
  const [open, setOpen] = useState<string | null>(null) // compartment being audited (owner: "compartment A — audit the medications in compartment A, etc.")
  const [ask, setAsk] = useState<{ productId: ID; sectionId: ID | null; scannedId: ID; scannedExp?: string } | null>(null)
  const [finishAsk, setFinishAsk] = useState(false)
  const [discardAsk, setDiscardAsk] = useState(false)
  const [finished, setFinished] = useState<{ checked: number; vials: number; expired: number } | null>(null)

  if (!loc || loc.kind !== 'ambulance') return <Empty icon="ambulance" title="MICU not found" />
  if (!allowed) return <Empty icon="lock" title="Not allowed">Drug audits are done by people who do checkoffs.</Empty>

  const vials = itemsAt(db, locationId).filter((i) => productById(db, i.productId)?.tracking === 'individual')
  const vialsOf = (productId: ID) => vials.filter((v) => v.productId === productId)
  // Compartments in layout order, only those holding drugs. A drug kept in several compartments shows in each, with
  // that compartment's vials (owner: "it knows how many calcium chlorides are in cabinet A and how many are in the red bag").
  const lay = layoutOf(db, locationId)
  type Entry = { pid: ID; sectionId: ID | null; items: Item[]; sort: number }
  const entries: Entry[] = [...new Set(vials.map((v) => v.productId))].flatMap((pid) => {
    const st = db.stock.find((x) => x.locationId === locationId && x.productId === pid)
    return vialsBySpot(db, locationId, pid).map((sp) => ({ pid, sectionId: sp.sectionId, items: sp.items, sort: st?.spots?.find((x) => x.sectionId === sp.sectionId)?.sort ?? st?.sort ?? 0 }))
  })
  const groups: { id: string; area?: string; name: string; rows: Entry[] }[] = lay.sections
    .map(({ section }) => ({ id: section.id, area: section.area, name: section.name, rows: entries.filter((e) => e.sectionId === section.id).sort((a, b) => a.sort - b.sort) }))
    .filter((g) => g.rows.length)
  const loose = entries.filter((e) => !lay.sections.some((x) => x.section.id === e.sectionId))
  if (loose.length) groups.push({ id: 'other', name: lay.sections.length ? 'Not in a compartment' : 'Drugs', rows: loose.sort((a, b) => (productById(db, a.pid)?.name ?? '').localeCompare(productById(db, b.pid)?.name ?? '')) })
  const nameOf = (sectionId: ID | null) => { const g = groups.find((x) => x.id === (sectionId ?? 'other')) ?? groups.find((x) => x.id === 'other'); return g ? [g.area, g.name].filter(Boolean).join(' · ') : '' }
  const groupOf = (e: Entry) => (lay.sections.some((x) => x.section.id === e.sectionId) ? (e.sectionId as string) : 'other')
  const cur = groups.find((g) => g.id === open)
  const entryOf = (pid: ID, sectionId: ID | null) => entries.find((e) => e.pid === pid && e.sectionId === sectionId)
  const checkedCount = vials.filter((v) => checks[v.id]).length
  const status = drugAuditStatus(db, locationId)

  const onScan = (code: string) => {
    const r = resolveScan(db, code, locationId)
    let vial: Item | undefined
    let productId: ID
    let entry: Entry | undefined
    if (r.kind === 'item') {
      if (r.item.locationId !== locationId || r.item.status !== 'in_stock') return toast(`${r.item.uid} is not on ${loc.name}.`, 'err')
      vial = r.item
      productId = r.product.id
      entry = entries.find((e) => e.items.some((i) => i.id === r.item.id))
      if (entry && cur && groupOf(entry) !== cur.id) return toast(`${r.product.name} ${r.item.uid} belongs to ${nameOf(entry.sectionId)}, not ${cur.name}.`, 'err')
    } else if (r.kind === 'individual-product') {
      productId = r.product.id
      if (!vialsOf(productId).length) return toast(`The app has no ${r.product.name} on ${loc.name}.`, 'err')
      // only this compartment's vials of the drug
      const mine = entries.filter((e) => e.pid === productId && (!cur || groupOf(e) === cur.id))
      if (!mine.length) return toast(`${r.product.name} isn't kept in ${cur?.name ?? loc.name}.`, 'err')
      entry = mine.find((e) => e.items.some((i) => !checks[i.id])) ?? mine[0]
      vial = entry?.items.find((i) => !checks[i.id]) ?? entry?.items[0]
    } else if (r.kind === 'bulk') return toast(`${r.product.name} is not a drug — only drug vials are audited.`, 'err')
    else return toast(`Barcode ${code} is not a drug the app knows. Link it in Receiving first.`, 'err')
    if (!entry || !vial) return
    setScanOpen(false)
    setAsk({ productId, sectionId: entry.sectionId, scannedId: vial.id, scannedExp: r.kind === 'individual-product' ? r.gs1?.expiration : undefined })
  }
  const saveGroup = (productId: ID, items: Item[], rows: Record<ID, Check>) => {
    setChecks((c) => {
      const n = { ...c }
      for (const v of items) { if (rows[v.id]?.expiration) n[v.id] = rows[v.id]; else delete n[v.id] }
      return n
    })
    const p = productById(db, productId)
    const dated = Object.values(rows).filter((x) => x.expiration)
    const bad = dated.filter((x) => needsReplacing(x.expiration)).length
    toast(`${p?.name}: ${dated.length} of ${items.length} dated${bad ? ` — ${bad} EXPIRED / EXPIRING` : ''}`, bad ? 'err' : 'ok')
  }

  const finish = () => {
    const list: DrugAuditCheck[] = vials.filter((v) => checks[v.id]).map((v) => ({ itemId: v.id, expiration: checks[v.id].expiration, setAll: checks[v.id].setAll }))
    const err = api.completeDrugAudit(locationId, list)
    if (err) return toast(err, 'err')
    setFinished({ checked: list.length, vials: vials.length, expired: list.filter((c) => needsReplacing(c.expiration)).length })
    setChecks({})
  }

  if (finished) {
    return (
      <div className="space-y-4">
        <PageHeader back={() => go('checkoffs', true)} title={`${loc.name} drug audit done`} />
        <Card className="p-5">
          <p className="text-lg font-bold">{finished.checked} of {finished.vials} vials checked</p>
          {finished.checked < finished.vials && <p className="text-sm text-amber-700 dark:text-amber-400">{finished.vials - finished.checked} vial{finished.vials - finished.checked === 1 ? '' : 's'} not scanned kept their old date.</p>}
          {finished.expired > 0
            ? <p className="mt-2 font-semibold text-red-700 dark:text-red-400">{finished.expired} expired / expiring vial{finished.expired === 1 ? '' : 's'} found — remove and replace them.</p>
            : <p className="mt-2 text-emerald-700 dark:text-emerald-400">No expired drugs found.</p>}
          {expiredToPull(db, locationId).length > 0 && <PullExpired locationId={locationId} className="mt-3" />}
          <Button className="mt-4" variant="primary" size="lg" onClick={() => go('checkoffs', true)}>Back to Daily Checkoffs</Button>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-24">
      {!cur ? (
        <>
          <PageHeader back={() => (checkedCount ? setDiscardAsk(true) : goBack('checkoffs'))} title={`${loc.name} drug expiration audit`}
            subtitle={`Go compartment by compartment. Only compartments with drugs are listed.${status ? ` Due ${fmtDate(status.due)}.` : ''}`} />
          <Card className="p-4"><div className="num text-2xl font-bold">{checkedCount} / {vials.length}</div><div className="text-sm text-slate-500">vials checked</div></Card>
          {groups.length === 0 ? <Empty icon="box" title="No drugs on this unit in the app" /> : (
            <ul className="space-y-2">
              {groups.map((g) => {
                const all = g.rows.flatMap((r) => r.items)
                const done = all.filter((v) => checks[v.id]).length
                const bad = all.filter((v) => checks[v.id] && needsReplacing(checks[v.id].expiration)).length
                return (
                  <li key={g.id}>
                    <button type="button" onClick={() => setOpen(g.id)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm active:bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                      <div className="min-w-0">
                        {g.area && <div className="text-xs font-semibold uppercase text-slate-500">{g.area}</div>}
                        <div className="text-xl font-bold">{g.name}</div>
                        <div className="text-sm text-slate-500">{g.rows.length} drug{g.rows.length === 1 ? '' : 's'} · {all.length} vial{all.length === 1 ? '' : 's'}</div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {done === all.length ? <Badge tone="green">{done}/{all.length} ✓</Badge> : <Badge tone={done ? 'amber' : 'slate'}>{done}/{all.length}</Badge>}
                        {bad > 0 && <Badge tone="red">{bad} expired</Badge>}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="fixed inset-x-0 bottom-16 z-20 px-4 sm:bottom-4 lg:left-64">
            <Button variant="success" size="lg" className="w-full shadow-lg" disabled={!checkedCount} onClick={() => (checkedCount < vials.length ? setFinishAsk(true) : finish())}>Finish audit ({checkedCount} of {vials.length} checked)</Button>
          </div>
        </>
      ) : (() => {
        const all = cur.rows.flatMap((r) => r.items)
        const done = all.filter((v) => checks[v.id]).length
        const next = groups[groups.indexOf(cur) + 1]
        return (
          <>
            <PageHeader back={() => setOpen(null)} title={`${loc.name} · ${cur.name}`} subtitle={`${cur.area ? `${cur.area}. ` : ''}Scan a vial: every vial of that drug in ${cur.name} pops up. Type the date, "Set all", then fix any vial with a different date.`} />
            <Card className="flex flex-wrap items-center gap-3 p-4">
              <div className="flex-1"><div className="num text-2xl font-bold">{done} / {all.length}</div><div className="text-sm text-slate-500">vials checked in {cur.name}</div></div>
              <Button variant="primary" size="lg" icon="scan" onClick={() => setScanOpen(true)}>Scan vials</Button>
            </Card>
            <Card>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {cur.rows.map(({ pid, sectionId, items: vs }) => {
                  const d = vs.filter((v) => checks[v.id])
                  const dates = new Map<string, number>()
                  for (const v of d) dates.set(checks[v.id].expiration, (dates.get(checks[v.id].expiration) ?? 0) + 1)
                  return (
                    <li key={pid} data-drug={productById(db, pid)?.name} className="flex items-start justify-between gap-2 px-4 py-3">
                      <div className="min-w-0">
                        <b>{productById(db, pid)?.name}</b>
                        {[...dates].sort().map(([dt, n]) => (
                          <div key={dt} className={`text-sm ${needsReplacing(dt) ? 'font-bold text-red-700 dark:text-red-400' : 'text-slate-500'}`}>{n} × Exp {fmtDate(dt)}{needsReplacing(dt) && ' — EXPIRED / EXPIRING'}</div>
                        ))}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {d.length === vs.length ? <Badge tone="green">{d.length}/{vs.length} ✓</Badge> : <Badge tone={d.length ? 'amber' : 'slate'}>{d.length}/{vs.length}</Badge>}
                        {d.length > 0 && <Button size="sm" variant="ghost" onClick={() => setAsk({ productId: pid, sectionId, scannedId: vs[0].id })}>Edit dates</Button>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
            <Button size="lg" variant={done === all.length ? 'primary' : 'secondary'} className="w-full" onClick={() => { setOpen(next ? next.id : null); window.scrollTo(0, 0) }}>{next ? `Next: ${next.name}` : 'Back to compartments'}</Button>
          </>
        )
      })()}

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} keepOpen title={`Drug audit · ${cur ? cur.name : loc.name}`} samples={simSamples(db, locationId)} onScan={onScan}
        status={<div className="text-sm font-semibold">{cur ? `${cur.rows.flatMap((r) => r.items).filter((v) => checks[v.id]).length} of ${cur.rows.flatMap((r) => r.items).length} vials checked in ${cur.name}` : `${checkedCount} of ${vials.length} vials checked`}</div>} />

      {ask && entryOf(ask.productId, ask.sectionId) && (
        <GroupDates key={`${ask.productId}-${ask.sectionId}`} name={productById(db, ask.productId)?.name ?? ''} where={nameOf(ask.sectionId)} vials={entryOf(ask.productId, ask.sectionId)!.items}
          scannedId={ask.scannedId} scannedExp={ask.scannedExp} current={checks}
          onSave={(rows) => { saveGroup(ask.productId, entryOf(ask.productId, ask.sectionId)!.items, rows); setAsk(null); setScanOpen(true) }}
          onClose={() => { setAsk(null); setScanOpen(true) }} />
      )}

      <ConfirmDialog open={finishAsk} onClose={() => setFinishAsk(false)} title="Finish the drug audit?" confirmLabel="Finish audit"
        body={<>{vials.length - checkedCount} vial{vials.length - checkedCount === 1 ? ' was' : 's were'} not scanned and will keep their old date. Finish anyway? (Cancel to keep scanning.)</>}
        onConfirm={finish} />
      <ConfirmDialog open={discardAsk} onClose={() => setDiscardAsk(false)} title="Leave the drug audit?" danger confirmLabel="Leave without saving"
        body="The vials you scanned are not saved until you tap Finish audit." onConfirm={() => goBack('checkoffs')} />
    </div>
  )
}

/**
 * Pop-up after scanning a drug (owner 2026-12-07): every vial of that drug in its compartment. Type the scanned
 * vial's date → "Set all N to <date>" → tap Edit on any vial with a different date. Vials left without a date stay unchecked.
 */
function GroupDates({ name, where, vials, scannedId, scannedExp, current, onSave, onClose }: {
  name: string
  where: string
  vials: Item[]
  scannedId: ID
  scannedExp?: string
  current: Record<ID, Check>
  onSave: (rows: Record<ID, Check>) => void
  onClose: () => void
}) {
  const order = [...vials.filter((v) => v.id === scannedId), ...vials.filter((v) => v.id !== scannedId)]
  const [rows, setRows] = useState<Record<ID, Check>>(() => {
    const r: Record<ID, Check> = {}
    for (const v of vials) if (current[v.id]) r[v.id] = current[v.id]
    if (scannedExp) r[scannedId] = { expiration: scannedExp }
    return r
  })
  const [editing, setEditing] = useState<ID | null>(rows[scannedId]?.expiration ? null : scannedId)
  const [ver, setVer] = useState(0) // remount a date field after "Set all"
  const first = rows[scannedId]?.expiration ?? ''
  const setOne = (id: ID, expiration: string) => setRows((r) => ({ ...r, [id]: { expiration } }))
  const setAll = () => {
    setRows(() => { const r: Record<ID, Check> = {}; for (const v of vials) r[v.id] = v.id === scannedId ? { expiration: first } : { expiration: first, setAll: true }; return r })
    setEditing(null)
    setVer(ver + 1)
  }
  const dated = vials.filter((v) => rows[v.id]?.expiration).length
  return (
    <Modal center open onClose={onClose} title={<span>{name}{where && <span className="block text-sm font-normal text-slate-500">{where} · {vials.length} vial{vials.length === 1 ? '' : 's'}</span>}</span>}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" size="lg" disabled={!dated} onClick={() => onSave(rows)}>Save ({dated} of {vials.length} dated)</Button></>}>
      <div className="space-y-3">
        {vials.length > 1 && (
          <Button variant="primary" className="w-full" disabled={!first} onClick={setAll}>{first ? `Set all ${vials.length} ${name} to ${fmtDate(first)}` : `Type the scanned vial's date, then "Set all"`}</Button>
        )}
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {order.map((v, i) => {
            const exp = rows[v.id]?.expiration ?? ''
            const open = editing === v.id
            return (
              <li key={v.id} className="px-3 py-2" data-vial={i + 1}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">Vial {i + 1}{v.id === scannedId && <span className="font-normal text-slate-500"> · scanned</span>}</div>
                    <div className={`text-sm ${exp && needsReplacing(exp) ? 'font-bold text-red-700 dark:text-red-400' : 'text-slate-500'}`}>{exp ? <>Exp {fmtDate(exp)}{needsReplacing(exp) && ' — EXPIRED / EXPIRING'}</> : 'No date yet'}</div>
                  </div>
                  <Button size="sm" variant={open ? 'primary' : 'secondary'} aria-label={`${open ? 'Done' : 'Edit'} vial ${i + 1}`} onClick={() => setEditing(open ? null : v.id)}>{open ? 'Done' : 'Edit'}</Button>
                </div>
                {open && <div className="mt-2"><ExpiryInput key={`${v.id}-${ver}`} autoFocus value={exp} onChange={(e) => setOne(v.id, e)} /></div>}
              </li>
            )
          })}
        </ul>
      </div>
    </Modal>
  )
}
