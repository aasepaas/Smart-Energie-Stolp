// Route guard: only for logged in users with one of these roles. Without a session it
// sends you to /login; with a temporary password to /wachtwoord; with another role to
// your own home page.

import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import type { Role } from '../api/types'
import { texts } from '../texts'
import { useAuth } from './AuthProvider'
import { homeFor } from './roles'

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { status, user } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <div className="page"><p>{texts.common.loading}</p></div>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (user.must_change_password) return <Navigate to="/wachtwoord" replace />
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />
  return <>{children}</>
}
