import { useMemo, useState, type ReactNode } from 'react'
import { api, currentDb, useCan, useDb, useMe } from '../api/store'
import { drugName, drugSummary, normalizeLabel, narcPeople, personName, safeName, vialsInSafe, vialsOf, MAIN_SAFE } from '../domain/narcotics'
import type { DbState, ID, NarcEvent, NarcVial } from '../domain/types'
import { addDays, daysUntil, fmtDate, fmtDateTime, todayLocal } from '../domain/util'
import { go, goBack } from '../router'
import { Badge, Button, Card, Empty, Field, Icon, PageHeader, inputCls, toast } from '../ui/kit'
import { QrCode } from '../ui/QrCode'
import { Scanner, type SimSample } from '../ui/Scanner'
import { Tabs, useTab } from '../ui/Tabs'

// Narcotics — DEMO / TESTING ONLY (owner 2026-12-06). Not for real controlled substances until
// regulatory, security and departmental reviews are done. Every change is signed by two people,
// each entering their own PIN on the same phone.

function DemoBanner() {
  return (
    <div role="note" className="mb-4 flex items-start gap-2 rounded-2xl bg-amber-100 p-3 text-sm font-semibold text-amber-950 ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-800">
      <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
      <span>DEMO / TESTING ONLY — fictional vials. Not for real controlled substances until regulatory, security and department reviews are done.</span>
    </div>
  )
}

export default function NarcoticsPage({ route }: { route: string }) {
  if (route === 'narc-give') return <GiveToMedic />
  if (route === 'narc-move') return <MoveBetweenSafes />
  if (route === 'narc-add') return <AddVials />
  if (route.startsWith('narc-safe-')) return <SafeDetail safeId={route.slice(10)} />
  return <NarcHome />
}

// ---------------------------------------------------------------- home

function NarcHome() {
  const db = useDb()
  const me = useMe()
  const canUse = useCan('narcotics.use')
  const canAdd = useCan('narcotics.receive')
  const [tab, setTab] = useTab<'mine' | 'safes' | 'history'>('narcotics', 'mine')
  const n = db.narcotics
  if (!n) return <Empty title="No narcotics data" />
  const mine = vialsOf(db, me.id)
  return (
    <div>
      <PageHeader title="Narcotics" subtitle={`Signed in as ${me.name}`} />
      <DemoBanner />
      {!canUse && <Card className="mb-4 p-4">Your role cannot handle narcotics. You can view safes and history.</Card>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'mine', label: 'My narcotics', count: mine.length }, { id: 'safes', label: 'Safes' }, { id: 'history', label: 'History' }]} />
      {canUse && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Button variant="primary" icon="swap" onClick={() => go('narc-give')}>Transfer to another medic</Button>
          <Button icon="lock" onClick={() => go('narc-move')}>Move between safes</Button>
          {canAdd && <Button variant="ghost" icon="plus" onClick={() => go('narc-add')}>Add vials to Main Safe</Button>}
        </div>
      )}
      {tab === 'mine' && (mine.length ? <VialGroups db={db} vials={mine} by="safe" /> : <Empty icon="lock" title="No narcotics signed out to you">Vials in a MICU safe are signed out to one person. Move vials into your MICU's safe, or have another medic transfer theirs to you.</Empty>)}
      {tab === 'safes' && (
        <div className="grid gap-3 sm:grid-cols-2">
          {n.safes.map((sf) => {
            const vs = vialsInSafe(db, sf.id)
            const holders = [...new Set(vs.map((v) => v.custodianId).filter(Boolean))] as ID[]
            return (
              <button key={sf.id} onClick={() => go(`narc-safe-${sf.id}`)} className="rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 hover:ring-red-400 dark:bg-slate-900 dark:ring-slate-800">
                <span className="flex items-center justify-between gap-2"><b className="text-lg">{sf.name}</b><Badge>{vs.length} vials</Badge></span>
                <span className="mt-1 block text-sm text-slate-600 dark:text-slate-300">{drugSummary(db, vs) || 'Empty'}</span>
                {sf.onUnit && <span className="mt-1 block text-sm text-slate-500">Signed out to: {holders.length ? holders.map((h) => personName(db, h)).join(', ') : 'no one'}</span>}
              </button>
            )
          })}
        </div>
      )}
      {tab === 'history' && <History db={db} />}
    </div>
  )
}

