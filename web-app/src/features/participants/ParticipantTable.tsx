// All participants in one table, with the key figures of a period. A row opens the
// participant; the name is a link, so keyboard and middle-click work too.

import { Link, useNavigate } from 'react-router'
import type { Advice, Appliance, Participant, ParticipantReading } from '../../api/types'
import { formatPercent } from '../../format'
import { texts } from '../../texts'

export interface ParticipantRow {
  participant: Participant
  appliances: Appliance[]
  consumption: number | null
  feedIn: number | null
  sharedShare: number | null
  followed: number
  answered: number
}

/** One row per participant with sums over the period. */
export function participantRows(participants: Participant[], appliances: Appliance[],
  readings: ParticipantReading[], advice: Advice[]): ParticipantRow[] {
  return participants.map((participant) => {
    const own = readings.filter((r) => r.participant_id === participant.id)
    const consumption = own.reduce((sum, r) => sum + r.from_grid_kwh, 0)
    const shared = own.reduce((sum, r) => sum + (r.shared_kwh ?? 0), 0)
    const ownAdvice = advice.filter((a) => a.participant_id === participant.id)
    return {
      participant,
      appliances: appliances.filter((a) => a.participant_id === participant.id),
      consumption: own.length ? consumption : null,
      feedIn: own.length ? own.reduce((sum, r) => sum + r.to_grid_kwh, 0) : null,
      sharedShare: consumption > 0 ? shared / consumption : null,
      followed: ownAdvice.filter((a) => a.feedback === 'accepted').length,
      answered: ownAdvice.filter((a) => a.feedback !== null).length,
    }
  })
}

const kwh = (value: number | null) =>
  value === null ? texts.participantsPage.none : Math.round(value).toLocaleString('nl-NL')

export function ParticipantTable({ rows }: { rows: ParticipantRow[] }) {
  const t = texts.participantsPage
  const navigate = useNavigate()
  return (
    <div className="table-scroll">
      <table className="data-table clickable">
        <thead>
          <tr>
            <th scope="col">{t.columns.name}</th>
            <th scope="col">{t.columns.meters}</th>
            <th scope="col">{t.columns.appliances}</th>
            <th scope="col" className="number">{t.columns.consumption}</th>
            <th scope="col" className="number">{t.columns.feedIn}</th>
            <th scope="col" className="number">{t.columns.shared}</th>
            <th scope="col" className="number">{t.columns.advice}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.participant.id} onClick={() => navigate(`/beheer/deelnemers/${row.participant.id}`)}>
              <td className="name-cell">
                <Link to={`/beheer/deelnemers/${row.participant.id}`} onClick={(event) => event.stopPropagation()}>
                  {row.participant.name}
                </Link>
              </td>
              <td>{row.participant.meter_references.join(', ') || t.none}</td>
              <td className="wrap">
                {row.appliances.map((a) => a.name).join(', ') || t.none}
              </td>
              <td className="number">{kwh(row.consumption)}</td>
              <td className="number">{kwh(row.feedIn)}</td>
              <td className="number">{row.sharedShare === null ? t.none : formatPercent(row.sharedShare)}</td>
              <td className="number">{row.answered ? `${row.followed} / ${row.answered}` : t.none}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
