// Browser tests for Receiving and Daily Checkoffs.
// Usage: npm run build:single && node tests/phase2.e2e.mjs [url]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const url = (process.argv[2] ?? pathToFileURL(path.resolve('dist/index.html')).href).split('#')[0]
const shots = path.resolve('tests/screenshots')
mkdirSync(shots, { recursive: true })

// Sign in through the login screen (signs out first if someone is signed in).
async function signIn(pg, label) {
  const out = pg.getByRole('button', { name: 'Sign out' })
  if (await out.first().isVisible().catch(() => false)) await out.first().click()
  await pg.getByLabel('Role').selectOption({ label })
  await pg.getByRole('button', { name: 'Sign in' }).click()
  await pg.getByRole('button', { name: 'Sign in' }).waitFor({ state: 'detached' })
}
const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`) }

const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url)
await page.evaluate(() => localStorage.clear())
await page.reload()
await signIn(page, 'Administrator')
await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')))
const onHand = (s, loc, pid) => s.products.find((p) => p.id === pid).tracking === 'bulk'
  ? (s.stock.find((x) => x.locationId === loc && x.productId === pid)?.qty ?? 0)
  : s.items.filter((i) => i.locationId === loc && i.productId === pid && i.status === 'in_stock').length
const LABEL = { 'emp-admin': 'Administrator', 'emp-sup': 'FTO', 'emp-medic': 'Firefighter / Paramedic', 'emp-supply': 'Administrator' }
const asUser = (id) => signIn(page, LABEL[id])
const modal = () => page.getByRole('dialog')

// ---------------------------------------------------------------- receiving
await page.goto(url + '#receiving')
await page.getByRole('button', { name: 'Add without scanning' }).click()
await modal().getByRole('button', { name: /Adult nasal cannula/ }).click()
await modal().getByRole('button', { name: '50', exact: true }).click()
await modal().getByRole('button', { name: 'Add to shipment' }).click()

await page.getByRole('button', { name: 'Add without scanning' }).click()
await modal().getByRole('button', { name: /Zofran/ }).click()
await modal().locator('input').nth(0).fill('ZF-TEST-9')
await modal().locator('input[type=date]').fill('2028-05-31')
await modal().getByRole('button', { name: '5', exact: true }).click()
await modal().getByRole('button', { name: 'Add 5 units' }).click()

await page.getByRole('button', { name: /More units of Zofran/ }).click()
const reusedLot = await modal().locator('input').nth(0).inputValue()
const reusedExp = await modal().locator('input[type=date]').inputValue()
check('Receiving reuses lot and expiration for the next batch', reusedLot === 'ZF-TEST-9' && reusedExp === '2028-05-31', `${reusedLot} ${reusedExp}`)
await modal().getByRole('button', { name: 'Add 1 unit' }).click()

// GS1 DataMatrix for an unknown product code → assign to Zofran → lot/exp/serial auto-filled
await page.getByRole('button', { name: 'Scan incoming item' }).click()
await page.getByPlaceholder('Scan or type a barcode…').fill('(01)00312345678906(17)290131(10)GS1LOT(21)SN0042')
await page.keyboard.press('Enter')
await page.getByText('Unknown barcode').waitFor()
await modal().getByRole('button', { name: /Zofran/ }).click()
await page.getByText('SN SN0042').first().waitFor()
check('GS1 barcode fills lot, expiration and serial', (await page.locator('main').textContent()).includes('Lot GS1LOT'))
await page.screenshot({ path: `${shots}/11-receiving.png`, fullPage: true })
await page.getByRole('button', { name: /Complete receiving/ }).click()
await page.getByRole('heading', { name: 'Shipment received' }).waitFor()
check('No extra labels required for medications', (await page.locator('.print-area img').count()) === 0 && (await page.getByText('no extra labels needed').count()) === 1)
await page.getByRole('button', { name: /Optional: our own QR labels/ }).click()
const labels = await page.locator('.print-area img').count()
check('Optional QR labels still available (7 units)', labels === 7, `labels=${labels}`)
await page.screenshot({ path: `${shots}/12-labels.png`, fullPage: true })
let s = await db()
check('Main Closet: nasal cannula 100, Zofran 37', onHand(s, 'loc-main', 'prod-nc') === 100 && onHand(s, 'loc-main', 'prod-zofran') === 37)
const sn = s.items.find((i) => i.serial === 'SN0042')
check('Serialized unit stored with its GS1 data', sn?.lot === 'GS1LOT' && sn?.expiration === '2029-01-31')

// paramedic cannot receive
await asUser('emp-medic')
check('Paramedic cannot receive', (await page.getByText('Receiving is done by supply managers').count()) === 1)
await asUser('emp-admin')

// ---------------------------------------------------------------- stock M101 for the checkoff
await page.goto(url + '#transfers')
await page.locator('main button', { hasText: 'Main Closet' }).first().click()
await page.locator('main button', { hasText: 'M101' }).nth(1).click()
await page.getByRole('button', { name: /Continue/ }).click()
await page.getByRole('button', { name: 'Add supplies' }).click()
await modal().getByRole('button', { name: /16g IV catheter/ }).click()
await modal().getByRole('button', { name: '5', exact: true }).click()
await modal().getByRole('button', { name: 'Add to transfer' }).click()
await page.getByRole('button', { name: 'Simulate' }).click()
await page.getByRole('button', { name: /Vial barcode: Epinephrine/ }).click()
await page.getByRole('dialog').getByRole('button', { name: /^Lot EP-DEMO-1093/ }).click()
await page.getByLabel('Quantity').fill('2')
await page.getByRole('button', { name: 'Add to transfer' }).click()
await page.getByRole('button', { name: 'Done scanning' }).click()
await page.getByRole('button', { name: /Review transfer/ }).click()
await page.getByRole('button', { name: 'Complete transfer' }).click()
await page.getByRole('heading', { name: 'Transfer complete' }).waitFor()

// ---------------------------------------------------------------- checkoff as paramedic
await asUser('emp-medic')
await page.goto(url + '#checkoffs')
const m101 = page.locator('main .rounded-2xl', { has: page.getByText('M101', { exact: true }) }).first()
await m101.getByRole('button', { name: 'Start checkoff' }).click()
await page.getByRole('heading', { name: 'M101 checkoff' }).waitFor()
await page.locator('main li', { hasText: '16g IV catheter' }).getByRole('button', { name: 'All present' }).click()
check('All present sets the count to par', (await page.getByLabel('16g IV catheter count').inputValue()) === '5')
check('No scanning on the checkoff', (await page.getByRole('button', { name: /Scan/ }).count()) === 0)
const epiRow = page.locator('main li', { hasText: 'Epinephrine' })
check('Medication par is 2', (await epiRow.textContent()).includes('Par 2'))
check('Expired vials on the truck are flagged', (await epiRow.textContent()).includes('EXPIRED'))
await epiRow.getByRole('button', { name: 'All present' }).click()
await page.getByLabel(/Zofran.* count/).fill('0')
check('No equipment readiness section', (await page.getByText('Equipment readiness').count()) === 0)
const supplies = ['16g IV catheter', '18g IV catheter', 'Adult nasal cannula', 'Zofran', 'Epinephrine']
const txt = await page.locator('main').textContent()
check('Checkoff lists exactly the 5 supplies', supplies.every((x) => txt.includes(x)) && (await page.locator('main li[data-unchecked], main li').filter({ has: page.locator('.font-semibold') }).count()) >= 5)
await page.getByLabel('18g IV catheter count').fill('0')
await page.getByLabel('Adult nasal cannula count').fill('0')
for (let i = 0; i < 2; i++) await page.locator('main li', { hasText: 'Adult nasal cannula' }).getByRole('button', { name: 'Fewer' }).click()
check('Count can go negative to request extra', (await page.getByLabel('Adult nasal cannula count').inputValue()) === '-2' && (await page.getByText('Requests 7 (2 extra above par)').count()) === 1)
await page.screenshot({ path: `${shots}/13-checkoff.png`, fullPage: true })
await page.getByRole('button', { name: 'Submit request' }).click()
await page.screenshot({ path: `${shots}/14-checkoff-sign.png` })
check('No notes or signature on the request form', (await modal().getByText('Signature').count()) === 0 && (await modal().getByText('Notes').count()) === 0)
check('Must choose a closet before submitting', await modal().getByRole('button', { name: 'Submit request' }).isDisabled())
await modal().getByRole('radio', { name: /Station 1/ }).click()
await page.screenshot({ path: `${shots}/14b-checkoff-request-from.png` })
await modal().getByRole('button', { name: 'Submit request' }).click()
const confirmBox = page.getByRole('dialog').filter({ hasText: 'Confirm supply request' })
await confirmBox.waitFor()
const ct = await confirmBox.textContent()
await page.screenshot({ path: `${shots}/14c-confirm-request.png` })
check('Popup confirms FROM Station 1 TO M101, no item list', ct.includes('FROM') && ct.includes('Station 1') && ct.includes('TO') && ct.includes('M101') && !ct.includes('Nasal') && !ct.includes('catheter'))
const vh = page.viewportSize().height
const box = await confirmBox.boundingBox()
check('Confirmation popup is centered on screen', Math.abs(box.y + box.height / 2 - vh / 2) < 40, JSON.stringify(box))
await confirmBox.getByRole('button', { name: 'Yes, submit' }).click()
await page.getByRole('heading', { name: 'Daily Checkoffs' }).waitFor()
s = await db()
const c = s.checkoffs[0]
check('Checkoff saved with employee and time', c?.signature === 'Riley Medic' && c.employeeId === 'emp-medic' && !!c.completedAt)
check('Checklist followed layout and scored lines', c.lines.length === 5 && c.equipment.length === 0 && c.lines.find((l) => l.productId === 'prod-iv16').status === 'ok' && c.lines.find((l) => l.productId === 'prod-epi').status === 'expired', JSON.stringify(c.lines.map((l) => [l.productId, l.status, l.found])))
const rq = s.replenishments[0]
check('One supply request from Station 1: supplies to par 5, drugs to par 2, nasal cannula 7 (count −2)', s.replenishments.length === 1 && rq.sourceLocationId === 'loc-st1' && rq.lines.find((l) => l.productId === 'prod-epi')?.qty === 2 && rq.lines.find((l) => l.productId === 'prod-zofran')?.qty === 2 && rq.lines.find((l) => l.productId === 'prod-iv18')?.qty === 5 && rq.lines.find((l) => l.productId === 'prod-nc')?.qty === 7 && !rq.lines.some((l) => l.productId === 'prod-iv16'), JSON.stringify(rq?.lines))
check('M101 shows done today', (await m101.getByText(/^Done/).count()) === 1)

// supply manager fills the request
await asUser('emp-supply')
check('Request shows the chosen closet', (await page.getByText('requests from').first().textContent()) !== null && (await page.getByRole('button', { name: 'Transfer from Station 1' }).count()) === 1)
await page.getByRole('button', { name: 'Mark filled' }).click()
s = await db()
check('Supply manager marks request filled', s.replenishments[0].status === 'filled')
await page.screenshot({ path: `${shots}/15-checkoffs-overview.png`, fullPage: true })

// ---------------------------------------------------------------- Rooms / Units
await asUser('emp-admin')
check('Rooms / Units is not in the menu', (await page.locator('aside nav').getByText('Rooms / Units').count()) === 0)
await page.locator('aside nav').getByText('Administration').click()
await page.getByRole('button', { name: 'Open Rooms / Units' }).click()
await page.getByRole('heading', { name: 'Rooms / Units' }).waitFor()
const ut = await page.locator('main').textContent()
check('Rooms / Units lists supply rooms and MICUs', ['Supply rooms', 'Units (MICUs)', 'Main Closet', 'Station 1', 'Station 2', 'M101', 'M102', 'M103'].every((x) => ut.includes(x)))
await page.getByRole('button', { name: 'Add unit' }).click()
await modal().getByPlaceholder('e.g. M104').fill('M104')
await modal().getByRole('button', { name: 'Save' }).click()
await page.locator('main li', { hasText: 'M104' }).waitFor()
s = await db()
check('New MICU can be added', s.locations.some((l) => l.name === 'M104' && l.kind === 'ambulance'))

// ---------------------------------------------------------------- Copy layout: MICUs only
await page.goto(url + '#layout-loc-main')
await page.getByRole('button', { name: 'Add Section' }).waitFor()
check('No "Copy layout from" on a supply closet', (await page.getByRole('button', { name: /Copy layout from/ }).count()) === 0)
await page.goto(url + '#layout-loc-m102')
await page.getByRole('button', { name: /Copy layout from/ }).click()
const opts = await page.getByRole('dialog').getByRole('button').allTextContents()
check('MICU can copy layout from other MICUs only', opts.some((t) => t.includes('M101')) && !opts.some((t) => t.includes('Main Closet') || t.includes('Station')), opts.join(','))
await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

// ---------------------------------------------------------------- Manual count (Station closets)
await page.goto(url + '#inv-loc-st1')
await signIn(page, 'Administrator')
await page.getByRole('heading', { name: 'Station 1', exact: true }).waitFor()
check('Station 1 shows reorder and par', (await page.locator('main li', { hasText: 'Adult nasal cannula' }).textContent()).includes('Reorder 10 · Par 20'))
await page.locator('main li', { hasText: 'Adult nasal cannula' }).getByRole('button').first().click()
await modal().getByLabel(/^Par/).fill('25')
await modal().getByRole('button', { name: 'Save reorder / par' }).click()
await page.getByRole('button', { name: 'Close' }).click()
s = await db()
check('Administrator can change a station par', s.stock.find((x) => x.locationId === 'loc-st1' && x.productId === 'prod-nc')?.max === 25)
await signIn(page, 'Firefighter / Paramedic')
await page.goto(url + '#inv-loc-main')
await page.getByRole('heading', { name: 'Main Inventory', exact: true }).waitFor()
check('Medic sees Manual count on Main Inventory', (await page.getByRole('button', { name: 'Manual count' }).count()) === 1)
check('No "Shelf layout" button on the supply list', (await page.getByRole('button', { name: 'Shelf layout' }).count()) === 0)
await page.goto(url + '#inv-loc-st1')
await page.getByRole('button', { name: 'Manual count' }).click()
await page.getByRole('heading', { name: 'Manual count: Station 1' }).waitFor()
await page.getByLabel('Adult nasal cannula count').fill('4')
await page.getByRole('button', { name: 'Save count' }).click()
await page.getByRole('dialog').getByRole('button', { name: 'Yes, save' }).click()
await page.getByRole('heading', { name: 'Station 1', exact: true }).waitFor()
s = await db()
check('Medic manual count updates Station 1', s.stock.find((x) => x.locationId === 'loc-st1' && x.productId === 'prod-nc')?.qty === 4)
check('Manual count is recorded', s.transactions.some((t) => t.reason === 'Manual count' && t.employeeId === 'emp-medic'))
await page.screenshot({ path: `${shots}/17-after-manual-count.png` })

// phone view of a checkoff
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
const mp = await phone.newPage()
await mp.goto(url + '#checkoff-loc-m102')
await signIn(mp, 'Firefighter / Paramedic')
await mp.getByRole('heading', { name: 'M102 checkoff' }).waitFor()
await mp.screenshot({ path: `${shots}/16-phone-checkoff.png` })
check('No page wider than phone screen', (await mp.evaluate(() => document.documentElement.scrollWidth)) <= 390)

check('No JavaScript errors', errors.length === 0, errors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
