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
  /** How this item is verified on the daily checkoff. */
  checkMode: CheckMode // barcode label on the physical bin (bulk)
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
  /** One-time data updates already applied to this saved data (see store.ts upgrade()). */
  migrations?: string[]
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  supply_manager: 'Supply manager',
  supervisor: 'FTO',
  paramedic: 'Firefighter / Paramedic',
  emt: 'EMT',
  auditor: 'Read-only auditor',
}
