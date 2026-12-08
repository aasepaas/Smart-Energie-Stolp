// Tomorrow's advice, written for a participant: what to do, when, and what it saves.
// The participant can say whether they plan to follow each advice (needs their own
// login token; without it the buttons are not shown).

import { useState } from 'react'
import type { Advice, EnergyPrice } from '../../api/types'
import { errorText } from '../../errors'
import { formatEuro, formatTime } from '../../format'
import { texts } from '../../texts'
import { adviceLabel, adviceSaving, type Tariffs } from './summary'

type Feedback = 'accepted' | 'rejected' | null

interface Props {
  advice: Advice[]
  prices: EnergyPrice[]
  tariffs: Tariffs | null
  onRespond: ((adviceId: string, feedback: Feedback) => Promise<void>) | null // null: not logged in for real
}

export function AdviceSection({ advice, prices, tariffs, onRespond }: Props) {
  const t = texts.participantPage
  if (advice.length === 0) return <p>{t.noAdvice}</p>
  return (
    <>
      <ol className="advice-list">
        {advice.map((a) => {
          const saving = tariffs ? adviceSaving(a, prices, tariffs) : null
          const label = adviceLabel(a, texts.categories[a.appliance_category])
          return (
            <li key={a.id} className={`advice advice-${a.feedback ?? 'open'}`}>
              <div className="advice-time">
                {formatTime(a.suggested_start)}
                <span className="advice-time-sep"> – </span>
                {formatTime(a.suggested_end)}
              </div>
              <div className="advice-body">
                {label && <p className="advice-appliance">{label}</p>}
                <p className="advice-action">{t.action[a.appliance_category]}</p>
                <p>
                  {t.adviceWhy}
                  {saving !== null && saving >= 0.01 && <> {t.adviceSaving(formatEuro(saving))}</>}
                </p>
                {onRespond && <Reaction advice={a} onRespond={onRespond} />}
              </div>
            </li>
          )
        })}
      </ol>
      {!onRespond && <p className="muted small">{t.respondLogin}</p>}
    </>
  )
}

function Reaction({ advice, onRespond }: { advice: Advice; onRespond: (id: string, f: Feedback) => Promise<void> }) {
  const t = texts.participantPage
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function respond(feedback: Feedback) {
    setBusy(true)
    setError(null)
    try {
      await onRespond(advice.id, feedback)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  // Clicking the chosen answer again withdraws it
  const toggle = (choice: 'accepted' | 'rejected') => respond(advice.feedback === choice ? null : choice)
  return (
    <div className="reaction">
      <span className="reaction-question">{t.planQuestion}</span>
      <div className="reaction-buttons" role="group" aria-label={t.planQuestion}>
        <button type="button" className={advice.feedback === 'accepted' ? 'choice-yes active' : 'choice-yes'}
          aria-pressed={advice.feedback === 'accepted'} disabled={busy} onClick={() => toggle('accepted')}>
          <span aria-hidden="true">✓ </span>{t.accept}
        </button>
        <button type="button" className={advice.feedback === 'rejected' ? 'choice-no active' : 'choice-no'}
          aria-pressed={advice.feedback === 'rejected'} disabled={busy} onClick={() => toggle('rejected')}>
          <span aria-hidden="true">✕ </span>{t.reject}
        </button>
      </div>
      {advice.feedback && (
        <p className="reaction-status" role="status">
          {advice.feedback === 'accepted' ? t.accepted : t.rejected}{' '}
          <button type="button" className="link-button" disabled={busy} onClick={() => respond(null)}>{t.undo}</button>
        </p>
      )}
      {error && <p className="status status-error" role="alert">{error}</p>}
    </div>
  )
}
