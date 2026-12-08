import { useRef, useState, type FocusEvent, type PointerEvent } from 'react'
import { fmtDate } from '../domain/util'
import { Button, Field, inputCls, Modal } from './kit'

/** Last day of a "YYYY-MM" month as YYYY-MM-DD (a label with only month/year expires at the end of that month). */
export function endOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}
/**
 * Expiration as printed on a vial, TYPED on the number pad (owner 2026-12-07: "Manually type in a day" —
 * no date wheel, no buttons). Month / Year boxes (owner: "reduce this one to just month/year"); "The label shows a day too" adds a Day box.
 * The cursor jumps to the next box by itself. Without a day (labels like "Exp: 2027/04" = the last day of that month).
 * OWNER 2026-12-08: year is YY (2 digits); "The label shows a day too" puts the cursor back in MONTH; tapping a box of a date
 * already typed CLEARS the whole date (no backspacing) and starts at month; `onComplete` fires when the date is fully typed
 * (the drug audit then moves on to the next one by itself).
 */
export function ExpiryInput({ value, onChange, autoFocus, onComplete }: { value: string; onChange: (iso: string) => void; autoFocus?: boolean; onComplete?: () => void }) {
  const [m, setM] = useState(value ? String(Number(value.slice(5, 7))) : '')
  const [d, setD] = useState(value && endOfMonth(value.slice(0, 7)) !== value ? String(Number(value.slice(8))) : '')
  const [y, setY] = useState(value ? value.slice(2, 4) : '')
  const [showDay, setShowDay] = useState(!!d) // owner 2026-12-07: month / year by default; "The label shows a day too" adds the day box
  const monthRef = useRef<HTMLInputElement>(null)
  const dayRef = useRef<HTMLInputElement>(null)
  const tapped = useRef(false)
  // a tap into a box of a date that's already (partly) typed: clear it all and start again at month
  const tap = (e: PointerEvent<HTMLInputElement>) => { tapped.current = document.activeElement !== e.currentTarget; setTimeout(() => { tapped.current = false }, 600) }
  const focusIn = (e: FocusEvent<HTMLInputElement>) => {
    if (!tapped.current) return
    tapped.current = false
    if (!value) return // only a date already typed in full is cleared (a half-typed one is just being typed)
    setM(''); setD(''); setY(''); onChange('')
    if (e.target !== monthRef.current) monthRef.current?.focus()
  }
  const yearRef = useRef<HTMLInputElement>(null)
  const emit = (mm: string, dd: string, yy: string) => {
    const mon = Number(mm)
    const year = yy.length === 2 ? 2000 + Number(yy) : 0
    if (!(mon >= 1 && mon <= 12) || year < 2000) return onChange('')
    const ym = `${year}-${String(mon).padStart(2, '0')}`
    if (!dd) return onChange(endOfMonth(ym))
    const day = Number(dd)
    onChange(day >= 1 && day <= Number(endOfMonth(ym).slice(8)) ? `${ym}-${String(day).padStart(2, '0')}` : '')
  }
  const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n)
  const box = `${inputCls} text-center text-2xl font-bold tabular-nums text-slate-900 dark:text-white`
  return (
    <div>
      <div className="flex items-end gap-2">
        <label className="flex-1 text-center text-xs text-slate-500">Month
          <input ref={monthRef} onPointerDown={tap} onFocus={focusIn} inputMode="numeric" pattern="[0-9]*" autoFocus={autoFocus} aria-label="Expiration month" placeholder="MM" className={box} value={m}
            onChange={(e) => { const v = digits(e.target.value, 2); setM(v); emit(v, d, y); if (v.length === 2 || Number(v) > 1) (showDay ? dayRef : yearRef).current?.focus() }} />
        </label>
        {showDay && <>
        <span className="pb-3 text-2xl text-slate-400">/</span>
        <label className="flex-1 text-center text-xs text-slate-500">Day
          <input ref={dayRef} onPointerDown={tap} onFocus={focusIn} inputMode="numeric" pattern="[0-9]*" aria-label="Expiration day" placeholder="DD" className={box} value={d}
            onChange={(e) => { const v = digits(e.target.value, 2); setD(v); emit(m, v, y); if (v.length === 2 || Number(v) > 3) yearRef.current?.focus() }} />
        </label>
        </>}
        <span className="pb-3 text-2xl text-slate-400">/</span>
        <label className="flex-1 text-center text-xs text-slate-500">Year
          <input ref={yearRef} onPointerDown={tap} onFocus={focusIn} inputMode="numeric" pattern="[0-9]*" aria-label="Expiration year" placeholder="YY" className={box} value={y}
            onChange={(e) => {
              const v = digits(e.target.value, 2); setY(v); emit(m, d, v)
              const mon = Number(m), day = Number(d)
              if (v.length === 2 && mon >= 1 && mon <= 12 && (!d || (day >= 1 && day <= Number(endOfMonth(`20${v}-${String(mon).padStart(2, '0')}`).slice(8))))) onComplete?.()
            }} />
        </label>
      </div>
      <button type="button" className="mt-2 text-sm font-semibold text-red-700 underline dark:text-red-400" onClick={() => { if (showDay) { setD(''); emit(m, '', y) } setShowDay(!showDay); setTimeout(() => monthRef.current?.focus(), 0) }}>
        {showDay ? 'The label shows only month / year' : 'The label shows a day too'}
      </button>
      <p className="mt-1 text-sm font-semibold">{value ? <>Expires {fmtDate(value)}{!d && <span className="font-normal text-slate-500"> (end of the month)</span>}</> : <span className="font-normal text-slate-500">Type the month and year from the label.</span>}</p>
    </div>
  )
}

