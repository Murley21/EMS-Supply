// Daily checkoff helpers: build the checklist from the saved layout and score each line.
import { itemsAt, layoutOf, onHand, productById, stockAt } from './queries'
import type { CheckoffLine, CheckStatus, DbState, ID, Stock } from './types'
import { daysUntil, todayLocal } from './util'

/** The checklist in physical order: sections in layout order, supplies in shelf order. */
export function buildChecklist(s: DbState, locationId: ID): CheckoffLine[] {
  const lay = layoutOf(s, locationId)
  const secIds = new Set(lay.sections.map((g) => g.section.id))
  const spotsOf = (st: Stock) => (st.spots ?? []).filter((x) => secIds.has(x.sectionId))
  // Supplies kept in several compartments get one line per compartment (Stock.spots).
  const groups = [
    ...lay.sections.map((g) => ({
      name: g.section.name,
      area: g.section.area,
      rows: [
        ...g.stock.filter((st) => !spotsOf(st).length).map((st) => ({ st, sort: st.sort, spot: undefined as number | undefined })),
        ...stockAt(s, locationId).flatMap((st) => spotsOf(st).map((x, i) => ({ x, i, st })).filter((r) => r.x.sectionId === g.section.id).map((r) => ({ st: r.st, sort: r.x.sort, spot: r.i as number | undefined }))),
      ].sort((a, b) => a.sort - b.sort),
    })),
    { name: 'Not assigned to a section', area: undefined as string | undefined, rows: lay.unassigned.filter((st) => !spotsOf(st).length).map((st) => ({ st, sort: st.sort, spot: undefined as number | undefined })) },
  ]
  const lines: CheckoffLine[] = []
  for (const g of groups) {
    for (const { st, spot } of g.rows) {
      const p = productById(s, st.productId)
      if (!p || p.archived || st.checkMode === 'skip') continue
      const mode = p.tracking === 'individual' && st.checkMode === 'count' ? 'scan' : p.tracking === 'bulk' && st.checkMode === 'scan' ? 'count' : st.checkMode
      if (spot !== undefined) {
        const spots = spotsOf(st)
        // what the unit has on hand, shared out compartment by compartment (each up to its par, extra in the last)
        let left = onHand(s, locationId, p.id)
        let expected = 0
        for (let i = 0; i <= spot; i++) {
          expected = i === spots.length - 1 ? left : Math.min(left, spots[i].par)
          left -= expected
        }
        lines.push({ productId: p.id, sectionName: g.name, ...(g.area ? { area: g.area } : {}), mode, expected, par: spots[spot].par, found: 0, status: 'ok', damaged: false, note: '', scannedItemIds: [], expiredItemIds: [], spot })
        continue
      }
      lines.push({
        productId: p.id,
        sectionName: g.name,
        ...(g.area ? { area: g.area } : {}),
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
  // Only what this unit carries is on its checklist (owner 2026-12-06: real lists, nothing copied to other units).
  return lines
}

export function minFor(s: DbState, locationId: ID, productId: ID): number {
  return s.stock.find((x) => x.locationId === locationId && x.productId === productId)?.min ?? 0
}

/** Minimum for one checklist line: a compartment line's own par, otherwise the supply's minimum. */
export const lineMin = (s: DbState, locationId: ID, l: CheckoffLine) => (l.spot !== undefined ? l.par : minFor(s, locationId, l.productId))

/** Lines that carry a drug's expired vials: only the drug's first compartment (vials aren't tied to a compartment). */
export const holdsExpired = (l: CheckoffLine) => !l.spot

/** Total found per supply across its compartment lines (negative "request extra" counts as 0 on hand). */
export function foundBySupply(lines: CheckoffLine[]): Map<ID, number> {
  const m = new Map<ID, number>()
  for (const l of lines) m.set(l.productId, (m.get(l.productId) ?? 0) + Math.max(0, l.found))
  return m
}

/** A checkoff asks to replace a vial this many days before its expiration date (owner decision 2026-12-05: 1 day before). */
export const REPLACE_DAYS_BEFORE = 1

/** True when a vial must be replaced on a checkoff: expired, or expiring within REPLACE_DAYS_BEFORE days. */
export const needsReplacing = (expiration: string, today = todayLocal()) => !!expiration && daysUntil(expiration, today) <= REPLACE_DAYS_BEFORE // '' = not entered yet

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
