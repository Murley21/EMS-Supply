// AUTOMATED TESTS ONLY: the original 5 fictional supplies (2 IV catheters, nasal cannula, Zofran,
// Epi), stocked in Main Closet. The business-rule tests and browser tests run on this small, fixed
// data set; the app itself uses the department's real lists (seed.ts). The browser tests switch to
// it with localStorage 'ems-inventory:fixture' = '1' (store.ts).
import { needsReplacing } from './checkoff'
import { createNarcoticsSeed } from './narcotics'
import { transfer } from './ops'
import { DEMO_PINS, pinHash } from './pin'
import { itemsAt } from './queries'
import { requestRestockNow, saveRestockSettings } from './schedule'
import { applyDemoPar, applyDemoStationPar, DEFAULT_AMBULANCE_EQUIPMENT, DEMO_FDA_KEYS, defaultCheckMode, REAL_SUPPLY_LISTS, SCHEMA_VERSION } from './seed'
import { TRAINING_DATA_VERSION } from './training'
import type { DbState, ID, Item, Location, Product, Stock } from './types'
import { addDays, newId, newItemUid, todayLocal } from './util'

export const FIXTURE = 'test-fixture'
const DEPT = 'dept-demo'

function product(p: Partial<Product> & Pick<Product, 'id' | 'name' | 'category' | 'tracking'>): Product {
  return {
    departmentId: DEPT,
    manufacturer: '',
    manufacturerPart: '',
    vendor: 'Bound Tree Medical',
    vendorItem: '',
    barcode: '',
    barcodeAliases: [],
    photo: null,
    unitCost: 0,
    packageQty: 1,
    caseQty: 1,
    trackExpiration: p.tracking === 'individual',
    trackLot: p.tracking === 'individual',
    controlled: false,
    archived: false,
    ...p,
  }
}

export function createFixtureSeed(today = todayLocal()): DbState {
  const now = new Date().toISOString()
  const locations: Location[] = [
    ['loc-main', 'Main Closet', 'closet'],
    ['loc-st1', 'Station 1', 'closet'],
    ['loc-st2', 'Station 2', 'closet'],
    ['loc-m101', 'M101', 'ambulance'],
    ['loc-m102', 'M102', 'ambulance'],
    ['loc-m103', 'M103', 'ambulance'],
  ].map(([id, name, kind], i) => ({ id, name, kind: kind as Location['kind'], departmentId: DEPT, archived: false, restricted: id === 'loc-main', equipmentChecks: kind === 'ambulance' ? [...DEFAULT_AMBULANCE_EQUIPMENT] : [], sort: i }))

  const products: Product[] = [
    product({ id: 'prod-iv16', name: '16g IV catheter', category: 'IV supplies', tracking: 'bulk', manufacturer: 'Demo Medical Co.', manufacturerPart: 'DM-IV16', vendorItem: 'DEMO-1016', unitCost: 2.15, packageQty: 50, caseQty: 200 }),
    product({ id: 'prod-iv18', name: '18g IV catheter', category: 'IV supplies', tracking: 'bulk', manufacturer: 'Demo Medical Co.', manufacturerPart: 'DM-IV18', vendorItem: 'DEMO-1018', unitCost: 2.05, packageQty: 50, caseQty: 200 }),
    product({ id: 'prod-nc', name: 'Adult nasal cannula', category: 'Airway / oxygen', tracking: 'bulk', manufacturer: 'Demo Respiratory', manufacturerPart: 'DR-NC7', vendorItem: 'DEMO-2201', unitCost: 0.95, packageQty: 50, caseQty: 50 }),
    product({ id: 'prod-zofran', name: 'Zofran (ondansetron) 4 mg/2 mL', category: 'Medications', tracking: 'individual', manufacturer: 'Demo Pharma', manufacturerPart: 'DP-OND4', vendorItem: 'DEMO-5004', barcode: '200000001018', unitCost: 1.4, packageQty: 25, caseQty: 25, fdaKey: DEMO_FDA_KEYS['prod-zofran'] }),
    product({ id: 'prod-epi', name: 'Epinephrine 1 mg/10 mL syringe', category: 'Medications', tracking: 'individual', manufacturer: 'Demo Pharma', manufacturerPart: 'DP-EPI10', vendorItem: 'DEMO-5110', barcode: '200000002022', unitCost: 18.5, packageQty: 10, caseQty: 10, fdaKey: DEMO_FDA_KEYS['prod-epi'] }),
  ]

  const qty: Record<string, number> = { 'prod-iv16': 100, 'prod-iv18': 100, 'prod-nc': 50, 'prod-zofran': 0, 'prod-epi': 0 }
  const mins: Record<string, [number, number]> = { 'prod-iv16': [40, 150], 'prod-iv18': [40, 150], 'prod-nc': [20, 75], 'prod-zofran': [20, 50], 'prod-epi': [10, 30] }
  const stock: Stock[] = products.map((p, i) => ({
    id: `stk-main-${p.id}`,
    locationId: 'loc-main',
    productId: p.id,
    sectionId: null,
    sort: i,
    qty: qty[p.id],
    min: mins[p.id][0],
    max: mins[p.id][1],
    binBarcode: '',
    checkMode: defaultCheckMode(p),
  }))

  // Medication batches: [product, count, lot, days until expiration]
  // Dates are relative to today so the demo always shows a mix of states.
  const batches: [string, number, string, number][] = [
    ['prod-zofran', 15, 'ZF-DEMO-4471', 25],
    ['prod-zofran', 15, 'ZF-DEMO-5820', 300],
    ['prod-epi', 5, 'EP-DEMO-1093', -6],
    ['prod-epi', 15, 'EP-DEMO-2210', 75],
  ]
  const uids = new Set<string>()
  const items: Item[] = []
  for (const [productId, count, lot, days] of batches) {
    for (let i = 0; i < count; i++) {
      const uid = newItemUid(uids)
      uids.add(uid)
      items.push({
        id: `item-${uid}`,
        uid,
        productId,
        locationId: 'loc-main',
        status: 'in_stock',
        lot,
        expiration: addDays(today, days),
        serial: '',
        manufacturerBarcode: '',
        rfidEpc: null,
        receivedAt: now,
      })
    }
  }

  return applyDemoStationPar(applyDemoPar({
    schemaVersion: SCHEMA_VERSION,
    department: { id: DEPT, name: 'Demo Fire Rescue' },
    employees: [
      { id: 'emp-admin', departmentId: DEPT, name: 'Alex Admin', role: 'admin', active: true },
      { id: 'emp-supply', departmentId: DEPT, name: 'Sam Supply', role: 'supply_manager', active: true },
      { id: 'emp-sup', departmentId: DEPT, name: 'Pat Supervisor', role: 'supervisor', active: true },
      { id: 'emp-medic', departmentId: DEPT, name: 'Riley Medic', role: 'paramedic', active: true },
      { id: 'emp-medic2', departmentId: DEPT, name: 'Morgan Medic', role: 'paramedic', active: true },
      { id: 'emp-medic3', departmentId: DEPT, name: 'Drew Medic', role: 'paramedic', active: true },
      { id: 'emp-emt', departmentId: DEPT, name: 'Jordan EMT', role: 'emt', active: true },
      { id: 'emp-audit', departmentId: DEPT, name: 'Avery Auditor', role: 'auditor', active: true },
    ].map((e) => (DEMO_PINS[e.id] ? { ...e, pinHash: pinHash(e.id, DEMO_PINS[e.id]) } : e)) as DbState['employees'],
    narcotics: createNarcoticsSeed(today),
    locations,
    sections: [],
    products,
    stock,
    items,
    transactions: [],
    checkoffs: [],
    replenishments: [],
    migrations: ['demo-micu-par-5', 'demo-micu-drug-par-2', 'no-archive', 'demo-station-par', 'station-no-reorder', REAL_SUPPLY_LISTS, FIXTURE],
    noUnitSignIn: true, // the old automated tests predate signing in on a unit (owner 2026-12-08); tests/reallists.e2e.mjs checks it
    audit: [{ id: 'aud-seed', at: now, employeeId: 'emp-admin', action: 'data.seed', detail: 'Fictional demonstration data loaded' }],
  }))
}

