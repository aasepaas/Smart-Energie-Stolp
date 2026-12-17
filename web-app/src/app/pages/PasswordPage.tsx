// Changing your own password, for every role. With a temporary password (new account or
// reset by an administrator) this page comes first, before anything else.

import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'
import { homeFor } from '../../auth/roles'
import { errorText } from '../../errors'
import { texts } from '../../texts'
import { ThemeToggle } from '../ThemeToggle'

const MIN_LENGTH = 12

/** What is wrong with the new password, or null. */
export function passwordProblem(current: string, next: string, repeat: string): string | null {
  const t = texts.passwordPage
  if (next.length < MIN_LENGTH) return t.tooShort
  if (next !== repeat) return t.mismatch
  if (next === current) return t.same
  return null
}

export function PasswordPage() {
  const t = texts.passwordPage
  const { status, user, changePassword } = useAuth()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (status === 'loading') return <div className="page"><p>{texts.common.loading}</p></div>
  if (!user) return <Navigate to="/login" replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = passwordProblem(current, next, repeat)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const updated = await changePassword(current, next)
      navigate(homeFor(updated.role), { replace: true, state: { message: t.done } })
    } catch (err) {
      setError(err instanceof ApiError && err.status === 403 ? t.wrongCurrent : errorText(err))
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
        {user.must_change_password && <p className="made-at">{t.temporary}</p>}
        <p className="muted">{t.intro}</p>
        <form onSubmit={submit} noValidate>
          <label>
            <span className="field-label">{t.current}</span>
            <input type="password" autoComplete="current-password" autoFocus value={current}
              onChange={(event) => setCurrent(event.target.value)} />
          </label>
          <label>
            <span className="field-label">{t.new}</span>
            <input type="password" autoComplete="new-password" value={next}
              onChange={(event) => setNext(event.target.value)} />
          </label>
          <label>
            <span className="field-label">{t.repeat}</span>
            <input type="password" autoComplete="new-password" value={repeat}
              onChange={(event) => setRepeat(event.target.value)} />
          </label>
          {error && <p className="status status-error" role="alert">{error}</p>}
          <div className="form-actions">
            <button type="submit" disabled={busy}>{t.submit}</button>
            {!user.must_change_password && (
              <button type="button" className="secondary" onClick={() => navigate(-1)}>{t.cancel}</button>
            )}
          </div>
        </form>
      </main>
    </div>
  )
}
