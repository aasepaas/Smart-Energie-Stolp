// Tab "Instellingen" of the administrator area.

import { TariffSettings } from '../../../features/settings/TariffSettings'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'

export function SettingsPage() {
  return (
    <main>
      <PageTitle title={texts.settingsPage.title} intro={texts.settingsPage.intro} />
      <TariffSettings />
    </main>
  )
}
