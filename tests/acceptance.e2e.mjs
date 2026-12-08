// End-to-end check of the Phase 1 acceptance tests in a real browser.
// Usage: npm run build:single && node tests/acceptance.e2e.mjs [url]
// Screenshots are written to tests/screenshots/.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

// Expiration pop-up (owner 2026-12-07): typed Month / Year boxes; "The label shows a day too" adds the Day box
async function setExp(pg, iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const dlg = pg.getByRole('dialog').last()
  await dlg.getByLabel('Expiration month').fill(String(m).padStart(2, '0'))
  if (d !== new Date(Date.UTC(y, m, 0)).getUTCDate()) { await dlg.getByRole('button', { name: 'The label shows a day too' }).click(); await dlg.getByLabel('Expiration day').fill(String(d).padStart(2, '0')) }
  await dlg.getByLabel('Expiration year').fill(String(y).slice(2))
}
import { mkdirSync } from 'node:fs'
import { serveDist } from './serve.mjs'
import path from 'node:path'

const url = process.argv[2] ?? await serveDist()
const shots = path.resolve('tests/screenshots')
mkdirSync(shots, { recursive: true })

// Sign in through the login screen (signs out first if someone is signed in).
// Training mode resets all data at every real sign-in, so the tests switch roles WITHOUT
// signing in (set the saved user and reload) to keep their data between steps.
const ROLE_ID = { Administrator: 'emp-admin', FTO: 'emp-sup', 'Firefighter / Paramedic': 'emp-medic' }
async function signIn(pg, label) {
  // file:// pages sometimes lose a localStorage write made just before a reload: retry
  for (let tries = 0; ; tries++) {
    await pg.evaluate((id) => localStorage.setItem('ems-inventory:user', id), ROLE_ID[label])
    await pg.waitForTimeout(250)
    await pg.reload()
    if (await pg.locator('main').waitFor({ timeout: 8000 }).then(() => true, () => false)) break
    if (tries === 2) throw new Error('Could not sign in as ' + label)
  }
}
// Step 4 of a transfer: scan every drug vial (simulated plain vial barcodes; the date is confirmed by hand).
async function scanAllVials(pg) {
  await pg.getByRole('button', { name: /Continue: scan/ }).click()
  // the scanner opens by itself
  const bottom = pg.locator('button', { hasText: /^(Scan \d+ more vials?|Review transfer)$/ })
  const remaining = async () => Number(((await bottom.first().textContent({ timeout: 2000 }).catch(() => '')) ?? '').match(/Scan (\d+)/)?.[1] ?? 0)
  let n = await remaining(), i = 0
  while (n > 0 && i < 60) {
    if (!(await pg.getByRole('button', { name: 'Done scanning' }).count())) await pg.getByRole('button', { name: 'Scan vial' }).click()
    await pg.getByRole('button', { name: 'Simulate' }).click()
    const btns = pg.getByRole('dialog').getByRole('button', { name: /^Vial barcode \(no date\)/ })
    const c = await btns.count()
    if (!c) break
    await btns.nth(i % c).click()
    await pg.waitForTimeout(100)
    if (await pg.getByRole('button', { name: 'Save vial' }).count()) { await setExp(pg, await pg.locator('[data-was]').getAttribute('data-was')); await pg.getByRole('button', { name: 'Save vial' }).click() }
    const m = await remaining()
    if (m === n) i++
    n = m
  }
  // ...and the scanner closes by itself once every vial is scanned
  await pg.getByRole('button', { name: 'Done scanning' }).waitFor({ state: 'detached' })
}

