// Narcotics module — DEMO / TESTING ONLY (owner 2026-12-06).
// Restricted to demonstration and testing until regulatory, security and departmental reviews
// are done. Not for real controlled substances.
//
// Every vial has a numbered app label (N-00001), sits in one safe, and on a MICU is signed out to
// one person. Every change needs two people, each entering their own PIN on the same phone:
//   - medic → medic: the person giving and the person receiving
//   - safe → safe:   the person moving and a witness
// History entries are only ever added, never edited or deleted.
import { can } from './permissions'
import { pinHash } from './pin'
import type { DbState, Employee, ID, NarcEvent, NarcSignature, NarcState, NarcVial } from './types'
import { addDays, newId } from './util'

export class NarcError extends Error {}

export interface Signer {
  employeeId: ID
  pin: string
}

export const label = (n: number) => `N-${String(n).padStart(5, '0')}`

/** Same label however it was typed or scanned (n-12, N00012, " N-00012 "). */
export function normalizeLabel(code: string): string | null {
  const m = code.trim().toUpperCase().match(/^N-?0*(\d{1,7})$/)
  return m ? label(Number(m[1])) : null
}

export const narc = (s: DbState): NarcState => {
  if (!s.narcotics) throw new NarcError('Narcotics data is missing.')
  return s.narcotics
}

export const drugName = (s: DbState, drugId: ID) => s.narcotics?.drugs.find((d) => d.id === drugId)?.name ?? '?'
export const safeName = (s: DbState, safeId: ID | null) => (safeId ? s.narcotics?.safes.find((x) => x.id === safeId)?.name ?? '?' : '—')
export const personName = (s: DbState, id: ID | null) => (id ? s.employees.find((e) => e.id === id)?.name ?? '?' : '—')

/** People who may hold narcotics and sign transfers. */
export const narcPeople = (s: DbState) => s.employees.filter((e) => e.active && can(e.role, 'narcotics.use'))

export const vialsInSafe = (s: DbState, safeId: ID) => (s.narcotics?.vials ?? []).filter((v) => v.safeId === safeId)
export const vialsOf = (s: DbState, personId: ID) => (s.narcotics?.vials ?? []).filter((v) => v.custodianId === personId)

/** "Fentanyl ×3, Midazolam ×1" */
export function drugSummary(s: DbState, vials: NarcVial[]): string {
  const by = new Map<string, number>()
  for (const v of vials) by.set(v.drugId, (by.get(v.drugId) ?? 0) + 1)
  return [...by].map(([d, n]) => `${drugName(s, d)} ×${n}`).join(', ')
}

/** Checks a person's PIN and permission. */
export function checkSigner(s: DbState, sg: Signer, who: string): Employee {
  const e = s.employees.find((x) => x.id === sg.employeeId && x.active)
  if (!e) throw new NarcError(`Pick the ${who}.`)
  if (!can(e.role, 'narcotics.use')) throw new NarcError(`${e.name} is not allowed to handle narcotics.`)
  if (!sg.pin) throw new NarcError(`${e.name}: enter your PIN.`)
  if (!e.pinHash || e.pinHash !== pinHash(e.id, sg.pin)) throw new NarcError(`Wrong PIN for ${e.name}. Nothing was changed.`)
  return e
}

function pickVials(n: NarcState, vialIds: ID[]): NarcVial[] {
  if (!vialIds.length) throw new NarcError('Scan at least one vial.')
  if (new Set(vialIds).size !== vialIds.length) throw new NarcError('A vial was scanned twice.')
  return vialIds.map((id) => {
    const v = n.vials.find((x) => x.id === id)
    if (!v) throw new NarcError('A scanned vial no longer exists.')
    return v
  })
}

function record(s: DbState, ev: Omit<NarcEvent, 'id' | 'at'>, actorId: ID, detail: string) {
  const at = new Date().toISOString()
  s.narcotics!.events.push({ ...ev, id: newId(), at })
  s.audit.push({ id: newId(), at, employeeId: actorId, action: `narcotics.${ev.type}`, detail: `DEMO — ${detail}` })
}

const already = (n: NarcState, requestId: ID) => {
  if (n.events.some((e) => e.requestId === requestId)) throw new NarcError('Already saved.')
}

