// The imports and the period of the most recent successful import: the pages start
// there, so the demo shows data straight away.

import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import type { ImportRecord } from '../api/types'
import { lastDays, periodOf, type Period } from '../format'

const DEFAULT_DAYS = 28

export function latestPeriod(records: ImportRecord[]): Period {
  const latest = records.find((r) => r.status === 'succeeded' && r.period_start && r.period_end)
  return latest ? periodOf(latest.period_start!, latest.period_end!) : lastDays(DEFAULT_DAYS)
}

export function useLatestImport() {
  const [imports, setImports] = useState<ImportRecord[]>([])
  const [initialPeriod, setInitialPeriod] = useState<Period | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const records = await api.imports()
      setImports(records)
      setError(null)
      return records
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return []
    }
  }, [])

  useEffect(() => {
    reload().then((records) => setInitialPeriod(latestPeriod(records)))
  }, [reload])

  return { imports, initialPeriod, error, reload }
}