function VialGroups({ db, vials, by }: { db: DbState; vials: NarcVial[]; by: 'safe' | 'drug' }) {
  const groups = new Map<string, NarcVial[]>()
  for (const v of vials) {
    const k = by === 'safe' ? safeName(db, v.safeId) : drugName(db, v.drugId)
    groups.set(k, [...(groups.get(k) ?? []), v])
  }
  return (
    <div className="space-y-3">
      {[...groups].map(([k, vs]) => (
        <Card key={k} className="p-4">
          <h3 className="mb-2 flex items-center justify-between font-bold"><span>{k}</span><Badge>{vs.length}</Badge></h3>
          <VialList db={db} vials={vs} />
        </Card>
      ))}
    </div>
  )
}

function VialList({ db, vials, onRemove }: { db: DbState; vials: NarcVial[]; onRemove?: (id: ID) => void }) {
  const today = todayLocal()
  const sorted = [...vials].sort((a, b) => a.label.localeCompare(b.label))
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {sorted.map((v) => {
        const d = daysUntil(v.expiration, today)
        return (
          <li key={v.id} className="flex items-center gap-2 py-2 text-sm">
            <span className="num w-20 shrink-0 font-bold">{v.label}</span>
            <span className="min-w-0 flex-1">{drugName(db, v.drugId)}<span className="block text-xs text-slate-500">Lot {v.lot} · Exp {fmtDate(v.expiration)}{v.custodianId ? ` · ${personName(db, v.custodianId)}` : ''}</span></span>
            {d < 0 ? <Badge tone="red">EXPIRED</Badge> : d <= 30 ? <Badge tone="amber">{d} days</Badge> : null}
            {onRemove && <button aria-label={`Remove ${v.label}`} onClick={() => onRemove(v.id)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Icon name="x" className="size-4" /></button>}
          </li>
        )
      })}
    </ul>
  )
}

const TYPE_LABEL: Record<NarcEvent['type'], string> = { start: 'Starting count', receive: 'Added to Main Safe', medic_transfer: 'Medic to medic', safe_transfer: 'Safe to safe' }
const AS_LABEL = { giving: 'Gave', receiving: 'Received', moving: 'Moved', witness: 'Witness' } as const

