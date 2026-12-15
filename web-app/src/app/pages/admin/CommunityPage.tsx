// Tab "Energiestolp" of the administrator area: simultaneity and forecast of the whole
// community. Importing is on the tab "Imports".

import { useEffect, useState } from 'react'
import { useAuth } from '../../../auth/AuthProvider'
import { isAdmin } from '../../../auth/roles'
import { CommunityForecastSection } from '../../../features/data-view/CommunityForecastSection'
import { SimultaneityDashboard } from '../../../features/data-view/SimultaneityDashboard'
import type { Period } from '../../../format'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'
import { useLatestImport } from '../../useLatestImport'

export function CommunityPage() {
  const { initialPeriod, error } = useLatestImport()
  const { user } = useAuth()
  const [period, setPeriod] = useState<Period | null>(null)

  useEffect(() => {
    if (initialPeriod) setPeriod((current) => current ?? initialPeriod)
  }, [initialPeriod])

  return (
    <main>
      <PageTitle title={texts.communityPage.title} intro={texts.communityPage.intro} />
      {error && <p className="banner" role="alert">{error}</p>}
      {period && <SimultaneityDashboard period={period} onPeriodChange={setPeriod} refreshKey={0} />}
      {isAdmin(user?.role) && <CommunityForecastSection refreshKey={0} />}
    </main>
  )
}
