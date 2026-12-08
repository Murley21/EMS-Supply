// Camera lens choice (owner 2026-12-07: the camera focused on the background instead of the vial).
// A pretend iPhone Pro camera: the browser lists the real lenses + the "Triple" one that switches to close-up by itself.
import { createRequire } from 'node:module'
import { serveDist } from './serve.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const url = process.argv[2] ?? await serveDist()
const results = []
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : info}`) }
const errors = []
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
await ctx.addInitScript(() => {
  const labels = ['Front Camera', 'Back Camera', 'Back Telephoto Camera', 'Back Ultra Wide Camera', 'Back Dual Wide Camera', 'Back Triple Camera']
  window.__opened = []
  window.__zoom = []
  navigator.mediaDevices.enumerateDevices = async () => labels.map((l) => ({ kind: 'videoinput', deviceId: 'id-' + l, label: l, groupId: '' }))
  navigator.mediaDevices.getUserMedia = async (c) => {
    const id = c.video.deviceId?.exact ?? 'id-Back Camera' // the phone's own pick: the main lens
    window.__opened.push(id)
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480
    cv.getContext('2d').fillRect(0, 0, 10, 10)
    const stream = cv.captureStream(5)
    const t = stream.getVideoTracks()[0]
    let zoom = 1
    t.getSettings = () => ({ deviceId: id, zoom })
    t.getCapabilities = () => ({ focusMode: ['continuous', 'manual'], zoom: { min: 1, max: 6 } })
    t.applyConstraints = async (x) => { const z = x?.advanced?.[0]?.zoom; if (z) { zoom = z; window.__zoom.push(z) } }
    return stream
  }
  Object.defineProperty(navigator, 'webdriver', { get: () => false })
})
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url)
await page.getByLabel('Your name').selectOption({ label: 'Riley Medic — Firefighter / Paramedic' })
await page.getByLabel('PIN').fill('3333')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.getByRole('button', { name: 'M102' }).click() // which unit are you on today?
await page.locator('main').waitFor()
await page.goto(url + '#drugaudit-loc-m102')
await page.locator('main ul > li > button').first().click() // the audit goes compartment by compartment
await page.getByRole('button', { name: 'Scan medication' }).click()
const dlg = page.getByRole('dialog')
await page.waitForTimeout(1200)
let opened = await page.evaluate(() => window.__opened)
check('Phone starts on the main lens, the app switches to the Triple camera (auto close-up) by itself', opened.at(-1) === 'id-Back Triple Camera', opened.join())
check('No lens buttons (owner: "remove the lens option")', (await dlg.getByRole('button', { name: /Triple|Dual Wide|Ultra Wide|Telephoto/ }).count()) === 0)
await page.screenshot({ path: 'tests/screenshots/50-camera-lens.png' })
await dlg.getByRole('button', { name: '2×' }).click()
check('Zoom buttons set the zoom', (await page.evaluate(() => window.__zoom)).includes(2) && (await dlg.getByRole('button', { name: '2×' }).getAttribute('aria-pressed')) === 'true')
check('No page errors', errors.length === 0, errors.join(' | '))
await browser.close()
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`)
process.exit(results.every(Boolean) ? 0 : 1)
