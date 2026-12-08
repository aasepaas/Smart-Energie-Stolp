// Bars of tomorrow's grid price per hour (normal dynamic contract, including tax), with
// the participant's advice windows shaded. One series, plus the windows as an annotation.

import { Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatTime } from '../../format'
import { texts } from '../../texts'
import type { HourPrice } from './summary'

interface Props {
  hours: HourPrice[]
  windows: { start: string; end: string }[]
}

const cents = (value: number) => value.toLocaleString('nl-NL', { maximumFractionDigits: 1 })

export function PriceChart({ hours, windows }: Props) {
  const t = texts.participantPage
  // Shade the hours that overlap an advice window
  const areas = windows.flatMap((w) => {
    const [start, end] = [Date.parse(w.start), Date.parse(w.end)]
    const inside = hours.filter((h) => Date.parse(h.ts) + 3_600_000 > start && Date.parse(h.ts) < end)
    return inside.length ? [{ x1: inside[0].hour, x2: inside[inside.length - 1].hour }] : []
  })
  return (
    <figure className="chart" aria-label={t.chartLabel}>
      <ul className="legend">
        <li><span className="swatch swatch-price" />{t.price}</li>
        {areas.length > 0 && <li><span className="swatch swatch-window" />{t.adviceWindow}</li>}
      </ul>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={hours} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="15%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          {areas.map((a) => (
            <ReferenceArea key={a.x1} x1={a.x1} x2={a.x2} fill="var(--window)" fillOpacity={1} />
          ))}
          <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval={2}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${cents(v)} ct`}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={<HourTooltip />} isAnimationActive={false} />
          <Bar dataKey="cents" fill="var(--series-1)" radius={[2, 2, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: HourPrice }[]
}

function HourTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null
  const h = payload[0].payload
  const end = formatTime(new Date(Date.parse(h.ts) + 3_600_000).toISOString())
  return (
    <div className="tooltip">
      <div className="tooltip-title">{h.hour} – {end}</div>
      <div>{texts.participantPage.cents(cents(h.cents))}</div>
    </div>
  )
}
