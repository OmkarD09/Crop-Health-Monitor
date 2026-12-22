import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, LogOut, Menu, Sprout, User as UserIcon, X } from 'lucide-react'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const NAV_LABELS: Record<
  Lang,
  {
    home: string
    farms: string
    explore: string
    compare: string
    alerts: string
    ask: string
    draw: string
    profile: string
    status: string
    signIn: string
    signOut: string
  }
> = {
  en: {
    home: 'Overview',
    farms: 'My Fields',
    explore: 'Explore',
    compare: 'Compare',
    alerts: 'Alerts',
    ask: 'Ask AI',
    draw: 'Draw Field',
    profile: 'Profile',
    status: 'System status',
    signIn: 'Sign in',
    signOut: 'Sign out',
  },
  mr: {
    home: 'आढावा',
    farms: 'माझी शेते',
    explore: 'नकाशा पहा',
    compare: 'तुलना',
    alerts: 'सूचना',
    ask: 'प्रश्नोत्तरे',
    draw: 'सीमा आखा',
    profile: 'खाते',
    status: 'सिस्टम स्थिती',
    signIn: 'लॉगिन',
    signOut: 'लॉग आउट',
  },
  hi: {
    home: 'सारांश',
    farms: 'मेरे खेत',
    explore: 'नक्शा देखें',
    compare: 'तुलना',
    alerts: 'अलर्ट',
    ask: 'सवाल पूछें',
    draw: 'सीमा बनाएँ',
    profile: 'प्रोफ़ाइल',
    status: 'सिस्टम स्थिति',
    signIn: 'साइन इन',
    signOut: 'साइन आउट',
  },
}

