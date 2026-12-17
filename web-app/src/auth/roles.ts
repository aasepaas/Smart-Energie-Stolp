// What each role may see in the web app (after the permission matrix in
// database/roles/readme.md). The Frontend API and the database check again.

import type { Role } from '../api/types'

export const ADMINS: Role[] = ['administrator', 'superadmin']

export function isAdmin(role: Role | undefined): boolean {
  return role === 'administrator' || role === 'superadmin'
}

/** The first page after logging in. */
export function homeFor(role: Role): string {
  return role === 'participant' ? '/deelnemer/morgen' : '/beheer/stolp'
}

/** Roles an account manager may give: an administrator manages participant and viewer
 * accounts, a superadmin also administrator and superadmin accounts. */
export function assignableRoles(manager: Role): Role[] {
  if (manager === 'superadmin') return ['participant', 'viewer', 'administrator', 'superadmin']
  if (manager === 'administrator') return ['participant', 'viewer']
  return []
}

export function canManage(manager: Role, account: Role): boolean {
  return assignableRoles(manager).includes(account)
}
