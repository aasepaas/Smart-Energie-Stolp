// Page 3: the screen of one participant, in plain language. It shows the situation of
// "today" after the forecast pipeline has run (FORECAST_TIME): the advice and prices for
// TOMORROW, and what the Stolp contract saved up to and including today. Later the
// participant logs in and sees only this; in the demo a bar above it chooses the
// participant and which day counts as today.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../../api/client'
import type { Advice, CommunityForecastBucket, EnergyPrice, Forecast, Participant, SavingsResponse } from '../../api/types'
import { errorText } from '../../errors'
import { AdviceSection } from '../../features/participant-view/AdviceSection'
import { PriceChart } from '../../features/participant-view/PriceChart'
import { SavingsSection } from '../../features/participant-view/SavingsSection'
import { SunChart } from '../../features/participant-view/SunChart'
import {
  cheapestWindow,
  expectedUse,
  FORECAST_TIME,
  pricesPerHour,
  shortName,
  sunWindow,
  surplusPerHour,
} from '../../features/participant-view/summary'
import { addDays, formatDate, formatEuro, formatKwhPlain as formatKwh, periodRange } from '../../format'
import { texts } from '../../texts'
import { useLatestImport } from '../useLatestImport'

const SAVINGS_DAYS = 28

interface ScreenData {
  advice: Advice[] // for tomorrow
  prices: EnergyPrice[] // for tomorrow
  forecasts: Forecast[] // for tomorrow
  community: CommunityForecastBucket[] // expected for the whole Stolp tomorrow, per hour
  savings: SavingsResponse // up to and including today
  periodAdvice: Advice[] // up to and including today
  communityShare: number | null
}

