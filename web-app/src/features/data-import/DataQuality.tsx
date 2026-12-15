// Where meter data is missing, so the administrator knows whether to ask the grid
// operator for a new export: one conclusion, the missing periods per meter, and (folded
// away) the completeness of every meter.

import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import type { MeterQuality } from '../../api/types'
import { errorText } from '../../errors'
import { formatDateTime, formatDuration, formatPercent, formatTimeRange, isValidPeriod, periodRange,
  type Period } from '../../format'
import { texts } from '../../texts'

interface Props {
  period: Period
  onPeriodChange: (period: Period) => void
  refreshKey: number
}

export function DataQuality({ period, onPeriodChange, refreshKey }: Props) {
  const t = texts.dataQuality
  const [meters, setMeters] = useState<MeterQuality[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const valid = isValidPeriod(period)

  useEffect(() => {
    if (!valid) return
    let cancelled = false
    setMeters(null)
    const { start, end } = periodRange(period)
    api.dataQuality(start, end).then(
      (rows) => {
        if (cancelled) return
        setMeters(rows)
        setError(null)
      },
      (err) => !cancelled && setError(errorText(err)),
    )
    return () => {
      cancelled = true
    }
  }, [period, valid, refreshKey])

  return (
    <section aria-labelledby="quality-title">
      <div className="card-header">
        <div>
          <h2 id="quality-title">{t.title}</h2>
          <p className="muted">{t.intro}</p>
        </div>
        <div className="period">
          <label>
            <span>{t.from}</span>
            <input type="date" value={period.from} onChange={(e) => onPeriodChange({ ...period, from: e.target.value })} />
          </label>
          <label>
            <span>{t.to}</span>
            <input type="date" value={period.to} onChange={(e) => onPeriodChange({ ...period, to: e.target.value })} />
          </label>
        </div>
      </div>
      {!valid && <p className="status status-error">{texts.dashboard.invalidPeriod}</p>}
      {error && <p className="status status-error" role="alert">{error}</p>}
      {valid && !meters && !error && <p className="muted">{texts.common.loading}</p>}
      {valid && meters && <QualityResult meters={meters} />}
    </section>
  )
}

function QualityResult({ meters }: { meters: MeterQuality[] }) {
  const t = texts.dataQuality
  if (meters.length === 0) return <p>{t.noData}</p>
  const withGaps = meters.filter((m) => m.gaps.length > 0)
  const missing = withGaps.reduce((sum, m) => sum + m.missing_quarters, 0)
  const columns = t.columns
  return (
    <>
      <p className={withGaps.length ? 'quality-summary has-gaps' : 'quality-summary'}>
        {withGaps.length === 0
          ? t.allComplete(meters.length)
          : t.someMissing(withGaps.length, meters.length, formatDuration(missing))}
      </p>
      {withGaps.length > 0 && (
        <ul className="gap-list">
          {withGaps.map((m) => (
            <li key={m.meter_reference}>
              <span className="gap-meter">
                <span className="mono">{m.meter_reference}</span>
                {m.participant_name && <span className="muted"> · {m.participant_name}</span>}
              </span>
              <ul>
                {m.gaps.map((g) => (
                  <li key={g.start}>{t.gap(formatTimeRange(g.start, g.end), formatDuration(g.quarters))}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <details className="table-view">
        <summary>{t.showAll}</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{columns.meter}</th>
                <th scope="col">{columns.participant}</th>
                <th scope="col">{columns.first}</th>
                <th scope="col">{columns.last}</th>
                <th scope="col" className="number">{columns.completeness}</th>
                <th scope="col" className="number">{columns.missing}</th>
              </tr>
            </thead>
            <tbody>
              {meters.map((m) => (
                <tr key={m.meter_reference}>
                  <td className="mono">{m.meter_reference}</td>
                  <td>{m.participant_name ?? <span className="muted">{t.unlinked}</span>}</td>
                  <td>{formatDateTime(m.first_reading)}</td>
                  <td>{formatDateTime(m.last_reading)}</td>
                  <td className="number">{formatPercent(m.completeness)}</td>
                  <td className="number">{m.missing_quarters ? formatDuration(m.missing_quarters) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
