import type { CheckMode, DbState, Item, Location, Product, Stock } from './types'
import { addDays, newItemUid, todayLocal } from './util'

// FICTIONAL demonstration data only. Lot numbers, dates and people are made up.
/** Fictional manufacturer barcodes (prefix 2 = in-house numbers, never a real product). */
export const DEMO_MED_BARCODES: Record<string, string> = { 'prod-zofran': '200000001018', 'prod-epi': '200000002022' }

export const SCHEMA_VERSION = 1

/** Starting equipment readiness checks for ambulances (fully editable per unit). */
export const DEFAULT_AMBULANCE_EQUIPMENT = [
  'Cardiac monitor/defibrillator: powers on, self-test passed',
  'Monitor batteries charged (spare present)',
  'Suction unit: powers on, adequate suction',
  'Main oxygen tank ≥ 1000 psi',
  'Portable oxygen tanks full',
  'Stretcher: operates, straps intact',
  'Stair chair: operates',
  'Radios and mobile data terminal working',
]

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
    product({ id: 'prod-zofran', name: 'Zofran (ondansetron) 4 mg/2 mL', category: 'Medications', tracking: 'individual', manufacturer: 'Demo Pharma', manufacturerPart: 'DP-OND4', vendorItem: 'DEMO-5004', barcode: '200000001018', unitCost: 1.4, packageQty: 25, caseQty: 25 }),
    product({ id: 'prod-epi', name: 'Epinephrine 1 mg/10 mL syringe', category: 'Medications', tracking: 'individual', manufacturer: 'Demo Pharma', manufacturerPart: 'DP-EPI10', vendorItem: 'DEMO-5110', barcode: '200000002022', unitCost: 18.5, packageQty: 10, caseQty: 10 }),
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

  return {
    schemaVersion: SCHEMA_VERSION,
    department: { id: DEPT, name: 'Demo Fire Rescue' },
    employees: [
      { id: 'emp-admin', departmentId: DEPT, name: 'Alex Admin', role: 'admin', active: true },
      { id: 'emp-supply', departmentId: DEPT, name: 'Sam Supply', role: 'supply_manager', active: true },
      { id: 'emp-sup', departmentId: DEPT, name: 'Pat Supervisor', role: 'supervisor', active: true },
      { id: 'emp-medic', departmentId: DEPT, name: 'Riley Medic', role: 'paramedic', active: true },
      { id: 'emp-emt', departmentId: DEPT, name: 'Jordan EMT', role: 'emt', active: true },
      { id: 'emp-audit', departmentId: DEPT, name: 'Avery Auditor', role: 'auditor', active: true },
    ],
    locations,
    sections: [],
    products,
    stock,
    items,
    transactions: [],
    checkoffs: [],
    replenishments: [],
    audit: [{ id: 'aud-seed', at: now, employeeId: 'emp-admin', action: 'data.seed', detail: 'Fictional demonstration data loaded' }],
  }
}
