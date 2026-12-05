import { useEffect, useState } from 'react'
import { api, useCan, useDb } from '../api/store'
import { defaultSchedule, upcoming, restockLines, settingsOf, stationClosets, type RepeatRule, type StationSchedule } from '../domain/schedule'
import type { ID } from '../domain/types'
import { addDays, fmtDate, todayLocal } from '../domain/util'
import { Button, Card, done, inputCls } from '../ui/kit'

/** Administration → Scheduled restock: station closets request from Main Inventory every X days. */
export function RestockScheduleCard() {
  const db = useDb()
  const canEdit = useCan('locations.manage')
  const saved = settingsOf(db)
  const stations = stationClosets(db)
  const fromSaved = () => ({
    sameForAll: saved.sameForAll,
    all: structuredClone(saved.all),
    perLocation: Object.fromEntries(stations.map((l) => [l.id, structuredClone(saved.perLocation[l.id] ?? saved.all)])) as Record<ID, StationSchedule>,
  })
  const [draft, setDraft] = useState(fromSaved)
  useEffect(() => setDraft(fromSaved()), [JSON.stringify(saved)]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify({ sameForAll: draft.sameForAll, all: draft.all, perLocation: draft.sameForAll ? {} : draft.perLocation })
    !== JSON.stringify({ sameForAll: saved.sameForAll, all: saved.all, perLocation: saved.sameForAll ? {} : Object.fromEntries(stations.map((l) => [l.id, saved.perLocation[l.id] ?? saved.all])) })

  const setSched = (id: ID | 'all', sc: StationSchedule) =>
    setDraft((d) => (id === 'all' ? { ...d, all: sc } : { ...d, perLocation: { ...d.perLocation, [id]: sc } }))
  const save = () => done(api.saveRestockSettings({ sameForAll: draft.sameForAll, all: draft.all, perLocation: draft.sameForAll ? {} : draft.perLocation }), 'Restock schedule saved')

  return (
    <Card className="p-4">
      <h2 className="mb-1 text-lg font-bold">Scheduled restock</h2>
      <p className="mb-3 text-sm text-slate-500">Station supply closets request supplies from Main Inventory on a schedule. Each request brings the station back up to par. An optional count reminder asks the station to do a manual count.</p>
      <label className="mb-3 flex items-center gap-2 font-semibold">
        <input type="checkbox" className="size-5" checked={draft.sameForAll} disabled={!canEdit} onChange={(e) => setDraft((d) => ({ ...d, sameForAll: e.target.checked }))} />
        One schedule for all station closets
      </label>
      <div className="space-y-3">
        {draft.sameForAll
          ? <ScheduleEditor title={`All station closets (${stations.map((l) => l.name).join(', ')})`} value={draft.all} onChange={(sc) => setSched('all', sc)} disabled={!canEdit} lastRun={saved.lastRestock[stations[0]?.id] ?? ''} />
          : stations.map((l) => <ScheduleEditor key={l.id} title={l.name} value={draft.perLocation[l.id] ?? defaultSchedule()} onChange={(sc) => setSched(l.id, sc)} disabled={!canEdit} lastRun={saved.lastRestock[l.id] ?? ''} />)}
      </div>
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" icon="check" disabled={!dirty} onClick={save}>Save schedule</Button>
          {dirty && <span className="text-sm text-amber-700 dark:text-amber-300">Not saved yet</span>}
        </div>
      )}
      {canEdit && (
        <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
          <p className="mb-2 text-sm text-slate-500">Need it sooner? Make a restock request right now (doesn't change the schedule):</p>
          <div className="flex flex-wrap gap-2">
            {stations.map((l) => {
              const n = restockLines(db, l.id).length
              return <Button key={l.id} size="sm" icon="swap" disabled={n === 0} onClick={() => done(api.requestRestockNow(l.id), `Restock request made for ${l.name}`)}>Request now: {l.name}{n === 0 ? ' (at par)' : ''}</Button>
            })}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Prototype: due requests are made when the app is open (checked every minute). The real server will do this on time automatically.</p>
    </Card>
  )
}

function ScheduleEditor({ title, value, onChange, disabled, lastRun }: { title: string; value: StationSchedule; onChange: (v: StationSchedule) => void; disabled: boolean; lastRun: string }) {
  const yesterday = addDays(todayLocal(), -1)
  return (
    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
      <div className="mb-2 font-bold">{title}</div>
      <RuleRow label="Restock request" verb="Request from Main Inventory every" nextLabel="Next request" rule={value.restock} doneThrough={lastRun > yesterday ? lastRun : yesterday} onChange={(restock) => onChange({ ...value, restock })} disabled={disabled} />
      <RuleRow label="Count reminder" verb="Manual count due every" nextLabel="Next count" rule={value.count} doneThrough={yesterday} onChange={(count) => onChange({ ...value, count })} disabled={disabled} />
    </div>
  )
}

function RuleRow({ label, verb, nextLabel, rule, doneThrough, onChange, disabled }: { label: string; verb: string; nextLabel: string; rule: RepeatRule; doneThrough: string; onChange: (r: RepeatRule) => void; disabled: boolean }) {
  const next = upcoming(rule, doneThrough)
  return (
    <div className="border-t border-slate-200 py-2 first:border-t-0 dark:border-slate-700">
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" className="size-5" aria-label={`${label} on`} checked={rule.on} disabled={disabled} onChange={(e) => onChange({ ...rule, on: e.target.checked })} />
        {label} {!rule.on && <span className="font-normal text-slate-500">— off</span>}
      </label>
      {rule.on && (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-7 text-sm">
          <span>{verb}</span>
          <input inputMode="numeric" aria-label={`${label} every how many days`} className={`${inputCls} w-20! text-center`} value={rule.everyDays || ''} disabled={disabled} onChange={(e) => onChange({ ...rule, everyDays: Number(e.target.value.replace(/\D/g, '')) })} />
          <span>days, starting</span>
          <input type="date" aria-label={`${label} start date`} className={`${inputCls} w-auto!`} value={rule.start} disabled={disabled} onChange={(e) => onChange({ ...rule, start: e.target.value })} />
          {next && rule.everyDays > 0 && <span className="w-full text-slate-500">{nextLabel}: <b>{next === todayLocal() ? 'today' : fmtDate(next)}</b></span>}
        </div>
      )}
    </div>
  )
}