export function createFixtureTraining(today = todayLocal()): DbState {
  let s = createFixtureSeed(today)
  const ADMIN = 'emp-admin'
  const vials = (pid: ID, n: number) => itemsAt(s, 'loc-main', pid).filter((u) => !needsReplacing(u.expiration, today)).slice(0, n).map((u) => u.id)
  const move = (to: ID, bulk: [ID, number][], itemIds: ID[]) => {
    s = transfer(s, { requestId: newId(), employeeId: ADMIN, fromLocationId: 'loc-main', toLocationId: to, bulk: bulk.map(([productId, qty]) => ({ productId, qty })), itemIds })
  }
  // Stations partly stocked (par: supplies 20, drugs 6)
  move('loc-st1', [['prod-iv16', 12], ['prod-iv18', 5], ['prod-nc', 8]], vials('prod-zofran', 2))
  move('loc-st2', [['prod-iv16', 18], ['prod-iv18', 20], ['prod-nc', 15]], vials('prod-epi', 3))
  // M101 has a few supplies on board for its checkoff
  move('loc-m101', [['prod-iv16', 5], ['prod-iv18', 5], ['prod-nc', 2]], [...vials('prod-zofran', 2), ...vials('prod-epi', 1)])
  // ...plus one EXPIRED Zofran on M101, to practice pulling expired drugs off a MICU (owner request 2026-12-06)
  const oldZofran = vials('prod-zofran', 1)[0]
  const vial = s.items.find((i) => i.id === oldZofran)!
  vial.lot = 'ZF-DEMO-0311'
  vial.expiration = addDays(today, -4)
  move('loc-m101', [], [oldZofran])

  // No checkoffs are done yet: every MICU starts "Not done today" (owner request 2026-12-06).

  // Scheduled restock every 14 days (next one in a week), count reminder due today; open requests now
  s = saveRestockSettings(s, ADMIN, {
    sameForAll: true,
    all: { restock: { on: true, everyDays: 14, start: addDays(today, -7) }, count: { on: true, everyDays: 14, start: today } },
    perLocation: {},
  })
  s = requestRestockNow(s, ADMIN, 'loc-st1')
  s = requestRestockNow(s, ADMIN, 'loc-st2')
  s.migrations = [...(s.migrations ?? []), TRAINING_DATA_VERSION, FIXTURE]
  s.audit.push({ id: newId(), at: new Date().toISOString(), employeeId: ADMIN, action: 'data.training', detail: 'Fresh training data loaded at sign-in' })
  return s
}
