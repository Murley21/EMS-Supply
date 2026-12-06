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
const heads = await page.locator('main h2').allTextContents()
check('M102 checkoff starts with Cabinet A, Cabinet B and has the Red Bag pockets', heads[0] === 'Cabinet A' && heads[1] === 'Cabinet B' && heads.some((h) => h.startsWith('Red Bag — G) Inside Medicine Cell')), heads.slice(0, 4).join(' | '))
check('18G caths appear in 3 compartments (par 5, 3, 2)', (await page.getByLabel('IV Catheter 18G count').count()) === 3 && (await page.getByText(/also in 2 other places/).count()) >= 3)
check('Expired Zofran on M102 for practice', (await page.getByRole('button', { name: /Expiring Drugs/ }).innerText()).includes('1'))
await page.screenshot({ path: `${shots}/30-m102-checkoff.png` })
await page.getByRole('button', { name: 'Set all to All present' }).click()
// Red Bag IV cell is short 2 of 18G
const red18 = page.getByLabel('IV Catheter 18G count').nth(2)
await red18.fill('0')
await page.getByRole('button', { name: 'Submit request' }).click()
const dialog = page.getByRole('dialog')
check('Short compartment shows with its compartment name', (await dialog.getByText('IV Catheter 18G (Red Bag — F) Inside IV Cell)').count()) === 1)
const reqRow = dialog.locator('li', { hasText: 'IV Catheter 18G' }).filter({ has: page.getByLabel('Quantity requested') })
check('Request asks for the 2 missing 18G caths', (await reqRow.getByLabel('Quantity requested').inputValue()) === '2')
await page.screenshot({ path: `${shots}/31-m102-request.png` })
await page.keyboard.press('Escape')

// Station 2 shelves
await page.goto(url + '#inv-loc-st2')
await page.getByText('Prefilled Saline Syringe').first().waitFor()
check('Station 2 lists its real supplies', (await page.getByText('Zofran ODT').count()) >= 1)
await page.screenshot({ path: `${shots}/32-station2.png` })

check('No JavaScript errors', errors.length === 0, errors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
