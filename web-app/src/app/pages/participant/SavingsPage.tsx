// Tab "Besparing": what the Energie Stolp contract saved the participant up to and
// including today, compared with a normal dynamic contract, and what the Stolp saved.

import { useEffect, useState } from 'react'
import { api } from '../../../api/client'
import type { Advice, SavingsResponse } from '../../../api/types'
import { errorText } from '../../../errors'
import { SavingsSection } from '../../../features/participant-view/SavingsSection'
import { addDays, formatDate, formatEuro, periodRange } from '../../../format'
import { texts } from '../../../texts'
import { useParticipant } from '../../session'

const SAVINGS_DAYS = 28

interface SavingsData {
  savings: SavingsResponse
  advice: Advice[]
  communityShare: number | null
}

export function SavingsPage() {
  const t = texts.participantPage
  const { participant, today } = useParticipant()
  const first = addDays(today, 1 - SAVINGS_DAYS)
  const [data, setData] = useState<SavingsData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setData(null)
    const period = periodRange({ from: first, to: today })
    Promise.all([
      api.savings(period.start, period.end, participant.id),
      api.advice(participant.id, first, today),
      api.simultaneity(period.start, period.end, 'month'),
    ]).then(
      ([savings, advice, community]) => {
        if (cancelled) return
        setData({ savings, advice, communityShare: community.summary.simultaneity })
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [participant.id, first, today])

  return (
    <>
      <div className="page-title">
        <h1>{t.savingsTitle}</h1>
        <p className="muted">{t.savingsPeriod(formatDate(first), formatDate(today))}</p>
      </div>
      {error && <p className="banner" role="alert">{error}</p>}
      {!data ? (
        !error && <p>{texts.common.loading}</p>
      ) : (
        <section aria-label={t.savingsTitle}>
          <SavingsSection savings={data.savings} periodAdvice={data.advice} communityShare={data.communityShare} />
          <details className="explain">
            <summary>{t.howTitle}</summary>
            <p>
              {t.howText(formatEuro(data.savings.tariffs.dynamic_surcharge_eur_per_kwh),
                formatEuro(data.savings.tariffs.stolp_eur_per_kwh))}
            </p>
            {data.savings.quarters_without_price > 0 && <p>{t.missingPrices}</p>}
          </details>
        </section>
      )}
    </>
  )
}
