// Core data model. Mirrors the Postgres schema in supabase/migrations so the
// local prototype store and the future Supabase backend share one shape.

export type ID = string

export type Role = 'admin' | 'supply_manager' | 'supervisor' | 'paramedic' | 'emt' | 'auditor'

export interface Department {
  id: ID
  name: string
}

export interface Employee {
  id: ID
  departmentId: ID
  name: string
  role: Role
  active: boolean
  /** DEMO sign-in PIN (hashed with pinHash in pin.ts). */
  pinHash?: string
}

export type LocationKind = 'closet' | 'ambulance'

export interface Location {
  id: ID
  departmentId: ID
  name: string
  kind: LocationKind
  archived: boolean
  /** Stockroom: only roles with 'inventory.transfer_restricted' may transfer OUT of it. */
  restricted: boolean
  /** Equipment readiness checks on this location's daily checkoff (e.g. "Cardiac monitor"). */
  equipmentChecks: string[]
  sort: number
}

/** One universal storage section: cabinet, drawer, shelf, bag... only the name differs. */
export interface Section {
  id: ID
  locationId: ID
  name: string
  sort: number
  /** Part of the unit the compartment is in (owner 2026-12-06: Inside / Outside / Red Bag / Monitor); groups the checkoff. */
  area?: string
}

/** bulk = counted quantity (IV catheters). individual = every unit has its own record (medications). */
export type TrackingMethod = 'bulk' | 'individual'

export interface Product {
  id: ID
  departmentId: ID
  name: string
  category: string
  manufacturer: string
  manufacturerPart: string
  vendor: string
  vendorItem: string
  barcode: string
  barcodeAliases: string[]
  photo: string | null // data URL for the prototype; storage bucket later
  unitCost: number
  packageQty: number
  caseQty: number
  tracking: TrackingMethod
  trackExpiration: boolean
  trackLot: boolean
  controlled: boolean
  archived: boolean
  /** Real-drug identity from the FDA list (`drugKey` in ndc.ts): any manufacturer's vial with the same key is this product. */
  fdaKey?: string
  /**
   * Owner 2026-12-06: any strength / vial size of this drug counts as this supply ("same name in the app").
   * Matched on the FDA ingredient; forms / strength / container only separate supplies that share an
   * ingredient on the department's list (Epi 1:1000 vs 1:10000, Zofran vs Zofran ODT, Dextrose 10%).
   */
  fdaMatch?: FdaMatch
}

/**
 * A product assigned to a location: where it sits in the layout, its min/max
 * and (for bulk products) its on-hand quantity. For individual products the
 * on-hand count is the number of in-stock Items at the location.
 */
export interface Stock {
  id: ID
  locationId: ID
  productId: ID
  sectionId: ID | null // null = not yet placed in a section
  sort: number
  qty: number // bulk only; ignored for individual products
  min: number
  max: number
  binBarcode: string
  /** Spot on the shelf from the real list (Station 2 sheet "LOCATION A" → 'A'). Display only. */
  bin?: string
  /** How this item is verified on the daily checkoff. */
  checkMode: CheckMode // barcode label on the physical bin (bulk)
  /**
   * Same supply kept in several compartments of one unit (owner's real M102 list, 2026-12-06):
   * each compartment with its own par. The checkoff lists it once per compartment, in compartment
   * order. On-hand stays one number for the unit; par (max) = the sum of the compartment pars.
   */
  spots?: StockSpot[]
}

export interface StockSpot {
  sectionId: ID
  par: number
  sort: number
}

/** count = enter a quantity; scan = scan every unit; confirm = present yes/no; skip = not on checklist */
export type CheckMode = 'count' | 'scan' | 'confirm' | 'skip'

export type ItemStatus = 'in_stock' | 'administered' | 'wasted' | 'disposed' | 'removed'

