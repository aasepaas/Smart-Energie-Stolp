// A participant's consumption in one day, week, month or year: solar energy from the
// neighbours (amber) stacked on the rest of the grid consumption (blue). Choose the kind
// of period, then which one: with the arrows, or with any date in it. Used on the
// participant's "Mijn verbruik" tab and in the admin view of a participant.

import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../../api/client'
import { errorText } from '../../errors'
import { formatKwhPlain as formatKwh, formatPercent, periodRange } from '../../format'
import { texts } from '../../texts'
import {
  historyBars,
  historyTotals,
  periodFor,
  periodName,
  shiftAnchor,
  type Bucket,
  type HistoryBar,
  type PeriodKind,
} from './history'

const KINDS: PeriodKind[] = ['day', 'week', 'month', 'year']

interface Props {
  participantId: string
  today: string // starts on the period that contains this day; later periods have no data yet
}

export function UsageHistory({ participantId, today }: Props) {
  const t = texts.historyPage
  const [kind, setKind] = useState<PeriodKind>('week')
  const [anchor, setAnchor] = useState(today)
  const [bars, setBars] = useState<HistoryBar[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { period, bucket } = periodFor(kind, anchor)

  useEffect(() => setAnchor(today), [today])

  useEffect(() => {
    let cancelled = false
    setBars(null)
    const { start, end } = periodRange(period)
    api.readings(participantId, start, end, bucket).then(
      (rows) => {
        if (cancelled) return
        setBars(historyBars(rows, bucket))
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [participantId, period.from, period.to, bucket])

  const totals = bars ? historyTotals(bars) : null
  const atEnd = period.to >= today // the next period lies after today
  return (
    <>
      <div className="history-controls">
        <div className="segmented" role="group" aria-label={t.kindLabel}>
          {KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'active' : ''}
              onClick={() => setKind(k)}>
              {t.kinds[k]}
            </button>
          ))}
        </div>
        <div className="period-nav">
          <button type="button" className="secondary" aria-label={t.previous[kind]}
            onClick={() => setAnchor(shiftAnchor(kind, anchor, -1))}>‹</button>
          <span className="period-name" aria-live="polite">{periodName(kind, anchor)}</span>
          <button type="button" className="secondary" aria-label={t.next[kind]} disabled={atEnd}
            onClick={() => setAnchor(shiftAnchor(kind, anchor, 1))}>›</button>
        </div>
        <label className="date-jump">
          <span className="field-label">{t.chooseDate}</span>
          <input type="date" value={anchor} max={today} title={t.chooseDateHelp}
            onChange={(event) => event.target.value && setAnchor(event.target.value)} />
        </label>
      </div>

      {error && <p className="status status-error" role="alert">{error}</p>}
      {!bars && !error && <p className="muted">{texts.common.loading}</p>}
      {bars && totals && (bars.length === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <>
          <p>{t.summary(formatKwh(totals.total), formatKwh(totals.shared), formatPercent(totals.share))}</p>
          <p>{totals.feedIn > 0 ? t.feedIn(formatKwh(totals.feedIn)) : t.noFeedIn}</p>
          <HistoryChart bars={bars} bucket={bucket} />
          <details className="table-view">
            <summary>{t.showTable}</summary>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t.columns.when}</th>
                    <th scope="col" className="number">{t.columns.total}</th>
                    <th scope="col" className="number">{t.columns.shared}</th>
                    <th scope="col" className="number">{t.columns.feedIn}</th>
                  </tr>
                </thead>
                <tbody>
                  {bars.map((b) => (
                    <tr key={b.ts}>
                      <td>{b.label}</td>
                      <td className="number">{b.total.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}</td>
                      <td className="number">{b.shared.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}</td>
                      <td className="number">{b.feedIn.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ))}
    </>
  )
}

function HistoryChart({ bars, bucket }: { bars: HistoryBar[]; bucket: Bucket }) {
  const t = texts.historyPage
  // A day has 96 quarter bars: label every three hours, on the hour
  const ticks = bucket === 'quarter'
    ? bars.map((b) => b.label).filter((label) => /^(00|03|06|09|12|15|18|21):00$/.test(label))
    : undefined
  return (
    <figure className="chart" aria-label={t.chartLabel}>
      <figcaption>{t.chartTitle[bucket]} (kWh)</figcaption>
      <ul className="legend">
        <li><span className="swatch swatch-sun" />{t.fromStolp}</li>
        <li><span className="swatch swatch-grid" />{t.fromElsewhere}</li>
      </ul>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          barCategoryGap={bucket === 'quarter' ? '10%' : '20%'}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="label" ticks={ticks} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} minTickGap={12}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} width={40}
            tickFormatter={(v: number) => v.toLocaleString('nl-NL')}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={<HistoryTooltip />} isAnimationActive={false} />
          {/* a thin line in the page color separates the stacked parts */}
          {/* 96 quarter bars are thin: no separating line there, or the colors disappear */}
          <Bar dataKey="shared" stackId="use" fill="var(--sun)" stroke="var(--page)"
            strokeWidth={bucket === 'quarter' ? 0 : 1} maxBarSize={28} isAnimationActive={false} />
          <Bar dataKey="elsewhere" stackId="use" fill="var(--series-1)" stroke="var(--page)"
            strokeWidth={bucket === 'quarter' ? 0 : 1} radius={bucket === 'quarter' ? 0 : [2, 2, 0, 0]}
            maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: HistoryBar }[]
}

function HistoryTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null
  const t = texts.historyPage
  const b = payload[0].payload
  return (
    <div className="tooltip">
      <div className="tooltip-title">{b.label}</div>
      <div className="tooltip-row"><span>{t.fromStolp}</span><span>{formatKwh(b.shared)}</span></div>
      <div className="tooltip-row"><span>{t.fromElsewhere}</span><span>{formatKwh(b.elsewhere)}</span></div>
    </div>
  )
}
