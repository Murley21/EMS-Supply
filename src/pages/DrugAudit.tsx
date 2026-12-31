import { useEffect, useRef, useState } from 'react'
import { api, useCan, useDb, useMe } from '../api/store'
import { assignedUnit, onAssignedUnit } from '../domain/ops'
import { auditLinked, drugAuditStatus, type DrugAuditCheck, type DrugAuditExtra } from '../domain/drugAudit'
import { needsReplacing } from '../domain/checkoff'
import { expiredToPull } from '../domain/ops'
import { itemsAt, layoutOf, locationById, productById, vialsBySpot } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { ID, Item } from '../domain/types'
import { fmtDate, newId } from '../domain/util'
import { drugAuditReports } from '../domain/records'
import { go, goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, Empty, inputCls, Modal, PageHeader, toast } from '../ui/kit'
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
  const me = useMe()
  const [otherUnitOk, setOtherUnitOk] = useState(false) // owner 2026-12-08: auditing a unit you're not on asks first
  const loc = locationById(db, locationId)
  const [startedAt] = useState(() => new Date().toISOString()) // for "Time taken" on the saved report
  const [checks, setChecks] = useState<Record<ID, Check>>({})
  const [scanOpen, setScanOpen] = useState(false)
  const [open, setOpen] = useState<string | null>(null) // compartment being audited (owner: "compartment A — audit the medications in compartment A, etc.")
  const [ask, setAsk] = useState<{ productId: ID; sectionId: ID | null; scannedId: ID; scannedExp?: string; code?: string } | null>(null)
  const [finishAsk, setFinishAsk] = useState(false)
  const [discardAsk, setDiscardAsk] = useState(false)
  const [finished, setFinished] = useState<{ checked: number; vials: number; expired: number; added: number } | null>(null)
  // owner 2026-12-07: vials found that the app doesn't have (e.g. a 6 mg Adenosine besides the 12 mg) — only for this audit, par unchanged
  const [extraVials, setExtraVials] = useState<Item[]>([])
  const [pick, setPick] = useState<{ code: string; exp?: string; readAs?: string } | null>(null) // unknown barcode: "Which drug is this?"
  const [notHere, setNotHere] = useState<{ productId: ID; exp?: string; code?: string } | null>(null) // drug not listed in this compartment
  // owner: "as soon as I scan a drug the keyboard should come up" — iPhones only open the keyboard from a tap, so a hidden box
  // is focused when Scan vials is tapped; focus then moves straight to the date box when a vial is scanned.
  const proxy = useRef<HTMLInputElement>(null)
  const lastCode = useRef({ code: '', at: 0 })
  // Owner 2026-12-07: "still having issues with the keyboard popping up after scanning". While scanning, a tap on a button
  // (zoom, Edit, Cancel…) used to take the focus away and the keyboard dropped, so the next scan had none. Now: taps on
  // anything but a typing box keep the focus where it is, and after any tap, if no typing box has the focus, the hidden box
  // gets it back (inside the tap, which iPhones allow).
  useEffect(() => {
    if (!scanOpen) return
    const typing = (el: EventTarget | Element | null) => el instanceof HTMLElement && !!el.closest('input, textarea, select, label')
    const down = (e: MouseEvent) => { if (!typing(e.target) && typing(document.activeElement)) e.preventDefault() }
    const click = (e: MouseEvent) => { if (!typing(e.target) && !typing(document.activeElement) && document.querySelector('[role=dialog]')) proxy.current?.focus() }
    document.addEventListener('mousedown', down, true)
    document.addEventListener('click', click)
    return () => { document.removeEventListener('mousedown', down, true); document.removeEventListener('click', click); if (document.activeElement === proxy.current) proxy.current?.blur() }
  }, [scanOpen])

  if (!loc || loc.kind !== 'ambulance') return <Empty icon="ambulance" title="MICU not found" />
  if (!allowed) return <Empty icon="lock" title="Not allowed">Drug audits are done by people who do checkoffs.</Empty>
  if (!otherUnitOk && !onAssignedUnit(db, me.id, locationId)) {
    const mine = locationById(db, assignedUnit(db, me.id) ?? '')?.name
    return (
      <Modal center stay open onClose={() => goBack('checkoffs')} title="This isn't your unit"
        footer={<><Button onClick={() => goBack('checkoffs')}>Cancel</Button><Button variant="primary" size="lg" onClick={() => setOtherUnitOk(true)}>Continue</Button></>}>
        <p>You are auditing <b>{loc.name}</b>, a unit you are not assigned to{mine ? <> (you're signed in on <b>{mine}</b>)</> : <> (you're not signed in on a unit today)</>}.</p>
      </Modal>
    )
  }

  const vials = itemsAt(db, locationId).filter((i) => productById(db, i.productId)?.tracking === 'individual')
  // Compartments in layout order, only those holding drugs. A drug kept in several compartments shows in each, with
  // that compartment's vials (owner: "it knows how many calcium chlorides are in cabinet A and how many are in the red bag").
  const lay = layoutOf(db, locationId)
  type Entry = { pid: ID; sectionId: ID | null; items: Item[]; sort: number }
  const entries: Entry[] = [...new Set(vials.map((v) => v.productId))].flatMap((pid) => {
    const st = db.stock.find((x) => x.locationId === locationId && x.productId === pid)
    return vialsBySpot(db, locationId, pid).map((sp) => ({ pid, sectionId: sp.sectionId, items: sp.items, sort: st?.spots?.find((x) => x.sectionId === sp.sectionId)?.sort ?? st?.sort ?? 0 }))
  })
  for (const x of extraVials) {
    const e = entries.find((y) => y.pid === x.productId && y.sectionId === (x.sectionId ?? null))
    if (e) e.items = [...e.items, x]
    else entries.push({ pid: x.productId, sectionId: x.sectionId ?? null, items: [x], sort: Number.MAX_SAFE_INTEGER })
  }
  const groups: { id: string; area?: string; name: string; rows: Entry[] }[] = lay.sections
    .map(({ section }) => ({ id: section.id, area: section.area, name: section.name, rows: entries.filter((e) => e.sectionId === section.id).sort((a, b) => a.sort - b.sort) }))
    .filter((g) => g.rows.length)
  const loose = entries.filter((e) => !lay.sections.some((x) => x.section.id === e.sectionId))
  if (loose.length) groups.push({ id: 'other', name: lay.sections.length ? 'Not in a compartment' : 'Drugs', rows: loose.sort((a, b) => (productById(db, a.pid)?.name ?? '').localeCompare(productById(db, b.pid)?.name ?? '')) })
  const nameOf = (sectionId: ID | null) => { const g = groups.find((x) => x.id === (sectionId ?? 'other')) ?? groups.find((x) => x.id === 'other'); return g ? [g.area, g.name].filter(Boolean).join(' · ') : '' }
  const groupOf = (e: Entry) => (lay.sections.some((x) => x.section.id === e.sectionId) ? (e.sectionId as string) : 'other')
  const cur = groups.find((g) => g.id === open)
  const entryOf = (pid: ID, sectionId: ID | null) => entries.find((e) => e.pid === pid && e.sectionId === sectionId)
  const allVials = [...vials, ...extraVials]
  const checkedCount = allVials.filter((v) => checks[v.id]).length
  const status = drugAuditStatus(db, locationId)

  const keepKeyboard = () => proxy.current?.focus()
  const closePopup = () => { lastCode.current.at = Date.now(); if (scanOpen) keepKeyboard(); else proxy.current?.blur() } // don't reopen at once for the vial still in front of the camera
  const unchecked = (e: Entry) => e.items.find((i) => !checks[i.id]) ?? e.items[0]
  const addExtra = (productId: ID, sectionId: ID | null): Item => {
    const it: Item = { id: `extra-${newId()}`, uid: '', productId, locationId, status: 'in_stock', lot: '', expiration: '', serial: '', manufacturerBarcode: '', rfidEpc: null, receivedAt: '', ...(sectionId ? { sectionId } : {}) }
    setExtraVials((x) => [...x, it])
    return it
  }
  const removeExtra = (id: ID) => {
    setExtraVials((x) => x.filter((v) => v.id !== id))
    setChecks((c) => { const n = { ...c }; delete n[id]; return n })
  }
  /** A drug was scanned (or picked): its vials in this compartment pop up — or, when it isn't listed here, where it is. */
  const unitDrugs = [...new Set(entries.map((e) => e.pid))]
  const openDrug = (productId: ID, exp?: string, itemId?: ID, code?: string) => {
    const mine = entries.filter((e) => e.pid === productId && (!cur || groupOf(e) === cur.id))
    const entry = (itemId && mine.find((e) => e.items.some((i) => i.id === itemId))) || mine.find((e) => e.items.some((i) => !checks[i.id])) || mine[0]
    // OWNER 2026-12-07: never add a drug to a unit. A drug this MICU doesn't carry = the barcode belongs to one of the unit's drugs → offer to save it there.
    if (!entry && !unitDrugs.includes(productId)) return code ? setPick({ code, exp, readAs: productById(db, productId)?.name }) : toast(`${productById(db, productId)?.name} isn't carried on ${loc.name}.`, 'err')
    if (!entry) return setNotHere({ productId, exp, code })
    setAsk({ productId, sectionId: entry.sectionId, scannedId: itemId && entry.items.some((i) => i.id === itemId) ? itemId : unchecked(entry).id, scannedExp: exp, code })
  }
  const onScan = (code: string) => {
    if (ask || pick || notHere) return
    const now = Date.now()
    if (code === lastCode.current.code && now - lastCode.current.at < 4000) return
    lastCode.current = { code, at: now }
    const r = resolveScan(db, code, locationId)
    if (r.kind === 'item') {
      if (r.item.locationId !== locationId || r.item.status !== 'in_stock') return toast(`${r.item.uid} is not on ${loc.name}.`, 'err')
      return openDrug(r.product.id, undefined, r.item.id)
    }
    if (r.kind === 'individual-product') return openDrug(r.product.id, r.gs1?.expiration, undefined, r.gs1?.gtin ?? code)
    if (r.kind === 'bulk') return toast(`${r.product.name} is not a drug — only medications are audited.`, 'err')
    setPick({ code: r.gs1?.gtin ?? code, exp: r.gs1?.expiration }) // owner: link an unknown barcode right here (medics too)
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
    const extras: DrugAuditExtra[] = extraVials.filter((v) => checks[v.id]).map((v) => ({ productId: v.productId, sectionId: v.sectionId ?? null, expiration: checks[v.id].expiration }))
    const err = api.completeDrugAudit(locationId, list, extras, startedAt)
    if (err) return toast(err, 'err')
    setFinished({ checked: list.length + extras.length, vials: vials.length + extras.length, expired: [...list, ...extras].filter((c) => needsReplacing(c.expiration)).length, added: extras.length })
    setChecks({})
    setExtraVials([])
  }

  if (finished) {
    const report = drugAuditReports(db, me.id, locationId)[0] // the one just saved (admin, supply manager, FTO only)
    return (
      <div className="space-y-4">
        <PageHeader back={() => go('checkoffs', true)} title={`${loc.name} drug audit done`} />
        <Card className="p-5">
          <p className="text-lg font-bold">{finished.checked} of {finished.vials} meds checked</p>
          {finished.added > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{finished.added} extra med{finished.added === 1 ? '' : 's'} the app didn't have {finished.added === 1 ? 'was' : 'were'} added to the unit (par not changed).</p>}
          {finished.checked < finished.vials && <p className="text-sm text-amber-700 dark:text-amber-400">{finished.vials - finished.checked} med{finished.vials - finished.checked === 1 ? '' : 's'} not scanned kept their old date.</p>}
          {finished.expired > 0
            ? <p className="mt-2 font-semibold text-red-700 dark:text-red-400">{finished.expired} expired / expiring med{finished.expired === 1 ? '' : 's'} found — remove and replace them.</p>
            : <p className="mt-2 text-emerald-700 dark:text-emerald-400">No expired drugs found.</p>}
          {expiredToPull(db, locationId).length > 0 && <PullExpired locationId={locationId} className="mt-3" />}
          <div className="mt-4 flex flex-wrap gap-2">
            {report && <Button size="lg" icon="clipboard" onClick={() => go(`record-${report.id}`, true)}>View report</Button>}
            <Button variant="primary" size="lg" onClick={() => go('checkoffs', true)}>Back to Daily Checkoffs</Button>
          </div>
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
          <Card className="p-4"><div className="num text-2xl font-bold">{checkedCount} / {allVials.length}</div><div className="text-sm text-slate-500">meds checked</div></Card>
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
                        <div className="text-sm text-slate-500">{g.rows.length} drug{g.rows.length === 1 ? '' : 's'} · {all.length} med{all.length === 1 ? '' : 's'}</div>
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
            <Button variant="success" size="lg" className="w-full shadow-lg" disabled={!checkedCount} onClick={() => (checkedCount < allVials.length ? setFinishAsk(true) : finish())}>Finish audit ({checkedCount} of {allVials.length} checked)</Button>
          </div>
        </>
      ) : (() => {
        const all = cur.rows.flatMap((r) => r.items)
        const done = all.filter((v) => checks[v.id]).length
        const next = groups[groups.indexOf(cur) + 1]
        return (
          <>
            <PageHeader back={() => setOpen(null)} title={`${loc.name} · ${cur.name}`} subtitle={`${cur.area ? `${cur.area}. ` : ''}Scan a medication: every one of that drug in ${cur.name} pops up. Type the date, "Set all", then fix any with a different date.`} />
            <Card className="flex flex-wrap items-center gap-3 p-4">
              <div className="flex-1"><div className="num text-2xl font-bold">{done} / {all.length}</div><div className="text-sm text-slate-500">meds checked in {cur.name}</div></div>
              <Button variant="primary" size="lg" icon="scan" onClick={() => { keepKeyboard(); setScanOpen(true) }}>Scan medication</Button>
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
                        <Button size="sm" variant={d.length ? 'ghost' : 'secondary'} onClick={() => { keepKeyboard(); setAsk({ productId: pid, sectionId, scannedId: (vs.find((v) => !checks[v.id]) ?? vs[0]).id }) }}>{d.length ? 'Edit dates' : 'Enter dates'}</Button>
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

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} keepOpen stay paused={!!(ask || pick || notHere)} title={`Drug audit · ${cur ? cur.name : loc.name}`} samples={simSamples(db, locationId)} onScan={onScan}
        status={<div className="text-sm font-semibold">{cur ? `${cur.rows.flatMap((r) => r.items).filter((v) => checks[v.id]).length} of ${cur.rows.flatMap((r) => r.items).length} meds checked in ${cur.name}` : `${checkedCount} of ${allVials.length} meds checked`}</div>} />

      {ask && entryOf(ask.productId, ask.sectionId) && (
        <GroupDates key={`${ask.productId}-${ask.sectionId}`} name={productById(db, ask.productId)?.name ?? ''} where={nameOf(ask.sectionId)} vials={entryOf(ask.productId, ask.sectionId)!.items}
          scannedId={ask.scannedId} scannedExp={ask.scannedExp} current={checks}
          isExtra={(id) => id.startsWith('extra-')}
          onAdd={() => addExtra(ask.productId, ask.sectionId).id}
          onRemove={(id) => { if (entryOf(ask.productId, ask.sectionId)!.items.length === 1) { setAsk(null); closePopup() } removeExtra(id) }}
          keepKeyboard={keepKeyboard}
          onSave={(rows) => { saveGroup(ask.productId, entryOf(ask.productId, ask.sectionId)!.items, rows); setAsk(null); closePopup() }}
          wrongCode={ask.code && auditLinked(db, ask.productId, ask.code) ? ask.code : undefined}
          onWrong={() => {
            const a = ask
            const err = api.unlinkDrugBarcode(a.productId, a.code!)
            if (err) return toast(err, 'err')
            toast(`Barcode removed from ${productById(db, a.productId)?.name}.`)
            setAsk(null)
            setPick({ code: a.code!, exp: a.scannedExp })
          }}
          onClose={() => { setAsk(null); closePopup() }} />
      )}
      {notHere && cur && (() => {
        const p = productById(db, notHere.productId)
        const elsewhere = groups.filter((g) => g.id !== cur.id && g.rows.some((r) => r.pid === notHere.productId))
        const close = () => { setNotHere(null); closePopup() }
        return (
          <Modal center stay open onClose={close} title={`${p?.name} isn't on the list for ${cur.name}`} footer={<Button onClick={close}>Cancel</Button>}>
            <div className="space-y-2">
              {elsewhere.length > 0 && <p className="text-sm text-slate-500">The app has {p?.name} in:</p>}
              {elsewhere.map((g) => {
                const e = g.rows.find((r) => r.pid === notHere.productId)!
                return <Button key={g.id} variant="primary" size="lg" className="w-full" onClick={() => { setNotHere(null); setOpen(g.id); setAsk({ productId: e.pid, sectionId: e.sectionId, scannedId: unchecked(e).id, scannedExp: notHere.exp }) }}>Go to {[g.area, g.name].filter(Boolean).join(' · ')}</Button>
              })}
              {notHere.code && <Button size="lg" className="w-full" onClick={() => { const n = notHere; setNotHere(null); setPick({ code: n.code!, exp: n.exp, readAs: p?.name }) }}>Not {p?.name}? Save this barcode to the right drug</Button>}
            </div>
          </Modal>
        )
      })()}
      {pick && (
        <WhichDrug code={pick.code} readAs={pick.readAs} unitName={loc.name} only={unitDrugs} first={cur?.rows.map((r) => r.pid) ?? []}
          onPick={(productId) => {
            const err = api.linkDrugBarcode(productId, pick.code)
            if (err) return toast(err, 'err')
            toast(`Barcode saved to ${productById(db, productId)?.name} — it will be recognized from now on.`)
            const exp = pick.exp
            setPick(null)
            openDrug(productId, exp)
          }}
          onClose={() => { setPick(null); closePopup() }} />
      )}
      <input ref={proxy} aria-hidden tabIndex={-1} inputMode="numeric" className="pointer-events-none fixed left-0 top-0 h-px w-px text-base opacity-0" onChange={(e) => { e.target.value = '' }} />

      <ConfirmDialog open={finishAsk} onClose={() => setFinishAsk(false)} title="Finish the drug audit?" confirmLabel="Finish audit"
        body={<>{allVials.length - checkedCount} med{allVials.length - checkedCount === 1 ? ' was' : 's were'} not scanned and will keep their old date. Finish anyway? (Cancel to keep scanning.)</>}
        onConfirm={finish} />
      <ConfirmDialog open={discardAsk} onClose={() => setDiscardAsk(false)} title="Leave the drug audit?" danger confirmLabel="Leave without saving"
        body="The meds you scanned are not saved until you tap Finish audit." onConfirm={() => goBack('checkoffs')} />
    </div>
  )
}

/**
 * Pop-up after scanning a drug (owner 2026-12-07): every vial of that drug in its compartment. Type the scanned
 * vial's date → "Set all N to <date>" → tap Edit on any vial with a different date. Vials left without a date stay unchecked.
 */
function GroupDates({ name, where, vials, scannedId, scannedExp, current, isExtra, onAdd, onRemove, onSave, onClose, wrongCode, onWrong, keepKeyboard }: {
  name: string
  where: string
  vials: Item[]
  scannedId: ID
  scannedExp?: string
  current: Record<ID, Check>
  isExtra: (id: ID) => boolean
  /** add a vial the app doesn't have (owner: "allow drugs that aren't on the MICU par list"); returns its id */
  onAdd: () => ID
  onRemove: (id: ID) => void
  onSave: (rows: Record<ID, Check>) => void
  onClose: () => void
  /** the scanned barcode was saved to this drug from the audit — offer to take it back (owner: "I accidentally gave glucose an Afrin barcode") */
  wrongCode?: string
  onWrong?: () => void
  keepKeyboard?: () => void
}) {
  const [wrongAsk, setWrongAsk] = useState(false)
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
  // owner 2026-12-08: "When an expiration date is entered automatically move to the next medication instead of having to hit edit or done"
  const moveOn = (id: ID) => {
    const at = order.findIndex((v) => v.id === id)
    const nxt = [...order.slice(at + 1), ...order.slice(0, at)].find((v) => !rows[v.id]?.expiration)
    setEditing(nxt ? nxt.id : null)
    if (!nxt) keepKeyboard?.()
  }
  return (
    <Modal center stay open onClose={onClose} title={<span>{name}{where && <span className="block text-sm font-normal text-slate-500">{where} · {vials.length} on hand</span>}</span>}
      footer={<><Button onClick={onClose}>Cancel</Button><span className="w-6" /><Button variant="primary" size="lg" disabled={!dated} onClick={() => onSave(rows)}>Save ({dated} of {vials.length} dated)</Button></>}>
      <div className="space-y-3">
        {vials.length > 1 && (
          <Button variant="primary" className="w-full" disabled={!first} onClick={setAll}>{first ? `Set all ${vials.length} ${name} to ${fmtDate(first)}` : `Type the scanned one's date, then "Set all"`}</Button>
        )}
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {order.map((v, i) => {
            const exp = rows[v.id]?.expiration ?? ''
            const open = editing === v.id
            return (
              <li key={v.id} className="px-3 py-3" data-vial={i + 1}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">#{i + 1}{v.id === scannedId && <span className="font-normal text-slate-500"> · scanned</span>}{isExtra(v.id) && <span className="font-normal text-amber-700 dark:text-amber-400"> · extra (not in the app)</span>}</div>
                    <div className={`text-sm ${exp && needsReplacing(exp) ? 'font-bold text-red-700 dark:text-red-400' : 'text-slate-500'}`}>{exp ? <>Exp {fmtDate(exp)}{needsReplacing(exp) && ' — EXPIRED / EXPIRING'}</> : 'No date yet'}</div>
                  </div>
                  <div className="flex gap-3">
                    {isExtra(v.id) && <Button variant="ghost" aria-label={`Remove #${i + 1}`} onClick={() => { setRows((r) => { const n = { ...r }; delete n[v.id]; return n }); onRemove(v.id) }}>Remove</Button>}
                    <Button variant={open ? 'primary' : 'secondary'} className="min-w-20" aria-label={`${open ? 'Done' : 'Edit'} #${i + 1}`} onClick={() => { if (open) return setEditing(null); if (exp) setOne(v.id, ''); setVer(ver + 1); setEditing(v.id) }}>{open ? 'Done' : 'Edit'}</Button>
                  </div>
                </div>
                {open && <div className="mt-2"><ExpiryInput key={`${v.id}-${ver}`} autoFocus value={exp} onChange={(e) => setOne(v.id, e)} onComplete={() => moveOn(v.id)} /></div>}
              </li>
            )
          })}
        </ul>
        <Button size="sm" variant="ghost" icon="plus" onClick={() => setEditing(onAdd())}>Add one that's here but not in the app</Button>
        <p className="text-xs text-slate-500">e.g. a different strength than usual. When you finish, it's added to the unit so its date is tracked — the par list is not changed.</p>
        {wrongCode && onWrong && (
          <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button size="sm" variant="ghost" icon="x" onClick={() => setWrongAsk(true)}>Not {name}? This barcode was saved to the wrong drug</Button>
          </div>
        )}
      </div>
      <ConfirmDialog open={wrongAsk} onClose={() => setWrongAsk(false)} title={`Remove this barcode from ${name}?`} danger confirmLabel="Remove barcode"
        body={<>Barcode <span className="font-mono">{wrongCode}</span> was saved to <b>{name}</b> on a drug audit. It will be taken off {name}, then you can pick the right drug. No meds or dates change.</>}
        onConfirm={() => onWrong?.()} />
    </Modal>
  )
}

/** Unknown barcode on the drug audit: pick the drug, the code is saved as its alias barcode (owner 2026-12-07; medics too, only this). */
function WhichDrug({ code, readAs, unitName, only, first, onPick, onClose }: { code: string; readAs?: string; unitName: string; only: ID[]; first: ID[]; onPick: (productId: ID) => void; onClose: () => void }) {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sure, setSure] = useState<ID | null>(null) // owner 2026-12-07: "We also need a confirmation pop up for this. I accidentally gave glucose an Afrin barcode"
  // only drugs this unit already carries (owner: "You can't just go adding drugs to the locations. We can add barcodes to drugs that already exist.")
  const drugs = db.products.filter((p) => p.tracking === 'individual' && !p.archived && only.includes(p.id))
  const rank = (id: ID) => (first.includes(id) ? first.indexOf(id) : first.length)
  const list = drugs.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
  return (
    <Modal center stay open onClose={onClose} title="Which drug is this?" footer={<Button onClick={onClose}>Cancel</Button>}>
      <div className="space-y-2">
        <p className="text-sm text-slate-500">{readAs ? <>The app read this barcode as <b>{readAs}</b>, which {unitName} doesn't carry.</> : <>The app doesn't know barcode <span className="font-mono">{code}</span> yet.</>} Tap the {unitName} drug it is — the barcode is added to that drug as a second barcode, so next time it scans right away. Nothing else changes.</p>
        <input className={inputCls} aria-label="Search drugs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-[50dvh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {list.map((p) => (
            <li key={p.id}><button type="button" className="w-full px-3 py-3 text-left font-semibold active:bg-slate-50 dark:active:bg-slate-800" onClick={() => setSure(p.id)}>{p.name}{first.includes(p.id) && <span className="ml-2 text-xs font-normal text-slate-500">in this compartment</span>}</button></li>
          ))}
        </ul>
      </div>
      <ConfirmDialog open={!!sure} onClose={() => setSure(null)} title={`Save this barcode to ${db.products.find((x) => x.id === sure)?.name}?`} confirmLabel={`Yes — it's ${db.products.find((x) => x.id === sure)?.name}`}
        body={<>Look at the medication in your hand. Is it <b>{db.products.find((x) => x.id === sure)?.name}</b>?{readAs && <> (The app read it as {readAs}.)</>} From now on this barcode will scan as {db.products.find((x) => x.id === sure)?.name}.</>}
        onConfirm={() => sure && onPick(sure)} />
    </Modal>
  )
}
