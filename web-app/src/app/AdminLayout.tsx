// Layout of the administrator area: its own tabs, separate from the participant area.
// A viewer (for example the client) only gets the overview of the Energie Stolp.

import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { isAdmin } from '../auth/roles'
import { texts } from '../texts'
import { ThemeToggle } from './ThemeToggle'

export function AdminLayout() {
  const t = texts.admin
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const admin = isAdmin(user?.role)

  async function leave() {
    await logout()
    navigate('/login')
  }

  const link = ({ isActive }: { isActive: boolean }) => (isActive ? 'nav-link active' : 'nav-link')
  return (
    <div className="page">
      <header className="top-bar">
        <span className="app-title">{texts.appTitle} <span className="area">· {admin ? t.area : t.viewerArea}</span></span>
        <nav aria-label={t.navLabel} className="nav">
          <NavLink to="/beheer/stolp" className={link}>{t.community}</NavLink>
          {admin && (
            <>
              <NavLink to="/beheer/imports" className={link}>{t.imports}</NavLink>
              <NavLink to="/beheer/deelnemers" className={link}>{t.participants}</NavLink>
              <NavLink to="/beheer/accounts" className={link}>{t.accounts}</NavLink>
              <NavLink to="/beheer/instellingen" className={link}>{t.settings}</NavLink>
            </>
          )}
        </nav>
        <span className="top-bar-end">
          {user && <span className="who">{user.email}</span>}
          <Link to="/wachtwoord">{t.changePassword}</Link>
          <ThemeToggle />
          <button type="button" className="link-button" onClick={leave}>{t.logout}</button>
        </span>
      </header>
      <Outlet />
    </div>
  )
}
