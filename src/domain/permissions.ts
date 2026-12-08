import type { Role } from './types'

export type Permission =
  | 'inventory.transfer'
  | 'inventory.transfer_restricted' // transfer out of restricted stockrooms (Main Closet)
  | 'inventory.fill_unit' // transfer station closet → MICU and complete that unit's supply request (owner decision 2026-12-06)
  | 'inventory.adjust'
  | 'inventory.count' // manual count of any supply closet (Main Inventory, Station 1, Station 2)
  | 'inventory.receive'
  | 'checkoff.perform'
  | 'replenishment.manage'
  | 'layout.edit'
  | 'catalog.edit'
  | 'locations.manage'
  | 'employees.manage'
  | 'data.reset'
  | 'records.view' // Administration → Records (owner 2026-12-08: admin, supply manager, FTO)
  | 'narcotics.use' // DEMO: hold narcotics, transfer them, sign as a witness
  | 'narcotics.receive' // DEMO: add new vials to the Main Safe

// Default role → permission matrix. Checked inside every API mutation (not just
// hidden in the UI). In the Supabase phase the same matrix lives in a table and
// is enforced by row-level security + database functions.
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: ['inventory.transfer', 'inventory.transfer_restricted', 'inventory.receive', 'checkoff.perform', 'replenishment.manage', 'inventory.adjust', 'inventory.count', 'layout.edit', 'catalog.edit', 'locations.manage', 'employees.manage', 'data.reset', 'narcotics.use', 'narcotics.receive', 'records.view'],
  supply_manager: ['inventory.transfer', 'inventory.transfer_restricted', 'inventory.receive', 'checkoff.perform', 'replenishment.manage', 'inventory.adjust', 'inventory.count', 'layout.edit', 'catalog.edit', 'records.view'],
  supervisor: ['inventory.transfer', 'checkoff.perform', 'inventory.adjust', 'inventory.count', 'layout.edit', 'narcotics.use', 'records.view'],
  // Fire medics request supplies through the daily checkoff (owner decision 2026-12-05).
  // They may correct supply closet counts (all closets incl. Main Inventory) with a manual count (owner decision 2026-12-05).
  // They may fill MICU supply requests: transfer from a station closet to a MICU (owner decision 2026-12-06).
  paramedic: ['checkoff.perform', 'inventory.count', 'inventory.fill_unit', 'narcotics.use'],
  emt: ['checkoff.perform', 'inventory.count', 'inventory.fill_unit'],
  auditor: [],
}

export function can(role: Role, p: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(p)
}
