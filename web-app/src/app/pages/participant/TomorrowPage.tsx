// Tab "Morgen": the situation of today after the forecast run (FORECAST_TIME): advice for
// tomorrow (with a reaction: will you follow it?), and one chart with the solar energy
// expected to be left over in the Stolp and the participant's own predicted consumption.

import { useEffect, useState } from 'react'
import { api, giveFeedback } from '../../../api/client'
import type { Advice, CommunityForecastBucket, EnergyPrice, Forecast, Tariffs } from '../../../api/types'
import { errorText } from '../../../errors'
import { AdviceSection } from '../../../features/participant-view/AdviceSection'
import { SunUsageChart } from '../../../features/participant-view/SunUsageChart'
import {
  expectedUse,
  FORECAST_TIME,
  shortName,
  sunAndUsage,
  sunWindow,
  surplusPerHour,
  usagePerHour,
} from '../../../features/participant-view/summary'
import { addDays, formatDate, formatKwhPlain as formatKwh, periodRange } from '../../../format'
import { texts } from '../../../texts'
import { loadParticipantToken, useParticipant } from '../../session'

interface TomorrowData {
  advice: Advice[]
  prices: EnergyPrice[] // for what an advice saves
  forecasts: Forecast[]
  community: CommunityForecastBucket[]
  tariffs: Tariffs
}

export function TomorrowPage() {
  const t = texts.participantPage
  const { participant, today } = useParticipant()
  const tomorrow = addDays(today, 1)
  const [data, setData] = useState<TomorrowData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const token = loadParticipantToken()

  useEffect(() => {
    let cancelled = false
    setData(null)
    const { start, end } = periodRange({ from: tomorrow, to: tomorrow })
    Promise.all([
      api.advice(participant.id, tomorrow, tomorrow),
      api.prices(start, end),
      api.forecasts(participant.id, start, end),
      api.communityForecast(start, end, 'hour'),
      api.tariffs(),
    ]).then(
      ([advice, prices, forecasts, community, tariffs]) => {
        if (cancelled) return
        setData({ advice, prices, forecasts, community, tariffs })
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [participant.id, tomorrow])

  // The reaction is saved with the participant's own token; the screen shows it right away
  async function respond(adviceId: string, feedback: 'accepted' | 'rejected' | null) {
    if (!token) return
    const updated = await giveFeedback(token, adviceId, feedback)
    setData((current) => current && {
      ...current,
      advice: current.advice.map((a) => (a.id === adviceId ? { ...a, feedback: updated.feedback } : a)),
    })
  }

  const madeOn = data?.forecasts[0]?.run_date ?? null

  return (
    <>
      <div className="page-title">
        <h1>{t.greeting(shortName(participant.name))}</h1>
        <p className="muted">{t.intro(formatDate(today), FORECAST_TIME)}</p>
      </div>
      {error && <p className="banner" role="alert">{error}</p>}
      {!data ? (
        !error && <p>{texts.common.loading}</p>
      ) : (
        <>
          <section aria-labelledby="advice-title">
            <h2 id="advice-title">{t.tomorrowTitle(formatDate(tomorrow))}</h2>
            <p className="made-at">{madeOn ? t.madeAt(formatDate(madeOn), FORECAST_TIME) : t.notYet(FORECAST_TIME)}</p>
            <AdviceSection advice={data.advice} prices={data.prices} tariffs={data.tariffs}
              onRespond={token ? respond : null} />
          </section>
          <SunSection data={data} />
        </>
      )}
    </>
  )
}

function SunSection({ data }: { data: TomorrowData }) {
  const t = texts.participantPage
  const sun = surplusPerHour(data.community)
  const sunTimes = sunWindow(sun)
  const use = expectedUse(data.forecasts)
  const points = sunAndUsage(sun, usagePerHour(data.forecasts))
  const windows = data.advice.map((a) => ({ start: a.suggested_start, end: a.suggested_end }))
  return (
    <section aria-labelledby="sun-title">
      <h2 id="sun-title">{t.sunTitle}</h2>
      <p>{sunTimes ? t.sunWindow(sunTimes.from, sunTimes.to) : t.noSun}</p>
      <p>{use ? t.ownUse(formatKwh(use.kwh), use.from, use.to) : t.noUsage}</p>
      {points.length > 0 && <SunUsageChart points={points} windows={windows} />}
      <p className="muted small">{t.sunIntro}</p>
    </section>
  )
}