/** One physical, individually-tracked unit (vial, syringe). */
export interface Item {
  id: ID
  uid: string // human-readable unique id printed on the internal QR label, e.g. MED-7F3K2Q
  productId: ID
  locationId: ID
  status: ItemStatus
  lot: string
  expiration: string // YYYY-MM-DD
  serial: string
  manufacturerBarcode: string
  rfidEpc: string | null // reserved for future RFID
  receivedAt: string
  /** Compartment the vial was found in on a drug audit (extra vials not on the unit's list, owner 2026-12-07); else vials are split by par (`vialsBySpot`). */
  sectionId?: ID
}

export type TxType = 'transfer' | 'receive' | 'adjust' | 'layout' | 'reset' | 'catalog'

export interface TxLine {
  productId: ID
  qty: number
  itemIds: ID[] // individual items moved (empty for bulk)
}

export interface Transaction {
  id: ID
  requestId: ID // client-generated idempotency key; a repeated request is rejected
  type: TxType
  at: string
  employeeId: ID
  fromLocationId: ID | null
  toLocationId: ID | null
  lines: TxLine[]
  reason: string
}

export interface AuditEntry {
  id: ID
  at: string
  employeeId: ID
  action: string
  detail: string
}

export type CheckStatus = 'ok' | 'short' | 'missing' | 'expired' | 'damaged'

export interface CheckoffLine {
  productId: ID
  sectionName: string
  mode: CheckMode
  expected: number // system on-hand when the check started
  par: number // stock max (or min if no max)
  found: number
  status: CheckStatus
  damaged: boolean
  note: string
  scannedItemIds: ID[]
  expiredItemIds: ID[]
  /** Area of the compartment (Section.area), e.g. Inside / Outside / Red Bag / Monitor. */
  area?: string
  /** Compartment lines (Stock.spots): 0 = the supply's first compartment. Par here is that compartment's par. */
  spot?: number
}

export interface Checkoff {
  id: ID
  locationId: ID
  employeeId: ID
  startedAt: string
  completedAt: string
  signature: string // typed full name
  lines: CheckoffLine[]
  equipment: { name: string; ok: boolean; note: string }[]
  notes: string
  replenishmentId: ID | null
}

export interface Replenishment {
  id: ID
  locationId: ID
  employeeId: ID
  createdAt: string
  checkoffId: ID | null
  /** Supply closet the request is sent to (Main Inventory, Station 1 or Station 2). */
  sourceLocationId: ID | null
  lines: { productId: ID; qty: number }[]
  /** Transfers made for this request. "Mark filled" needs at least one (owner decision 2026-12-05). */
  transferIds?: ID[]
  /**
   * Checkoff request ON HOLD (owner decision 2026-12-06): what will move from the closet to the
   * unit, with drug vials already scanned. Nothing moves in inventory until "Mark filled"; if not
   * marked filled within HOLD_HOURS the hold drops and the request is closed (request again).
   */
  pending?: { fromLocationId: ID; bulk: { productId: ID; qty: number }[]; itemIds: ID[]; vialChecks: { itemId: ID; lot: string; expiration: string }[]; at: string }
  status: 'open' | 'filled' | 'cancelled'
  closedAt: string | null
  closedBy: ID | null
  note: string
}

export interface DbState {
  schemaVersion: number
  department: Department
  employees: Employee[]
  locations: Location[]
  sections: Section[]
  products: Product[]
  stock: Stock[]
  items: Item[]
  transactions: Transaction[]
  audit: AuditEntry[]
  checkoffs: Checkoff[]
  replenishments: Replenishment[]
  /** Scheduled restock of station closets from Main Inventory (see domain/schedule.ts). */
  restock?: import('./schedule').RestockSettings
  /** Monthly drug expiration audit for MICUs (see domain/drugAudit.ts). */
  drugAuditSettings?: import('./drugAudit').DrugAuditSettings
  drugAudits?: import('./drugAudit').DrugAuditRecord[]
  /** OWNER 2026-12-08: the MICU each Firefighter / Paramedic signed in on (null = no unit today). Missing = not chosen yet. */
  unitAssignments?: Record<ID, ID | null>
  /** OWNER 2026-12-08: saved reports (Administration → Records), made when a checkoff, drug audit or transfer is finished. Never edited. */
  records?: ReportRecord[]
  /** TEST DATA ONLY (fixture): no unit sign-in. */
  noUnitSignIn?: boolean
  /** Narcotics module — DEMO / TESTING ONLY (see domain/narcotics.ts). */
  narcotics?: NarcState
  /** One-time data updates already applied to this saved data (see store.ts upgrade()). */
  migrations?: string[]
}

