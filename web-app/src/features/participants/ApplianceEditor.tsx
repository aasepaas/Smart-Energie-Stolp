// Flexible appliances of one participant as an editable table. Several appliances of one
// kind are allowed, each with its own name; kind "Overig" is for custom appliances, whose
// name says what they are (a pool pump, ...).

import { useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import type { Appliance, ApplianceCategory, ComfortLimits } from '../../api/types'
import { errorText } from '../../errors'
import { texts } from '../../texts'

const CATEGORIES = Object.keys(texts.categories) as ApplianceCategory[]

// Sensible starting values per kind for a new appliance
const DEFAULTS: Record<ApplianceCategory, ComfortLimits> = {
  transport: { power_kw: 7.4, earliest_start: '09:00', latest_end: '17:00', min_run_minutes: 120 },
  heat_pump: { power_kw: 3, earliest_start: '08:00', latest_end: '20:00', min_run_minutes: 90 },
  air_conditioning: { power_kw: 2.5, earliest_start: '12:00', latest_end: '18:00', min_run_minutes: 60 },
  washing_machine: { power_kw: 2, earliest_start: '08:00', latest_end: '20:00', min_run_minutes: 120 },
  dishwasher: { power_kw: 1.4, earliest_start: '09:00', latest_end: '21:00', min_run_minutes: 120 },
  tumble_dryer: { power_kw: 2.5, earliest_start: '10:00', latest_end: '18:00', min_run_minutes: 90 },
  water_heater: { power_kw: 3, earliest_start: '08:00', latest_end: '18:00', min_run_minutes: 180 },
  other: { power_kw: 1, earliest_start: '09:00', latest_end: '18:00', min_run_minutes: 60 },
}

/** A name for a new appliance of this kind that the participant does not use yet:
 * "Wasmachine", then "Wasmachine 2", ... Empty for "Overig": the name says what it is. */
export function suggestedName(category: ApplianceCategory, existing: string[]): string {
  if (category === 'other') return ''
  const label = texts.categories[category]
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()))
  if (!taken.has(label.toLowerCase())) return label
  let n = 2
  while (taken.has(`${label} ${n}`.toLowerCase())) n++
  return `${label} ${n}`
}

interface Props {
  participantId: string
  appliances: Appliance[]
  onChanged: () => void
}

export function ApplianceEditor({ participantId, appliances, onChanged }: Props) {
  const t = texts.participantsPage
  const c = t.applianceColumns
  return (
    <section aria-labelledby="appliances-title">
      <h2 id="appliances-title">{t.appliancesTitle}</h2>
      <p className="muted">{t.appliancesIntro}</p>
      <div className="table-scroll">
        <table className="data-table form-table">
          <thead>
            <tr>
              <th scope="col">{c.name}</th>
              <th scope="col">{c.category}</th>
              <th scope="col">{c.power}</th>
              <th scope="col">{c.earliest}</th>
              <th scope="col">{c.latest}</th>
              <th scope="col">{c.minRun}</th>
              <th scope="col"><span className="visually-hidden">Acties</span></th>
            </tr>
          </thead>
          <tbody>
            {appliances.length === 0 && (
              <tr><td colSpan={7} className="muted">{t.noAppliances}</td></tr>
            )}
            {appliances.map((appliance) => (
              <ApplianceRow key={appliance.id} appliance={appliance} onChanged={onChanged} />
            ))}
            <NewApplianceRow
              participantId={participantId}
              existingNames={appliances.map((a) => a.name)}
              onChanged={onChanged}
            />
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ApplianceRow({ appliance, onChanged }: { appliance: Appliance; onChanged: () => void }) {
  const t = texts.participantsPage
  const [name, setName] = useState(appliance.name)
  const [limits, setLimits] = useState<ComfortLimits>(toLimits(appliance))
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const formId = `appliance-${appliance.id}`

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setStatus({ ok: false, text: t.nameRequired })
      return
    }
    try {
      await api.updateAppliance(appliance.id, {
        ...limits, ...(name.trim() !== appliance.name ? { name: name.trim() } : {}),
      })
      setStatus({ ok: true, text: t.saved })
      onChanged()
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) })
    }
  }

  async function remove() {
    try {
      await api.deleteAppliance(appliance.id)
      onChanged()
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) })
    }
  }

  return (
    <tr>
      <th scope="row">
        <form id={formId} onSubmit={save} />
        <input form={formId} type="text" className="name-input" maxLength={100} required
          aria-label={`${t.applianceColumns.name} (${appliance.name})`}
          value={name} onChange={(e) => setName(e.target.value)} />
      </th>
      <td>{texts.categories[appliance.category]}</td>
      <LimitCells limits={limits} onChange={setLimits} formId={formId} label={appliance.name} />
      <td className="actions">
        <button type="submit" form={formId}>{t.save}</button>
        <button type="button" className="link-button danger" onClick={remove}>{t.remove}</button>
        {status && <span className={status.ok ? 'status-done' : 'status-error'} role="status">{status.text}</span>}
      </td>
    </tr>
  )
}

