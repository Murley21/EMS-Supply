// DEMO / TESTING ONLY PIN check. A real system needs real sign-in (server-side, rate-limited,
// properly hashed). This simple hash only keeps the PIN out of plain sight in the demo data.
export function pinHash(employeeId: string, pin: string): string {
  const str = `ems-demo:${employeeId}:${pin}`
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Fictional demo people and their demo PINs (shown on the sign-in screen). */
export const DEMO_PINS: Record<string, string> = {
  'emp-admin': '1111',
  'emp-sup': '2222',
  'emp-medic': '3333',
  'emp-medic2': '4444',
  'emp-medic3': '5555',
}
