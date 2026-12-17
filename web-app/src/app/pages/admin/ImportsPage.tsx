// Tab "Imports" of the administrator area: import a CSV export, see what has been
// imported (with the reason when an import failed), and where meter data is missing.

import { useEffect, useState } from 'react'
import type { ImportRecord } from '../../../api/types'
import { DataQuality } from '../../../features/data-import/DataQuality'
import { ImportHistory } from '../../../features/data-import/ImportHistory'
import { UploadPanel } from '../../../features/data-import/UploadPanel'
import { periodOf, type Period } from '../../../format'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'
import { useLatestImport } from '../../useLatestImport'

export function ImportsPage() {
  const { imports, initialPeriod, error, reload } = useLatestImport()
  const [period, setPeriod] = useState<Period | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (initialPeriod) setPeriod((current) => current ?? initialPeriod)
  }, [initialPeriod])

  function imported(record: ImportRecord) {
    reload()
    // check the data of the new export straight away
    if (record.status === 'succeeded' && record.period_start && record.period_end) {
      setPeriod(periodOf(record.period_start, record.period_end))
    }
    setRefreshKey((key) => key + 1)
  }

  return (
    <main>
      <PageTitle title={texts.importsPage.title} intro={texts.importsPage.intro} />
      {error && <p className="banner" role="alert">{error}</p>}
      <UploadPanel onImported={imported} />
      <ImportHistory imports={imports} />
      {period && <DataQuality period={period} onPeriodChange={setPeriod} refreshKey={refreshKey} />}
    </main>
  )
}
