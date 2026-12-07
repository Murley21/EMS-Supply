export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

const UID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' // no 0/O/1/I confusion

export function newItemUid(existing: Set<string>): string {
  for (;;) {
    let s = 'MED-'
    for (let i = 0; i < 6; i++) s += UID_ALPHABET[Math.floor(Math.random() * UID_ALPHABET.length)]
    if (!existing.has(s)) return s
  }
}

/** Today's date in the device's local time zone, YYYY-MM-DD. */
export function todayLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Whole days from today until an ISO date (negative = past). */
export function daysUntil(iso: string, today = todayLocal()): number {
  const [y, m, d] = iso.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000)
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

/** Same day n calendar months later (clamped to month end), YYYY-MM-DD. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  const t = new Date(Date.UTC(y, m - 1 + n, Math.min(d, last)))
  return t.toISOString().slice(0, 10)
}

export function fmtDate(iso: string): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function money(n: number): string {
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })
}

/** "Lot X · Exp Mar 3, 2027" — lot left out when blank (optional for drugs), expiration "not entered yet" when blank. */
export function lotExp(lot: string, expiration: string): string {
  return `${lot ? `Lot ${lot} · ` : ''}Exp ${expiration ? fmtDate(expiration) : 'not entered yet'}`
}
