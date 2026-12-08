// User interface (component 'User interface' in C4 3.1): router and layout.
// Demo version: no login and no route guards yet; every page uses the demo account.

import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes } from 'react-router'
import { texts } from '../texts'
import { CommunityPage } from './pages/CommunityPage'
import { ParticipantPage } from './pages/ParticipantPage'
import { ParticipantsPage } from './pages/ParticipantsPage'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/stolp" replace />} />
          <Route path="stolp" element={<CommunityPage />} />
          <Route path="deelnemers/:participantId?" element={<ParticipantsPage />} />
          <Route path="deelnemer/:participantId?" element={<ParticipantPage />} />
          <Route path="*" element={<Navigate to="/stolp" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

function Layout() {
  const link = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-link active' : 'nav-link')
  return (
    <div className="page">
      <header className="top-bar">
        <span className="app-title">{texts.appTitle}</span>
        <nav aria-label={texts.nav.label} className="nav">
          <NavLink to="/stolp" className={link}>{texts.nav.community}</NavLink>
          <NavLink to="/deelnemers" className={link}>{texts.nav.participants}</NavLink>
          <NavLink to="/deelnemer" className={link}>{texts.nav.participant}</NavLink>
        </nav>
        <span className="demo-note">{texts.nav.demoNote}</span>
      </header>
      <Outlet />
    </div>
  )
}