export default function AtlasLayout({ children }: { children: ReactNode }) {
  const { lang, setLang, unreadAlertCount, isLive, user, authNotice, clearAuthNotice, logout } = useAtlas()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const isHome = pathname === '/'
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const labels = NAV_LABELS[lang]
  const brand = SITE_COPY[lang].brand

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await logout()
      setMenuOpen(false)
      setProfileMenuOpen(false)
      if (pathname.startsWith('/farms/') && pathname !== '/farms') {
        navigate('/login')
      }
    } finally {
      setSigningOut(false)
    }
  }

  useEffect(() => {
    setMenuOpen(false)
    setProfileMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pathname])

  useEffect(() => {
    if (!profileMenuOpen) return
    function onDocClick(e: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false)
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [profileMenuOpen])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const solidHeader = !isHome || scrolled || menuOpen

  return (
    <div className="atlas-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className={`atlas-header ${solidHeader ? 'is-scrolled' : ''}`}>
        <Link className="atlas-wordmark" to="/">
          <Sprout size={21} aria-hidden="true" />
          <span>{brand}</span>
        </Link>

        <nav className="atlas-nav-links" aria-label="Primary">
          <NavLink to="/" end>{labels.home}</NavLink>
          <NavLink to="/farms">{labels.farms}</NavLink>
          <NavLink to="/explore">{labels.explore}</NavLink>
          <NavLink to="/compare">{labels.compare}</NavLink>
          <NavLink to="/alerts" className="nav-with-count">
            <span>{labels.alerts}</span>
            {unreadAlertCount > 0 && (
              <span className="nav-count" aria-label={`${unreadAlertCount} unread`}>
                {unreadAlertCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/ask">{labels.ask}</NavLink>
        </nav>

        <div className="atlas-header-right">
          <div className="lang-switch" role="group" aria-label="Language">
            {(['en', 'mr', 'hi'] as Lang[]).map(code => (
              <button
                key={code}
                type="button"
                aria-pressed={lang === code}
                onClick={() => setLang(code)}
              >
                {code === 'en' ? 'EN' : code === 'mr' ? 'मरा' : 'हिं'}
              </button>
            ))}
          </div>

          {isLive ? (
            <div className="profile-menu-wrap desktop-profile-link" ref={profileMenuRef}>
              <button
                type="button"
                className={`header-profile-link ${profileMenuOpen || pathname === '/profile' ? 'is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-label={`Account menu: ${user?.display_name}`}
                onClick={() => setProfileMenuOpen(v => !v)}
              >
                <span className="mode-dot" aria-hidden="true" />
                <UserIcon size={15} aria-hidden="true" />
                <span>{user?.display_name.split(' ')[0]}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>

              {profileMenuOpen && (
                <div className="profile-dropdown" role="menu" aria-label={labels.profile}>
                  <Link
                    to="/profile"
                    role="menuitem"
                    className="profile-dropdown-item"
                    onClick={() => setProfileMenuOpen(false)}
                  >
                    <UserIcon size={15} aria-hidden="true" />
                    <span>{labels.profile}</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-dropdown-item is-danger"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                  >
                    <LogOut size={15} aria-hidden="true" />
                    <span>{labels.signOut}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/login"
              state={{ from: pathname }}
              className={`header-profile-link desktop-profile-link ${pathname === '/login' ? 'is-active' : ''}`}
              aria-label={labels.signIn}
            >
              <UserIcon size={15} aria-hidden="true" />
              <span>{labels.signIn}</span>
            </Link>
          )}

          <Link className="btn-primary header-cta desktop-only-cta" to="/draw">
            {labels.draw}
          </Link>

          <button
            type="button"
            className="mobile-menu-btn"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(v => !v)}
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </header>

      {menuOpen && (
        <nav className="mobile-drawer" aria-label="Mobile navigation">
          <NavLink to="/" end>{labels.home}</NavLink>
          <NavLink to="/farms">{labels.farms}</NavLink>
          <NavLink to="/explore">{labels.explore}</NavLink>
          <NavLink to="/compare">{labels.compare}</NavLink>
          <NavLink to="/alerts">
            {labels.alerts} {unreadAlertCount > 0 ? `(${unreadAlertCount})` : ''}
          </NavLink>
          <NavLink to="/ask">{labels.ask}</NavLink>
          <NavLink to="/draw">{labels.draw}</NavLink>
          {isLive ? (
            <>
              <NavLink to="/profile">{`${labels.profile} (${user?.username})`}</NavLink>
              <NavLink to="/status">{labels.status}</NavLink>
              <button
                type="button"
                className="mobile-signout-btn"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut size={18} aria-hidden="true" />
                <span>{labels.signOut}</span>
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" state={{ from: pathname }}>{labels.signIn}</NavLink>
              <NavLink to="/profile">{labels.profile}</NavLink>
              <NavLink to="/status">{labels.status}</NavLink>
            </>
          )}
        </nav>
      )}

      <main id="main-content" className={isHome ? '' : 'subpage-main'}>
        {authNotice && (
          <div className="atlas-container" style={{ paddingTop: 16 }}>
            <div className="mode-strip" role="status">
              <span>{authNotice}</span>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <Link className="inline-text-link" to="/login" state={{ from: pathname }}>
                  {labels.signIn}
                </Link>
                <button type="button" className="btn-outline" onClick={clearAuthNotice}>
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}
        {children}
      </main>

      <footer className="atlas-footer">
        <div className="atlas-container">
          <div className="footer-top">
            <p className="footer-mast">{brand}</p>
            <div className="footer-links">
              <Link to="/">{labels.home}</Link>
              <Link to="/farms">{labels.farms}</Link>
              <Link to="/explore">{labels.explore}</Link>
              <Link to="/compare">{labels.compare}</Link>
              <Link to="/alerts">{labels.alerts}</Link>
              <Link to="/ask">{labels.ask}</Link>
              <Link to="/draw">{labels.draw}</Link>
              <Link to="/profile">{labels.profile}</Link>
              <Link to="/status">{labels.status}</Link>
            </div>
          </div>
          <div className="footer-bottom">
            <span>
              {isLive
                ? `Connected to live local API as @${user?.username}. Satellite anomalies remain inspection leads, not confirmed diagnoses.`
                : 'Preview mode uses real Maharashtra coordinates, Copernicus Sentinel tile metadata & Open-Meteo weather (greenness curves are illustrative). Sign in for live PostGIS farms.'}
            </span>
            <span>Built for clear decisions on foot.</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
