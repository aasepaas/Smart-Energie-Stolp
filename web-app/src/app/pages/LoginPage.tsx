// Login screen for every role (component 'Authentication' in C4 3.1). Submitting (also
// with Enter) logs in with POST /v1/auth/login. A temporary password goes to
// /wachtwoord first; otherwise to the page asked for, or the home page of the role.

import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../../auth/AuthProvider'
import { homeFor } from '../../auth/roles'
import { errorText } from '../../errors'
import { texts } from '../../texts'
import { ThemeToggle } from '../ThemeToggle'

export function LoginPage() {
  const t = texts.login
  const { status, user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const from = (location.state as { from?: string } | null)?.from

  if (status === 'authenticated' && user && !busy) {
    return <Navigate to={user.must_change_password ? '/wachtwoord' : homeFor(user.role)} replace />
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!email.trim() || !password) {
      setError(t.emailRequired)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const account = await login(email.trim().toLowerCase(), password)
      const target = account.must_change_password ? '/wachtwoord' : from ?? homeFor(account.role)
      navigate(target, { replace: true })
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <header className="top-bar">
        <span className="app-title">{texts.appTitle}</span>
        <span className="top-bar-end">
          <ThemeToggle />
        </span>
      </header>
      <main className="login">
        <h1>{t.title}</h1>
        <p className="muted">{t.intro}</p>
        <form onSubmit={submit} noValidate>
          <label>
            <span className="field-label">{t.email}</span>
            <input type="email" autoComplete="username" autoFocus value={email}
              onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            <span className="field-label">{t.password}</span>
            <input type="password" autoComplete="current-password" value={password}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="status status-error" role="alert">{error}</p>}
          <button type="submit" disabled={busy || status === 'loading'}>{t.submit}</button>
        </form>
        <p className="muted small">{t.forgot}</p>
      </main>
    </div>
  )
}
