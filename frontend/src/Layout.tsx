import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { GradientBackground } from '@/components/ui/oceanic-shimmer'
import { useApp } from './AppContext'

const STATUS_LABEL: Record<string, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  muted: 'Muted',
}

export function Layout() {
  const { isLive, agentStatus, activePersona, apiError } = useApp()
  const location = useLocation()
  const onHome = location.pathname === '/'

  return (
    <div className="app-shell relative isolate">
      <GradientBackground className="pointer-events-none fixed inset-0 -z-10" />
      <header className="nav-bar">
        <div className="brand-glyph" title="Voice flow" aria-hidden>
          〰️●
        </div>
        <nav className="nav-links">
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/personas">Personas</NavLink>
          <NavLink to="/past">Past sessions</NavLink>
          <NavLink to="/about">About</NavLink>
        </nav>
        <span className={`status-pill ${isLive ? 'live' : ''}`}>
          {apiError ? 'Offline' : isLive ? STATUS_LABEL[agentStatus] : 'Ready'}
        </span>
        <span className="persona-chip">
          <span className="dot" style={{ background: activePersona.color }} />
          {activePersona.displayName}
        </span>
      </header>
      <main className="page">
        {!onHome && (
          <div className="preview-banner">
            UI preview only — no backend or WebRTC. Data and replies are mocked.
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
