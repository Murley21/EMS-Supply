// Which back camera to scan with (owner 2026-12-07: "so my camera knows which lens to use. If there are things in
// the background it's focusing on that instead of the vials").
//
// Newer iPhones (Pro models especially) can't focus the main lens closer than about 15–20 cm, so on a vial a few
// inches away the camera focuses on the background. iPhone Safari lists, besides each real lens, "virtual" cameras
// ("Back Triple Camera", "Back Dual Wide Camera") that switch to the close-up (macro / ultra wide) lens by themselves
// when something is close — those are the best for scanning. The choice can be changed by hand and is remembered.

export interface Lens { id: string; label: string }

const KEY = 'ems-camera-lens'

/** Higher = better for reading a barcode up close. */
export function lensScore(label: string): number {
  const l = label.toLowerCase()
  if (/front|user|facetime|selfie/.test(l)) return -1
  if (l.includes('triple')) return 50 // iPhone Pro: switches to macro by itself
  if (l.includes('dual wide')) return 40 // iPhone 13+ (non-Pro): main + ultra wide, switches by itself
  if (l.includes('dual')) return 30 // main + telephoto
  if (l.includes('ultra wide') || l.includes('ultrawide')) return 20 // focuses closest but small picture
  if (l.includes('telephoto')) return 5 // can't focus close
  if (/back|rear|environment/.test(l)) return 25 // the ordinary back camera
  return 10
}

/** Back cameras only (front ones dropped), best first. */
export function backLenses(devices: MediaDeviceInfo[]): Lens[] {
  return devices
    .filter((d) => d.kind === 'videoinput' && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }))
    .filter((d) => lensScore(d.label) >= 0)
    .sort((a, b) => lensScore(b.label) - lensScore(a.label))
}

/** Short name for a button: "Back Triple Camera" → "Triple (auto close-up)". */
export function lensName(label: string): string {
  const l = label.toLowerCase()
  if (l.includes('triple')) return 'Triple (auto close-up)'
  if (l.includes('dual wide')) return 'Dual Wide (auto close-up)'
  if (l.includes('dual')) return 'Dual'
  if (l.includes('ultra wide') || l.includes('ultrawide')) return 'Ultra Wide (close-up)'
  if (l.includes('telephoto')) return 'Telephoto (zoom)'
  if (/^back camera$/.test(l)) return 'Main'
  return label
}

export function savedLens(): string {
  try { return localStorage.getItem(KEY) ?? '' } catch { return '' }
}
export function saveLens(label: string) {
  try { localStorage.setItem(KEY, label) } catch { /* ignore */ }
}

/** The lens to use: the one picked by hand before (by name; ids can change), else the best. */
export function chooseLens(lenses: Lens[], saved = savedLens()): Lens | undefined {
  return lenses.find((l) => l.label === saved) ?? lenses[0]
}
