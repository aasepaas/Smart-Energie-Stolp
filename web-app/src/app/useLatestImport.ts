// The period the pages start with, so there is data to show straight away.
//
// An administrator gets the imports and the period of the most recent successful import.
// Other roles may not read the imports; for them the period ends on the last day with
// community data (simultaneity, readable for every role).

import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import type { ImportRecord, SimultaneityBucket } from '../api/types'
import { useAuth } from '../auth/AuthProvider'
import { isAdmin } from '../auth/roles'
import { addDays, lastDays, localDate, periodOf, periodRange, type Period } from '../format'

const DEFAULT_DAYS = 28

export function latestPeriod(records: ImportRecord[]): Period {
  const latest = records.find((r) => r.status === 'succeeded' && r.period_start && r.period_end)
  return latest ? periodOf(latest.period_start!, latest.period_end!) : lastDays(DEFAULT_DAYS)
}

/** DEFAULT_DAYS ending on the last day with data, or the last DEFAULT_DAYS without data. */
export function periodFromDays(days: SimultaneityBucket[]): Period {
  if (days.length === 0) return lastDays(DEFAULT_DAYS)
  const last = localDate(new Date(days[days.length - 1].ts))
  return { from: addDays(last, 1 - DEFAULT_DAYS), to: last }
}

async function latestDataPeriod(): Promise<Period> {
  const today = lastDays(1).to
  const { start, end } = periodRange({ from: addDays(today, -365), to: today })
  return periodFromDays((await api.simultaneity(start, end, 'day')).rows)
}

export function useLatestImport() {
  const { user } = useAuth()
  const admin = isAdmin(user?.role)
  const [imports, setImports] = useState<ImportRecord[]>([])
  const [initialPeriod, setInitialPeriod] = useState<Period | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!admin) return []
    try {
      const records = await api.imports()
      setImports(records)
      setError(null)
      return records
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return []
    }
  }, [admin])

  useEffect(() => {
    if (!user) return
    if (admin) {
      reload().then((records) => setInitialPeriod(latestPeriod(records)))
    } else {
      latestDataPeriod().then(setInitialPeriod, () => setInitialPeriod(lastDays(DEFAULT_DAYS)))
    }
  }, [user, admin, reload])

  return { imports, initialPeriod, error, reload }
}
