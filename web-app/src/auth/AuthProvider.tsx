// Authentication (component 'Authentication' in C4 3.1): who is logged in.
//
// The access token lives in memory only (in the API client). After a reload the session
// is restored with the HttpOnly refresh cookie. A temporary password must be changed
// before anything else (must_change_password).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  changePassword as apiChangePassword,
  login as apiLogin,
  logout as apiLogout,
  refreshSession,
  setSessionListener,
  type CurrentUser,
} from '../api/client'

type Status = 'loading' | 'anonymous' | 'authenticated'

interface AuthValue {
  status: Status
  user: CurrentUser | null
  login: (email: string, password: string) => Promise<CurrentUser>
  logout: () => Promise<void>
  changePassword: (currentPassword: string, newPassword: string) => Promise<CurrentUser>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [status, setStatus] = useState<Status>('loading')

  useEffect(() => {
    // the API client reports a refreshed or ended session (expired token)
    setSessionListener((session) => {
      setUser(session?.user ?? null)
      setStatus(session ? 'authenticated' : 'anonymous')
    })
    refreshSession().then((session) => {
      setUser(session?.user ?? null)
      setStatus(session ? 'authenticated' : 'anonymous')
    })
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const session = await apiLogin(email, password)
    setUser(session.user)
    setStatus('authenticated')
    return session.user
  }, [])

  const logout = useCallback(async () => {
    await apiLogout()
    setUser(null)
    setStatus('anonymous')
  }, [])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const session = await apiChangePassword(currentPassword, newPassword)
    setUser(session.user)
    return session.user
  }, [])

  const value = useMemo(() => ({ status, user, login, logout, changePassword }),
    [status, user, login, logout, changePassword])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth outside AuthProvider')
  return value
}
