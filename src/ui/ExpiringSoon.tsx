import { useDb } from '../api/store'
import { expiringSoon } from '../domain/queries'
import type { ID } from '../domain/types'
import { addMonths, daysUntil, fmtDate, todayLocal } from '../domain/util'

/**
 * Medication dates expiring within 3 months, one tag per date with the vial count.
 * Red = expired or 2 days or less left, yellow = within 1 month, no colour = 1–3 months (owner decision 2026-12-05).
 */
/** Colour for one expiration date, by the owner's rules: red ≤ 2 days (or expired), yellow ≤ 1 month. */
export function expTone(date: string, today = todayLocal()): 'red' | 'amber' | 'plain' {
  if (!date) return 'plain' // expiration not entered yet
  if (daysUntil(date, today) <= 2) return 'red'
  if (date <= addMonths(today, 1)) return 'amber'
  return 'plain'
}

export function ExpiringSoon({ locationId, productId }: { locationId: ID; productId: ID }) {
  const db = useDb()
  const list = expiringSoon(db, locationId, productId)
  if (!list.length) return null
  const today = todayLocal()
  const oneMonth = addMonths(today, 1)
  return (
    <span className="flex flex-wrap gap-1.5">
      {list.map((e) => {
        const expired = e.date < today
        const red = daysUntil(e.date, today) <= 2 // expired, or 2 days or less left (owner decision 2026-12-05)
        const tone = red ? 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900'
          : e.date <= oneMonth ? 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900'
          : 'text-slate-600 ring-slate-200 dark:text-slate-300 dark:ring-slate-700'
        return <span key={e.date} className={`inline-block rounded-lg px-2 py-0.5 text-sm font-semibold ring-1 ${tone}`}>{expired ? 'EXPIRED' : 'Exp'} {fmtDate(e.date)} × {e.qty}</span>
      })}
    </span>
  )
}
