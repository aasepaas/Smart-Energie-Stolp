// Login screen for participants and the administrator (component 'Authentication' in
// C4 3.1). Submitting (also with Enter):
//   administrator's address  -> admin area (demo: no check yet)
//   participant              -> real login (POST /v1/auth/login); with a correct password
//                               the participant's own token is kept, so they can react to
//                               advice. Otherwise (demo) the screen of the participant that
//                               belongs to the address opens, without reacting.

import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api, loginAs } from '../../api/client'
import { errorText } from '../../errors'
import { texts } from '../../texts'
import { isAdminEmail, participantForEmail, saveAdminSession, saveParticipantToken, saveSession } from '../session'
import { ThemeToggle } from '../ThemeToggle'

export function LoginPage() {
  const t = texts.login
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!email.trim()) {
      setError(t.emailRequired)
      return
    }
    if (isAdminEmail(email)) {
      saveAdminSession(true)
      navigate('/beheer/stolp')
      return
    }
    setBusy(true)
    try {
      const real = password ? await loginAs(email.trim().toLowerCase(), password) : null
      if (real && real.user.role === 'participant' && real.user.participant_id) {
        saveSession(real.user.participant_id)
        saveParticipantToken(real.access_token)
        navigate('/deelnemer/morgen')
        return
      }
      saveParticipantToken(null)
      const [participants, appliances] = await Promise.all([api.participants(), api.appliances()])
      const participant = participantForEmail(email, participants, new Set(appliances.map((a) => a.participant_id)))
      if (!participant) {
        setError(texts.participantPage.noParticipants)
        return
      }
      saveSession(participant.id)
      navigate('/deelnemer/morgen')
    } catch (err) {
      setError(errorText(err))
    } finally {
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
          <button type="submit" disabled={busy}>{t.submit}</button>
        </form>
        <p className="muted small">{t.demoNote(import.meta.env.VITE_DEMO_EMAIL || 'admin@example.org')}</p>
      </main>
    </div>
  )
}