/** Medic → medic: vials stay in the same safe, signed out to the receiver. Both enter their PIN. */
export function medicTransfer(prev: DbState, inp: { requestId: ID; giving: Signer; receiving: Signer; vialIds: ID[] }): DbState {
  already(narc(prev), inp.requestId)
  const giver = checkSigner(prev, inp.giving, 'person giving')
  const taker = checkSigner(prev, inp.receiving, 'person receiving')
  if (giver.id === taker.id) throw new NarcError('The person receiving must be someone else.')
  const vials = pickVials(narc(prev), inp.vialIds)
  for (const v of vials) if (v.custodianId !== giver.id) throw new NarcError(`${v.label} is not signed out to ${giver.name}.`)
  const s = structuredClone(prev)
  const n = narc(s)
  for (const v of n.vials) if (inp.vialIds.includes(v.id)) v.custodianId = taker.id
  const at = new Date().toISOString()
  const signatures: NarcSignature[] = [
    { employeeId: giver.id, as: 'giving', at },
    { employeeId: taker.id, as: 'receiving', at },
  ]
  const safes = [...new Set(vials.map((v) => v.safeId))]
  record(s, { requestId: inp.requestId, type: 'medic_transfer', vialIds: [...inp.vialIds], fromSafeId: safes.length === 1 ? safes[0] : null, toSafeId: safes.length === 1 ? safes[0] : null, fromPersonId: giver.id, toPersonId: taker.id, signatures, note: '' }, giver.id,
    `${giver.name} → ${taker.name}: ${drugSummary(prev, vials)}`)
  return s
}

/**
 * Safe → safe, signed by the person moving and a witness. Into a MICU safe, the vials are signed
 * out to the person moving them; into a station / Main safe they belong to no one.
 * Vials signed out to someone can only be moved by that person (or an Administrator / FTO).
 */
export function safeTransfer(prev: DbState, inp: { requestId: ID; moving: Signer; witness: Signer; fromSafeId: ID; toSafeId: ID; vialIds: ID[] }): DbState {
  const n0 = narc(prev)
  already(n0, inp.requestId)
  const mover = checkSigner(prev, inp.moving, 'person moving the vials')
  const witness = checkSigner(prev, inp.witness, 'witness')
  if (mover.id === witness.id) throw new NarcError('The witness must be someone else.')
  const from = n0.safes.find((x) => x.id === inp.fromSafeId)
  const to = n0.safes.find((x) => x.id === inp.toSafeId)
  if (!from || !to) throw new NarcError('Pick both safes.')
  if (from.id === to.id) throw new NarcError('Pick two different safes.')
  const vials = pickVials(n0, inp.vialIds)
  const boss = mover.role === 'admin' || mover.role === 'supervisor'
  for (const v of vials) {
    if (v.safeId !== from.id) throw new NarcError(`${v.label} is not in ${from.name}.`)
    if (v.custodianId && v.custodianId !== mover.id && !boss) throw new NarcError(`${v.label} is signed out to ${personName(prev, v.custodianId)}. Only they (or an Administrator / FTO) can move it.`)
  }
  const s = structuredClone(prev)
  const n = narc(s)
  const holder = to.onUnit ? mover.id : null
  for (const v of n.vials) if (inp.vialIds.includes(v.id)) { v.safeId = to.id; v.custodianId = holder }
  const at = new Date().toISOString()
  const owners = [...new Set(vials.map((v) => v.custodianId))]
  record(s, { requestId: inp.requestId, type: 'safe_transfer', vialIds: [...inp.vialIds], fromSafeId: from.id, toSafeId: to.id, fromPersonId: owners.length === 1 ? owners[0] : null, toPersonId: holder,
    signatures: [{ employeeId: mover.id, as: 'moving', at }, { employeeId: witness.id, as: 'witness', at }], note: '' }, mover.id,
    `${from.name} → ${to.name}: ${drugSummary(prev, vials)} (witness ${witness.name})`)
  return s
}