function History({ db }: { db: DbState }) {
  const events = [...(db.narcotics?.events ?? [])].reverse()
  const vial = (id: ID) => db.narcotics!.vials.find((v) => v.id === id)
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-500">History can't be edited or deleted. Newest first.</p>
      {events.map((e) => {
        const vs = e.vialIds.map(vial).filter(Boolean) as NarcVial[]
        return (
          <Card key={e.id} className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b>{TYPE_LABEL[e.type]}</b>
              <span className="text-xs text-slate-500">{fmtDateTime(e.at)}</span>
            </div>
            {e.type === 'medic_transfer' && <p className="text-sm">{personName(db, e.fromPersonId)} → {personName(db, e.toPersonId)}{e.fromSafeId ? ` (${safeName(db, e.fromSafeId)})` : ''}</p>}
            {e.type === 'safe_transfer' && <p className="text-sm">{safeName(db, e.fromSafeId)} → {safeName(db, e.toSafeId)}{e.toPersonId ? ` · signed out to ${personName(db, e.toPersonId)}` : ''}</p>}
            {e.type === 'receive' && <p className="text-sm">Into {safeName(db, e.toSafeId)}</p>}
            {e.note && <p className="text-sm text-slate-500">{e.note}</p>}
            <p className="text-sm text-slate-600 dark:text-slate-300">{e.type === 'start' ? `${vs.length} vials` : drugSummary(db, vs)}</p>
            {e.signatures.length > 0 && <p className="mt-1 text-xs text-slate-500">Signed with PIN: {e.signatures.map((sg) => `${AS_LABEL[sg.as]} — ${personName(db, sg.employeeId)}`).join(' · ')}</p>}
            {e.type !== 'start' && (
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer text-slate-500">Vial labels</summary>
                <p className="num mt-1">{vs.map((v) => v.label).join(', ')}</p>
              </details>
            )}
          </Card>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- safe detail + labels

function LabelSheet({ db, vials }: { db: DbState; vials: NarcVial[] }) {
  return (
    <div className="print-area">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {[...vials].sort((a, b) => a.label.localeCompare(b.label)).map((v) => (
          <div key={v.id} className="flex items-center gap-2 rounded-lg bg-white p-2 text-black ring-1 ring-slate-300">
            <QrCode value={v.label} size={64} />
            <span className="min-w-0 text-xs leading-tight"><b className="num block text-sm">{v.label}</b>{drugName(db, v.drugId)}<br />Lot {v.lot}<br />Exp {fmtDate(v.expiration)}<br /><i>DEMO</i></span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SafeDetail({ safeId }: { safeId: ID }) {
  const db = useDb()
  const [labels, setLabels] = useState(false)
  const sf = db.narcotics?.safes.find((x) => x.id === safeId)
  if (!sf) return <Empty title="Safe not found" />
  const vs = vialsInSafe(db, sf.id)
  return (
    <div>
      <PageHeader back={() => goBack('narcotics')} title={sf.name} subtitle={`${vs.length} vials${sf.onUnit ? ' · each signed out to a person' : ''}`} />
      <DemoBanner />
      {vs.length > 0 && <Button className="mb-3" icon="qr" onClick={() => setLabels(!labels)}>{labels ? 'Hide labels' : 'Show vial labels to print'}</Button>}
      {labels ? (
        <div className="space-y-3">
          <Button variant="primary" onClick={() => window.print()}>Print</Button>
          <LabelSheet db={db} vials={vs} />
        </div>
      ) : vs.length ? <VialGroups db={db} vials={vs} by="drug" /> : <Empty icon="lock" title="This safe is empty" />}
    </div>
  )
}

// ---------------------------------------------------------------- shared form parts

/** Scan vial labels. `why(v)` says why a vial can't be picked here (or null if it can). */
function ScanVials({ db, picked, setPicked, why, pool }: { db: DbState; picked: ID[]; setPicked: (ids: ID[]) => void; why: (v: NarcVial) => string | null; pool: NarcVial[] }) {
  const [open, setOpen] = useState(false)
  const all = db.narcotics!.vials
  const onScan = (code: string) => {
    const lbl = normalizeLabel(code)
    const v = lbl ? all.find((x) => x.label === lbl) : undefined
    if (!v) return toast(lbl ? `${lbl} is not a vial in the system.` : 'That is not a narcotics vial label (N-00000).', 'err')
    if (picked.includes(v.id)) return toast(`${v.label} is already scanned.`, 'err')
    const no = why(v)
    if (no) return toast(no, 'err')
    setPicked([...picked, v.id])
    toast(`${v.label} · ${drugName(db, v.drugId)}`)
  }
  const samples: SimSample[] = pool.filter((v) => !picked.includes(v.id)).slice(0, 6).map((v) => ({ label: `${v.label} · ${drugName(db, v.drugId)}`, code: v.label }))
  const vs = picked.map((id) => all.find((v) => v.id === id)!).filter(Boolean)
  return (
    <Card className="p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">1. Scan each vial label</h2>
        <Button variant="primary" icon="scan" onClick={() => setOpen(true)}>Scan vials</Button>
      </div>
      {vs.length ? <><p className="mb-1 text-sm font-semibold">{vs.length} scanned: {drugSummary(db, vs)}</p><VialList db={db} vials={vs} onRemove={(id) => setPicked(picked.filter((x) => x !== id))} /></> : <p className="text-sm text-slate-500">Nothing scanned yet. Every vial must be scanned — no picking from a list.</p>}
      <Scanner open={open} onClose={() => setOpen(false)} onScan={onScan} keepOpen title="Scan vial labels" samples={samples} status={<span className="font-semibold">{vs.length} scanned</span>} />
    </Card>
  )
}

function PinInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input aria-label={label} type="password" inputMode="numeric" autoComplete="off" maxLength={8} className={inputCls} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
    </Field>
  )
}

/** Signatures: you (signed in) + a second person, each with their own PIN, on this phone. */
function SignBox({ step, title, otherLabel, people, other, setOther, otherPin, setOtherPin, myPin, setMyPin, hint }: {
  step: number; title: string; otherLabel: string; people: { id: ID; name: string }[]
  other: ID; setOther: (id: ID) => void; otherPin: string; setOtherPin: (v: string) => void; myPin: string; setMyPin: (v: string) => void; hint?: ReactNode
}) {
  const me = useMe()
  const otherName = people.find((p) => p.id === other)?.name
  return (
    <Card className="space-y-3 p-4">
      <h2 className="text-lg font-bold">{step}. {title}</h2>
      {hint}
      <Field label={otherLabel}>
        <select aria-label={otherLabel} className={inputCls} value={other} onChange={(e) => { setOther(e.target.value); setOtherPin('') }}>
          <option value="">Choose…</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <PinInput label={`${me.name} — your PIN`} value={myPin} onChange={setMyPin} />
        <PinInput label={otherName ? `${otherName} — their PIN` : 'Their PIN'} value={otherPin} onChange={setOtherPin} />
      </div>
      <p className="text-xs text-slate-500">Hand the phone to {otherName ?? 'the other person'} to type their own PIN. Demo only — the online version will let each person sign on their own phone.</p>
    </Card>
  )
}

function DoneCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <PageHeader back={() => go('narcotics', true)} title={title} />
      <DemoBanner />
      <Card className="space-y-3 p-6">
        <span className="grid size-14 place-items-center rounded-full bg-emerald-600 text-white"><Icon name="check" className="size-8" /></span>
        {children}
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- medic → medic

function GiveToMedic() {
  const db = useDb()
  const me = useMe()
  const [requestId, setRequestId] = useState(api.newRequestId)
  const [picked, setPicked] = useState<ID[]>([])
  const [other, setOther] = useState('')
  const [otherPin, setOtherPin] = useState('')
  const [myPin, setMyPin] = useState('')
  const [result, setResult] = useState<{ to: string; text: string } | null>(null)
  const mine = vialsOf(db, me.id)
  const people = narcPeople(db).filter((p) => p.id !== me.id)
  if (result) return <DoneCard title="Transfer complete"><p className="text-lg font-bold">Signed out to {result.to}</p><p>{result.text}</p><p className="text-sm text-slate-500">Both PINs recorded in the History.</p></DoneCard>
  const submit = () => {
    const vs = picked.map((id) => db.narcotics!.vials.find((v) => v.id === id)!)
    const err = api.narcMedicTransfer({ requestId, pin: myPin, receiving: { employeeId: other, pin: otherPin }, vialIds: picked })
    if (err) {
      toast(err, 'err')
      if (/PIN/.test(err)) { setMyPin(''); setOtherPin('') }
      if (err === 'Already saved.') setRequestId(api.newRequestId())
      return
    }
    setResult({ to: personName(db, other), text: drugSummary(db, vs) })
  }
  return (
    <div className="space-y-4">
      <PageHeader back={() => goBack('narcotics')} title="Transfer to another medic" subtitle="Your vials stay in the same safe and are signed out to the other medic." />
      <DemoBanner />
      {!mine.length ? <Empty icon="lock" title="No narcotics signed out to you">Nothing to transfer.</Empty> : (
        <>
          <ScanVials db={db} picked={picked} setPicked={setPicked} pool={mine} why={(v) => (v.custodianId === me.id ? null : `${v.label} is not signed out to you${v.custodianId ? ` (it's ${personName(db, v.custodianId)}'s)` : ''}.`)} />
          <SignBox step={2} title="Both sign" otherLabel="Medic receiving" people={people} other={other} setOther={setOther} otherPin={otherPin} setOtherPin={setOtherPin} myPin={myPin} setMyPin={setMyPin} />
          <Button variant="primary" size="lg" className="w-full" disabled={!picked.length || !other || !myPin || !otherPin} onClick={submit}>Sign and transfer {picked.length || ''} vial{picked.length === 1 ? '' : 's'}</Button>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- safe → safe

function MoveBetweenSafes() {
  const db = useDb()
  const me = useMe()
  const n = db.narcotics!
  const [requestId, setRequestId] = useState(api.newRequestId)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [picked, setPicked] = useState<ID[]>([])
  const [other, setOther] = useState('')
  const [otherPin, setOtherPin] = useState('')
  const [myPin, setMyPin] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const boss = me.role === 'admin' || me.role === 'supervisor'
  const pool = useMemo(() => (from ? vialsInSafe(db, from).filter((v) => !v.custodianId || v.custodianId === me.id || boss) : []), [db, from, me.id, boss])
  const toSafe = n.safes.find((x) => x.id === to)
  if (result) return <DoneCard title="Move complete"><p className="text-lg font-bold">{result}</p><p className="text-sm text-slate-500">Both PINs recorded in the History.</p></DoneCard>
  const submit = () => {
    const vs = picked.map((id) => n.vials.find((v) => v.id === id)!)
    const err = api.narcSafeTransfer({ requestId, pin: myPin, witness: { employeeId: other, pin: otherPin }, fromSafeId: from, toSafeId: to, vialIds: picked })
    if (err) {
      toast(err, 'err')
      if (/PIN/.test(err)) { setMyPin(''); setOtherPin('') }
      if (err === 'Already saved.') setRequestId(api.newRequestId())
      return
    }
    setResult(`${safeName(db, from)} → ${safeName(db, to)}: ${drugSummary(db, vs)}${toSafe?.onUnit ? ` · signed out to ${me.name}` : ''}`)
  }
  const why = (v: NarcVial) => {
    if (v.safeId !== from) return `${v.label} is in ${safeName(db, v.safeId)}, not ${safeName(db, from)}.`
    if (v.custodianId && v.custodianId !== me.id && !boss) return `${v.label} is signed out to ${personName(db, v.custodianId)}. Only they (or an Administrator / FTO) can move it.`
    return null
  }
  return (
    <div className="space-y-4">
      <PageHeader back={() => goBack('narcotics')} title="Move between safes" subtitle="You move the vials; a witness signs too." />
      <DemoBanner />
      <Card className="grid gap-3 p-4 sm:grid-cols-2">
        <Field label="From safe">
          <select aria-label="From safe" className={inputCls} value={from} onChange={(e) => { setFrom(e.target.value); setPicked([]) }}>
            <option value="">Choose…</option>
            {n.safes.map((x) => <option key={x.id} value={x.id}>{x.name} ({vialsInSafe(db, x.id).length})</option>)}
          </select>
        </Field>
        <Field label="To safe">
          <select aria-label="To safe" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose…</option>
            {n.safes.filter((x) => x.id !== from).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        {toSafe?.onUnit && <p className="text-sm font-semibold sm:col-span-2">Vials going into {toSafe.name} will be signed out to you ({me.name}).</p>}
      </Card>
      {from && to && (
        <>
          <ScanVials db={db} picked={picked} setPicked={setPicked} pool={pool} why={why} />
          <SignBox step={2} title="You and a witness sign" otherLabel="Witness" people={narcPeople(db).filter((p) => p.id !== me.id)} other={other} setOther={setOther} otherPin={otherPin} setOtherPin={setOtherPin} myPin={myPin} setMyPin={setMyPin} />
          <Button variant="primary" size="lg" className="w-full" disabled={!picked.length || !other || !myPin || !otherPin} onClick={submit}>Sign and move {picked.length || ''} vial{picked.length === 1 ? '' : 's'}</Button>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- add vials (Administrator)

function AddVials() {
  const db = useDb()
  const me = useMe()
  const canAdd = useCan('narcotics.receive')
  const n = db.narcotics!
  const [requestId] = useState(api.newRequestId)
  const [drugId, setDrugId] = useState('')
  const [lot, setLot] = useState('')
  const [exp, setExp] = useState(addDays(todayLocal(), 365))
  const [count, setCount] = useState(5)
  const [other, setOther] = useState('')
  const [otherPin, setOtherPin] = useState('')
  const [myPin, setMyPin] = useState('')
  const [added, setAdded] = useState<NarcVial[] | null>(null)
  if (!canAdd) return <div><PageHeader back={() => goBack('narcotics')} title="Add vials" /><Empty icon="lock" title="Administrators only" /></div>
  if (added) {
    return (
      <DoneCard title="Vials added">
        <p className="text-lg font-bold">{added.length} × {drugName(db, added[0].drugId)} added to the Main Safe</p>
        <p>Print these labels and put one on each vial.</p>
        <Button variant="primary" onClick={() => window.print()}>Print labels</Button>
        <LabelSheet db={db} vials={added} />
      </DoneCard>
    )
  }
  const submit = () => {
    const before = new Set(n.vials.map((v) => v.id))
    const err = api.narcReceive({ requestId, pin: myPin, witness: { employeeId: other, pin: otherPin }, drugId, lot, expiration: exp, count })
    if (err) {
      toast(err, 'err')
      if (/PIN/.test(err)) { setMyPin(''); setOtherPin('') }
      return
    }
    setAdded(currentVials().filter((v) => !before.has(v.id)))
  }
  return (
    <div className="space-y-4">
      <PageHeader back={() => goBack('narcotics')} title="Add vials to Main Safe" subtitle="Each new vial gets a numbered label to print." />
      <DemoBanner />
      <Card className="grid gap-3 p-4 sm:grid-cols-2">
        <Field label="Drug">
          <select aria-label="Drug" className={inputCls} value={drugId} onChange={(e) => setDrugId(e.target.value)}>
            <option value="">Choose…</option>
            {n.drugs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Number of vials"><input aria-label="Number of vials" type="number" min={1} max={100} className={inputCls} value={count} onChange={(e) => setCount(Number(e.target.value))} /></Field>
        <Field label="Lot"><input aria-label="Lot" className={inputCls} value={lot} onChange={(e) => setLot(e.target.value)} /></Field>
        <Field label="Expiration"><input aria-label="Expiration" type="date" className={inputCls} value={exp} onChange={(e) => setExp(e.target.value)} /></Field>
      </Card>
      <SignBox step={2} title="You and a witness sign" otherLabel="Witness" people={narcPeople(db).filter((p) => p.id !== me.id)} other={other} setOther={setOther} otherPin={otherPin} setOtherPin={setOtherPin} myPin={myPin} setMyPin={setMyPin} />
      <Button variant="primary" size="lg" className="w-full" disabled={!drugId || !lot.trim() || !exp || count < 1 || !other || !myPin || !otherPin} onClick={submit}>Sign and add to {safeName(db, MAIN_SAFE)}</Button>
    </div>
  )
}

const currentVials = () => currentDb().narcotics?.vials ?? []