export type RecordKind = 'checkoff' | 'drug_audit' | 'transfer'

/** One row of a saved report table; tone colors it (bad = red, warn = amber). */
export interface RecordRow { cells: string[]; tone?: 'bad' | 'warn' }

/**
 * A saved report (owner 2026-12-08: "generate reports for daily unit checks, expiration date audits, inventory
 * transfers and have them saved in a records location under admin"). A SNAPSHOT: names and numbers are copied in
 * when it is made, so later changes (renamed supply, moved vial) never change it. Ready to email later.
 */
export interface ReportRecord {
  id: ID
  kind: RecordKind
  /** The checkoff / drug audit / transaction it was made from. */
  sourceId: ID
  at: string // ISO time it was finished
  employeeId: ID
  by: string // name at the time
  /** Units / rooms it is about (filter): the unit, or from + to of a transfer. */
  locationIds: ID[]
  title: string // e.g. "M102 daily check", "Main Inventory → Station 2"
  summary: string // one line for the list
  facts: [string, string][] // label / value lines at the top
  tables: { title: string; columns: string[]; rows: RecordRow[] }[]
  /** Station supply room restocked from Main Inventory: shown as NEW (red badge) until each records viewer opens it. */
  alert?: boolean
  seenBy: ID[]
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  supply_manager: 'Supply manager',
  supervisor: 'FTO',
  paramedic: 'Firefighter / Paramedic',
  emt: 'EMT',
  auditor: 'Read-only auditor',
}

// ---------------------------------------------------------------- narcotics (DEMO / TESTING ONLY)

/** A locked narcotics safe: Main Safe, Station 1 Safe, Station 2 Safe, M101 Safe, M102 Safe. */
export interface NarcSafe {
  id: ID
  name: string
  locationId: ID
  /** On a MICU: every vial in it is signed out to one person. Station / Main safes: no person. */
  onUnit: boolean
}

export interface NarcDrug {
  id: ID
  name: string
}

/** One vial, identified by the numbered label the app prints (e.g. N-00012). */
export interface NarcVial {
  id: ID
  label: string
  drugId: ID
  lot: string
  expiration: string
  safeId: ID
  /** Person the vial is signed out to (MICU safes), or null (in a station / Main safe). */
  custodianId: ID | null
  status: 'active'
}

export type NarcEventType = 'start' | 'receive' | 'medic_transfer' | 'safe_transfer'

export interface NarcSignature {
  employeeId: ID
  as: 'giving' | 'receiving' | 'moving' | 'witness'
  at: string
}

/** A history entry. Never edited or deleted. */
export interface NarcEvent {
  id: ID
  requestId: ID
  at: string
  type: NarcEventType
  vialIds: ID[]
  fromSafeId: ID | null
  toSafeId: ID | null
  fromPersonId: ID | null
  toPersonId: ID | null
  signatures: NarcSignature[]
  note: string
}

export interface NarcState {
  safes: NarcSafe[]
  drugs: NarcDrug[]
  vials: NarcVial[]
  events: NarcEvent[]
  nextLabel: number
}

/** How a scanned real drug (FDA list) is recognized as a supply — see Product.fdaMatch. */
export interface FdaMatch {
  ingredient: string // lowercase start of the FDA ingredient name, e.g. "sodium bicarbonate"
  forms?: string[] // FDA dosage form must contain one of these, e.g. ["injection"]
  notForms?: string[]
  perMl?: string // concentration, as perMl() gives it, e.g. "0.1mg/ml"
  container?: string // containerOf() must start with this, e.g. "1ml vial"
  notContainer?: string[]
}