const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`) }

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addInitScript(() => localStorage.setItem('ems-inventory:fixture', '1')) // tests run on the 5-supply test data (domain/fixture.ts)
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url)
await page.evaluate(() => localStorage.clear())
await page.reload()
// Login screen: pick your name + PIN (individual demo logins, 2026-12-06)
await page.getByRole('heading', { name: 'MurleyTrac' }).waitFor()
const roleOpts = await page.getByLabel('Your name').locator('option').allTextContents()
check('Login screen lists people with their roles (Administrator, FTO, Firefighter / Paramedic)', ['Administrator', 'FTO', 'Firefighter / Paramedic'].every((x) => roleOpts.some((o) => o.includes(x))) && roleOpts.length === 6, roleOpts.join(','))
await page.getByLabel('Your name').selectOption({ label: 'Riley Medic — Firefighter / Paramedic' })
await page.getByLabel('PIN').fill('9999')
await page.getByRole('button', { name: 'Sign in' }).click()
check('Wrong PIN is refused', (await page.getByRole('alert').textContent()) === 'Wrong PIN.')
await page.screenshot({ path: `${shots}/00-login.png` })
await signIn(page, 'Administrator')

// 1. Dashboard is intentionally blank; Inventory shows Main Inventory / Station 1 / Station 2 (+ ambulances)
await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
check('Dashboard is blank for now', (await page.getByText("Blank for now").count()) === 1)
await page.goto(url.split('#')[0] + '#inventory')
await page.getByRole('heading', { name: 'Inventory' }).waitFor()
const cards = ['Main Inventory', 'Station 1', 'Station 2']
let all = true
for (const c of cards) all &&= (await page.locator('main button', { hasText: c }).count()) > 0
check('1. Inventory shows Main Inventory, Station 1, Station 2 (no ambulance links)', all && (await page.locator('main button', { hasText: 'M101' }).count()) === 0)
check('Transfer is a button on Inventory, not in the menu', (await page.getByRole('button', { name: 'Transfer supplies' }).count()) === 1 && (await page.locator('aside nav button, aside nav a', { hasText: 'Transfers' }).count()) === 0)
await page.getByRole('button', { name: 'Transfer supplies' }).click()
await page.getByRole('heading', { name: 'Transfers', exact: true }).waitFor()
await page.goto(url.split('#')[0] + '#inventory')
await page.screenshot({ path: `${shots}/01-inventory.png` })
await page.locator('main button', { hasText: 'Station 1' }).click()
await page.getByRole('heading', { name: 'Station 1' }).waitFor()
const st1 = await page.locator('main').textContent()
check('Station 1 lists every supply with a par (no reorder number)', st1.includes('16g IV catheter') && st1.includes('Epinephrine') && st1.includes('Par 20') && !st1.includes('Reorder'))
check('Inventory: supplies are view only (no details popup)', (await page.getByRole('button', { name: /16g IV catheter/ }).count()) === 0)
await page.goto(url.split('#')[0] + '#manage-loc-st1') // Administration → Rooms / Units → Supplies
await page.locator('main li button', { hasText: '16g IV catheter' }).first().click()
check('Through Administration, tapping a supply opens its details', (await page.getByRole('dialog').count()) === 1)
await page.getByRole('button', { name: 'Close' }).click()

// 2. five test supplies (Supply list, under Administration → Settings)
await page.goto(url.split('#')[0] + '#inventory')
check('No Product catalog button on Inventory', (await page.getByRole('button', { name: 'Product catalog' }).count()) === 0)
await page.goto(url.split('#')[0] + '#admin')
await page.getByRole('button', { name: /^Supply list/ }).click()
await page.getByRole('heading', { name: 'Supply list' }).waitFor()
const names = ['16g IV catheter', '18g IV catheter', 'Adult nasal cannula', 'Zofran', 'Epinephrine']
all = true
for (const n of names) all &&= (await page.getByText(n, { exact: false }).count()) > 0
check('2. Five test supplies visible', all)

// 3-5. Main Closet: create Cabinet A and Drawer B (a room's layout = shelves; each its own page)
await page.goto(url.split('#')[0] + '#manage-loc-main') // Administration → Rooms / Units → Supplies
await page.getByRole('button', { name: 'Edit layout' }).click()
for (const s of ['Cabinet A', 'Drawer B']) {
  await page.getByRole('button', { name: 'Add shelf' }).click()
  await page.getByLabel('New section name').fill(s)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
}
const row = (name) => page.locator('main button').filter({ has: page.locator('.font-bold', { hasText: new RegExp(`^${name}$`) }) })
check('3-5. Shelves Cabinet A and Drawer B created', (await row('Cabinet A').count()) === 1 && (await row('Drawer B').count()) === 1)

async function drag(h, target) {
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
const back = () => page.getByRole('button', { name: 'Back', exact: true }).click()
const listHere = async () => page.locator('main li span.truncate.font-semibold').allTextContents()
async function moveTo(product, shelf) {
  await page.getByRole('button', { name: `Move ${product}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${shelf}`) }).click()
}

// 6. send supplies to a shelf with Move
await row('Not assigned').click()
await moveTo('16g IV catheter', 'Cabinet A')
await moveTo('Adult nasal cannula', 'Cabinet A')
await moveTo('18g IV catheter', 'Drawer B')
await moveTo('Zofran (ondansetron) 4 mg/2 mL', 'Drawer B')
await back()
await row('Cabinet A').click()
let A = await listHere()
await back()
await row('Drawer B').click()
const B = await listHere()
await back()
check('6. Move supplies to another shelf', A.includes('16g IV catheter') && A.includes('Adult nasal cannula') && B.includes('18g IV catheter') && B.includes('Zofran (ondansetron) 4 mg/2 mL'), JSON.stringify({ A, B }))

// 7. drag to reorder within a shelf: move the second to the top
await row('Cabinet A').click()
const second = A[1]
const handles = page.locator('main li [aria-label="Drag to reorder"]')
await drag(handles.nth(1), handles.nth(0))
const A2 = await listHere()
check('7. Drag supplies into order on a shelf', A2[0] === second, JSON.stringify(A2))
await page.screenshot({ path: `${shots}/02-layout-editor.png`, fullPage: true })
// drag shelves into order too
await back()
await drag(page.locator('main [aria-label="Drag to reorder"]').nth(1), page.locator('main [aria-label="Drag to reorder"]').nth(0))
const shelfOrder = await page.locator('main ul .text-lg.font-bold').allTextContents()
check('7b. Drag shelves into order', shelfOrder[0] === 'Drawer B' && shelfOrder[1] === 'Cabinet A', shelfOrder.join(','))
await page.screenshot({ path: `${shots}/02b-layout-shelves.png` })

// 8. save, reopen
await page.getByRole('button', { name: 'Save layout' }).click()
await page.waitForTimeout(500) // let the app save before reloading
await page.reload()
await page.getByRole('button', { name: 'Edit layout' }).click()
await row('Cabinet A').click()
const A3 = await listHere()
check('8. Layout saved and reopened', JSON.stringify(A3) === JSON.stringify(A2) && (await page.locator('main ul .text-lg.font-bold').count()) === 0, JSON.stringify(A3))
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
await page.getByRole('button', { name: /Continue/ }).click()
await page.getByRole('button', { name: 'Scan drugs' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
await page.getByRole('button', { name: /Bin: 16g IV catheter/ }).click()
await page.getByText('Quantity to transfer').waitFor()
check('10. Scanning the bin barcode shows product, available, destination', (await page.getByText('Available at Main Closet').count()) === 1)
await page.getByRole('button', { name: '5', exact: true }).click()
check('11. Selected five catheters', (await page.getByLabel('Quantity').inputValue()) === '5')
await page.screenshot({ path: `${shots}/04-bulk-qty.png` })
await page.getByRole('button', { name: 'Add to transfer' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
// Plain manufacturer barcode (no date in it): pop-up asks for the expiration on the label (owner 2026-12-06)
const before = await page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).items.filter((i) => i.productId === 'prod-zofran' && i.locationId === 'loc-main').sort((a, b) => a.expiration.localeCompare(b.expiration)))
await page.getByRole('button', { name: /Vial barcode: Zofran/ }).click()
await page.getByLabel('Expiration month').waitFor()
check('14a. Vial barcode asks for the expiration on the label (nothing picked, lot optional)', (await page.getByLabel('Expiration month').inputValue()) === '' && (await page.getByRole('button', { name: 'Add vial' }).isDisabled()))
await setExp(page, before[0].expiration)
await page.getByRole('button', { name: 'Add vial' }).click()
// 2D code on the vial carries its date: added straight away, no question
await page.getByRole('button', { name: 'Simulate' }).click()
await page.getByRole('button', { name: /Vial 2D code: Epinephrine.*lot EP-DEMO-2210/ }).click()
await page.waitForTimeout(200)
check('14b. 2D code with a date adds the vial without asking', (await page.getByLabel('Expiration month').count()) === 0)
await page.getByRole('button', { name: 'Done scanning' }).click()
await page.screenshot({ path: `${shots}/05-transfer-list.png`, fullPage: true })
check('Scanned vials already have their date: straight to review', (await page.getByRole('button', { name: /Continue: scan/ }).count()) === 0 && (await page.getByRole('button', { name: /Review transfer/ }).count()) === 1)
await page.getByRole('button', { name: /Review transfer/ }).click()
await page.getByRole('button', { name: 'Complete transfer' }).click()
await page.getByRole('heading', { name: 'Transfer complete' }).waitFor()
await page.screenshot({ path: `${shots}/06-transfer-complete.png` })
const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).stock.filter((s) => s.productId === 'prod-iv16').map((s) => [s.locationId, s.qty]))
const q = Object.fromEntries(st)
check('12-13. Main Closet 95, M101 5', q['loc-main'] === 95 && q['loc-m101'] === 5, JSON.stringify(q))
const moved = await page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')).items.filter((i) => i.productId === 'prod-zofran' && i.locationId === 'loc-m101'))
const after = moved[0]
const zofranUid = after?.uid
check('14-16. One Zofran vial moved with the expiration typed from the label', moved.length === 1 && after.expiration === before[0].expiration && before.some((b) => b.id === after.id), `lot ${after?.lot} exp ${after?.expiration}`)

// 17b. same vial cannot be transferred again from Main Closet
await page.getByRole('button', { name: 'Close transfer summary' }).click()
check('Tapping the check mark closes the summary, leaving Back', (await page.getByRole('heading', { name: 'Transfer complete' }).count()) === 0 && (await page.getByRole('button', { name: 'Back' }).count()) === 1)
check('Transfer complete: only a Back button (no Another / New / View buttons)', (await page.getByRole('button', { name: /Another |New transfer|View M101/ }).count()) === 0)
await page.getByRole('button', { name: 'Back' }).click()
await page.getByRole('button', { name: 'Transfer from here' }).click()
await page.locator('main button', { hasText: 'M101' }).nth(1).click()
await page.getByRole('button', { name: /Continue/ }).click()
await page.getByRole('button', { name: 'Scan drugs' }).click()
await page.getByRole('button', { name: 'Type / scanner' }).click()
await page.getByPlaceholder('Scan or type a barcode…').fill(zofranUid)
await page.keyboard.press('Enter')
await page.getByText(`${zofranUid} is at M101`).waitFor()
check('17b. Same vial (optional unit label) cannot be transferred twice', true)
await page.getByRole('button', { name: 'Done scanning' }).click()

// 18. persistence after closing and reopening
await page.waitForTimeout(500) // let the app finish saving
await page.close()
const p2 = await ctx.newPage()
await p2.goto(url.split('#')[0] + '#loc-loc-m101')
// file:// pages sometimes lose the saved sign-in when a page closes (test browser only): sign in again without resetting data
if (!(await p2.locator('main').waitFor({ timeout: 5000 }).then(() => true, () => false))) await signIn(p2, 'Administrator')
await p2.getByText('16g IV catheter').first().waitFor()
const m101 = await p2.locator('main').textContent()
check('18. Data persists after reopening', m101.includes('16g IV catheter') && m101.includes('Zofran'))
await p2.screenshot({ path: `${shots}/07-m101.png`, fullPage: true })

// role rule: Firefighter / Paramedics may only transfer from a station closet to a MICU
await signIn(p2, 'Firefighter / Paramedic')
await p2.goto(url.split('#')[0] + '#inv-loc-main')
await p2.getByRole('heading', { name: 'Main Inventory' }).waitFor()
check('Medic: no "Transfer from here" at Main Inventory', (await p2.getByRole('button', { name: 'Transfer from here' }).count()) === 0)
await p2.goto(url.split('#')[0] + '#inv-loc-st1')
await p2.getByRole('heading', { name: 'Station 1' }).waitFor()
check('Medic: "Transfer from here" at Station 1', (await p2.getByRole('button', { name: 'Transfer from here' }).count()) === 1)
await p2.screenshot({ path: `${shots}/10-medic-station-transfer.png` })
// FTO can transfer, but not out of the Main Closet (restricted stockroom)
await signIn(p2, 'FTO')
await p2.goto(url.split('#')[0] + '#transfers')
const fromMain = p2.locator('main button', { hasText: 'Main Closet' }).first()
const fromM101 = p2.locator('main button', { hasText: 'M101' }).first()
check('FTO: Main Closet locked as origin, M101 allowed', (await fromMain.isDisabled()) && !(await fromM101.isDisabled()) && (await fromMain.textContent()).includes('Supply managers only'))
await signIn(p2, 'Administrator')

// mobile + dark mode screenshots
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await phone.addInitScript(() => localStorage.setItem('ems-inventory:fixture', '1')) // tests run on the 5-supply test data (domain/fixture.ts)
const mp = await phone.newPage()
await mp.goto(url.split('#')[0] + '#inventory')
await mp.screenshot({ path: `${shots}/00b-phone-login.png` })
await signIn(mp, 'Administrator')
await mp.getByRole('heading', { name: 'Inventory' }).waitFor()
await mp.screenshot({ path: `${shots}/08-phone-inventory.png` })
await mp.goto(url.split('#')[0] + '#inv-loc-main')
await mp.getByRole('heading', { name: 'Main Inventory' }).waitFor()
await mp.screenshot({ path: `${shots}/08b-phone-main-inventory.png` })
check('Phone: no sideways scrolling', (await mp.evaluate(() => document.documentElement.scrollWidth)) <= 390)
await mp.getByRole('button', { name: 'Toggle dark mode' }).click()
await mp.screenshot({ path: `${shots}/09-phone-dark.png` })

check('No JavaScript errors', errors.length === 0, errors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
