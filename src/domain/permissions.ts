import type { Role } from './types'

export type Permission =
  | 'inventory.transfer'
  | 'inventory.transfer_restricted' // transfer out of restricted stockrooms (Main Closet)
  | 'inventory.adjust'
  | 'inventory.receive'
  | 'checkoff.perform'
  | 'replenishment.manage'
  | 'layout.edit'
  | 'catalog.edit'
  | 'locations.manage'
  | 'employees.manage'
  | 'data.reset'

// Default role → permission matrix. Checked inside every API mutation (not just
// hidden in the UI). In the Supabase phase the same matrix lives in a table and
// is enforced by row-level security + database functions.
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: ['inventory.transfer', 'inventory.transfer_restricted', 'inventory.receive', 'checkoff.perform', 'replenishment.manage', 'inventory.adjust', 'layout.edit', 'catalog.edit', 'locations.manage', 'employees.manage', 'data.reset'],
  supply_manager: ['inventory.transfer', 'inventory.transfer_restricted', 'inventory.receive', 'checkoff.perform', 'replenishment.manage', 'inventory.adjust', 'layout.edit', 'catalog.edit'],
  supervisor: ['inventory.transfer', 'checkoff.perform', 'inventory.adjust', 'layout.edit'],
  // Fire medics don't transfer; they request supplies through the daily checkoff (owner decision 2026-12-05).
  paramedic: ['checkoff.perform'],
  emt: ['checkoff.perform'],
  auditor: [],
}

export function can(role: Role, p: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(p)
}
