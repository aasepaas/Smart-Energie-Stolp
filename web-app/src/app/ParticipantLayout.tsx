// Layout of the participant area: its own tabs, the logged in participant, and in the
// demo a bar to choose which day it is. Without a login it sends you to /login.

import { useEffect, useMemo, useState } from 'react'
import { Navigate, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/client'
import type { Participant } from '../api/types'
import { errorText } from '../errors'
import { FORECAST_TIME, shortName } from '../features/participant-view/summary'
import { addDays } from '../format'
import { texts } from '../texts'
import { loadSession, ParticipantContext, saveParticipantToken, saveSession } from './session'
import { ThemeToggle } from './ThemeToggle'
import { useLatestImport } from './useLatestImport'

export function ParticipantLayout() {
  const t = texts.participantNav
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [participantId, setParticipantId] = useState<string | null>(() => params.get('als') ?? loadSession())
  const [participants, setParticipants] = useState<Participant[] | null>(null)
  const [today, setToday] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { initialPeriod } = useLatestImport()

  // "?als=<id>" (from the admin area) logs in as that participant
  useEffect(() => {
    const as = params.get('als')
    if (as) {
      saveSession(as)
      saveParticipantToken(null) // an administrator looking along: no reactions

      setParticipantId(as)
      setParams({}, { replace: true })
    }
  }, [params, setParams])

  useEffect(() => {
    api.participants().then(setParticipants, (err) => setError(errorText(err)))
  }, [])

  const participant = useMemo(
    () => participants?.find((p) => p.id === participantId) ?? null,
    [participants, participantId],
  )

  // Start on the day before the latest advice in the latest import, so "tomorrow" has advice
  useEffect(() => {
    if (!participant || !initialPeriod || today) return
    api.advice(participant.id, initialPeriod.from, initialPeriod.to).then(
      (advice) => {
        const latest = advice.reduce((max, a) => (a.advice_date > max ? a.advice_date : max), '')
        setToday(addDays(latest || initialPeriod.to, -1))
      },
      () => setToday(addDays(initialPeriod.to, -1)),
    )
  }, [participant, initialPeriod, today])

  if (!participantId) return <Navigate to="/login" replace />

  function logout() {
    saveSession(null)
    saveParticipantToken(null)
    navigate('/login')
  }

  const link = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-link active' : 'nav-link')
  return (
    <div className="page">
      <header className="top-bar">
        <span className="app-title">{texts.appTitle}</span>
        <nav aria-label={t.navLabel} className="nav">
          <NavLink to="/deelnemer/morgen" className={link}>{t.tomorrow}</NavLink>
          <NavLink to="/deelnemer/verbruik" className={link}>{t.usage}</NavLink>
          <NavLink to="/deelnemer/besparing" className={link}>{t.savings}</NavLink>
        </nav>
        <span className="top-bar-end">
          {participant && <span className="who">{shortName(participant.name)}</span>}
          <ThemeToggle />
          <button type="button" className="link-button" onClick={logout}>{t.logout}</button>
        </span>
      </header>

      {today && (
        <div className="demo-bar">
          <span className="demo-tag">{texts.participantPage.demoLabel}</span>
          <label>
            {texts.participantPage.demoDay}{' '}
            <input type="date" value={today} onChange={(event) => event.target.value && setToday(event.target.value)} />
          </label>
          <span>{texts.participantPage.demoTime(FORECAST_TIME)}</span>
        </div>
      )}

      {error && <p className="banner" role="alert">{error}</p>}
      {participants && !participant && <p>{texts.participantPage.notFound}</p>}
      {participant && today ? (
        <ParticipantContext.Provider value={{ participant, today, setToday }}>
          <div className="participant-screen">
            <Outlet />
          </div>
        </ParticipantContext.Provider>
      ) : (
        !error && (!participants || participant) && <p>{texts.common.loading}</p>
      )}
    </div>
  )
}
