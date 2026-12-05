import { useDb } from '../api/store'
import { soonestExpiration } from '../domain/queries'
import type { ID } from '../domain/types'
import { daysUntil, fmtDate } from '../domain/util'

/** "Soonest exp Oct 27, 2026 × 2" — red when expired, amber within 30 days. Medications only. */
export function SoonestExp({ locationId, productId, className = '' }: { locationId: ID; productId: ID; className?: string }) {
  const db = useDb()
  const e = soonestExpiration(db, locationId, productId)
  if (!e) return null
  const d = daysUntil(e.date)
  const tone = d < 0 ? 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900'
    : d <= 30 ? 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900'
    : 'text-slate-600 ring-slate-200 dark:text-slate-300 dark:ring-slate-700'
  return (
    <span className={`inline-block rounded-lg px-2 py-0.5 text-sm font-semibold ring-1 ${tone} ${className}`}>
      {d < 0 ? 'EXPIRED' : 'Soonest exp'} {fmtDate(e.date)} × {e.qty}{d < 0 ? ' — replace' : ''}
    </span>
  )
}
