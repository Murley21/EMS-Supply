import { useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { drugAuditStatus, type DrugAuditCheck } from '../domain/drugAudit'
import { needsReplacing } from '../domain/checkoff'
import { expiredToPull } from '../domain/ops'
import { itemsAt, locationById, productById } from '../domain/queries'
import { resolveScan } from '../domain/scan'
import type { ID, Item } from '../domain/types'
import { fmtDate } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, ConfirmDialog, Empty, PageHeader, toast } from '../ui/kit'
import { simSamples } from '../ui/samples'
import { Scanner } from '../ui/Scanner'
import { VialDateModal } from '../ui/VialDate'
import { PullExpired } from './PullExpired'

/**
 * Monthly drug expiration audit of one MICU (owner 2026-12-07; `#drugaudit-<id>`). Scan each drug vial with the
 * barcode scanner and type the date on its label (2D codes with a date need no typing). "Set all" gives every
 * other vial of that drug on the unit the same date (e.g. 5 Adenosine with one expiration: scan one, set all).
 * Nothing is saved until "Finish audit"; then the dates read replace the records.
 */
export function DrugAudit({ locationId }: { locationId: ID }) {
  const db = useDb()
  const allowed = useCan('checkoff.perform')
  const loc = locationById(db, locationId)
  const [checks, setChecks] = useState<Record<ID, { expiration: string; setAll?: boolean }>>({})
  const [scanOpen, setScanOpen] = useState(false)
  const [ask, setAsk] = useState<{ itemId: ID; productId: ID } | null>(null)
  const [lastDrug, setLastDrug] = useState<ID | null>(null)
  const [finishAsk, setFinishAsk] = useState(false)
  const [discardAsk, setDiscardAsk] = useState(false)
  const [finished, setFinished] = useState<{ checked: number; vials: number; expired: number } | null>(null)

  if (!loc || loc.kind !== 'ambulance') return <Empty icon="ambulance" title="MICU not found" />
  if (!allowed) return <Empty icon="lock" title="Not allowed">Drug audits are done by people who do checkoffs.</Empty>

  const vials = itemsAt(db, locationId).filter((i) => productById(db, i.productId)?.tracking === 'individual')
  const drugs = [...new Set(vials.map((v) => v.productId))]
    .map((id) => ({ id, name: productById(db, id)?.name ?? '?', vials: vials.filter((v) => v.productId === id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const checkedCount = vials.filter((v) => checks[v.id]).length
  const status = drugAuditStatus(db, locationId)
  const lastDateOf = (productId: ID) => { const v = [...vials].reverse().find((x) => x.productId === productId && checks[x.id] && !checks[x.id].setAll); return v ? checks[v.id].expiration : undefined }
  const left = (productId: ID) => vials.filter((v) => v.productId === productId && !checks[v.id])

  const record = (itemId: ID, productId: ID, expiration: string) => {
    setChecks((c) => ({ ...c, [itemId]: { expiration } }))
    setLastDrug(productId)
    const p = productById(db, productId)
    const n = left(productId).length - 1
    const msg = `${p?.name} · Exp ${fmtDate(expiration)}${n > 0 ? ` — ${n} more ${p?.name} to check` : ''}`
    toast(needsReplacing(expiration) ? `${msg} — EXPIRED / EXPIRING` : msg, needsReplacing(expiration) ? 'err' : 'ok')
  }
  /** Give every not-yet-checked vial of this drug the same date (owner: "scan one and then say set to all"). */
  const setAll = (productId: ID, expiration: string, scannedId?: ID) => {
    const rest = left(productId).filter((v) => v.id !== scannedId)
    setChecks((c) => {
      const n = { ...c }
      if (scannedId) n[scannedId] = { expiration }
      for (const v of rest) if (!n[v.id]) n[v.id] = { expiration, setAll: true }
      return n
    })
    setLastDrug(productId)
    const name = productById(db, productId)?.name
    const msg = `All ${name} set to Exp ${fmtDate(expiration)} (${rest.length + (scannedId ? 1 : 0)} vial${rest.length + (scannedId ? 1 : 0) === 1 ? '' : 's'})`
    toast(needsReplacing(expiration) ? `${msg} — EXPIRED / EXPIRING` : msg, needsReplacing(expiration) ? 'err' : 'ok')
  }

  const onScan = (code: string) => {
    const r = resolveScan(db, code, locationId)
    let vial: Item | undefined
    let productId: ID
    if (r.kind === 'item') {
      if (r.item.locationId !== locationId || r.item.status !== 'in_stock') return toast(`${r.item.uid} is not on ${loc.name}.`, 'err')
      if (checks[r.item.id]) return toast(`${r.product.name} ${r.item.uid} was already checked.`, 'warn')
      vial = r.item
      productId = r.product.id
    } else if (r.kind === 'individual-product') {
      productId = r.product.id
      if (!vials.some((v) => v.productId === productId)) return toast(`The app has no ${r.product.name} on ${loc.name}.`, 'err')
      vial = left(productId)[0]
      if (!vial) return toast(`Every ${r.product.name} on ${loc.name} is already checked. If there are more on the unit, fix the count with a checkoff.`, 'warn')
    } else if (r.kind === 'bulk') return toast(`${r.product.name} is not a drug — only drug vials are audited.`, 'err')
    else return toast(`Barcode ${code} is not a drug the app knows. Link it in Receiving first.`, 'err')
    if (r.kind === 'individual-product' && r.gs1?.expiration) return record(vial.id, productId, r.gs1.expiration)
    setScanOpen(false)
    setAsk({ itemId: vial.id, productId })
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

  const last = lastDrug ? { id: lastDrug, name: productById(db, lastDrug)?.name, date: lastDateOf(lastDrug), rest: left(lastDrug).length } : null
  const setAllButton = last?.date && last.rest > 0 && (
    <Button variant="primary" className="w-full" onClick={() => setAll(last.id, last.date!)}>Set all {last.rest} other {last.name} to {fmtDate(last.date)}</Button>
  )
  const askP = ask ? productById(db, ask.productId) : null
  const askRest = ask ? left(ask.productId).filter((v) => v.id !== ask.itemId).length : 0

  return (
    <div className="space-y-4 pb-24">
      <PageHeader back={() => (checkedCount ? setDiscardAsk(true) : goBack('checkoffs'))} title={`${loc.name} drug expiration audit`}
        subtitle={`Scan each drug vial and type the date on its label. Same date on every vial of a drug? Scan one, then "Set all".${status ? ` Due ${fmtDate(status.due)}.` : ''}`} />
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="flex-1"><div className="num text-2xl font-bold">{checkedCount} / {vials.length}</div><div className="text-sm text-slate-500">vials checked</div></div>
        <Button variant="primary" size="lg" icon="scan" onClick={() => setScanOpen(true)}>Scan vials</Button>
      </Card>
      {setAllButton}
      {drugs.length === 0 ? <Empty icon="box" title="No drugs on this unit in the app" /> : (
        <Card>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {drugs.map((d) => {
              const done = d.vials.filter((v) => checks[v.id])
              const dates = new Map<string, number>()
              for (const v of done) dates.set(checks[v.id].expiration, (dates.get(checks[v.id].expiration) ?? 0) + 1)
              const date = lastDateOf(d.id)
              return (
                <li key={d.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <b>{d.name}</b>
                    {done.length === d.vials.length ? <Badge tone="green">{done.length}/{d.vials.length} ✓</Badge> : <Badge tone={done.length ? 'amber' : 'slate'}>{done.length}/{d.vials.length}</Badge>}
                  </div>
                  {[...dates].sort().map(([dt, n]) => (
                    <div key={dt} className={`text-sm ${needsReplacing(dt) ? 'font-bold text-red-700 dark:text-red-400' : 'text-slate-500'}`}>{n} × Exp {fmtDate(dt)}{needsReplacing(dt) && ' — EXPIRED / EXPIRING'}</div>
                  ))}
                  {date && done.length < d.vials.length && (
                    <Button size="sm" className="mt-1" onClick={() => setAll(d.id, date)}>Set all {d.vials.length - done.length} other {d.name} to {fmtDate(date)}</Button>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      <div className="fixed inset-x-0 bottom-16 z-20 px-4 sm:bottom-4 lg:left-64">
        <Button variant="success" size="lg" className="w-full shadow-lg" disabled={!checkedCount} onClick={() => (checkedCount < vials.length ? setFinishAsk(true) : finish())}>Finish audit ({checkedCount} of {vials.length} checked)</Button>
      </div>

      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} keepOpen title={`Drug audit · ${loc.name}`} samples={simSamples(db, locationId)} onScan={onScan}
        status={<div className="space-y-2"><div className="text-sm font-semibold">{checkedCount} of {vials.length} vials checked</div>{setAllButton}</div>} />

      {ask && askP && (
        <VialDateModal title={askP.name} hideLot initial={{ lot: '', expiration: '' }} last={lastDateOf(ask.productId)} saveLabel="Save vial"
          note="Type the expiration printed on this vial's label."
          allLabel={askRest > 0 ? `Set all ${askRest + 1} ${askP.name}` : undefined}
          onSaveAll={(c) => { const a = ask; setAsk(null); setAll(a.productId, c.expiration, a.itemId); setScanOpen(true) }}
          onSave={(c) => { const a = ask; setAsk(null); record(a.itemId, a.productId, c.expiration); setScanOpen(true) }}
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
