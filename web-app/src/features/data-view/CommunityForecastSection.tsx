// Forecast of the whole Stolp for one day: the coming forecast by default, or any other
// day. Shows the measured values next to it when the day has readings.

import { useEffect, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../../api/client'
import type { CommunityForecastBucket, SimultaneityBucket } from '../../api/types'
import { errorText } from '../../errors'
import { formatDate, formatKwh, formatPercent, periodRange } from '../../format'
import { texts } from '../../texts'
import { FORECAST_TIME } from '../participant-view/summary'
import { actualTotals, expectedTotals, forecastHours, type ForecastHour } from './communityForecast'

type Data = { forecast: CommunityForecastBucket[]; actual: SimultaneityBucket[] }

export function CommunityForecastSection({ refreshKey }: { refreshKey: number }) {
  const t = texts.communityForecast
  const [latest, setLatest] = useState<string | null | undefined>(undefined) // undefined: loading
  const [mode, setMode] = useState<'latest' | 'other'>('latest')
  const [otherDay, setOtherDay] = useState('')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.latestForecastDay().then(
      ({ day }) => {
        setLatest(day)
        setOtherDay((current) => current || day || '')
      },
      (err) => setError(errorText(err)),
    )
  }, [refreshKey])

  const day = mode === 'latest' ? latest : otherDay

  useEffect(() => {
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return
    let cancelled = false
    setData(null)
    const { start, end } = periodRange({ from: day, to: day })
    Promise.all([api.communityForecast(start, end, 'quarter'), api.simultaneity(start, end, 'quarter')]).then(
      ([forecast, actual]) => {
        if (cancelled) return
        setData({ forecast, actual: actual.rows })
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [day, refreshKey])

  return (
    <section aria-labelledby="community-forecast-title">
      <h2 id="community-forecast-title">{t.title}</h2>
      <p className="muted">{t.intro(FORECAST_TIME)}</p>

      {latest === null ? (
        <p className="muted">{t.none}</p>
      ) : (
        <fieldset className="choice">
          <legend>{t.chooseLabel}</legend>
          <label>
            <input type="radio" name="forecast-day" checked={mode === 'latest'} onChange={() => setMode('latest')} />
            {latest ? t.latestDay(formatDate(latest)) : t.latest}
          </label>
          <label>
            <input type="radio" name="forecast-day" checked={mode === 'other'} onChange={() => setMode('other')} />
            {t.otherDay}
          </label>
          <input
            type="date"
            aria-label={t.otherDay}
            value={otherDay}
            onChange={(event) => {
              setOtherDay(event.target.value)
              setMode('other')
            }}
          />
        </fieldset>
      )}

      {error && <p className="status status-error" role="alert">{error}</p>}
      {day && !data && !error && <p className="muted">{texts.common.loading}</p>}
      {day && data && <ForecastResult day={day} data={data} />}
    </section>
  )
}

function ForecastResult({ day, data }: { day: string; data: Data }) {
  const t = texts.communityForecast
  const expected = expectedTotals(data.forecast)
  if (!expected) return <p className="muted">{t.empty}</p>
  const actual = actualTotals(data.actual)
  const hours = forecastHours(data.forecast, data.actual)
  return (
    <>
      <div className="figures">
        <Figure label={t.expectedToGrid} value={formatKwh(expected.toGrid)} actual={actual && formatKwh(actual.toGrid)} />
        <Figure label={t.expectedFromGrid} value={formatKwh(expected.fromGrid)} actual={actual && formatKwh(actual.fromGrid)} />
        <Figure label={t.expectedSurplus} value={formatKwh(expected.surplus)} actual={actual && formatKwh(actual.surplus)} />
        <Figure label={t.expectedSimultaneity} value={formatPercent(expected.simultaneity)}
          actual={actual && formatPercent(actual.simultaneity)} />
      </div>
      <ForecastChart day={day} hours={hours} hasActual={actual !== null} />
      <ForecastTable hours={hours} hasActual={actual !== null} />
    </>
  )
}

function Figure({ label, value, actual }: { label: string; value: string; actual: string | null | false }) {
  return (
    <div className="tile">
      <div className="figure-label">{label}</div>
      <div className="tile-value">{value}</div>
      {actual && <div className="figure-detail">{texts.communityForecast.actual(actual)}</div>}
    </div>
  )
}

const kwh = (value: number) => value.toLocaleString('nl-NL', { maximumFractionDigits: 1 })

function ForecastChart({ day, hours, hasActual }: { day: string; hours: ForecastHour[]; hasActual: boolean }) {
  const t = texts.communityForecast
  return (
    <figure className="chart" aria-label={t.chartLabel(formatDate(day))}>
      <figcaption>{t.chartTitle(formatDate(day))} (kWh)</figcaption>
      <ul className="legend">
        <li><span className="swatch swatch-line dashed swatch-to-grid" />{t.series.expectedToGrid}</li>
        {hasActual && <li><span className="swatch swatch-line swatch-to-grid" />{t.series.actualToGrid}</li>}
        <li><span className="swatch swatch-line dashed swatch-from-grid" />{t.series.expectedFromGrid}</li>
        {hasActual && <li><span className="swatch swatch-line swatch-from-grid" />{t.series.actualFromGrid}</li>}
      </ul>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={hours} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval={2}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={kwh}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <Tooltip content={<HourTooltip hasActual={hasActual} />} cursor={{ stroke: 'var(--axis)' }} isAnimationActive={false} />
          <Line dataKey="expectedToGrid" stroke="var(--series-1)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
          <Line dataKey="expectedFromGrid" stroke="var(--series-2)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
          {hasActual && <Line dataKey="actualToGrid" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />}
          {hasActual && <Line dataKey="actualFromGrid" stroke="var(--series-2)" strokeWidth={2} dot={false} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: ForecastHour }[]
  hasActual: boolean
}

function HourTooltip({ active, payload, hasActual }: TooltipProps) {
  if (!active || !payload?.length) return null
  const h = payload[0].payload
  const s = texts.communityForecast.series
  const row = (label: string, value: number | null) =>
    value === null ? null : <div className="tooltip-row"><span>{label}</span><span>{kwh(value)} kWh</span></div>
  return (
    <div className="tooltip">
      <div className="tooltip-title">{h.hour}</div>
      {row(s.expectedToGrid, h.expectedToGrid)}
      {hasActual && row(s.actualToGrid, h.actualToGrid)}
      {row(s.expectedFromGrid, h.expectedFromGrid)}
      {hasActual && row(s.actualFromGrid, h.actualFromGrid)}
    </div>
  )
}

function ForecastTable({ hours, hasActual }: { hours: ForecastHour[]; hasActual: boolean }) {
  const t = texts.communityForecast
  const cell = (value: number | null) => <td className="number">{value === null ? '–' : kwh(value)}</td>
  return (
    <details className="table-view">
      <summary>{t.showTable}</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t.hour}</th>
              <th scope="col" className="number">{t.series.expectedToGrid}</th>
              {hasActual && <th scope="col" className="number">{t.series.actualToGrid}</th>}
              <th scope="col" className="number">{t.series.expectedFromGrid}</th>
              {hasActual && <th scope="col" className="number">{t.series.actualFromGrid}</th>}
            </tr>
          </thead>
          <tbody>
            {hours.map((h) => (
              <tr key={h.ts}>
                <td>{h.hour}</td>
                {cell(h.expectedToGrid)}
                {hasActual && cell(h.actualToGrid)}
                {cell(h.expectedFromGrid)}
                {hasActual && cell(h.actualFromGrid)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
