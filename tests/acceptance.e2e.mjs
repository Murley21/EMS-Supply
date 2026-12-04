// End-to-end check of the Phase 1 acceptance tests in a real browser.
// Usage: npm run build:single && node tests/acceptance.e2e.mjs [url]
// Screenshots are written to tests/screenshots/.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const url = process.argv[2] ?? pathToFileURL(path.resolve('dist/index.html')).href
const shots = path.resolve('tests/screenshots')
mkdirSync(shots, { recursive: true })
const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`) }

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url)
await page.evaluate(() => localStorage.clear())
await page.reload()

// 1. dashboard shows six locations
await page.getByRole('heading', { name: 'Locations' }).waitFor()
const cards = ['Main Closet', 'Station 1', 'Station 2', 'M101', 'M102', 'M103']
let all = true
for (const c of cards) all &&= (await page.locator('main button', { hasText: c }).count()) > 0
check('1. Dashboard shows all six locations', all)
await page.screenshot({ path: `${shots}/01-dashboard.png` })

// 2. five test supplies
await page.goto(url.split('#')[0] + '#inventory')
const names = ['16g IV catheter', '18g IV catheter', 'Adult nasal cannula', 'Zofran', 'Epinephrine']
all = true
for (const n of names) all &&= (await page.getByText(n, { exact: false }).count()) > 0
check('2. Five test supplies visible', all)

// 3-5. Main Closet: create Cabinet A and Drawer B
await page.goto(url.split('#')[0] + '#loc-loc-main')
await page.getByRole('button', { name: 'Edit layout' }).click()
for (const s of ['Cabinet A', 'Drawer B']) {
  await page.getByRole('button', { name: 'Add Section' }).click()
  await page.getByPlaceholder('e.g. Cabinet A').fill(s)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
}
check('3-5. Sections Cabinet A and Drawer B created', (await page.locator('input[aria-label="Section name"]').count()) === 2)

async function drag(handleLabel, target) {
  const h = page.getByRole('button', { name: handleLabel })
  const a = await h.boundingBox()
  const b = await target.boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 10, { steps: 3 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(250)
}
const section = (name) => page.locator('div.rounded-2xl', { has: page.locator(`input[aria-label="Section name"][value="${name}"]`) }).last()

// 6. drag supplies between sections
await drag('Drag 16g IV catheter', section('Cabinet A').locator('div.p-2'))
await drag('Drag Adult nasal cannula', section('Cabinet A').locator('div.p-2'))
await drag('Drag 18g IV catheter', section('Drawer B').locator('div.p-2'))
await drag('Drag Zofran (ondansetron) 4 mg/2 mL', section('Drawer B').locator('div.p-2'))
const listIn = async (name) => (await section(name).locator('span.truncate.font-semibold').allTextContents())
let A = await listIn('Cabinet A'), B = await listIn('Drawer B')
check('6. Drag supplies between sections', A.includes('16g IV catheter') && A.includes('Adult nasal cannula') && B.includes('18g IV catheter'), JSON.stringify({ A, B }))

// 7. reorder within section: move whichever is second to the top
const second = A[1]
await drag(`Drag ${second}`, section('Cabinet A').getByRole('button', { name: `Drag ${A[0]}` }))
const A2 = await listIn('Cabinet A')
check('7. Rearrange supplies within a section', A2[0] === second, JSON.stringify(A2))
await page.screenshot({ path: `${shots}/02-layout-editor.png`, fullPage: true })

// 8. save, reopen
await page.getByRole('button', { name: 'Save layout' }).click()
await page.reload()
await page.getByRole('button', { name: 'Edit layout' }).click()
const A3 = await listIn('Cabinet A')
check('8. Layout saved and reopened', JSON.stringify(A3) === JSON.stringify(A2), JSON.stringify(A3))
await page.getByRole('button', { name: 'Cancel' }).click()

// 9. assign barcode to 16g bin (simulated)
await page.locator('main li button', { hasText: '16g IV catheter' }).click()
await page.getByRole('button', { name: 'Assign Barcode' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
await page.getByRole('button', { name: 'Simulate scanning a new barcode' }).click()
const bin = (await page.locator('code').filter({ hasText: 'SIM-' }).first().textContent()).trim()
check('9. Bin barcode assigned to 16g IV catheter', bin.startsWith('SIM-'), bin)
await page.screenshot({ path: `${shots}/03-bin-barcode.png` })
await page.getByRole('button', { name: 'Close' }).click()

// 10-15. transfer 5 catheters + one Zofran vial to M101
await page.getByRole('button', { name: 'Transfer from here' }).click()
await page.locator('main button', { hasText: 'M101' }).nth(1).click()
await page.getByRole('button', { name: /Start scanning/ }).click()
await page.getByRole('button', { name: 'Scan item' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
await page.getByRole('button', { name: /Bin: 16g IV catheter/ }).click()
await page.getByText('Quantity to transfer').waitFor()
check('10. Scanning the bin barcode shows product, available, destination', (await page.getByText('Available at Main Closet').count()) === 1)
await page.getByRole('button', { name: '5', exact: true }).click()
check('11. Selected five catheters', (await page.getByLabel('Quantity').inputValue()) === '5')
await page.screenshot({ path: `${shots}/04-bulk-qty.png` })
await page.getByRole('button', { name: 'Add to transfer' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
const zofranBtn = page.getByRole('button', { name: /Unit: Zofran/ }).first()
const zofranUid = (await zofranBtn.locator('code').textContent()).trim()
await zofranBtn.click()
// duplicate scan in the same session is refused
await zofranBtn.click()
await page.getByText('already scanned').first().waitFor()
check('17a. Duplicate scan in one transfer is rejected', true)
await page.getByRole('button', { name: 'Done scanning' }).click()
await page.screenshot({ path: `${shots}/05-transfer-list.png`, fullPage: true })
const before = await page.evaluate((uid) => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).items.find((i) => i.uid === uid), zofranUid)
await page.getByRole('button', { name: /Review transfer/ }).click()
await page.getByRole('button', { name: 'Complete transfer' }).click()
await page.getByRole('heading', { name: 'Transfer complete' }).waitFor()
await page.screenshot({ path: `${shots}/06-transfer-complete.png` })
const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).stock.filter((s) => s.productId === 'prod-iv16').map((s) => [s.locationId, s.qty]))
const q = Object.fromEntries(st)
check('12-13. Main Closet 95, M101 5', q['loc-main'] === 95 && q['loc-m101'] === 5, JSON.stringify(q))
const after = await page.evaluate((uid) => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).items.find((i) => i.uid === uid), zofranUid)
check('14-16. Zofran vial moved; id, lot, expiration unchanged', after.locationId === 'loc-m101' && after.id === before.id && after.lot === before.lot && after.expiration === before.expiration, `${zofranUid} lot ${after.lot} exp ${after.expiration}`)

// 17b. same vial cannot be transferred again from Main Closet
await page.getByRole('button', { name: /Another Main Closet/ }).click()
await page.getByRole('button', { name: 'Scan item' }).click()
await page.getByPlaceholder('Scan or type a barcode…').fill(zofranUid)
await page.keyboard.press('Enter')
await page.getByText(`${zofranUid} is at M101`).waitFor()
check('17b. Same vial cannot be transferred twice', true)
await page.getByRole('button', { name: 'Done scanning' }).click()

// 18. persistence after closing and reopening
await page.close()
const p2 = await ctx.newPage()
await p2.goto(url.split('#')[0] + '#loc-loc-m101')
await p2.getByText('16g IV catheter').first().waitFor()
const m101 = await p2.locator('main').textContent()
check('18. Data persists after reopening', m101.includes('16g IV catheter') && m101.includes('Zofran'))
await p2.screenshot({ path: `${shots}/07-m101.png`, fullPage: true })

// role rule: paramedics cannot pull from the Main Closet (restricted stockroom)
await p2.locator('aside select').selectOption('emp-medic')
await p2.goto(url.split('#')[0] + '#transfers')
const fromMain = p2.locator('main button', { hasText: 'Main Closet' }).first()
const fromM101 = p2.locator('main button', { hasText: 'M101' }).first()
check('Paramedic: Main Closet locked as origin, M101 allowed', (await fromMain.isDisabled()) && !(await fromM101.isDisabled()) && (await fromMain.textContent()).includes('Supply managers only'))
await p2.screenshot({ path: `${shots}/10-medic-transfer-locked.png` })
await p2.goto(url.split('#')[0] + '#loc-loc-main')
check('Paramedic: no "Transfer from here" on Main Closet', (await p2.getByRole('button', { name: 'Transfer from here' }).count()) === 0)
await p2.locator('aside select').selectOption('emp-admin')

// mobile + dark mode screenshots
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
const mp = await phone.newPage()
await mp.goto(url)
await mp.getByRole('heading', { name: 'Locations' }).waitFor()
await mp.screenshot({ path: `${shots}/08-phone-dashboard.png` })
await mp.getByRole('button', { name: 'Toggle dark mode' }).click()
await mp.screenshot({ path: `${shots}/09-phone-dark.png` })

check('No JavaScript errors', errors.length === 0, errors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
