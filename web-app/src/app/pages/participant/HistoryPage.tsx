// Tab "Mijn verbruik": the participant's own consumption in the past, per day or month.

import { UsageHistory } from '../../../features/participant-view/UsageHistory'
import { texts } from '../../../texts'
import { useParticipant } from '../../session'

export function HistoryPage() {
  const t = texts.historyPage
  const { participant, today } = useParticipant()
  return (
    <>
      <div className="page-title">
        <h1>{t.title}</h1>
        <p className="muted">{t.intro}</p>
      </div>
      <section aria-label={t.title}>
        <UsageHistory participantId={participant.id} today={today} />
      </section>
    </>
  )
}
