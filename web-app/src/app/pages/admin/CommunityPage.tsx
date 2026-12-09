// Page 1: overview of the Energie Stolp, with CSV import and community simultaneity.

import { useEffect, useState } from 'react'
import type { ImportRecord } from '../../../api/types'
import { ImportHistory } from '../../../features/data-import/ImportHistory'
import { UploadPanel } from '../../../features/data-import/UploadPanel'
import { CommunityForecastSection } from '../../../features/data-view/CommunityForecastSection'
import { SimultaneityDashboard } from '../../../features/data-view/SimultaneityDashboard'
import { periodOf, type Period } from '../../../format'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'
import { useLatestImport } from '../../useLatestImport'

export function CommunityPage() {
  const { imports, initialPeriod, error, reload } = useLatestImport()
  const [period, setPeriod] = useState<Period | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (initialPeriod) setPeriod((current) => current ?? initialPeriod)
  }, [initialPeriod])

  function imported(record: ImportRecord) {
    reload()
    if (record.status === 'succeeded' && record.period_start && record.period_end) {
      setPeriod(periodOf(record.period_start, record.period_end))
    }
    setRefreshKey((key) => key + 1) // also reload when the period stays the same
  }

  return (
    <main>
      <PageTitle title={texts.communityPage.title} intro={texts.communityPage.intro} />
      {error && <p className="banner" role="alert">{error}</p>}
      <UploadPanel onImported={imported} />
      {period && <SimultaneityDashboard period={period} onPeriodChange={setPeriod} refreshKey={refreshKey} />}
      <CommunityForecastSection refreshKey={refreshKey} />
      <ImportHistory imports={imports} />
    </main>
  )
}
