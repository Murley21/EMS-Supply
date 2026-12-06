// Browser check of the department's REAL supply lists (M102 + Station 2), not the test data set.
// Usage: npm run build:single && node tests/reallists.e2e.mjs [url]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const url = process.argv[2] ?? pathToFileURL(path.resolve('dist/index.html')).href
const shots = path.resolve('tests/screenshots')
mkdirSync(shots, { recursive: true })
const results = []
const check = (name, ok, info = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : info}`) }
const errors = []
const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(url)
await page.getByLabel('Your name').selectOption({ label: 'Riley Medic — Firefighter / Paramedic' })
await page.getByLabel('PIN').fill('3333')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.locator('main').waitFor()
const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('ems-inventory:db:v1')))
let s = await db()
check('The 5 old demo supplies are gone', !s.products.some((p) => ['Adult nasal cannula', '16g IV catheter', '18g IV catheter'].includes(p.name)), s.products.length)
check('Only M102 and Station 2 hold supplies', [...new Set(s.stock.map((x) => x.locationId))].sort().join() === 'loc-m102,loc-st2')

// M102 checkoff follows the compartments
await page.goto(url + '#checkoff-loc-m102')
await page.getByRole('heading', { name: 'M102 checkoff' }).waitFor()
const areaBtns = await page.locator('main li button .text-xl').allTextContents()
check('M102 checkoff opens on 4 areas: Inside, Outside, Red Bag, Monitor', areaBtns.join() === 'Inside,Outside,Red Bag,Monitor', areaBtns.join(' | '))
check('No "also in other places" text', (await page.getByText(/other place/).count()) === 0)
check('Expired Zofran on M102 for practice', (await page.getByRole('button', { name: /Expiring Drugs/ }).innerText()).includes('1'))
check('No Set all on the area list', (await page.getByRole('button', { name: 'Set all to All present' }).count()) === 0)
await page.screenshot({ path: `${shots}/30-m102-areas.png` })
const area = (name) => page.locator('main li button').filter({ has: page.locator('.text-xl', { hasText: new RegExp(`^${name}$`) }) })
const comp = (name) => page.locator('main li button').filter({ has: page.locator('.text-lg', { hasText: new RegExp(`^${name.replace(/[()]/g, '\\$&')}$`) }) })
const back = () => page.getByRole('button', { name: 'Back', exact: true }).click()
await area('Inside').click()
await page.getByRole('heading', { name: 'Inside' }).waitFor()
const comps = await page.locator('main li button .text-lg').allTextContents()
check('Inside lists its compartments in truck order (Cabinet A, Cabinet B …), no Red Bag pockets', comps[0] === 'Cabinet A' && comps[1] === 'Cabinet B' && !comps.some((c) => c.includes('Pocket')), comps.slice(0, 4).join(' | '))
check('No Set all on the compartment list', (await page.getByRole('button', { name: 'Set all to All present' }).count()) === 0)
await page.screenshot({ path: `${shots}/31-m102-inside.png` })
await comp('Cabinet B').click()
await page.getByRole('heading', { name: 'Cabinet B' }).waitFor()
check('Cabinet B page shows only its supplies', (await page.getByLabel('IV Catheter 18G count').count()) === 1 && (await page.getByLabel('Atropine count').count()) === 0)
await page.getByRole('button', { name: 'Set all to All present' }).click()
check('Set all on a compartment page fills only that compartment', (await page.getByRole('button', { name: /^Next: / }).count()) === 1)
await page.screenshot({ path: `${shots}/32-m102-cabinet-b.png` })
await back()
check('Back returns to the Inside list; Cabinet B shows checked', (await comp('Cabinet B').innerText()).includes('14/14 checked'))
await comp('Cabinet A').click()
check('Cabinet A (no expiring drugs) has no Expiring Drugs button', (await page.getByRole('button', { name: /Expiring Drugs/ }).count()) === 0)
await back()
await comp('Drug Box').click()
check('Drug Box (expired Zofran) has the Expiring Drugs button', (await page.getByRole('button', { name: /Expiring Drugs/ }).count()) === 1)
await back(); await back()
check('Back again returns to the 4 areas', (await area('Red Bag').count()) === 1)
await area('Monitor').click()
check('Monitor (one compartment) opens straight to its supplies', (await page.getByRole('button', { name: 'Set all to All present' }).count()) === 1)
await back()
// every compartment: Set all + Next walks through all areas, then the Red Bag IV cell is short 2 of 18G
await area('Inside').click()
await comp('Cabinet A').click()
let crossed = false
for (let k = 0; k < 40; k++) {
  await page.getByRole('button', { name: 'Set all to All present' }).click()
  const next = page.getByRole('button', { name: /^Next: / })
  if (!(await next.count())) break
  if ((await next.innerText()).includes('Outside —')) crossed = true
  await next.click()
}
check('Next moves on from Inside to Outside (says so)', crossed)
await page.getByRole('button', { name: /All compartments checked/ }).click()
check('All 4 areas show checked', (await area('Red Bag').innerText()).includes('checked') && (await page.locator('main li button .text-xl').count()) === 4)
await area('Red Bag').click()
await comp('F) Inside IV Cell').click()
await page.getByLabel('IV Catheter 18G count').fill('0')
await back()
check('A compartment with a problem shows an issue on the list', (await comp('F) Inside IV Cell').innerText()).includes('1 issue'))
await back()
check('…and on its area', (await area('Red Bag').innerText()).includes('1 issue'))
await page.getByRole('button', { name: 'Submit request' }).click()
const dialog = page.getByRole('dialog')
check('Short compartment shows with its compartment name', (await dialog.getByText('IV Catheter 18G (Red Bag — F) Inside IV Cell)').count()) === 1)
const reqRow = dialog.locator('li', { hasText: 'IV Catheter 18G' }).filter({ has: page.getByLabel('Quantity requested') })
check('Request asks for the 2 missing 18G caths', (await reqRow.getByLabel('Quantity requested').inputValue()) === '2')
await page.screenshot({ path: `${shots}/32-m102-request.png` })
await page.keyboard.press('Escape')

// Station 2 shelves
await page.goto(url + '#inv-loc-st2')
await page.getByText('Prefilled Saline Syringe').first().waitFor()
check('Station 2 lists its real supplies', (await page.getByText('Zofran ODT').count()) >= 1)
const st2Rows = await page.locator('main ul > li').allInnerTexts()
check('Station 2 is grouped by shelf in the sheet order: Closet 1 · Shelf 1 first, Backboard Straps at Location A', st2Rows[0] === 'Closet 1 · Shelf 1' && st2Rows[1].startsWith('Backboard Straps') && st2Rows[1].includes('Location A'), st2Rows.slice(0, 2).join(' | '))
const st2Heads = st2Rows.filter((t) => /^Closet \d+ · Shelf \d+$/.test(t))
check('Each shelf heading appears once, in order', st2Heads.length === new Set(st2Heads).size && st2Heads[1] === 'Closet 1 · Shelf 2', st2Heads.slice(0, 4).join(' | '))
await page.screenshot({ path: `${shots}/33-station2.png` })
await page.getByRole('button', { name: 'Manual count' }).first().click()
await page.getByRole('heading', { name: /Manual count/ }).waitFor()
check('Manual count of Station 2 goes shelf by shelf', (await page.locator('main ul > li').first().innerText()) === 'Closet 1 · Shelf 1')
await page.screenshot({ path: `${shots}/34-station2-count.png` })

check('No JavaScript errors', errors.length === 0, errors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
