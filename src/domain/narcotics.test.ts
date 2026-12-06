import { describe, expect, it } from 'vitest'
import { medicTransfer, normalizeLabel, receiveVials, safeTransfer, vialsInSafe, vialsOf, NarcError } from './narcotics'
import { createFixtureTraining as createTrainingData } from './fixture'
import { DEMO_PINS } from './pin'

const RILEY = 'emp-medic', MORGAN = 'emp-medic2', DREW = 'emp-medic3', ADMIN = 'emp-admin', FTO = 'emp-sup'
const sg = (employeeId: string, pin = DEMO_PINS[employeeId]) => ({ employeeId, pin })
let n = 0
const rid = () => `narc-${++n}`

describe('narcotics (demo)', () => {
  it('starts with five safes; M101 vials signed out to Riley, M102 to Morgan; station safes to no one', () => {
    const s = createTrainingData()
    expect(s.narcotics!.safes.map((x) => x.name)).toEqual(['Main Safe', 'Station 1 Safe', 'Station 2 Safe', 'M101 Safe', 'M102 Safe'])
    expect(vialsInSafe(s, 'safe-m101').every((v) => v.custodianId === RILEY)).toBe(true)
    expect(vialsInSafe(s, 'safe-m102').every((v) => v.custodianId === MORGAN)).toBe(true)
    expect(vialsInSafe(s, 'safe-st2').every((v) => v.custodianId === null)).toBe(true)
    expect(new Set(s.narcotics!.vials.map((v) => v.label)).size).toBe(s.narcotics!.vials.length)
  })

  it('reads labels however they are typed', () => {
    expect(normalizeLabel(' n-12 ')).toBe('N-00012')
    expect(normalizeLabel('N00012')).toBe('N-00012')
    expect(normalizeLabel('MED-123')).toBeNull()
  })

  it('medic → medic needs both PINs and moves custody only', () => {
    const s = createTrainingData()
    const ids = vialsOf(s, RILEY).slice(0, 2).map((v) => v.id)
    expect(() => medicTransfer(s, { requestId: rid(), giving: sg(RILEY), receiving: sg(DREW, '0000'), vialIds: ids })).toThrow(/Wrong PIN for Drew/)
    expect(() => medicTransfer(s, { requestId: rid(), giving: sg(RILEY), receiving: sg(RILEY), vialIds: ids })).toThrow(/someone else/)
    expect(() => medicTransfer(s, { requestId: rid(), giving: sg(DREW), receiving: sg(RILEY), vialIds: ids })).toThrow(/not signed out to Drew/)
    const req = rid()
    const t = medicTransfer(s, { requestId: req, giving: sg(RILEY), receiving: sg(DREW), vialIds: ids })
    const moved = t.narcotics!.vials.filter((v) => ids.includes(v.id))
    expect(moved.every((v) => v.custodianId === DREW && v.safeId === 'safe-m101')).toBe(true)
    const ev = t.narcotics!.events.at(-1)!
    expect(ev.signatures.map((x) => [x.employeeId, x.as])).toEqual([[RILEY, 'giving'], [DREW, 'receiving']])
    expect(() => medicTransfer(t, { requestId: req, giving: sg(DREW), receiving: sg(RILEY), vialIds: ids })).toThrow('Already saved.')
    expect(s.narcotics!.vials.find((v) => v.id === ids[0])!.custodianId).toBe(RILEY) // original untouched
  })

  it('safe → safe needs a witness; into a MICU safe the mover holds the vials', () => {
    const s = createTrainingData()
    const ids = vialsInSafe(s, 'safe-st2').slice(0, 3).map((v) => v.id)
    expect(() => safeTransfer(s, { requestId: rid(), moving: sg(DREW), witness: sg(DREW), fromSafeId: 'safe-st2', toSafeId: 'safe-m102', vialIds: ids })).toThrow(/witness must be someone else/)
    const t = safeTransfer(s, { requestId: rid(), moving: sg(DREW), witness: sg(FTO), fromSafeId: 'safe-st2', toSafeId: 'safe-m102', vialIds: ids })
    expect(t.narcotics!.vials.filter((v) => ids.includes(v.id)).every((v) => v.safeId === 'safe-m102' && v.custodianId === DREW)).toBe(true)
    // back to a station safe: no one holds them
    const u = safeTransfer(t, { requestId: rid(), moving: sg(DREW), witness: sg(RILEY), fromSafeId: 'safe-m102', toSafeId: 'safe-st1', vialIds: ids })
    expect(u.narcotics!.vials.filter((v) => ids.includes(v.id)).every((v) => v.safeId === 'safe-st1' && v.custodianId === null)).toBe(true)
  })

  it("a medic can't move another medic's vials; an FTO can", () => {
    const s = createTrainingData()
    const ids = vialsOf(s, MORGAN).slice(0, 1).map((v) => v.id)
    expect(() => safeTransfer(s, { requestId: rid(), moving: sg(DREW), witness: sg(RILEY), fromSafeId: 'safe-m102', toSafeId: 'safe-st2', vialIds: ids })).toThrow(/signed out to Morgan/)
    expect(() => safeTransfer(s, { requestId: rid(), moving: sg(DREW), witness: sg(RILEY), fromSafeId: 'safe-m101', toSafeId: 'safe-st2', vialIds: ids })).toThrow(/not in M101 Safe/)
    const t = safeTransfer(s, { requestId: rid(), moving: sg(FTO), witness: sg(RILEY), fromSafeId: 'safe-m102', toSafeId: 'safe-st2', vialIds: ids })
    expect(t.narcotics!.vials.find((v) => v.id === ids[0])!.safeId).toBe('safe-st2')
  })

  it('only an Administrator adds vials, with a witness; each gets a new label', () => {
    const s = createTrainingData()
    const next = s.narcotics!.nextLabel
    expect(() => receiveVials(s, { requestId: rid(), receiving: sg(RILEY), witness: sg(DREW), drugId: 'drug-fent', lot: 'X', expiration: '2030-01-01', count: 2 })).toThrow(/Only an Administrator/)
    const t = receiveVials(s, { requestId: rid(), receiving: sg(ADMIN), witness: sg(FTO), drugId: 'drug-fent', lot: 'FN-NEW', expiration: '2030-01-01', count: 3 })
    const added = t.narcotics!.vials.slice(-3)
    expect(added.map((v) => v.label)).toEqual([next, next + 1, next + 2].map((k) => `N-${String(k).padStart(5, '0')}`))
    expect(added.every((v) => v.safeId === 'safe-main' && v.custodianId === null)).toBe(true)
  })

  it('every change adds history; nothing is ever removed', () => {
    const s = createTrainingData()
    const ids = vialsOf(s, RILEY).slice(0, 1).map((v) => v.id)
    const t = medicTransfer(s, { requestId: rid(), giving: sg(RILEY), receiving: sg(MORGAN), vialIds: ids })
    expect(t.narcotics!.events.length).toBe(s.narcotics!.events.length + 1)
    expect(t.narcotics!.events.slice(0, -1)).toEqual(s.narcotics!.events)
    expect(t.audit.at(-1)!.action).toBe('narcotics.medic_transfer')
    expect(NarcError).toBeTruthy()
  })
})
