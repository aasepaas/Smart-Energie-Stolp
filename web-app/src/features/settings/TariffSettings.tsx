// Settings (component 'Settings' in C4 3.1): the energy price parameters of the price
// indication. Stored as settings tariff_stolp_eur_per_kwh and
// tariff_dynamic_surcharge_eur_per_kwh; the Frontend API uses them right away.

import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import { errorText } from '../../errors'
import { formatEuro } from '../../format'
import { texts } from '../../texts'

const EXAMPLE_PRICE = 0.1 // euro per kWh on the day-ahead market, for the example line

export function TariffSettings() {
  const t = texts.settingsPage
  const [stolp, setStolp] = useState('')
  const [surcharge, setSurcharge] = useState('')
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.tariffs().then(
      (tariffs) => {
        setStolp(String(tariffs.stolp_eur_per_kwh).replace('.', ','))
        setSurcharge(String(tariffs.dynamic_surcharge_eur_per_kwh).replace('.', ','))
      },
      (err) => setStatus({ ok: false, text: errorText(err) }),
    )
  }, [])

  const stolpValue = parseAmount(stolp)
  const surchargeValue = parseAmount(surcharge)
  const valid = stolpValue !== null && surchargeValue !== null

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!valid) {
      setStatus({ ok: false, text: t.invalid })
      return
    }
    setBusy(true)
    try {
      await api.putSetting('tariff_stolp_eur_per_kwh', stolpValue)
      await api.putSetting('tariff_dynamic_surcharge_eur_per_kwh', surchargeValue)
      setStatus({ ok: true, text: t.saved })
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="tariffs-title">
      <h2 id="tariffs-title">{t.tariffsTitle}</h2>
      <p className="muted">{t.tariffsIntro}</p>
      <form className="settings-form" onSubmit={save}>
        <label>
          <span className="field-label">{t.stolpTariff}</span>
          <input type="text" inputMode="decimal" value={stolp} onChange={(event) => setStolp(event.target.value)} />
          <span className="help">{t.stolpHelp}</span>
        </label>
        <label>
          <span className="field-label">{t.surcharge}</span>
          <input type="text" inputMode="decimal" value={surcharge} onChange={(event) => setSurcharge(event.target.value)} />
          <span className="help">{t.surchargeHelp}</span>
        </label>
        {valid && (
          <p className="example">
            {t.example(formatEuro(EXAMPLE_PRICE), formatEuro(EXAMPLE_PRICE + surchargeValue),
              formatEuro(stolpValue), formatEuro(EXAMPLE_PRICE + surchargeValue - stolpValue))}
          </p>
        )}
        <div>
          <button type="submit" disabled={busy}>{t.save}</button>
        </div>
        {status && (
          <p className={status.ok ? 'status status-done' : 'status status-error'} role="status">{status.text}</p>
        )}
      </form>
    </section>
  )
}

/** A euro amount between 0 and 2, written with a comma or a point; otherwise null. */
export function parseAmount(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  if (text.trim() === '' || !Number.isFinite(value) || value < 0 || value > 2) return null
  return Math.round(value * 100_000) / 100_000
}
