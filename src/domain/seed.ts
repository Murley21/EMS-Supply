import type { CheckMode, DbState, ID, Item, Location, Product, Section, Stock, StockSpot, FdaMatch } from './types'
import { SUPPLY_LISTS } from '../data/supplyLists'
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

/**
 * Owner 2026-12-06: scan ANY real vial of a drug and it counts as the department's supply of that name, whatever
 * the strength or vial size. EMS name → FDA ingredient. Extra rules only where two supplies share an ingredient
 * (Epi, Zofran) or the name states the strength (Dextrose 10%). Not in the FDA list: Oral Glucose, Tetracaine.
 */
const INJ = ['injection']
export const FDA_MATCH: Record<string, FdaMatch> = {
  'prod-afrin': { ingredient: 'oxymetazoline', forms: ['spray'] },
  'prod-atropine': { ingredient: 'atropine', forms: INJ },
  'prod-calcium-chloride': { ingredient: 'calcium chloride', forms: INJ },
  'prod-epi': { ingredient: 'epinephrine', forms: INJ, perMl: '0.1mg/ml' }, // Epi 1:10,000
  'prod-epi-1-1000': { ingredient: 'epinephrine', forms: INJ, perMl: '1mg/ml', notContainer: ['1ml vial', '0.3ml', '0.15ml'] }, // Epi 1:1,000 (not 1 mL vials, not auto-injectors)
  'prod-epi-1-1-vial-25-pack': { ingredient: 'epinephrine', forms: INJ, perMl: '1mg/ml', container: '1ml vial' }, // Epi 1 mg/1 mL vials
  'prod-lidocaine': { ingredient: 'lidocaine', forms: INJ },
  'prod-narcan': { ingredient: 'naloxone', notForms: ['tablet', 'film'] },
  'prod-sodium-bicarb': { ingredient: 'sodium bicarbonate', forms: INJ },
  'prod-adenosine': { ingredient: 'adenosine', forms: INJ },
  'prod-albuterol': { ingredient: 'albuterol' },
  'prod-amiodarone': { ingredient: 'amiodarone', forms: INJ },
  'prod-aspirin': { ingredient: 'aspirin', forms: ['tablet'] },
  'prod-atrovent': { ingredient: 'ipratropium', notForms: ['spray'] },
  'prod-diphenhydramine': { ingredient: 'diphenhydramine', forms: INJ },
  'prod-droperidol': { ingredient: 'droperidol', forms: INJ },
  'prod-labetalol': { ingredient: 'labetalol', forms: INJ },
  'prod-magnesium-sulfate': { ingredient: 'magnesium sulfate', forms: INJ },
  'prod-nitro-sl': { ingredient: 'nitroglycerin', notForms: ['injection', 'ointment', 'patch', 'film, extended'] },
  'prod-solu-medrol': { ingredient: 'methylprednisolone', forms: INJ },
  'prod-terbutaline': { ingredient: 'terbutaline', forms: INJ },
  'prod-txa': { ingredient: 'tranexamic', forms: INJ },
  'prod-zofran': { ingredient: 'ondansetron', forms: INJ },
  'prod-zofran-odt': { ingredient: 'ondansetron', forms: ['orally disintegrating'] },
  'prod-diltiazem-50mg': { ingredient: 'diltiazem', forms: INJ },
  'prod-rocuronium-100mg-10ml-vial-10-bx-refrige': { ingredient: 'rocuronium' },
  'prod-cyanokit': { ingredient: 'hydroxocobalamin', forms: INJ },
  'prod-dextrose-10': { ingredient: 'dextrose', perMl: '100mg/ml' },
  'prod-ofirmev': { ingredient: 'acetaminophen', forms: INJ },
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

  // The department's REAL supplies (owner 2026-12-06): M102 and Station 2 only, nothing copied
  // to other units. Quantities and every drug lot / expiration date are made up for the demo.
  const L = SUPPLY_LISTS
  const usedCodes = new Set<string>()
  const products: Product[] = L.products.map((x, i) => {
    const drug = x.drug
    // drugs need a vial barcode to scan on transfers: fictional in-house numbers (prefix 2)
    const barcode = drug ? DEMO_MED_BARCODES[x.id] ?? fakeUpc(5000 + i) : x.upc
    if (barcode) usedCodes.add(barcode)
    return product({
      id: x.id, name: x.name, category: drug ? 'Medications' : 'Supplies', tracking: drug ? 'individual' : 'bulk',
      manufacturer: '', manufacturerPart: x.part, vendor: '', vendorItem: '', barcode,
      barcodeAliases: drug && x.upc && !usedCodes.has(x.upc) ? [x.upc] : [],
      fdaKey: DEMO_FDA_KEYS[x.id],
      ...(FDA_MATCH[x.id] ? { fdaMatch: FDA_MATCH[x.id] } : {}),
    })
  })
  const isDrug = new Set(L.products.filter((x) => x.drug).map((x) => x.id))
  const sections: Section[] = []
  const stock: Stock[] = []
  const items: Item[] = []
  const uids = new Set<string>()
  let sort = 0
  const addVials = (locationId: ID, productId: ID, n: number) => {
    const lots = DEMO_LOTS(productId)
    for (let i = 0; i < n; i++) {
      const [lot, days] = lots[i % lots.length]
      const uid = newItemUid(uids)
      uids.add(uid)
      items.push({ id: `item-${uid}`, uid, productId, locationId, status: 'in_stock', lot, expiration: addDays(today, days), serial: '', manufacturerBarcode: '', rfidEpc: null, receivedAt: now })
    }
  }

  // M102: compartments in the order of the owner's list; a supply kept in several compartments has one spot per compartment
  const m102Spots = new Map<ID, { spots: StockSpot[]; onHand: number }>()
  L.m102.forEach((g, gi) => {
    const sec: Section = { id: `sec-m102-${gi}`, locationId: 'loc-m102', name: g.section, sort: gi, area: g.area }
    sections.push(sec)
    for (const it of g.items) {
      const e = m102Spots.get(it.productId) ?? { spots: [], onHand: 0 }
      const same = e.spots.find((x) => x.sectionId === sec.id)
      if (same) same.par += it.par // listed twice in one compartment
      else e.spots.push({ sectionId: sec.id, par: it.par, sort: sort++ })
      e.onHand += it.onHand
      m102Spots.set(it.productId, e)
    }
  })
  for (const [productId, e] of m102Spots) {
    const par = e.spots.reduce((a, x) => a + x.par, 0)
    const drug = isDrug.has(productId)
    stock.push({ id: `st-loc-m102-${productId}`, locationId: 'loc-m102', productId, sectionId: e.spots[0].sectionId, sort: e.spots[0].sort, qty: drug ? 0 : e.onHand, min: par, max: par, binBarcode: '', checkMode: drug ? 'scan' : 'count', ...(e.spots.length > 1 ? { spots: e.spots } : {}) })
    if (drug) addVials('loc-m102', productId, e.onHand)
  }

  // Station 2: shelves in the order of the cycle-count sheet. Par is a starting guess (owner to adjust):
  // what the sheet says is on hand, or M102's par when the sheet shows none.
  L.station2.forEach((g, gi) => {
    const sec: Section = { id: `sec-st2-${gi}`, locationId: 'loc-st2', name: g.section, sort: gi }
    sections.push(sec)
    for (const it of g.items) {
      const drug = isDrug.has(it.productId)
      const par = it.onHand || m102Spots.get(it.productId)?.spots.reduce((a, x) => a + x.par, 0) || 1
      stock.push({ id: `st-loc-st2-${it.productId}`, locationId: 'loc-st2', productId: it.productId, sectionId: sec.id, sort: sort++, qty: drug ? 0 : it.onHand, min: 0, max: par, binBarcode: '', bin: it.bin, checkMode: drug ? 'scan' : 'count' })
      if (drug) addVials('loc-st2', it.productId, it.onHand)
    }
  })

  return {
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
    sections,
    products,
    stock,
    items,
    transactions: [],
    checkoffs: [],
    replenishments: [],
    migrations: ['demo-micu-par-5', 'demo-micu-drug-par-2', 'no-archive', 'demo-station-par', 'station-no-reorder', REAL_SUPPLY_LISTS],
    audit: [{ id: 'aud-seed', at: now, employeeId: 'emp-admin', action: 'data.seed', detail: 'Fictional demonstration data loaded' }],
  }
}

/** Saved data made before the real supply lists is replaced with fresh data (store.ts initStore). */
export const REAL_SUPPLY_LISTS = 'real-supply-lists-2026-12-06'

/** Fictional UPC-A with a valid check digit; prefix 2 = in-house number, never a real product. */
export function fakeUpc(n: number): string {
  const body = '2' + String(n).padStart(10, '0')
  const sum = [...body].reduce((a, d, i) => a + Number(d) * (i % 2 === 0 ? 3 : 1), 0)
  return body + ((10 - (sum % 10)) % 10)
}

/** Made-up lots and days-until-expiration for a drug's demo vials (two lots each). */
function DEMO_LOTS(productId: ID): [string, number][] {
  const code = productId.replace(/^prod-/, '').replace(/[^a-z0-9]/g, '').slice(0, 4).toUpperCase()
  let h = 0
  for (const c of productId) h = (h * 31 + c.charCodeAt(0)) % 997
  return [[`${code}-DEMO-${1000 + h}`, 90 + (h % 200)], [`${code}-DEMO-${2000 + h}`, 300 + (h % 300)]]
}
