// Layout of the administrator area: its own tabs, separate from the participant area.
// Without an administrator login (demo: no check yet) it sends you to /login.

import { Navigate, NavLink, Outlet, useNavigate } from 'react-router'
import { texts } from '../texts'
import { loadAdminSession, saveAdminSession } from './session'
import { ThemeToggle } from './ThemeToggle'

export function AdminLayout() {
  const t = texts.admin
  const navigate = useNavigate()
  if (!loadAdminSession()) return <Navigate to="/login" replace />

  function logout() {
    saveAdminSession(false)
    navigate('/login')
  }

  const link = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-link active' : 'nav-link')
  return (
    <div className="page">
      <header className="top-bar">
        <span className="app-title">{texts.appTitle} <span className="area">· {t.area}</span></span>
        <nav aria-label={t.navLabel} className="nav">
          <NavLink to="/beheer/stolp" className={link}>{t.community}</NavLink>
          <NavLink to="/beheer/deelnemers" className={link}>{t.participants}</NavLink>
          <NavLink to="/beheer/instellingen" className={link}>{t.settings}</NavLink>
        </nav>
        <span className="top-bar-end">
          <span className="demo-note">{t.demoNote}</span>
          <ThemeToggle />
          <button type="button" className="link-button" onClick={logout}>{t.logout}</button>
        </span>
      </header>
      <Outlet />
    </div>
  )
}
