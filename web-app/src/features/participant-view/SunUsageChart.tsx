// Tomorrow per hour: bars for the solar energy expected to be left over in the Stolp and
// a line for the participant's predicted consumption, with the advice windows shaded.
// Both are scaled to their own busiest hour (no y-axis, so no false comparison of
// amounts); the tooltip gives the real kWh.

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatKwhPlain as formatKwh } from '../../format'
import { texts } from '../../texts'
import type { SunUsagePoint } from './summary'

interface Props {
  points: SunUsagePoint[]
  windows: { start: string; end: string }[]
}

export function SunUsageChart({ points, windows }: Props) {
  const t = texts.participantPage
  const areas = windows.flatMap((w) => {
    const [start, end] = [Date.parse(w.start), Date.parse(w.end)]
    const inside = points.filter((p) => Date.parse(p.ts) + 3_600_000 > start && Date.parse(p.ts) < end)
    return inside.length ? [{ x1: inside[0].hour, x2: inside[inside.length - 1].hour }] : []
  })
  const hasUsage = points.some((p) => p.usage !== null)
  return (
    <figure className="chart" aria-label={t.combinedChartLabel}>
      <ul className="legend">
        <li><span className="swatch swatch-sun" />{t.surplus}</li>
        {hasUsage && <li><span className="swatch swatch-line swatch-to-grid" />{t.usage}</li>}
        {areas.length > 0 && <li><span className="swatch swatch-window" />{t.adviceWindow}</li>}
      </ul>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="15%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          {areas.map((a) => (
            <ReferenceArea key={a.x1} x1={a.x1} x2={a.x2} fill="var(--window)" fillOpacity={1} />
          ))}
          <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval={2}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <YAxis hide domain={[0, 1.05]} />
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={<PointTooltip />} isAnimationActive={false} />
          <Bar dataKey="surplusShare" fill="var(--sun)" radius={[2, 2, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          {hasUsage && (
            <Line dataKey="usageShare" stroke="var(--series-1)" strokeWidth={2} dot={false} type="monotone"
              connectNulls isAnimationActive={false} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: SunUsagePoint }[]
}

function PointTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null
  const t = texts.participantPage
  const p = payload[0].payload
  const end = new Date(Date.parse(p.ts) + 3_600_000)
    .toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="tooltip">
      <div className="tooltip-title">{p.hour} – {end}</div>
      {p.surplus !== null && <div className="tooltip-row"><span>{t.surplus}</span><span>{formatKwh(p.surplus)}</span></div>}
      {p.usage !== null && <div className="tooltip-row"><span>{t.usage}</span><span>{formatKwh(p.usage)}</span></div>}
    </div>
  )
}
