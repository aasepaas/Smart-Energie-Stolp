// User interface (component 'User interface' in C4 3.1): router with two separate areas.
//
//   /login          login for participants and the administrator (demo: no check yet)
//   /beheer/...     administrator: Energiestolp, Deelnemers, Instellingen
//   /deelnemer/...  participant: Morgen, Mijn verbruik, Besparing
//
// Demo version: every request still uses the demo account; there are no route guards
// per role yet. The participant area only remembers which participant logged in.

import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AdminLayout } from './AdminLayout'
import { CommunityPage } from './pages/admin/CommunityPage'
import { ParticipantsPage } from './pages/admin/ParticipantsPage'
import { SettingsPage } from './pages/admin/SettingsPage'
import { HistoryPage } from './pages/participant/HistoryPage'
import { LoginPage } from './pages/LoginPage'
import { SavingsPage } from './pages/participant/SavingsPage'
import { TomorrowPage } from './pages/participant/TomorrowPage'
import { ParticipantLayout } from './ParticipantLayout'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<Navigate to="/login" replace />} />

        <Route path="beheer" element={<AdminLayout />}>
          <Route index element={<Navigate to="stolp" replace />} />
          <Route path="stolp" element={<CommunityPage />} />
          <Route path="deelnemers/:participantId?" element={<ParticipantsPage />} />
          <Route path="instellingen" element={<SettingsPage />} />
        </Route>

        <Route path="login" element={<LoginPage />} />
        <Route path="deelnemer" element={<ParticipantLayout />}>
          <Route index element={<Navigate to="morgen" replace />} />
          <Route path="morgen" element={<TomorrowPage />} />
          <Route path="verbruik" element={<HistoryPage />} />
          <Route path="besparing" element={<SavingsPage />} />
        </Route>

        {/* earlier addresses of the demo */}
        <Route path="stolp" element={<Navigate to="/beheer/stolp" replace />} />
        <Route path="deelnemers/*" element={<Navigate to="/beheer/deelnemers" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
