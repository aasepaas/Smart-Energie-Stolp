// Tab "Morgen": the situation of today after the forecast run (FORECAST_TIME): advice for
// tomorrow, when solar energy is expected to be left over in the Stolp, the participant's
// own expected consumption, and tomorrow's grid prices. All in plain language.

import { useEffect, useState } from 'react'
import { api } from '../../../api/client'
import type { Advice, CommunityForecastBucket, EnergyPrice, Forecast, Tariffs } from '../../../api/types'
import { errorText } from '../../../errors'
import { AdviceSection } from '../../../features/participant-view/AdviceSection'
import { HourBars } from '../../../features/participant-view/HourBars'
import {
  cheapestWindow,
  expectedUse,
  FORECAST_TIME,
  pricesPerHour,
  shortName,
  sunWindow,
  surplusPerHour,
  usagePerHour,
} from '../../../features/participant-view/summary'
import { addDays, formatDate, formatKwhPlain as formatKwh, periodRange } from '../../../format'
import { texts } from '../../../texts'
import { useParticipant } from '../../session'

interface TomorrowData {
  advice: Advice[]
  prices: EnergyPrice[]
  forecasts: Forecast[]
  community: CommunityForecastBucket[]
  tariffs: Tariffs
}

const cents = (value: number) => value.toLocaleString('nl-NL', { maximumFractionDigits: 1 })

export function TomorrowPage() {
  const t = texts.participantPage
  const { participant, today } = useParticipant()
  const tomorrow = addDays(today, 1)
  const [data, setData] = useState<TomorrowData | null>(null)
  const [error, setError] = useState<string | null>(null)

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

  const madeOn = data?.forecasts[0]?.run_date ?? null
  const windows = data?.advice.map((a) => ({ start: a.suggested_start, end: a.suggested_end })) ?? []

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
        <TomorrowContent data={data} tomorrow={tomorrow} madeOn={madeOn} windows={windows} />
      )}
    </>
  )
}

function TomorrowContent({ data, tomorrow, madeOn, windows }: {
  data: TomorrowData
  tomorrow: string
  madeOn: string | null
  windows: { start: string; end: string }[]
}) {
  const t = texts.participantPage
  const sun = surplusPerHour(data.community)
  const sunTimes = sunWindow(sun)
  const usage = usagePerHour(data.forecasts)
  const use = expectedUse(data.forecasts)
  const prices = pricesPerHour(data.prices, data.tariffs.dynamic_surcharge_eur_per_kwh)
  const cheap = cheapestWindow(prices)
  return (
    <>
      <section aria-labelledby="advice-title">
        <h2 id="advice-title">{t.tomorrowTitle(formatDate(tomorrow))}</h2>
        <p className="made-at">{madeOn ? t.madeAt(formatDate(madeOn), FORECAST_TIME) : t.notYet(FORECAST_TIME)}</p>
        <AdviceSection advice={data.advice} prices={data.prices} tariffs={data.tariffs} />
      </section>

      <section aria-labelledby="sun-title">
        <h2 id="sun-title">{t.sunTitle}</h2>
        <p>{sunTimes ? t.sunWindow(sunTimes.from, sunTimes.to) : t.noSun}</p>
        {sun.length > 0 && (
          <HourBars hours={sun.map((h) => ({ ts: h.ts, hour: h.hour, value: h.surplus }))} windows={windows}
            color="var(--sun)" legend={t.surplus} label={t.sunChartLabel} format={formatKwh} />
        )}
        <p className="muted small">{t.sunIntro}</p>

        <h3 id="own-usage-title">{t.usageTitle}</h3>
        {use ? <p>{t.ownUse(formatKwh(use.kwh), use.from, use.to)}</p> : <p>{t.noUsage}</p>}
        {usage.length > 0 && (
          <HourBars hours={usage.map((h) => ({ ts: h.ts, hour: h.hour, value: h.kwh }))} windows={windows}
            color="var(--series-1)" legend={t.usage} label={t.usageChartLabel} format={formatKwh} />
        )}
        <p className="muted small">{t.usageIntro}</p>
      </section>

      <section aria-labelledby="price-title">
        <h2 id="price-title">{t.priceTitle}</h2>
        <p>{cheap ? t.cheapest(cheap.from, cheap.to) : t.noPrices}</p>
        {prices.length > 0 && (
          <HourBars hours={prices.map((h) => ({ ts: h.ts, hour: h.hour, value: h.cents }))} windows={windows}
            color="var(--price)" legend={t.price} label={t.chartLabel}
            format={(v) => t.cents(cents(v))} axisFormat={(v) => `${cents(v)} ct`} />
        )}
        <p className="muted small">{t.priceIntro}</p>
      </section>
    </>
  )
}
