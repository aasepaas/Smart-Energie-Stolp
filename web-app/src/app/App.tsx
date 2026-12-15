// User interface (component 'User interface' in C4 3.1): router with two separate areas,
// guarded per role (the Frontend API and the database check again).
//
//   /login          login for every role
//   /wachtwoord     change your own password (first, with a temporary password)
//   /beheer/...     administrator: Energiestolp, Imports, Deelnemers, Accounts, Instellingen
//                   (a viewer only gets Energiestolp)
//   /deelnemer/...  participant: Morgen, Mijn verbruik, Besparing (an administrator can look along)

import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthProvider, useAuth } from '../auth/AuthProvider'
import { RequireRole } from '../auth/RequireRole'
import { ADMINS, homeFor } from '../auth/roles'
import { texts } from '../texts'
import { AdminLayout } from './AdminLayout'
import { AccountsPage } from './pages/admin/AccountsPage'
import { CommunityPage } from './pages/admin/CommunityPage'
import { ImportsPage } from './pages/admin/ImportsPage'
import { ParticipantsPage } from './pages/admin/ParticipantsPage'
import { SettingsPage } from './pages/admin/SettingsPage'
import { LoginPage } from './pages/LoginPage'
import { HistoryPage } from './pages/participant/HistoryPage'
import { SavingsPage } from './pages/participant/SavingsPage'
import { TomorrowPage } from './pages/participant/TomorrowPage'
import { PasswordPage } from './pages/PasswordPage'
import { ParticipantLayout } from './ParticipantLayout'

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route index element={<Home />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="wachtwoord" element={<PasswordPage />} />

          <Route path="beheer" element={<RequireRole roles={[...ADMINS, 'viewer']}><AdminLayout /></RequireRole>}>
            <Route index element={<Navigate to="stolp" replace />} />
            <Route path="stolp" element={<CommunityPage />} />
            <Route path="imports" element={<RequireRole roles={ADMINS}><ImportsPage /></RequireRole>} />
            <Route path="deelnemers/:participantId?" element={<RequireRole roles={ADMINS}><ParticipantsPage /></RequireRole>} />
            <Route path="accounts" element={<RequireRole roles={ADMINS}><AccountsPage /></RequireRole>} />
            <Route path="instellingen" element={<RequireRole roles={ADMINS}><SettingsPage /></RequireRole>} />
          </Route>

          <Route path="deelnemer" element={<RequireRole roles={['participant', ...ADMINS]}><ParticipantLayout /></RequireRole>}>
            <Route index element={<Navigate to="morgen" replace />} />
            <Route path="morgen" element={<TomorrowPage />} />
            <Route path="verbruik" element={<HistoryPage />} />
            <Route path="besparing" element={<SavingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

/** "/": the home page of the logged in role, otherwise the login screen. */
function Home() {
  const { status, user } = useAuth()
  if (status === 'loading') return <div className="page"><p>{texts.common.loading}</p></div>
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={user.must_change_password ? '/wachtwoord' : homeFor(user.role)} replace />
}