function NewApplianceRow({ participantId, existingNames, onChanged }: {
  participantId: string
  existingNames: string[]
  onChanged: () => void
}) {
  const t = texts.participantsPage
  const [category, setCategory] = useState<ApplianceCategory | ''>('')
  const [name, setName] = useState('')
  const [limits, setLimits] = useState<ComfortLimits>(DEFAULTS.other)
  const [error, setError] = useState<string | null>(null)
  const formId = 'appliance-new'

  function choose(next: ApplianceCategory | '') {
    setCategory(next)
    if (next) {
      setLimits(DEFAULTS[next])
      setName(suggestedName(next, existingNames))
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!category) return
    if (!name.trim()) {
      setError(t.nameRequired)
      return
    }
    try {
      await api.createAppliance({ participant_id: participantId, category, name: name.trim(), ...limits })
      // empty the row for the next appliance
      setCategory('')
      setName('')
      setLimits(DEFAULTS.other)
      setError(null)
      onChanged()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <tr className="new-row">
      <th scope="row">
        <form id={formId} onSubmit={add} />
        <input form={formId} type="text" className="name-input" maxLength={100} disabled={!category}
          aria-label={`${t.addAppliance}: ${t.applianceColumns.name}`}
          placeholder={category === 'other' ? t.namePlaceholder : ''}
          value={name} onChange={(e) => setName(e.target.value)} />
      </th>
      <td>
        <label>
          <span className="visually-hidden">{t.addAppliance}: {t.applianceColumns.category}</span>
          <select form={formId} value={category} onChange={(event) => choose(event.target.value as ApplianceCategory | '')}>
            <option value="">{t.chooseCategory}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{texts.categories[c]}</option>
            ))}
          </select>
        </label>
      </td>
      <LimitCells limits={limits} onChange={setLimits} formId={formId} label={t.addAppliance} disabled={!category} />
      <td className="actions">
        <button type="submit" form={formId} disabled={!category}>{t.add}</button>
        {error && <span className="status-error" role="alert">{error}</span>}
      </td>
    </tr>
  )
}

function LimitCells({ limits, onChange, formId, label, disabled = false }: {
  limits: ComfortLimits
  onChange: (limits: ComfortLimits) => void
  formId: string
  label: string
  disabled?: boolean
}) {
  const c = texts.participantsPage.applianceColumns
  const set = (patch: Partial<ComfortLimits>) => onChange({ ...limits, ...patch })
  return (
    <>
      <td>
        <input form={formId} aria-label={`${label}: ${c.power}`} type="number" min="0.1" max="9999" step="0.1"
          required disabled={disabled} value={limits.power_kw}
          onChange={(e) => set({ power_kw: Number(e.target.value) })} />
      </td>
      <td>
        <input form={formId} aria-label={`${label}: ${c.earliest}`} type="time" required disabled={disabled}
          value={limits.earliest_start} onChange={(e) => set({ earliest_start: e.target.value })} />
      </td>
      <td>
        <input form={formId} aria-label={`${label}: ${c.latest}`} type="time" required disabled={disabled}
          value={limits.latest_end} onChange={(e) => set({ latest_end: e.target.value })} />
      </td>
      <td>
        <input form={formId} aria-label={`${label}: ${c.minRun}`} type="number" min="15" max="1440" step="15"
          required disabled={disabled} value={limits.min_run_minutes}
          onChange={(e) => set({ min_run_minutes: Number(e.target.value) })} />
      </td>
    </>
  )
}

function toLimits(appliance: Appliance): ComfortLimits {
  return {
    power_kw: appliance.power_kw,
    earliest_start: appliance.earliest_start.slice(0, 5),
    latest_end: appliance.latest_end.slice(0, 5),
    min_run_minutes: appliance.min_run_minutes,
  }
}