/**
 * Pop-up after scanning a drug barcode that has no date in it (owner 2026-12-06): asks for the
 * expiration on the vial's label. Lot is optional. Starts empty — never pre-filled from the app's records.
 */
export function VialDateModal({ title, note, initial, last, record, saveLabel = 'Save vial', onSave, allLabel, onSaveAll, hideLot, onClose }: {
  title: string
  note?: string
  initial: { lot: string; expiration: string }
  last?: string // expiration typed for the previous vial of this drug: one tap to reuse
  record?: string // what the app's record says (shown as a hint only)
  saveLabel?: string
  onSave: (v: { lot: string; expiration: string }) => void
  /** Drug audit: "Set all N <drug> to this date" (owner 2026-12-07) */
  allLabel?: string
  onSaveAll?: (v: { lot: string; expiration: string }) => void
  hideLot?: boolean
  onClose: () => void
}) {
  const [v, setV] = useState(initial)
  const [k, setK] = useState(0) // remount the date field when "same as last vial" is tapped
  return (
    <Modal center open onClose={onClose} title={title} footer={<><Button onClick={onClose}>Cancel</Button>{onSaveAll && allLabel && <Button size="lg" disabled={!v.expiration} onClick={() => onSaveAll({ lot: v.lot.trim(), expiration: v.expiration })}>{allLabel}</Button>}<Button variant="primary" size="lg" disabled={!v.expiration} onClick={() => onSave({ lot: v.lot.trim(), expiration: v.expiration })}>{saveLabel}</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">{note ?? "This vial's barcode has no expiration in it. Type the date printed on the label."}</p>
        {!!record && <p className="text-sm text-slate-500" data-was={record}>The app's record says Exp {fmtDate(record)}.</p>}
        <div><div className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-300">Expiration on the label</div><ExpiryInput key={k} autoFocus value={v.expiration} onChange={(expiration) => setV({ ...v, expiration })} /></div>
        {last && last !== v.expiration && (
          <Button size="sm" onClick={() => { setV({ ...v, expiration: last }); setK(k + 1) }}>Same as last vial: {fmtDate(last)}</Button>
        )}
        {!hideLot && <Field label="Lot (optional)"><input aria-label="Vial lot" className={inputCls} value={v.lot} onChange={(e) => setV({ ...v, lot: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>}
      </div>
    </Modal>
  )
}
