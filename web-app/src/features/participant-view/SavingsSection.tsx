// What sharing within the Stolp yields: for the participant and for the community.

import type { Advice, SavingsResponse } from '../../api/types'
import { formatEuro, formatKwhPlain as formatKwh, formatPercent } from '../../format'
import { texts } from '../../texts'
import { followStats } from './summary'

interface Props {
  savings: SavingsResponse
  periodAdvice: Advice[]
  communityShare: number | null
}

export function SavingsSection({ savings, periodAdvice, communityShare }: Props) {
  const t = texts.participantPage
  const own = savings.participant
  const stats = followStats(periodAdvice)
  return (
    <div className="savings">
      <div className="savings-block">
        <p className="figure">
          <span className="figure-value">{formatEuro(own?.saving_eur ?? 0)}</span>
          <span className="figure-unit">{t.saved}</span>
        </p>
        {own && own.shared_kwh > 0 ? (
          <p>
            {t.savingsText(formatKwh(own.shared_kwh), formatEuro(own.cost_dynamic_eur), formatEuro(own.cost_stolp_eur))}
          </p>
        ) : (
          <p>{t.savedNothing}</p>
        )}
        <p>
          {stats.total > 0
            ? t.followedText(stats.followed, stats.total, formatKwh(stats.measuredKwh))
            : t.noAdviceInPeriod}
        </p>
      </div>
      <div className="savings-block">
        <h3>{t.communityTitle}</h3>
        <p className="figure">
          <span className="figure-value">{formatEuro(savings.community.saving_eur)}</span>
          <span className="figure-unit">{t.communitySaved}</span>
        </p>
        <p>{t.communityText(formatPercent(communityShare))}</p>
      </div>
    </div>
  )
}
