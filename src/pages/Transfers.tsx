import { useMemo, useRef, useState } from 'react'
import { api, currentDb, useCan, useDb, useMe } from '../api/store'
import { canCloseRequest, canTransferFrom } from '../domain/ops'
import { activeLocations, availableAt, heldItemIds, itemsAt, locationById, lotsAt, onHand, productById } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { DbState, ID, Location, Replenishment } from '../domain/types'
import { needsReplacing } from '../domain/checkoff'
import { daysUntil, fmtDate, fmtDateTime, lotExp } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, done, Empty, Icon, Modal, PageHeader, QtyStepper, toast , inputCls } from '../ui/kit'
import { Scanner, sourceLabel } from '../ui/Scanner'
import { VerifyDrugs, type VialCheck } from './VerifyDrugs'
import { VialDateModal } from '../ui/VialDate'
import { simSamples } from '../ui/samples'
import { useClosetMovesHidden, visibleTransactions } from '../ui/visibility'

let preset: ID | null = null
let presetTo: ID | null = null
let presetRequest: ID | null = null
let presetAuto = false
/**
 * Lets other pages open Transfers with origin (and destination) pre-selected. With a supply
 * request id, the transfer list is filled in from that request (owner request 2026-12-05).
 * `auto` (checkoff submit, owner request 2026-12-06): go straight to scanning the drug vials,
 * move everything as soon as they're scanned, and return to Daily Checkoffs — the request
 * stays open until someone taps Mark filled once it's on the ambulance.
 */
export function setTransferPreset(fromId: ID, toId?: ID, requestId?: ID, auto = false) {
  preset = fromId
  presetTo = toId ?? null
  presetRequest = requestId ?? null
  presetAuto = auto
}

/**
 * Fills a transfer from a supply request: supplies at the requested amount (or what's on hand),
 * drugs = soonest-expiring vials that are not expired / due for replacement. Returns shortfalls.
 */
export function prefillFromRequest(db: DbState, r: Replenishment, from: ID) {
  const bulk: Record<ID, number> = {}
  const itemIds: ID[] = []
  const short: { productId: ID; want: number; got: number }[] = []
  for (const line of r.lines) {
    const p = productById(db, line.productId)
    if (!p) continue
    let got = 0
    if (p.tracking === 'bulk') {
      got = Math.min(line.qty, availableAt(db, from, p.id, r.id))
      if (got > 0) bulk[p.id] = got
    } else {
      const held = heldItemIds(db, r.id)
      const vials = itemsAt(db, from, p.id).filter((u) => !needsReplacing(u.expiration) && !held.has(u.id)).slice(0, line.qty)
      itemIds.push(...vials.map((u) => u.id))
      got = vials.length
    }
    if (got < line.qty) short.push({ productId: p.id, want: line.qty, got })
  }
  return { bulk, itemIds, short }
}

type Step = 'pick' | 'scan' | 'done'

