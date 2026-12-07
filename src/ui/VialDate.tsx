import { useState } from 'react'
import { fmtDate, todayLocal } from '../domain/util'
import { Button, Field, inputCls, Modal } from './kit'

/** Last day of a "YYYY-MM" month as YYYY-MM-DD (a label with only month/year expires at the end of that month). */
export function endOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Expiration as printed on a vial — built for speed (owner 2026-12-07: scrolling a date wheel takes too long).
 * Two taps: month, then year (big buttons, last year → 5 years ahead). Most labels show only month / year
 * ("Exp: 2027/04") = the last day of that month. The day box is only for labels that show a day.
 */
export function ExpiryInput({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const thisYear = Number(todayLocal().slice(0, 4))
  const years = Array.from({ length: 7 }, (_, i) => thisYear - 1 + i)
  const [m, setM] = useState<number | null>(value ? Number(value.slice(5, 7)) : null)
  const [y, setY] = useState<number | null>(value ? Number(value.slice(0, 4)) : null)
  const [d, setD] = useState(value && endOfMonth(value.slice(0, 7)) !== value ? String(Number(value.slice(8))) : '')
  const emit = (mm: number | null, yy: number | null, dd: string) => {
    if (!mm || !yy) return onChange('')
    const ym = `${yy}-${String(mm).padStart(2, '0')}`
    const last = Number(endOfMonth(ym).slice(8))
    const day = Number(dd)
    onChange(dd && day >= 1 && day <= last ? `${ym}-${String(day).padStart(2, '0')}` : endOfMonth(ym))
  }
  const chip = (on: boolean) => `min-h-12 rounded-xl text-lg font-bold ring-1 ${on ? 'bg-red-700 text-white ring-red-700' : 'ring-slate-300 dark:ring-slate-600'}`
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Month">
        {MONTHS.map((n, i) => <button key={n} type="button" aria-pressed={m === i + 1} className={chip(m === i + 1)} onClick={() => { setM(i + 1); emit(i + 1, y, d) }}>{n}</button>)}
      </div>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Year">
        {(y && !years.includes(y) ? [...years, y] : years).map((n) => <button key={n} type="button" aria-pressed={y === n} className={chip(y === n)} onClick={() => { setY(n); emit(m, n, d) }}>{n}</button>)}
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-500">
        Day, only if the label shows one:
        <input inputMode="numeric" pattern="[0-9]*" maxLength={2} aria-label="Day on the label" className={`${inputCls} w-20 text-center`} value={d} placeholder="—"
          onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setD(v); emit(m, y, v) }} />
      </label>
      <p className="text-sm font-semibold">{value ? <>Expires {fmtDate(value)}{!d && <span className="font-normal text-slate-500"> (end of the month)</span>}</> : <span className="font-normal text-slate-500">Tap the month, then the year.</span>}</p>
    </div>
  )
}

/**
 * Pop-up after scanning a drug barcode that has no date in it (owner 2026-12-06): asks for the
 * expiration on the vial's label. Lot is optional. Starts empty — never pre-filled from the app's records.
 */
export function VialDateModal({ title, note, initial, last, record, saveLabel = 'Save vial', onSave, onClose }: {
  title: string
  note?: string
  initial: { lot: string; expiration: string }
  last?: string // expiration typed for the previous vial of this drug: one tap to reuse
  record?: string // what the app's record says (shown as a hint only)
  saveLabel?: string
  onSave: (v: { lot: string; expiration: string }) => void
  onClose: () => void
}) {
  const [v, setV] = useState(initial)
  const [k, setK] = useState(0) // remount the date field when "same as last vial" is tapped
  return (
    <Modal center open onClose={onClose} title={title} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" size="lg" disabled={!v.expiration} onClick={() => onSave({ lot: v.lot.trim(), expiration: v.expiration })}>{saveLabel}</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">{note ?? "This vial's barcode has no expiration in it. Tap the month and year printed on the label."}</p>
        {!!record && <p className="text-sm text-slate-500" data-was={record}>The app's record says Exp {fmtDate(record)}.</p>}
        <div><div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-300">Expiration on the label</div><ExpiryInput key={k} value={v.expiration} onChange={(expiration) => setV({ ...v, expiration })} /></div>
        {last && last !== v.expiration && (
          <Button size="sm" onClick={() => { setV({ ...v, expiration: last }); setK(k + 1) }}>Same as last vial: {fmtDate(last)}</Button>
        )}
        <Field label="Lot (optional)"><input aria-label="Vial lot" className={inputCls} value={v.lot} onChange={(e) => setV({ ...v, lot: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>
      </div>
    </Modal>
  )
}