/** Adds new vials to the Main Safe with new numbered labels. Signed by an Administrator and a witness. */
export function receiveVials(prev: DbState, inp: { requestId: ID; receiving: Signer; witness: Signer; drugId: ID; lot: string; expiration: string; count: number }): DbState {
  const n0 = narc(prev)
  already(n0, inp.requestId)
  const by = checkSigner(prev, inp.receiving, 'person receiving')
  if (!can(by.role, 'narcotics.receive')) throw new NarcError('Only an Administrator can add narcotics to the Main Safe.')
  const witness = checkSigner(prev, inp.witness, 'witness')
  if (by.id === witness.id) throw new NarcError('The witness must be someone else.')
  if (!n0.drugs.some((d) => d.id === inp.drugId)) throw new NarcError('Pick a drug.')
  if (!inp.lot.trim()) throw new NarcError('Enter the lot number.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inp.expiration)) throw new NarcError('Enter the expiration date.')
  if (!Number.isInteger(inp.count) || inp.count < 1 || inp.count > 100) throw new NarcError('Number of vials must be 1 to 100.')
  const s = structuredClone(prev)
  const n = narc(s)
  const main = n.safes.find((x) => x.id === MAIN_SAFE)!
  const ids: ID[] = []
  for (let i = 0; i < inp.count; i++) {
    const v: NarcVial = { id: newId(), label: label(n.nextLabel++), drugId: inp.drugId, lot: inp.lot.trim(), expiration: inp.expiration, safeId: main.id, custodianId: null, status: 'active' }
    n.vials.push(v)
    ids.push(v.id)
  }
  const at = new Date().toISOString()
  record(s, { requestId: inp.requestId, type: 'receive', vialIds: ids, fromSafeId: null, toSafeId: main.id, fromPersonId: null, toPersonId: null,
    signatures: [{ employeeId: by.id, as: 'receiving', at }, { employeeId: witness.id, as: 'witness', at }], note: '' }, by.id,
    `${inp.count} × ${drugName(prev, inp.drugId)} added to ${main.name} (witness ${witness.name})`)
  return s
}

// ---------------------------------------------------------------- fictional starting data

export const MAIN_SAFE = 'safe-main'

/** Fictional demo narcotics: safes, drugs, and vials with made-up lots. */
export function createNarcoticsSeed(today: string): NarcState {
  const n: NarcState = {
    safes: [
      { id: MAIN_SAFE, name: 'Main Safe', locationId: 'loc-main', onUnit: false },
      { id: 'safe-st1', name: 'Station 1 Safe', locationId: 'loc-st1', onUnit: false },
      { id: 'safe-st2', name: 'Station 2 Safe', locationId: 'loc-st2', onUnit: false },
      { id: 'safe-m101', name: 'M101 Safe', locationId: 'loc-m101', onUnit: true },
      { id: 'safe-m102', name: 'M102 Safe', locationId: 'loc-m102', onUnit: true },
    ],
    drugs: [
      { id: 'drug-fent', name: 'Fentanyl 100 mcg/2 mL' },
      { id: 'drug-morph', name: 'Morphine 10 mg/1 mL' },
      { id: 'drug-midaz', name: 'Midazolam 10 mg/2 mL' },
      { id: 'drug-ket', name: 'Ketamine 500 mg/10 mL' },
    ],
    vials: [],
    events: [],
    nextLabel: 1,
  }
  const lots: Record<string, [string, number]> = {
    'drug-fent': ['FN-DEMO-2207', 420],
    'drug-morph': ['MS-DEMO-1184', 380],
    'drug-midaz': ['MZ-DEMO-3051', 300],
    'drug-ket': ['KT-DEMO-0716', 500],
  }
  // [safe, drug, count, person]
  const start: [ID, ID, number, ID | null][] = [
    [MAIN_SAFE, 'drug-fent', 20, null], [MAIN_SAFE, 'drug-morph', 10, null], [MAIN_SAFE, 'drug-midaz', 10, null], [MAIN_SAFE, 'drug-ket', 6, null],
    ['safe-st1', 'drug-fent', 6, null], ['safe-st1', 'drug-midaz', 4, null],
    ['safe-st2', 'drug-fent', 10, null], ['safe-st2', 'drug-midaz', 4, null],
    ['safe-m101', 'drug-fent', 4, 'emp-medic'], ['safe-m101', 'drug-midaz', 2, 'emp-medic'], ['safe-m101', 'drug-ket', 1, 'emp-medic'],
    ['safe-m102', 'drug-fent', 8, 'emp-medic2'], ['safe-m102', 'drug-midaz', 2, 'emp-medic2'],
  ]
  for (const [safeId, drugId, count, custodianId] of start) {
    for (let i = 0; i < count; i++) {
      n.vials.push({ id: `nv-${n.nextLabel}`, label: label(n.nextLabel++), drugId, lot: lots[drugId][0], expiration: addDays(today, lots[drugId][1]), safeId, custodianId, status: 'active' })
    }
  }
  n.events.push({ id: 'nev-start', requestId: 'nev-start', at: new Date().toISOString(), type: 'start', vialIds: n.vials.map((v) => v.id), fromSafeId: null, toSafeId: null, fromPersonId: null, toPersonId: null, signatures: [], note: 'Fictional demo starting count' })
  return n
}
