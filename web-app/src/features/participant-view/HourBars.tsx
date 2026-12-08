// One bar per hour of tomorrow, with the participant's advice windows shaded. Used for
// the expected solar surplus, the expected own consumption and the grid price, so the
// three charts line up hour by hour. One series per chart, so the title names it.

import { Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatTime } from '../../format'
import { texts } from '../../texts'

export interface HourValue {
  ts: string
  hour: string // HH:mm, local time
  value: number
}

interface Props {
  hours: HourValue[]
  windows: { start: string; end: string }[]
  color: string // CSS color, e.g. var(--sun)
  legend: string
  label: string // accessible description of the chart
  format: (value: number) => string // for the tooltip
  axisFormat?: (value: number) => string // show a y-axis with this format; hidden without
}

export function HourBars({ hours, windows, color, legend, label, format, axisFormat }: Props) {
  const areas = windows.flatMap((w) => {
    const [start, end] = [Date.parse(w.start), Date.parse(w.end)]
    const inside = hours.filter((h) => Date.parse(h.ts) + 3_600_000 > start && Date.parse(h.ts) < end)
    return inside.length ? [{ x1: inside[0].hour, x2: inside[inside.length - 1].hour }] : []
  })
  return (
    <figure className="chart" aria-label={label}>
      <ul className="legend">
        <li><span className="swatch" style={{ background: color }} />{legend}</li>
        {areas.length > 0 && <li><span className="swatch swatch-window" />{texts.participantPage.adviceWindow}</li>}
      </ul>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={hours} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="15%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          {areas.map((a) => (
            <ReferenceArea key={a.x1} x1={a.x1} x2={a.x2} fill="var(--window)" fillOpacity={1} />
          ))}
          <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval={2}
            tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          {axisFormat ? (
            <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={axisFormat}
              tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} />
          ) : (
            <YAxis hide domain={[0, 'auto']} />
          )}
          <Tooltip cursor={{ fill: 'var(--hover)' }} isAnimationActive={false}
            content={<HourTooltip legend={legend} format={format} />} />
          <Bar dataKey="value" fill={color} radius={[2, 2, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: HourValue }[]
  legend: string
  format: (value: number) => string
}

function HourTooltip({ active, payload, legend, format }: TooltipProps) {
  if (!active || !payload?.length) return null
  const h = payload[0].payload
  const end = formatTime(new Date(Date.parse(h.ts) + 3_600_000).toISOString())
  return (
    <div className="tooltip">
      <div className="tooltip-title">{h.hour} – {end}</div>
      <div>{legend}: {format(h.value)}</div>
    </div>
  )
}
