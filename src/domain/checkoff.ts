// Daily checkoff helpers: build the checklist from the saved layout and score each line.
import { itemsAt, layoutOf, onHand, productById } from './queries'
import type { CheckoffLine, CheckStatus, DbState, ID } from './types'
import { defaultCheckMode } from './seed'
import { daysUntil, todayLocal } from './util'

/** The checklist in physical order: sections in layout order, supplies in shelf order. */
export function buildChecklist(s: DbState, locationId: ID): CheckoffLine[] {
  const lay = layoutOf(s, locationId)
  const groups = [...lay.sections.map((g) => ({ name: g.section.name, stock: g.stock })), { name: 'Not assigned to a section', stock: lay.unassigned }]
  const lines: CheckoffLine[] = []
  for (const g of groups) {
    for (const st of g.stock) {
      const p = productById(s, st.productId)
      if (!p || p.archived || st.checkMode === 'skip') continue
      const mode = p.tracking === 'individual' && st.checkMode === 'count' ? 'scan' : p.tracking === 'bulk' && st.checkMode === 'scan' ? 'count' : st.checkMode
      lines.push({
        productId: p.id,
        sectionName: g.name,
        mode,
        expected: onHand(s, locationId, p.id),
        par: st.max || st.min,
        found: 0,
        status: 'ok',
        damaged: false,
        note: '',
        scannedItemIds: [],
        expiredItemIds: [],
      })
    }
  }
  // Every catalog supply is on the checklist, even if this unit isn't stocked with it yet.
  for (const p of s.products) {
    if (p.archived || s.stock.some((x) => x.locationId === locationId && x.productId === p.id)) continue
    lines.push({ productId: p.id, sectionName: 'Not stocked on this unit yet', mode: defaultCheckMode(p), expected: 0, par: 0, found: 0, status: 'ok', damaged: false, note: '', scannedItemIds: [], expiredItemIds: [] })
  }
  return lines
}

export function minFor(s: DbState, locationId: ID, productId: ID): number {
  return s.stock.find((x) => x.locationId === locationId && x.productId === productId)?.min ?? 0
}

/** A checkoff asks to replace a vial this many days before its expiration date (owner decision 2026-12-05: 1 day before). */
export const REPLACE_DAYS_BEFORE = 1

/** True when a vial must be replaced on a checkoff: expired, or expiring within REPLACE_DAYS_BEFORE days. */
export const needsReplacing = (expiration: string, today = todayLocal()) => daysUntil(expiration, today) <= REPLACE_DAYS_BEFORE

/** Units of a product at a location that must be replaced (expired or expiring tomorrow). */
export function expiredUnits(s: DbState, locationId: ID, productId: ID): ID[] {
  return itemsAt(s, locationId, productId).filter((i) => needsReplacing(i.expiration)).map((i) => i.id)
}

/** Priority: damaged > expired > missing > short > ok. */
export function lineStatus(line: CheckoffLine, min: number): CheckStatus {
  if (line.damaged) return 'damaged'
  if (line.expiredItemIds.length) return 'expired'
  const need = Math.max(min, line.mode === 'confirm' ? 1 : 0)
  if (line.found <= 0 && (need > 0 || line.expected > 0 || line.par > 0)) return 'missing'
  if (line.found < min) return 'short'
  return 'ok'
}

/**
 * Usable units found (expired ones don't count toward par). A negative count (owner decision
 * 2026-12-04) means "I want that many extra": par 5, count −2 → restock 7.
 */
export const usable = (l: CheckoffLine) => (l.found < 0 ? l.found : Math.max(0, l.found - l.expiredItemIds.length))

/** Suggested restock quantity: back up to par when below minimum, expired, damaged or missing. */
export function suggestedQty(line: CheckoffLine, min: number): number {
  const st = lineStatus(line, min)
  if (st === 'ok' && line.found >= 0) return 0
  if (line.mode === 'confirm') return line.found ? 0 : 1
  const target = Math.max(line.par, min, 1)
  return Math.max(0, target - usable(line))
}

/** Count discrepancy against what the system expected to be there. */
export const discrepancy = (l: CheckoffLine) => (l.mode === 'confirm' ? 0 : Math.max(0, l.found) - l.expected)

export function checkoffDoneToday(s: DbState, locationId: ID, today = todayLocal()) {
  return s.checkoffs.filter((c) => c.locationId === locationId && todayLocal(new Date(c.completedAt)) === today).at(-1)
}