export default function TransfersPage() {
  const db = useDb()
  const allowed = [useCan('inventory.transfer'), useCan('inventory.fill_unit')].some(Boolean)
  const me = useMe()
  const mayPull = (l: Location) => canTransferFrom(db, me.id, l)
  const [from, setFrom] = useState<ID | null>(() => {
    const p = preset
    preset = null
    const l = p ? locationById(db, p) : undefined
    return l && mayPull(l) ? p : null
  })
  const [to, setTo] = useState<ID | null>(() => {
    const t = presetTo
    presetTo = null
    return t
  })
  const [fromRequest] = useState(() => {
    const id = presetRequest
    presetRequest = null
    const r = id ? db.replenishments.find((x) => x.id === id && x.status === 'open') : undefined
    return r && from && to ? { r, ...prefillFromRequest(db, r, from) } : null
  })
  const [auto] = useState(() => {
    const a = presetAuto
    presetAuto = false
    return a && !!fromRequest
  })
  const [step, setStep] = useState<Step>(fromRequest ? 'scan' : 'pick')
  const [bulk, setBulk] = useState<Record<ID, number>>(fromRequest?.bulk ?? {})
  const [itemIds, setItemIds] = useState<ID[]>(fromRequest?.itemIds ?? [])
  const [scanOpen, setScanOpen] = useState(false)
  const [sheet, setSheet] = useState<{ productId: ID; qty: number; editing: boolean } | null>(null)
  const [pickOpen, setPickOpenRaw] = useState(false)
  const [pickQ, setPickQ] = useState('') // search in the supply picker (owner 2026-12-06)
  // OWNER 2026-12-08: "it needs to stay on the screen with the search bar to continue selecting multiple supplies and then have a
  // button to add them all" — the picker keeps a list of picks (supply → how many) and adds them all at once
  const [picks, setPicks] = useState<Record<ID, number>>({})
  const setPickOpen = (v: boolean) => { setPickOpenRaw(v); if (v) { setPickQ(''); setPicks({}) } }
  const [medSheet, setMedSheet] = useState<{ productId: ID; lotKey: string; qty: number; ambiguous: boolean } | null>(null)
  const [review, setReview] = useState(false)
  const [verifying, setVerifying] = useState(() => auto && !!fromRequest?.itemIds.length)
  const [checks, setChecks] = useState<Record<ID, VialCheck>>({})
  const [vialAsk, setVialAsk] = useState<{ productId: ID; lot: string } | null>(null)
  // owner 2026-12-07: the closet shows 0 (or too few) but they're on the shelf → "Fix the count" pop-up, then carry on
  const [fix, setFix] = useState<{ productId: ID; then: () => void } | null>(null)
  const lastExpOf = (productId: ID) => { const id = [...itemIds].reverse().find((x) => checks[x] && db.items.find((i) => i.id === x)?.productId === productId); return id ? checks[id].expiration : undefined }
  /** Adds ONE vial of a drug: the app's vial with the same expiration if there is one, otherwise the earliest; the label's date replaces the record. */
  const addVial = (productId: ID, c: VialCheck, tag = '') => {
    if (!from) return
    const held = heldItemIds(db, fromRequest?.r.id)
    const free = itemsAt(db, from, productId).filter((i) => !itemIds.includes(i.id) && !held.has(i.id))
    const pick = free.find((i) => i.expiration === c.expiration) ?? free.find((i) => !i.expiration) ?? free[0] // a vial whose date isn't entered yet gets this one
    if (!pick) return toast('No vial left to add.', 'err')
    setItemIds((x) => [...x, pick.id])
    setChecks((x) => ({ ...x, [pick.id]: { lot: c.lot || pick.lot, expiration: c.expiration } }))
    const n = itemIds.filter((id) => db.items.find((x) => x.id === id)?.productId === productId).length + 1
    const msg = `Added ${productById(db, productId)?.name}${tag} · Exp ${fmtDate(c.expiration)} (${n} on this transfer)`
    if (daysUntil(c.expiration) < 0) toast(`${msg} — WARNING: EXPIRED`, 'err')
    else toast(msg)
    setScanOpen(true)
  }
  /** open the "how many" sheet for a supply (after its count was fixed: reads the fresh data) */
  const openProduct = (pid: ID) => {
    const p = productById(currentDb(), pid)
    if (!p) return
    if (p.tracking === 'bulk') return setSheet({ productId: pid, qty: bulk[pid] ?? 1, editing: pid in bulk })
    const g2 = lotsAt(currentDb(), from!, pid, [...itemIds, ...heldItemIds(currentDb(), fromRequest?.r.id)])
    if (g2.length) setMedSheet({ productId: pid, lotKey: g2[0].key, qty: 1, ambiguous: g2.length > 1 })
  }
  const addVialRef = useRef(addVial)
  addVialRef.current = addVial
  const [discard, setDiscard] = useState(false)
  const [requestId, setRequestId] = useState(() => api.newRequestId())
  const [submitting, setSubmitting] = useState(false)
  const [closed, setClosed] = useState(false)
  const [last, setLast] = useState<{ fromId: ID; toId: ID; bulk: Record<ID, number>; itemIds: ID[] } | null>(null)

  const locs = activeLocations(db)
  const fromLoc = from ? locationById(db, from) : undefined
  const toLoc = to ? locationById(db, to) : undefined
  const count = Object.values(bulk).reduce((a, b) => a + b, 0) + itemIds.length
  const lines = Object.keys(bulk).length + new Set(itemIds.map((i) => db.items.find((x) => x.id === i)?.productId)).size

  const reset = () => {
    setBulk({})
    setItemIds([])
    setChecks({})
    setVerifying(false)
    setRequestId(api.newRequestId())
  }

  const onScan = (code: string, source: Parameters<typeof sourceLabel>[0]) => {
    if (!from) return
    const r = resolveScan(db, code, from)
    const tag = source === 'simulated' ? ' (simulated)' : ''
    if (r.kind === 'item') {
      const it = r.item
      if (itemIds.includes(it.id)) return toast(`${it.uid} was already scanned — not added again.`, 'warn')
      if (heldItemIds(db, fromRequest?.r.id).has(it.id)) return toast(`${it.uid} is on hold for a MICU — pick another vial.`, 'err')
      if (it.status !== 'in_stock') return toast(`${it.uid} is no longer in stock (${it.status}).`, 'err')
      if (it.locationId !== from) return toast(`${it.uid} is at ${locationById(db, it.locationId)?.name}, not ${fromLoc?.name}.`, 'err')
      setItemIds((x) => [...x, it.id])
      const d = daysUntil(it.expiration)
      const earlier = itemsAt(db, from, it.productId).find((u) => u.id !== it.id && !itemIds.includes(u.id) && u.expiration < it.expiration && daysUntil(u.expiration) >= 0)
      if (d < 0) toast(`Added ${it.uid}${tag} — WARNING: EXPIRED ${fmtDate(it.expiration)}`, 'err')
      else if (earlier) toast(`Added ${it.uid}${tag}. Tip: a unit expiring sooner (lot ${earlier.lot}, ${fmtDate(earlier.expiration)}) is available — use earliest first.`, 'warn')
      else toast(`Added ${r.product.name} ${it.uid}${tag} · Lot ${it.lot} · Exp ${fmtDate(it.expiration)}`)
      return
    }
    if (r.kind === 'individual-product') {
      // Owner 2026-12-06: one scan = one vial, with the expiration from the vial (2D code, or typed from the label)
      const held = heldItemIds(db, fromRequest?.r.id)
      const free = itemsAt(db, from, r.product.id).filter((i) => !itemIds.includes(i.id) && !held.has(i.id))
      if (!free.length) {
        // owner 2026-12-07: it IS on the shelf, the count is just wrong → fix the count, then carry on with this scan
        const pid = r.product.id, gs1 = r.gs1
        setScanOpen(false)
        return setFix({ productId: pid, then: () => {
          if (gs1?.expiration) setTimeout(() => addVialRef.current(pid, { lot: gs1.lot ?? '', expiration: gs1.expiration! }, tag), 50)
          else setVialAsk({ productId: pid, lot: gs1?.lot ?? '' })
        } })
      }
      if (r.gs1?.expiration) return addVial(r.product.id, { lot: r.gs1.lot ?? '', expiration: r.gs1.expiration }, tag)
      setScanOpen(false)
      setVialAsk({ productId: r.product.id, lot: r.gs1?.lot ?? '' })
      return
    }
    if (r.kind === 'bulk') {
      const avail = availableAt(db, from, r.product.id, fromRequest?.r.id) - (bulk[r.product.id] ?? 0)
      setScanOpen(false)
      const pid = r.product.id
      if (avail <= 0) return setFix({ productId: pid, then: () => setSheet({ productId: pid, qty: 1, editing: false }) })
      setSheet({ productId: r.product.id, qty: Math.min(1, avail), editing: false })
      return
    }
    toast(`Barcode ${code} is not assigned to anything${tag}.`, 'err')
  }

  const complete = () => {
    if (!from || !to || submitting) return
    if (auto && fromRequest) {
      // checkoff request: put everything ON HOLD — it moves when someone taps Mark filled
      const herr = api.holdForPickup({ replenishmentId: fromRequest.r.id, bulk: Object.entries(bulk).map(([productId, qty]) => ({ productId, qty })), itemIds, vialChecks: itemIds.filter((id) => checks[id]).map((id) => ({ itemId: id, ...checks[id] })) })
      if (herr) return void toast(herr, 'err')
      toast(`Vials scanned — on hold for ${toLoc?.name}. Tap Mark filled once it's on the ambulance (within 2 hours).`)
      return go('checkoffs', true)
    }
    setSubmitting(true)
    const err = api.transfer({ requestId, fromLocationId: from, toLocationId: to, bulk: Object.entries(bulk).map(([productId, qty]) => ({ productId, qty })), itemIds, replenishmentId: fromRequest && to === fromRequest.r.locationId ? fromRequest.r.id : undefined, vialChecks: itemIds.filter((id) => checks[id]).map((id) => ({ itemId: id, ...checks[id] })) })
    setSubmitting(false)
    if (done(err, `Transfer complete: ${count} units to ${toLoc?.name}`)) {
      const latest = fromRequest && currentDb().replenishments.find((x) => x.id === fromRequest.r.id)
      if (fromRequest && latest?.status === 'open' && canCloseRequest(currentDb(), me.id, latest, 'filled')) {
        // Close the request when everything it asked for was sent.
        const sent = (pid: ID) => (bulk[pid] ?? 0) + itemIds.filter((i) => db.items.find((x) => x.id === i)?.productId === pid).length
        const all = fromRequest.r.lines.every((l) => sent(l.productId) >= l.qty)
        if (all) done(api.setReplenishmentStatus(fromRequest.r.id, 'filled'), 'Supply request marked filled')
        else toast('Not everything requested was sent, so the request stays open.', 'warn')
      }
      setLast({ fromId: from, toId: to, bulk, itemIds })
      setClosed(false)
      reset()
      setReview(false)
      setStep('done')
    }
  }

  if (!allowed)
    return (
      <div>
        <PageHeader back={() => goBack('inventory')} title="Transfers" />
        <Card><Empty icon="lock" title="You can't transfer supplies">Your role can't move supplies.</Empty></Card>
        <History />
      </div>
    )

  // ------------------------------------------------ step: done
  if (step === 'done' && last) {
    const fl = locationById(db, last.fromId)!
    const tl = locationById(db, last.toId)!
    // Tapping the check mark closes the summary, leaving an empty screen with just Back (owner request 2026-12-06)
    if (closed) return <div className="mx-auto max-w-xl"><PageHeader back={() => goBack('inventory')} title="Transfers" /></div>
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader back={() => goBack('inventory')} title="Transfers" />
        {/* centered in the screen (owner request 2026-12-06) */}
        <div className="flex min-h-[calc(100dvh-17rem)] items-center lg:min-h-[calc(100dvh-12rem)]">
        <Card className="w-full p-6 text-center">
          <button onClick={() => setClosed(true)} aria-label="Close transfer summary" title="Close" className="mx-auto mb-3 grid size-16 place-items-center rounded-full bg-emerald-100 text-emerald-700 ring-emerald-500 transition hover:ring-4 active:scale-95 dark:bg-emerald-950 dark:text-emerald-300"><Icon name="check" className="size-9" /></button>
          <h1 className="text-2xl font-bold">Transfer complete</h1>
          <p className="text-slate-500">{fl.name} → {tl.name}</p>
          <ul className="mt-4 space-y-1 text-left">
            {Object.entries(last.bulk).map(([pid, q]) => (
              <li key={pid} className="flex justify-between"><span>{productById(db, pid)?.name}</span><span className="num">{q} · now {onHand(db, fl.id, pid)} at {fl.name}, {onHand(db, tl.id, pid)} at {tl.name}</span></li>
            ))}
            {groupItems(db, last.itemIds).flatMap((g) => lotGroups(g.items).map((lg) => (
              <li key={g.productId + lg.key} className="flex justify-between gap-2"><span>{g.name} <span className="text-sm text-slate-500">{lotExp(lg.lot, lg.expiration)}</span></span><span className="num">{lg.items.length} · now {onHand(db, fl.id, g.productId)} at {fl.name}, {onHand(db, tl.id, g.productId)} at {tl.name}</span></li>
            )))}
          </ul>
        </Card>
        </div>
      </div>
    )
  }

  // ------------------------------------------------ step: pick locations
  if (step === 'pick')
    return (
      <div>
        <PageHeader back={() => goBack('inventory')} title="Transfers" subtitle="Move supplies between locations." />
        <Card className="p-4 sm:p-6">
          <LocPicker label="1. From" locs={locs} value={from} locked={(l) => !mayPull(l)} onChange={(id) => { setFrom(id); if (id === to) setTo(null) }} />
          <div className="my-5" />
          <LocPicker label="2. To" locs={locs} value={to} disabled={from} locked={(l) => !!fromLoc && !canTransferFrom(db, me.id, fromLoc, l)} onChange={setTo} />
          <Button variant="primary" size="lg" className="mt-6 w-full" disabled={!from || !to} onClick={() => { reset(); setStep('scan') }}>
            Continue <Icon name="chevron" />
          </Button>
        </Card>
        <History />
      </div>
    )

  // ------------------------------------------------ step: scan
  const bulkAvail = (pid: ID) => availableAt(db, from!, pid, fromRequest?.r.id) // held supplies are locked
  const itemGroups = groupItems(db, itemIds)
  // everything this closet carries — also at 0, so a wrong count can be fixed (owner 2026-12-07)
  const productsHere = db.products.filter((p) => !p.archived && !p.controlled && (availableAt(db, from!, p.id, fromRequest?.r.id) > 0 || db.stock.some((x) => x.locationId === from && x.productId === p.id)))

  const drugCount = itemIds.filter((id) => !checks[id]).length // vials added by scan already have their date
  const reviewModal = (
    <Modal center open={review} onClose={() => setReview(false)} title="Review transfer" footer={<><Button onClick={() => setReview(false)}>Back</Button><Button variant="success" size="lg" icon="check" disabled={submitting} onClick={complete}>Complete transfer</Button></>}>
        <div className="mb-3 rounded-xl bg-slate-100 p-3 text-center text-lg font-bold dark:bg-slate-800">{fromLoc?.name} → {toLoc?.name}</div>
        <ul className="space-y-1">
          {Object.entries(bulk).map(([pid, q]) => <li key={pid} className="flex justify-between"><span>{productById(db, pid)?.name}</span><b className="num">{q}</b></li>)}
          {itemGroups.map((g) => <li key={g.productId} className="flex justify-between"><span>{g.name} <span className="text-sm text-slate-500">({[...new Set(g.items.map((i) => checks[i.id]?.lot ?? i.lot))].map((l) => `lot ${l}`).join(', ')})</span></span><b className="num">{g.items.length}</b></li>)}
        </ul>
        {itemGroups.some((g) => g.items.some((i) => daysUntil(checks[i.id]?.expiration ?? i.expiration) < 0)) && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">This transfer includes expired medication.</p>}
        <p className="mt-3 text-sm text-slate-500">Recorded with your name, date and time. Lot numbers and expirations travel with each medication.</p>
      </Modal>
  )
  if (verifying && from && to) {
    return (
      <>
        <VerifyDrugs from={from} to={to} itemIds={itemIds} checks={checks} setChecks={setChecks} onBack={() => setVerifying(false)} onReview={() => (auto ? complete() : setReview(true))} autoFinish={auto} />
        {reviewModal}
      </>
    )
  }

  return (
    <div>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{fromLoc?.name} <Icon name="chevron" className="size-6 text-slate-400" /> {toLoc?.name}</span>}
        subtitle="3. Add supplies from the list and choose how many. Drugs: scan each vial and enter the expiration on its label."
        back={() => (count ? setDiscard(true) : fromRequest ? goBack('inventory') : setStep('pick'))}
      />

      {fromRequest && (
        <Card className="mb-4 bg-sky-50 p-4 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200">
          <b>Filled in from {toLoc?.name}'s supply request.</b> Drugs: the soonest-expiring good vials were picked. Change anything below, then Continue to scan the drug vials.
          {fromRequest.short.length > 0 && (
            <ul className="mt-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
              {fromRequest.short.map((x) => <li key={x.productId} className="flex flex-wrap items-center justify-between gap-2 py-1"><span>Short: {productById(db, x.productId)?.name} — requested {x.want}, only {x.got} available</span>{!productById(db, x.productId)?.controlled && <Button size="sm" onClick={() => setFix({ productId: x.productId, then: () => openProduct(x.productId) })}>More on the shelf? Fix count</Button>}</li>)}
            </ul>
          )}
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Button variant="primary" size="lg" icon="box" className="min-h-20 text-xl" onClick={() => setPickOpen(true)}>Add supplies</Button>
        <Button size="lg" icon="scan" onClick={() => setScanOpen(true)}>Scan drugs</Button>
      </div>

      <Card className="mt-4">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="font-bold">Transfer list</h2>
          <span className="text-sm text-slate-500">{count} units · {lines} products</span>
        </div>
        {count === 0 ? <Empty icon="box" title="Nothing added yet">Press Add supplies to pick from the list. For drugs, press Scan drugs and scan the vial.</Empty> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {Object.entries(bulk).map(([pid, q]) => (
              <li key={pid} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{productById(db, pid)?.name}</div>
                  <div className="text-sm text-slate-500">Bulk · {bulkAvail(pid)} available at {fromLoc?.name}</div>
                </div>
                <button className="num min-w-16 rounded-xl bg-slate-100 px-3 py-2 text-2xl font-bold dark:bg-slate-800" onClick={() => setSheet({ productId: pid, qty: q, editing: true })}>{q}</button>
                <button className="rounded-lg p-2 text-slate-400 hover:text-red-600" aria-label="Remove" onClick={() => setBulk((b) => { const n = { ...b }; delete n[pid]; return n })}><Icon name="x" /></button>
              </li>
            ))}
            {itemGroups.map((g) => (
              <li key={g.productId} className="px-4 py-3">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{g.name} <Badge tone="violet">By lot</Badge></div>
                  <span className="num text-2xl font-bold">{g.items.length}</span>
                </div>
                <ul className="mt-2 space-y-1">
                  {lotGroups(g.items).map((lg) => (
                    <li key={lg.key} className="flex items-center gap-2 rounded-lg bg-slate-50 py-1 pr-1 pl-3 text-sm dark:bg-slate-800/60">
                      <span className="flex-1 truncate">{lotExp(lg.lot, lg.expiration)}</span>
                      {daysUntil(lg.expiration) < 0 && <Badge tone="red">Expired</Badge>}
                      <b className="num">× {lg.items.length}</b>
                      <button className="rounded p-1.5 text-slate-400 hover:text-red-600" aria-label={`Remove lot ${lg.lot}`} onClick={() => setItemIds((x) => x.filter((i) => !lg.items.some((u) => u.id === i)))}><Icon name="x" className="size-4" /></button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="sticky bottom-20 mt-4 lg:bottom-4">
        {drugCount > 0
          ? <Button variant="success" size="lg" className="w-full shadow-lg" onClick={() => setVerifying(true)}>Continue: scan {drugCount} drug vial{drugCount > 1 ? 's' : ''} <Icon name="chevron" /></Button>
          : <Button variant="success" size="lg" className="w-full shadow-lg" disabled={!count} onClick={() => setReview(true)}>Review transfer ({count})</Button>}
      </div>

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} keepOpen title={`Scan at ${fromLoc?.name}`} samples={simSamples(db, from!)} onScan={onScan} />

      {pickOpen && (() => {
        const onTransfer = (pid: ID) => (bulk[pid] ?? 0) + itemIds.filter((i) => db.items.find((x) => x.id === i)?.productId === pid).length
        const canAdd = (pid: ID) => Math.max(0, availableAt(db, from!, pid, fromRequest?.r.id) - onTransfer(pid))
        const shown = productsHere.filter((p) => p.name.toLowerCase().includes(pickQ.trim().toLowerCase()))
        const chosen = Object.entries(picks).filter(([, n]) => n > 0)
        const total = chosen.reduce((a, [, n]) => a + n, 0)
        const setPick = (pid: ID, n: number) => setPicks((x) => { const y = { ...x }; if (n > 0) y[pid] = Math.min(n, canAdd(pid)); else delete y[pid]; return y })
        const addAll = () => {
          const held = heldItemIds(db, fromRequest?.r.id)
          const vials: ID[] = []
          const nb = { ...bulk }
          for (const [pid, n] of chosen) {
            const p = productById(db, pid)
            if (!p) continue
            if (p.tracking === 'bulk') nb[pid] = (nb[pid] ?? 0) + n
            else vials.push(...itemsAt(db, from!, pid).filter((i) => !itemIds.includes(i.id) && !held.has(i.id)).slice(0, n).map((i) => i.id)) // earliest first; each is scanned before review
          }
          setBulk(nb)
          if (vials.length) setItemIds((x) => [...x, ...vials])
          setPickOpenRaw(false)
          toast(`Added ${chosen.length} suppl${chosen.length === 1 ? 'y' : 'ies'} (${total} item${total === 1 ? '' : 's'}) to the transfer`)
        }
        return (
          <Modal open stay onClose={() => setPickOpen(false)} title={`Supplies at ${fromLoc?.name}`}
            footer={<><Button onClick={() => setPickOpen(false)}>Cancel</Button><Button variant="primary" size="lg" disabled={!chosen.length} onClick={addAll}>{chosen.length ? `Add ${chosen.length} suppl${chosen.length === 1 ? 'y' : 'ies'} (${total})` : 'Pick supplies'}</Button></>}>
            {productsHere.length === 0 ? <p className="text-slate-500">Nothing on hand here.</p> : (
              <div className="space-y-2">
                <div className="sticky -top-4 z-10 -mx-5 -mt-4 bg-white px-5 pt-4 pb-2 dark:bg-slate-900">
                  <input type="search" aria-label="Search supplies" placeholder="Search supplies…" className={inputCls} value={pickQ} onChange={(e) => setPickQ(e.target.value)} />
                  <p className="mt-1 text-xs text-slate-500">Tap each supply you need, set how many, then press Add at the bottom.</p>
                </div>
                {shown.length === 0 && <p className="py-4 text-center text-slate-500">No supply matches “{pickQ}”.</p>}
                {shown.map((p) => {
                  const avail = availableAt(db, from!, p.id, fromRequest?.r.id)
                  const already = onTransfer(p.id)
                  const room = canAdd(p.id)
                  const n = picks[p.id] ?? 0
                  const tap = () => {
                    if (n) return
                    if (room <= 0) return setFix({ productId: p.id, then: () => setPicks((x) => ({ ...x, [p.id]: 1 })) }) // on the shelf but the app shows none
                    setPick(p.id, 1)
                  }
                  return (
                    <div key={p.id} className={`rounded-xl ring-1 ${n ? 'bg-emerald-50 ring-2 ring-emerald-600 dark:bg-emerald-950/40' : 'bg-white ring-slate-300 dark:bg-slate-800 dark:ring-slate-600'}`}>
                      <button onClick={tap} aria-pressed={!!n} className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left font-semibold">
                        <span className="flex items-center gap-2">{n ? <Icon name="check" className="size-5 text-emerald-700" /> : null}{p.name}</span>
                        <span className={`num shrink-0 text-sm font-normal ${avail > 0 ? 'text-slate-500' : 'text-amber-700 dark:text-amber-400'}`}>{avail} available{already ? ` · ${already} on transfer` : ''}</span>
                      </button>
                      {n > 0 && (
                        <div className="flex items-center gap-2 px-3 pb-2.5">
                          <button aria-label={`Fewer ${p.name}`} onClick={() => setPick(p.id, n - 1)} className="grid size-11 place-items-center rounded-xl bg-white ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-600"><Icon name={n === 1 ? 'x' : 'minus'} /></button>
                          <input aria-label={`${p.name} quantity`} inputMode="numeric" className="h-11 w-16 rounded-xl bg-white text-center text-xl font-bold ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-600" value={String(n)} onChange={(e) => setPick(p.id, Number(e.target.value.replace(/\D/g, '')) || 1)} />
                          <button aria-label={`More ${p.name}`} disabled={n >= room} onClick={() => setPick(p.id, n + 1)} className="grid size-11 place-items-center rounded-xl bg-white ring-1 ring-slate-300 disabled:opacity-40 dark:bg-slate-900 dark:ring-slate-600"><Icon name="plus" /></button>
                          <span className="text-sm text-slate-500">of {room}</span>
                          {n >= room && <button className="ml-auto text-sm font-semibold text-red-700 underline dark:text-red-400" onClick={() => setFix({ productId: p.id, then: () => {} })}>More on the shelf?</button>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </Modal>
        )
      })()}

      {sheet && (() => {
        const p = productById(db, sheet.productId)!
        const max = bulkAvail(p.id) - (sheet.editing ? 0 : bulk[p.id] ?? 0)
        return (
          <Modal open onClose={() => setSheet(null)} title={p.name} footer={<><Button onClick={() => setSheet(null)}>Cancel</Button><Button variant="primary" size="lg" disabled={sheet.qty < 1} onClick={() => {
            setBulk((b) => ({ ...b, [p.id]: sheet.editing ? sheet.qty : (b[p.id] ?? 0) + sheet.qty }))
            setSheet(null)
            if (!sheet.editing) setScanOpen(true)
          }}>{sheet.editing ? 'Update' : 'Add to transfer'}</Button></>}>
            <dl className="mb-4 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-slate-500">Product</dt><dd className="font-semibold">{p.name}</dd>
              <dt className="text-slate-500">Available at {fromLoc?.name}</dt><dd className="num font-semibold">{max}</dd>
              <dt className="text-slate-500">Destination</dt><dd className="font-semibold">{toLoc?.name}</dd>
              <DestParRow toId={to} productId={p.id} adding={sheet.qty + (sheet.editing ? 0 : bulk[p.id] ?? 0)} />
            </dl>
            <div className="mb-1 text-sm font-semibold">Quantity to transfer</div>
            <QtyStepper value={sheet.qty} max={max} onChange={(n) => setSheet({ ...sheet, qty: n })} />
            <FixCountLink name={fromLoc?.name} onClick={() => { const sh = sheet; setSheet(null); setFix({ productId: p.id, then: () => setSheet(sh) }) }} />
          </Modal>
        )
      })()}

      {medSheet && (() => {
        const p = productById(db, medSheet.productId)!
        const groups = lotsAt(db, from!, p.id, [...itemIds, ...heldItemIds(db, fromRequest?.r.id)])
        const g = groups.find((x) => x.key === medSheet.lotKey) ?? groups[0]
        if (!g) return null
        const add = () => {
          const ids = g.items.slice(0, medSheet.qty).map((u) => u.id)
          setItemIds((x) => [...x, ...ids])
          setMedSheet(null)
          const exp = daysUntil(g.expiration) < 0
          const earlier = groups.find((x) => x.expiration < g.expiration && daysUntil(x.expiration) >= 0)
          if (exp) toast(`Added ${ids.length} × ${p.name} lot ${g.lot} — WARNING: EXPIRED ${fmtDate(g.expiration)}`, 'err')
          else if (earlier) toast(`Added ${ids.length} × ${p.name} lot ${g.lot}. Tip: lot ${earlier.lot} expires sooner (${fmtDate(earlier.expiration)}) — use earliest first.`, 'warn')
          else toast(`Added ${ids.length} × ${p.name} · Lot ${g.lot} · Exp ${fmtDate(g.expiration)}`)
          setScanOpen(true)
        }
        return (
          <Modal open onClose={() => setMedSheet(null)} title={p.name} footer={<><Button onClick={() => setMedSheet(null)}>Cancel</Button><Button variant="primary" size="lg" disabled={medSheet.qty < 1} onClick={add}>Add to transfer</Button></>}>
            <div className="mb-1 text-sm font-semibold">{groups.length > 1 ? 'Which vials?' : 'Lot'}</div>
            <div className="mb-4 space-y-2">
              {groups.map((x) => {
                const exp = daysUntil(x.expiration) < 0
                const on = x.key === g.key
                return (
                  <button key={x.key} onClick={() => setMedSheet({ ...medSheet, lotKey: x.key, qty: Math.min(medSheet.qty, x.items.length) })} className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left ring-2 ${on ? (exp ? 'bg-red-50 ring-red-600 dark:bg-red-950/40' : 'bg-emerald-50 ring-emerald-600 dark:bg-emerald-950/40') : 'ring-slate-200 dark:ring-slate-700'}`}>
                    <span><b>{x.expiration ? `Exp ${fmtDate(x.expiration)}` : 'Expiration not entered yet'}</b>{x.lot && <span className="block text-sm text-slate-500">Lot {x.lot}</span>}</span>
                    <span className="flex items-center gap-2">{exp && <Badge tone="red">Expired</Badge>}<span className="num text-sm text-slate-500">{x.items.length} here</span></span>
                  </button>
                )
              })}
            </div>
            {medSheet.ambiguous && <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">Pick any lot — in step 4 you scan each vial and enter the expiration from its label, which replaces the record.</p>}
            <dl className="mb-3 grid grid-cols-2 gap-y-1 text-sm"><DestParRow toId={to} productId={p.id} adding={medSheet.qty + itemIds.filter((i) => db.items.find((x) => x.id === i)?.productId === p.id).length} /></dl>
            <div className="mb-1 text-sm font-semibold">How many vials of this lot?</div>
            <QtyStepper value={medSheet.qty} max={g.items.length} onChange={(n) => setMedSheet({ ...medSheet, qty: n })} />
            <FixCountLink name={fromLoc?.name} onClick={() => { setMedSheet(null); setFix({ productId: p.id, then: () => { const g2 = lotsAt(currentDb(), from!, p.id, [...itemIds, ...heldItemIds(currentDb(), fromRequest?.r.id)]); if (g2.length) setMedSheet({ productId: p.id, lotKey: g2[0].key, qty: 1, ambiguous: g2.length > 1 }) } }) }} />
          </Modal>
        )
      })()}

      {vialAsk && <VialDateModal title={productById(db, vialAsk.productId)?.name ?? 'Vial'} saveLabel="Add vial" initial={{ lot: vialAsk.lot, expiration: '' }}
        last={lastExpOf(vialAsk.productId)}
        onClose={() => setVialAsk(null)} onSave={(c) => { const p = vialAsk.productId; setVialAsk(null); addVial(p, c) }} />}
      {reviewModal}
      {fix && from && <FixCount locationId={from} productId={fix.productId} heldFor={fromRequest?.r.id} onClose={() => setFix(null)}
        onSaved={() => { const t = fix.then; setFix(null); t() }} />}

      <ConfirmDialog open={discard} onClose={() => setDiscard(false)} title="Discard this transfer?" body="Scanned items will be cleared. Nothing has been moved yet." confirmLabel="Discard" danger onConfirm={() => { reset(); setStep('pick') }} />
    </div>
  )
}

/** Shows the destination's par. Going over par is allowed (e.g. extra stock before a busy shift). */
function DestParRow({ toId, productId, adding }: { toId: ID | null; productId: ID; adding: number }) {
  const db = useDb()
  const st = toId ? db.stock.find((x) => x.locationId === toId && x.productId === productId) : undefined
  if (!toId || !st || !st.max) return null
  const after = onHand(db, toId, productId) + adding
  return (
    <>
      <dt className="text-slate-500">{locationById(db, toId)?.name} after transfer</dt>
      <dd className="font-semibold"><span className="num">{after}</span> <span className="font-normal text-slate-500">(par {st.max})</span>{after > st.max && <span className="ml-1"><Badge tone="blue">Over par +{after - st.max} — OK</Badge></span>}</dd>
    </>
  )
}

function lotGroups(items: { id: ID; lot: string; expiration: string }[]) {
  const m = new Map<string, { key: string; lot: string; expiration: string; items: typeof items }>()
  for (const it of items) {
    const key = `${it.lot}|${it.expiration}`
    const g = m.get(key) ?? { key, lot: it.lot, expiration: it.expiration, items: [] }
    g.items.push(it)
    m.set(key, g)
  }
  return [...m.values()]
}

function groupItems(db: ReturnType<typeof useDb>, ids: ID[]) {
  const m = new Map<ID, { productId: ID; name: string; items: NonNullable<ReturnType<typeof db.items.find>>[] }>()
  for (const id of ids) {
    const it = db.items.find((x) => x.id === id)
    if (!it) continue
    const g = m.get(it.productId) ?? { productId: it.productId, name: productById(db, it.productId)?.name ?? '?', items: [] }
    g.items.push(it)
    m.set(it.productId, g)
  }
  return [...m.values()]
}

function LocPicker({ label, locs, value, onChange, disabled, locked }: { label: string; locs: Location[]; value: ID | null; onChange: (id: ID) => void; disabled?: ID | null; locked?: (l: Location) => boolean }) {
  return (
    <div>
      <div className="mb-2 font-bold">{label}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {locs.map((l) => (
          <button
            key={l.id}
            disabled={l.id === disabled || !!locked?.(l)}
            title={locked?.(l) ? 'Your role cannot transfer here' : undefined}
            onClick={() => onChange(l.id)}
            className={`flex min-h-14 items-center gap-2 rounded-xl px-3 text-left font-semibold ring-1 transition disabled:opacity-30 ${value === l.id ? 'bg-red-700 text-white ring-red-700' : 'bg-white ring-slate-300 hover:ring-red-400 dark:bg-slate-800 dark:ring-slate-600'}`}
          >
            <Icon name={l.kind === 'ambulance' ? 'ambulance' : 'closet'} className="size-6 shrink-0" />
            <span className="min-w-0">
              <span className="block truncate">{l.name}</span>
              {locked?.(l) && <span className="block text-xs font-normal">{l.restricted ? 'Supply managers only' : 'Not for your role'}</span>}
            </span>
            {locked?.(l) && <Icon name="lock" className="ml-auto size-4 shrink-0" />}
          </button>
        ))}
      </div>
    </div>
  )
}

function History() {
  const db = useDb()
  const hide = useClosetMovesHidden()
  const tx = visibleTransactions(db, hide).filter((t) => t.type === 'transfer').slice(-15).reverse()
  const n = (id: ID | null) => (id ? locationById(db, id)?.name : '—')
  const [open, setOpen] = useState<ID | null>(null)
  const sel = useMemo(() => tx.find((t) => t.id === open), [tx, open])
  return (
    <Card className="mt-6">
      <h2 className="border-b border-slate-200 px-4 py-3 font-bold dark:border-slate-800">Recent transfers</h2>
      {tx.length === 0 ? <p className="px-4 py-4 text-slate-500">No transfers yet.</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {tx.map((t) => (
            <li key={t.id}>
              <button className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60" onClick={() => setOpen(t.id)}>
                <span><span className="font-semibold">{n(t.fromLocationId)} → {n(t.toLocationId)}</span><span className="block text-sm text-slate-500">{t.lines.map((l) => `${l.qty} × ${productById(db, l.productId)?.name}`).join(', ')}</span></span>
                <span className="shrink-0 text-right text-sm text-slate-500">{fmtDateTime(t.at)}<span className="block">{db.employees.find((e) => e.id === t.employeeId)?.name}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!sel} onClose={() => setOpen(null)} title="Transfer record">
        {sel && (
          <div className="space-y-2 text-sm">
            <p><b>{n(sel.fromLocationId)} → {n(sel.toLocationId)}</b></p>
            <p>{fmtDateTime(sel.at)} by {db.employees.find((e) => e.id === sel.employeeId)?.name}</p>
            {sel.lines.map((l) => (
              <div key={l.productId} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800">
                <b>{l.qty} × {productById(db, l.productId)?.name}</b>
                {lotGroups(l.itemIds.map((id) => db.items.find((x) => x.id === id)).filter((x) => !!x)).map((lg) => <div key={lg.key} className="text-xs">{lg.items.length} × {lotExp(lg.lot, lg.expiration)}</div>)}
              </div>
            ))}
            <p className="text-xs text-slate-400">Transaction {sel.id}</p>
          </div>
        )}
      </Modal>
    </Card>
  )
}

function FixCountLink({ name, onClick }: { name?: string; onClick: () => void }) {
  return <button type="button" className="mt-4 text-sm font-semibold text-red-700 underline dark:text-red-400" onClick={onClick}>More on the shelf than the app shows? Fix the {name} count</button>
}

/**
 * OWNER 2026-12-07: "there are 5 physical ones in the closet but somehow the count got [messed] up" — the closet
 * shows too few: type how many are really on the shelf; the closet's count goes up (recorded with your name).
 */
function FixCount({ locationId, productId, heldFor, onSaved, onClose }: { locationId: ID; productId: ID; heldFor?: ID; onSaved: () => void; onClose: () => void }) {
  const db = useDb()
  const p = productById(db, productId)!
  const loc = locationById(db, locationId)!
  const drug = p.tracking === 'individual'
  const now = drug ? db.items.filter((i) => i.locationId === locationId && i.productId === productId && i.status === 'in_stock').length : onHand(db, locationId, productId)
  const free = availableAt(db, locationId, productId, heldFor)
  const [qty, setQty] = useState('')
  const n = Number(qty)
  const ok = qty !== '' && Number.isInteger(n) && n > now
  const save = () => {
    const err = api.fixCountForTransfer(locationId, productId, n)
    if (err) return toast(err, 'err')
    toast(`${loc.name} count fixed: ${p.name} ${now} → ${n}`)
    onSaved()
  }
  return (
    <Modal center stay open onClose={onClose} title={`${p.name} — is it in the ${loc.name} supply room?`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" size="lg" disabled={!ok} onClick={save}>Fix the count</Button></>}>
      <div className="space-y-3">
        <p>The app shows <b className="num">{now}</b> {p.name} at {loc.name}{now !== free ? <> (<b className="num">{now - free}</b> on hold for a MICU)</> : null}. If there are more on the shelf, the count is wrong — fix it here.</p>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">How many {p.name} are really on the shelf? (all of them, before you take any)</span>
          <input autoFocus inputMode="numeric" pattern="[0-9]*" aria-label="How many are really on the shelf" className={inputCls + ' num text-2xl'} value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </label>
        {qty !== '' && !ok && <p className="text-sm text-amber-700 dark:text-amber-400">Type more than {now}. To lower a count, do a Manual count.</p>}
        {ok && <p className="text-sm text-slate-600 dark:text-slate-300">{loc.name} will show {n} {p.name} ({n - now} added){drug ? ' — their expiration dates are entered when you scan each one' : ''}. Recorded with your name.</p>}
      </div>
    </Modal>
  )
}
