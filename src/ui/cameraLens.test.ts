import { describe, expect, it } from 'vitest'
import { backLenses, chooseLens, lensName } from './cameraLens'

const dev = (label: string, id = label) => ({ kind: 'videoinput', deviceId: id, label, groupId: '', toJSON() {} }) as MediaDeviceInfo

describe('camera lens for close-up vials (owner 2026-12-07)', () => {
  const iphonePro = ['Front Camera', 'Back Camera', 'Back Telephoto Camera', 'Back Ultra Wide Camera', 'Back Dual Camera', 'Back Dual Wide Camera', 'Back Triple Camera'].map((l) => dev(l))
  it('iPhone Pro: the Triple camera (switches to macro by itself) first; front camera never offered', () => {
    const l = backLenses(iphonePro)
    expect(l[0].label).toBe('Back Triple Camera')
    expect(l.map((x) => x.label)).not.toContain('Front Camera')
    expect(l.at(-1)!.label).toBe('Back Telephoto Camera')
    expect(lensName(l[0].label)).toBe('Triple (auto close-up)')
  })
  it('iPhone 13/14/15 (not Pro): Dual Wide first; a lens picked by hand is remembered by name', () => {
    const l = backLenses(['Front Camera', 'Back Camera', 'Back Ultra Wide Camera', 'Back Dual Wide Camera'].map((x) => dev(x)))
    expect(chooseLens(l, '')!.label).toBe('Back Dual Wide Camera')
    expect(chooseLens(l, 'Back Ultra Wide Camera')!.label).toBe('Back Ultra Wide Camera')
    expect(chooseLens(l, 'Gone Camera')!.label).toBe('Back Dual Wide Camera')
  })
  it('Android / Chromebook labels: back camera before front', () => {
    const l = backLenses([dev('camera2 1, facing front'), dev('camera2 0, facing back')])
    expect(l.map((x) => x.label)).toEqual(['camera2 0, facing back'])
  })
})