export function ParticipantPage() {
  const t = texts.participantPage
  const { participantId } = useParams()
  const navigate = useNavigate()
  const { initialPeriod } = useLatestImport()
  const [participants, setParticipants] = useState<Participant[] | null>(null)
  const [withAppliances, setWithAppliances] = useState<Set<string>>(new Set())
  const [today, setToday] = useState<string | null>(null)
  const [data, setData] = useState<ScreenData | null>(null)
  const [error, setError] = useState<string | null>(null)
  // On the first load, move to the latest day that has advice for tomorrow
  const autoDay = useRef(true)

  useEffect(() => {
    Promise.all([api.participants(), api.appliances()]).then(
      ([list, appliances]) => {
        setWithAppliances(new Set(appliances.map((a) => a.participant_id)))
        setParticipants(list)
      },
      (err) => {
        setError(errorText(err))
        setParticipants([])
      },
    )
  }, [])

  // Start with "today" = the day before the last day of the latest import
  useEffect(() => {
    if (initialPeriod) setToday((current) => current ?? addDays(initialPeriod.to, -1))
  }, [initialPeriod])

  // Demo: without a choice, start with a participant who has appliances (and so advice)
  const selected = participants?.find((p) => p.id === participantId)
    ?? participants?.find((p) => withAppliances.has(p.id))
    ?? participants?.[0]

  useEffect(() => {
    if (!selected || !today || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return
    let cancelled = false
    setData(null)
    const tomorrow = addDays(today, 1)
    const { start, end } = periodRange({ from: tomorrow, to: tomorrow })
    const first = addDays(today, 1 - SAVINGS_DAYS)
    const period = periodRange({ from: first, to: today })
    Promise.all([
      api.advice(selected.id, tomorrow, tomorrow),
      api.prices(start, end),
      api.forecasts(selected.id, start, end),
      api.communityForecast(start, end, 'hour'),
      api.savings(period.start, period.end, selected.id),
      api.advice(selected.id, first, tomorrow),
      api.simultaneity(period.start, period.end, 'month'),
    ]).then(
      ([advice, prices, forecasts, communityForecast, savings, recentAdvice, community]) => {
        if (cancelled) return
        if (autoDay.current) {
          autoDay.current = false
          const latest = recentAdvice.reduce((max, a) => (a.advice_date > max ? a.advice_date : max), '')
          if (advice.length === 0 && latest) {
            setToday(addDays(latest, -1))
            return
          }
        }
        setData({
          advice, prices, forecasts, savings, community: communityForecast,
          periodAdvice: recentAdvice.filter((a) => a.advice_date <= today),
          communityShare: community.summary.simultaneity,
        })
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [selected, today])

  const hours = useMemo(
    () => (data ? pricesPerHour(data.prices, data.savings.tariffs.dynamic_surcharge_eur_per_kwh) : []),
    [data],
  )
  const sunHours = useMemo(() => (data ? surplusPerHour(data.community) : []), [data])

  if (participants === null) return <main><p>{texts.common.loading}</p></main>
  if (participants.length === 0) return <main><p>{t.noParticipants}</p></main>

  const tomorrow = today ? addDays(today, 1) : null
  // The forecast for tomorrow was made on its run date (normally today) at FORECAST_TIME
  const madeOn = data?.forecasts[0]?.run_date ?? null

  return (
    <main>
      <div className="demo-bar">
        <span className="demo-tag">{t.demoLabel}</span>
        <label>
          {t.demoChoose}{' '}
          <select value={selected?.id} onChange={(event) => navigate(`/deelnemer/${event.target.value}`)}>
            {participants.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t.demoDay}{' '}
          <input
            type="date"
            value={today ?? ''}
            onChange={(event) => {
              autoDay.current = false
              setToday(event.target.value)
            }}
          />
        </label>
        <span>{t.demoTime(FORECAST_TIME)}</span>
      </div>

      {error && <p className="banner" role="alert">{error}</p>}

      {selected && today && tomorrow && (
        <div className="participant-screen">
          <div className="page-title">
            <h1>{t.greeting(shortName(selected.name))}</h1>
            <p className="muted">{t.intro(formatDate(today), FORECAST_TIME)}</p>
          </div>

          {!data ? (
            <p>{texts.common.loading}</p>
          ) : (
            <>
              <section aria-labelledby="advice-title">
                <h2 id="advice-title">{t.tomorrowTitle(formatDate(tomorrow))}</h2>
                <p className="made-at">
                  {madeOn ? t.madeAt(formatDate(madeOn), FORECAST_TIME) : t.notYet(FORECAST_TIME)}
                </p>
                <AdviceSection advice={data.advice} prices={data.prices} tariffs={data.savings.tariffs} />
              </section>

              <section aria-labelledby="sun-title">
                <h2 id="sun-title">{t.sunTitle}</h2>
                <SunSummary data={data} hours={sunHours} />
                {sunHours.length > 0 && (
                  <SunChart
                    hours={sunHours}
                    windows={data.advice.map((a) => ({ start: a.suggested_start, end: a.suggested_end }))}
                  />
                )}
                <p className="muted small">{t.sunIntro}</p>
              </section>

              <section aria-labelledby="price-title">
                <h2 id="price-title">{t.priceTitle}</h2>
                <p>{cheapestText(hours)}</p>
                {hours.length > 0 && (
                  <PriceChart
                    hours={hours}
                    windows={data.advice.map((a) => ({ start: a.suggested_start, end: a.suggested_end }))}
                  />
                )}
                <p className="muted small">{t.priceIntro}</p>
              </section>

              <section aria-labelledby="savings-title">
                <h2 id="savings-title">{t.savingsTitle}</h2>
                <p className="muted">{t.savingsPeriod(formatDate(addDays(today, 1 - SAVINGS_DAYS)), formatDate(today))}</p>
                <SavingsSection
                  savings={data.savings}
                  periodAdvice={data.periodAdvice}
                  communityShare={data.communityShare}
                />
                <details className="explain">
                  <summary>{t.howTitle}</summary>
                  <p>
                    {t.howText(formatEuro(data.savings.tariffs.dynamic_surcharge_eur_per_kwh),
                      formatEuro(data.savings.tariffs.stolp_eur_per_kwh))}
                  </p>
                  {data.savings.quarters_without_price > 0 && <p>{t.missingPrices}</p>}
                </details>
              </section>
            </>
          )}
        </div>
      )}
    </main>
  )
}

function SunSummary({ data, hours }: { data: ScreenData; hours: ReturnType<typeof surplusPerHour> }) {
  const t = texts.participantPage
  const sun = sunWindow(hours)
  const use = expectedUse(data.forecasts)
  return (
    <>
      <p>{sun ? t.sunWindow(sun.from, sun.to) : t.noSun}</p>
      {use && <p>{t.ownUse(formatKwh(use.kwh), use.from, use.to)}</p>}
    </>
  )
}

function cheapestText(hours: ReturnType<typeof pricesPerHour>): string {
  const t = texts.participantPage
  const cheap = cheapestWindow(hours)
  return cheap ? t.cheapest(cheap.from, cheap.to) : t.noPrices
}
