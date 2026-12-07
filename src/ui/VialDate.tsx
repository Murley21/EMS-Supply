import { useState } from 'react'
import { fmtDate } from '../domain/util'
import { Button, Field, inputCls, Modal } from './kit'

/** Last day of a "YYYY-MM" month as YYYY-MM-DD (a label with only month/year expires at the end of that month). */
export function endOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}
const isMonthEnd = (iso: string) => !iso || endOfMonth(iso.slice(0, 7)) === iso

/**
 * Expiration as printed on a vial. Most labels show only month / year ("Exp: 2027/04"), so that is
 * the default; "The label shows a day too" switches to a full date.
 */
export function ExpiryInput({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [day, setDay] = useState(() => !isMonthEnd(value))
  return (
    <div>
      {day
        ? <input type="date" aria-label="Vial expiration date" className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} />
        : <input type="month" aria-label="Vial expiration month" className={inputCls} value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value ? endOfMonth(e.target.value) : '')} />}
      <button type="button" className="mt-1 text-sm font-semibold text-red-700 underline dark:text-red-400" onClick={() => { if (day && value) onChange(endOfMonth(value.slice(0, 7))); setDay(!day) }}>
        {day ? 'The label shows only month / year' : 'The label shows a day too'}
      </button>
      {value && !day && <p className="text-xs text-slate-500">Expires at the end of that month ({fmtDate(value)}).</p>}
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
        <p className="text-sm text-slate-500">{note ?? "This vial's barcode has no expiration in it. Type the date printed on the label."}</p>
        {!!record && <p className="text-sm text-slate-500" data-was={record}>The app's record says Exp {fmtDate(record)}.</p>}
        <Field label="Expiration on the label"><ExpiryInput key={k} value={v.expiration} onChange={(expiration) => setV({ ...v, expiration })} /></Field>
        {last && last !== v.expiration && (
          <Button size="sm" onClick={() => { setV({ ...v, expiration: last }); setK(k + 1) }}>Same as last vial: {fmtDate(last)}</Button>
        )}
        <Field label="Lot (optional)"><input aria-label="Vial lot" className={inputCls} value={v.lot} onChange={(e) => setV({ ...v, lot: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>
      </div>
    </Modal>
  )
}
