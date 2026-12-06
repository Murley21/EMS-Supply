import type { CheckMode, DbState, Item, Location, Product, Stock } from './types'
import { addDays, newItemUid, todayLocal } from './util'
import { createNarcoticsSeed } from './narcotics'
import { DEMO_PINS, pinHash } from './pin'

// FICTIONAL demonstration data only. Lot numbers, dates and people are made up.
/** Fictional manufacturer barcodes (prefix 2 = in-house numbers, never a real product). */
/**
 * Real-drug identity of the demo drugs (FDA list, `drugKey` in ndc.ts): any manufacturer's
 * ondansetron 2 mg/mL 2 mL vial is "Zofran 4 mg/2 mL"; any epinephrine 0.1 mg/mL 10 mL syringe is the epi.
 */
export const DEMO_FDA_KEYS: Record<string, string> = {
  'prod-zofran': 'ondansetron 2mg/ml | 2ml vial',
  'prod-epi': 'epinephrine 0.1mg/ml | 10ml syringe',
}

export const DEMO_MED_BARCODES: Record<string, string> = { 'prod-zofran': '200000001018', 'prod-epi': '200000002022' }

export const SCHEMA_VERSION = 1

/** Equipment readiness checks were removed from checkoffs (owner decision 2026-12-04). */
export const DEFAULT_AMBULANCE_EQUIPMENT: string[] = []

export const defaultCheckMode = (p: Pick<Product, 'tracking'>): CheckMode => (p.tracking === 'individual' ? 'scan' : 'count')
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

/**
 * Demonstration par levels (owner request 2026-12-04): every supply on every MICU has par 5.
 * Below par counts as short on a checkoff and is suggested for restock; above par is fine.
 */
export const DEMO_MICU_PAR = 5
/** Medications (Zofran, Epi) carry par 2 on the MICUs (owner request 2026-12-05). */
export const DEMO_MICU_DRUG_PAR = 2
export function applyDemoPar(s: DbState): DbState {
  for (const loc of s.locations.filter((l) => l.kind === 'ambulance' && !l.archived)) {
    for (const p of s.products.filter((x) => !x.archived)) {
      let st = s.stock.find((x) => x.locationId === loc.id && x.productId === p.id)
      if (!st) {
        const sorts = s.stock.filter((x) => x.locationId === loc.id).map((x) => x.sort)
        st = { id: `st-${loc.id}-${p.id}`, locationId: loc.id, productId: p.id, sectionId: null, sort: sorts.length ? Math.max(...sorts) + 1 : 0, qty: 0, min: 0, max: 0, binBarcode: '', checkMode: defaultCheckMode(p) }
        s.stock.push(st)
      }
      const par = p.tracking === 'individual' ? DEMO_MICU_DRUG_PAR : DEMO_MICU_PAR
      st.min = par
      st.max = par
    }
  }
  return s
}

/** Demo reorder point / par for the Station 1 and Station 2 supply closets (owner request 2026-12-05). */
// Station closets have NO reorder number: every scheduled restock brings them back up to par (owner 2026-12-05).
export const DEMO_STATION = { supply: { reorder: 0, par: 20 }, drug: { reorder: 0, par: 6 } }

/**
 * Stocks every product at Station 1 / Station 2 and gives it a demo reorder point and par.
 * Never overwrites numbers someone already set; never changes quantities.
 */
export function applyDemoStationPar(s: DbState): DbState {
  for (const loc of s.locations.filter((l) => (l.id === 'loc-st1' || l.id === 'loc-st2') && !l.archived)) {
    for (const p of s.products.filter((x) => !x.archived)) {
      let st = s.stock.find((x) => x.locationId === loc.id && x.productId === p.id)
      if (!st) {
        const sorts = s.stock.filter((x) => x.locationId === loc.id).map((x) => x.sort)
        st = { id: `st-${loc.id}-${p.id}`, locationId: loc.id, productId: p.id, sectionId: null, sort: sorts.length ? Math.max(...sorts) + 1 : 0, qty: 0, min: 0, max: 0, binBarcode: '', checkMode: defaultCheckMode(p) }
        s.stock.push(st)
      }
      if (st.max === 0) {
        const d = p.tracking === 'individual' ? DEMO_STATION.drug : DEMO_STATION.supply
        st.min = d.reorder
        st.max = d.par
      }
    }
  }
  return s
}

export function createSeed(today = todayLocal()): DbState {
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
    migrations: ['demo-micu-par-5', 'demo-micu-drug-par-2', 'no-archive', 'demo-station-par', 'station-no-reorder'],
    audit: [{ id: 'aud-seed', at: now, employeeId: 'emp-admin', action: 'data.seed', detail: 'Fictional demonstration data loaded' }],
  }))
}
