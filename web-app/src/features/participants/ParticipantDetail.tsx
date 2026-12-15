// One participant: name, key figures, linked meters and flexible appliances.

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../../api/client'
import type { Meter } from '../../api/types'
import { errorText } from '../../errors'
import { formatPercent } from '../../format'
import { texts } from '../../texts'
import { UsageHistory } from '../participant-view/UsageHistory'
import { ApplianceEditor } from './ApplianceEditor'
import type { ParticipantRow } from './ParticipantTable'

interface Props {
  row: ParticipantRow
  unlinkedMeters: Meter[]
  historyEnd: string | null // last day with data, for the consumption history
  onChanged: () => void
  onDeleted: () => void
}

export function ParticipantDetail({ row, unlinkedMeters, historyEnd, onChanged, onDeleted }: Props) {
  const t = texts.participantsPage
  const { participant } = row
  const [name, setName] = useState(participant.name)
  const [meter, setMeter] = useState('')
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  async function run(action: () => Promise<unknown>, successText?: string) {
    try {
      await action()
      setStatus(successText ? { ok: true, text: successText } : null)
      onChanged()
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) })
    }
  }

  function rename(event: FormEvent) {
    event.preventDefault()
    if (name.trim() && name.trim() !== participant.name) {
      run(() => api.renameParticipant(participant.id, name.trim()), t.saved)
    }
  }

  async function remove() {
    if (!window.confirm(t.confirmDelete(participant.name))) return
    try {
      await api.deleteParticipant(participant.id)
      onDeleted()
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) })
    }
  }

  function link(event: FormEvent) {
    event.preventDefault()
    if (meter) run(() => api.linkMeter(meter, participant.id)).then(() => setMeter(''))
  }

  const kwh = (value: number | null) => (value === null ? t.none : Math.round(value).toLocaleString('nl-NL'))

  return (
    <>
      <p><Link to="/beheer/deelnemers">{t.backToList}</Link></p>
      <div className="page-title title-row">
        <h1>{participant.name}</h1>
        <Link to={`/deelnemer/morgen?als=${participant.id}`}>{t.viewAsParticipant} →</Link>
      </div>

      <dl className="facts">
        <div><dt>{t.columns.consumption}</dt><dd>{kwh(row.consumption)}</dd></div>
        <div><dt>{t.columns.feedIn}</dt><dd>{kwh(row.feedIn)}</dd></div>
        <div><dt>{t.columns.shared}</dt><dd>{row.sharedShare === null ? t.none : formatPercent(row.sharedShare)}</dd></div>
        <div><dt>{t.columns.advice}</dt><dd>{row.answered ? `${row.followed} / ${row.answered}` : t.none}</dd></div>
      </dl>

      {historyEnd && (
        <section aria-labelledby="usage-title">
          <h2 id="usage-title">{texts.historyPage.adminTitle}</h2>
          <UsageHistory participantId={participant.id} today={historyEnd} />
        </section>
      )}

      <section aria-labelledby="name-title">
        <h2 id="name-title">{t.name}</h2>
        <p className="muted small">{t.pseudonymHelp}</p>
        <form className="inline-form" onSubmit={rename}>
          <label className="grow">
            <span className="visually-hidden">{t.name}</span>
            <input type="text" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button type="submit" disabled={!name.trim() || name.trim() === participant.name}>{t.save}</button>
          <button type="button" className="secondary danger" onClick={remove}>{t.remove}</button>
        </form>
        {status && (
          <p className={status.ok ? 'status status-done' : 'status status-error'} role="status">{status.text}</p>
        )}
      </section>

      <section aria-labelledby="meters-title">
        <h2 id="meters-title">{t.metersTitle}</h2>
        {participant.meter_references.length === 0 ? (
          <p className="muted">{t.noMeters}</p>
        ) : (
          <ul className="meter-list">
            {participant.meter_references.map((ref) => (
              <li key={ref}>
                <span className="mono">{ref}</span>
                <button type="button" className="link-button" onClick={() => run(() => api.linkMeter(ref, null))}>
                  {t.unlink}
                </button>
              </li>
            ))}
          </ul>
        )}
        {unlinkedMeters.length === 0 ? (
          <p className="muted">{t.noUnlinkedMeters}</p>
        ) : (
          <form className="inline-form" onSubmit={link}>
            <label>
              <span className="visually-hidden">{t.linkMeter}</span>
              <select value={meter} onChange={(event) => setMeter(event.target.value)}>
                <option value="">{t.chooseMeter}</option>
                {unlinkedMeters.map((m) => (
                  <option key={m.meter_reference} value={m.meter_reference}>{m.meter_reference}</option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={!meter}>{t.link}</button>
          </form>
        )}
      </section>

      <ApplianceEditor participantId={participant.id} appliances={row.appliances} onChanged={onChanged} />
    </>
  )
}
