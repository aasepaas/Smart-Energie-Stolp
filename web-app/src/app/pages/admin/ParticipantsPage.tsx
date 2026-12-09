// Page 2: all participants in one table; a participant opens on its own route to edit
// name, meters and flexible appliances.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../../../api/client'
import type { Advice, Appliance, Meter, Participant, ParticipantReading } from '../../../api/types'
import { errorText } from '../../../errors'
import { ParticipantDetail } from '../../../features/participants/ParticipantDetail'
import { participantRows, ParticipantTable } from '../../../features/participants/ParticipantTable'
import { formatDate, periodRange, type Period } from '../../../format'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'
import { useLatestImport } from '../../useLatestImport'

interface Data {
  participants: Participant[]
  appliances: Appliance[]
  unlinked: Meter[]
  readings: ParticipantReading[]
  advice: Advice[]
}

export function ParticipantsPage() {
  const t = texts.participantsPage
  const { participantId } = useParams()
  const navigate = useNavigate()
  const { initialPeriod } = useLatestImport()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (period: Period) => {
    const { start, end } = periodRange(period)
    try {
      const [participants, appliances, unlinked, readings, advice] = await Promise.all([
        api.participants(), api.appliances(), api.meters(true),
        api.readings(undefined, start, end, 'day'), api.advice(undefined, period.from, period.to),
      ])
      setData({ participants, appliances, unlinked, readings, advice })
      setError(null)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])

  useEffect(() => {
    if (initialPeriod) load(initialPeriod)
  }, [initialPeriod, load])

  const reload = useCallback(() => (initialPeriod ? load(initialPeriod) : Promise.resolve()), [initialPeriod, load])

  const rows = useMemo(
    () => (data ? participantRows(data.participants, data.appliances, data.readings, data.advice) : []),
    [data],
  )

  if (participantId) {
    const row = rows.find((r) => r.participant.id === participantId)
    return (
      <main>
        {error && <p className="banner" role="alert">{error}</p>}
        {!data ? (
          <p>{texts.common.loading}</p>
        ) : row ? (
          <ParticipantDetail
            key={row.participant.id}
            row={row}
            unlinkedMeters={data.unlinked}
            historyEnd={initialPeriod?.to ?? null}
            onChanged={reload}
            onDeleted={() => reload().then(() => navigate('/beheer/deelnemers'))}
          />
        ) : (
          <p>{t.notFound}</p>
        )}
      </main>
    )
  }

  return (
    <main>
      <PageTitle title={t.title} intro={t.intro} />
      {error && <p className="banner" role="alert">{error}</p>}
      <section aria-label={t.title}>
        <div className="table-toolbar">
          <p className="muted">
            {data ? t.count(rows.length) : texts.common.loading}
            {initialPeriod && <> · {t.periodNote(formatDate(initialPeriod.from, false), formatDate(initialPeriod.to, false))}</>}
          </p>
          <NewParticipant onCreated={async (id) => {
            await reload()
            navigate(`/beheer/deelnemers/${id}`)
          }} onError={setError} />
        </div>
        {data && (rows.length === 0 ? <p className="muted">{t.empty}</p> : <ParticipantTable rows={rows} />)}
      </section>
    </main>
  )
}

function NewParticipant({ onCreated, onError }: { onCreated: (id: string) => void; onError: (message: string) => void }) {
  const t = texts.participantsPage
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      const participant = await api.createParticipant(name.trim())
      setName('')
      onCreated(participant.id)
    } catch (err) {
      onError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <label>
        <span className="visually-hidden">{t.newName}</span>
        <input type="text" placeholder={t.newName} maxLength={100} value={name}
          onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" disabled={busy || !name.trim()}>{t.add}</button>
    </form>
  )
}
