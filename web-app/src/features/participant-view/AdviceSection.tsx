// Tomorrow's advice, written for a participant: what to do, when, and what it saves.
// No reaction yet: the day still has to come.

import type { Advice, EnergyPrice } from '../../api/types'
import { formatEuro, formatTime } from '../../format'
import { texts } from '../../texts'
import { adviceLabel, adviceSaving, type Tariffs } from './summary'

interface Props {
  advice: Advice[]
  prices: EnergyPrice[]
  tariffs: Tariffs | null
}

export function AdviceSection({ advice, prices, tariffs }: Props) {
  const t = texts.participantPage
  if (advice.length === 0) return <p>{t.noAdvice}</p>
  return (
    <ol className="advice-list">
      {advice.map((a) => {
        const saving = tariffs ? adviceSaving(a, prices, tariffs) : null
        const label = adviceLabel(a, texts.categories[a.appliance_category])
        return (
          <li key={a.id} className="advice">
            <div className="advice-time">
              {formatTime(a.suggested_start)}
              <span className="advice-time-sep"> – </span>
              {formatTime(a.suggested_end)}
            </div>
            <div className="advice-body">
              {label && <p className="advice-appliance">{label}</p>}
              <p className="advice-action">{t.action[a.appliance_category]}</p>
              <p>
                {t.adviceWhy}
                {saving !== null && saving >= 0.01 && <> {t.adviceSaving(formatEuro(saving))}</>}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
