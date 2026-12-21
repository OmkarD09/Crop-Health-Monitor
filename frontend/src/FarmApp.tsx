import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  Bell,
  Bot,
  Home,
  LogOut,
  Map as MapIcon,
  MapPin,
  Moon,
  Plus,
  Sprout,
  Sun,
  User as UserIcon,
} from 'lucide-react'
import {
  api,
  ApiError,
  session,
  type Analysis,
  type Farm,
  type FarmTimeline,
  type Lang,
  type MonitoringStatus,
  type Point,
  type User,
  type WeatherSnapshot,
  type ZonesPayload,
} from './api'
import { TAB_ORDER, UI_COPY, type AppTab } from './i18n'
import HomeView from './HomeView'
import AccountForm from './features/auth/AccountForm'
import ErrorBoundary from './components/ui/ErrorBoundary'
import ScrollProgressBar from './components/ui/ScrollProgressBar'
import { WorkspaceSkeleton } from './components/ui/Skeleton'
import { useToast } from './components/ui/ToastProvider'
import { useSunlightMode } from './hooks/useSunlightMode'

const FarmDetail = lazy(() => import('./features/farm/FarmDetail'))
const BoundaryEditor = lazy(() => import('./BoundaryEditor'))
const AiEvaluation = lazy(() => import('./AiEvaluation'))
const WeatherMonitoring = lazy(() => import('./WeatherMonitoring'))
const ProfileView = lazy(() => import('./ProfileView'))
const ExploreArea = lazy(() => import('./ExploreArea'))

function tabFromPath(pathname: string): AppTab {
  if (pathname.startsWith('/farms/')) return 'my-farm'
  if (pathname === '/alerts') return 'alerts'
  if (pathname === '/ask-ai') return 'ask-ai'
  if (pathname === '/profile') return 'profile'
  return 'home'
}

export default function FarmApp() {
  const location = useLocation()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [sunlightMode, setSunlightMode] = useSunlightMode()

  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [farms, setFarms] = useState<Farm[]>([])
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<Farm | null>(null)
  const [activeTab, setActiveTab] = useState<AppTab>(() => tabFromPath(location.pathname))
  const [editor, setEditor] = useState(() =>
    location.pathname === '/farms/new' || location.pathname.endsWith('/edit')
  )
  const [editing, setEditing] = useState<Farm | undefined>()
  const [draftPoints, setDraftPoints] = useState<Point[] | undefined>()
  const [exploreMode, setExploreMode] = useState(() => location.pathname === '/explore')
  const [busy, setBusy] = useState(false)
  const [farmsLoaded, setFarmsLoaded] = useState(false)

  const [analyses, setAnalyses] = useState<Analysis[]>([])
  const [activeAnalysis, setActiveAnalysis] = useState<Analysis | null>(null)
  const [zonesData, setZonesData] = useState<ZonesPayload | null>(null)
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null)
  const [monitoring, setMonitoring] = useState<MonitoringStatus | null>(null)
  const [timeline, setTimeline] = useState<FarmTimeline | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsMessage, setPrefsMessage] = useState('')
  const syncSigRef = useRef('')
  const tabRefs = useRef<Record<AppTab, HTMLButtonElement | null>>({
    home: null,
    'my-farm': null,
    alerts: null,
    'ask-ai': null,
    profile: null,
  })

  const lang: Lang = user?.preferred_language || 'en'
  const copy = UI_COPY[lang]
  const activeFarm = useMemo(() => selected || farms[0] || null, [selected, farms])

  // Apply daylight theme class on <html> so color-scheme, scrollbars & select options sync
  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', sunlightMode ? '#f4f6f9' : '#0b0f14')
  }, [sunlightMode])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    const path = location.pathname
    if (path === '/explore') {
      setExploreMode(true)
      setEditor(false)
      return
    }
    if (path === '/farms/new') {
      setExploreMode(false)
      setEditing(undefined)
      setEditor(true)
      return
    }
    if (path.endsWith('/edit') && path.startsWith('/farms/')) {
      setExploreMode(false)
      setActiveTab('my-farm')
      setEditor(true)
      return
    }
    setExploreMode(false)
    setEditor(false)
    setActiveTab(tabFromPath(path))
  }, [location.pathname])

  async function loadUser() {
    setLoading(true)
    setError('')
    try {
      const u = await api<User>('/auth/me')
      session(u)
      setUser(u)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    document.title = 'My farms · Crop Health Monitor'
    void loadUser()
  }, [])

  useEffect(() => {
    function expired() {
      setUser(null)
      session(null)
      setFarms([])
      setFarmsLoaded(false)
      setSelected(null)
      setEditor(false)
      setExploreMode(false)
      setActiveTab('home')
      navigate('/', { replace: true })
      setError('Your session ended. Please sign in again.')
    }
    window.addEventListener('session-expired', expired)
    return () => window.removeEventListener('session-expired', expired)
  }, [navigate])

  async function loadFarms(more = false) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ items: Farm[]; total: number }>(
        '/farms?offset=' + (more ? farms.length : 0)
      )
      setFarms(more ? [...farms, ...result.items] : result.items)
      setTotal(result.total)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
      setFarmsLoaded(true)
    }
  }

  useEffect(() => {
    if (user) {
      setFarmsLoaded(false)
      void loadFarms()
    } else {
      setFarmsLoaded(false)
    }
  }, [user?.id])

  useEffect(() => {
    if (!user || !farmsLoaded) return
    const match = location.pathname.match(/^\/farms\/([^/]+)/)
    const urlFarmId = match?.[1]
    if (urlFarmId && urlFarmId !== 'new' && selected?.id !== urlFarmId) {
      const exists = farms.find(f => f.id === urlFarmId)
      if (exists) {
        api<Farm>('/farms/' + urlFarmId)
          .then(f => {
            setSelected(f)
            if (location.pathname.endsWith('/edit')) setEditing(f)
          })
          .catch(() => {})
      }
    }
  }, [user, farmsLoaded, location.pathname, farms, selected?.id])

  useEffect(() => {
    if (!user || !activeFarm) {
      setAnalyses([])
      setActiveAnalysis(null)
      setZonesData(null)
      setWeather(null)
      setMonitoring(null)
      setTimeline(null)
      return
    }
    let cancelled = false
    ;(async () => {
      const [anList, w, m, t] = await Promise.all([
        api<Analysis[]>(`/farms/${activeFarm.id}/analyses`).catch(() => [] as Analysis[]),
        api<WeatherSnapshot>(`/farms/${activeFarm.id}/weather`).catch(() => null),
        api<MonitoringStatus>(`/farms/${activeFarm.id}/monitoring`).catch(() => null),
        api<FarmTimeline>(`/farms/${activeFarm.id}/timeline?lang=${lang}`).catch(() => null),
      ])
      if (cancelled) return
      const usable =
        anList.find(a => a.state === 'ready' || a.state === 'partial') || anList[0] || null
      const z =
        usable && (usable.state === 'ready' || usable.state === 'partial')
          ? await api<ZonesPayload>(`/analyses/${usable.id}/zones`).catch(() => null)
          : null
      if (cancelled) return
      setAnalyses(anList)
      setActiveAnalysis(usable)
      setZonesData(z)
      if (w) setWeather(w)
      if (m) setMonitoring(m)
      if (t) setTimeline(t)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, activeFarm?.id, lang, refreshKey])

  async function openFarm(id: string) {
    setBusy(true)
    setError('')
    try {
      const f = await api<Farm>('/farms/' + id)
      setSelected(f)
      setEditor(false)
      setExploreMode(false)
      setActiveTab('my-farm')
      navigate(`/farms/${f.id}`)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function selectHomeFarm(id: string) {
    try {
      const f = await api<Farm>('/farms/' + id)
      setSelected(f)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await api('/auth/logout', 'POST')
      session(null)
      setUser(null)
      setSelected(null)
      setFarms([])
      setFarmsLoaded(false)
      setEditor(false)
      setExploreMode(false)
      setActiveTab('home')
      navigate('/', { replace: true })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function updatePreferences(patch: {
    preferred_language?: Lang
    large_text?: boolean
    read_aloud?: boolean
    alerts_enabled?: boolean
  }) {
    const prevUser = user
    if (prevUser) setUser({ ...prevUser, ...patch })
    setSavingPrefs(true)
    setPrefsMessage('')
    try {
      const updated = await api<User>('/auth/preferences', 'PATCH', patch)
      session(updated)
      setUser(updated)
      const msg = UI_COPY[updated.preferred_language].profileTab.savedNote
      setPrefsMessage(msg)
      notify(msg, 'success')
    } catch (e) {
      if (prevUser) setUser(prevUser)
      setError((e as Error).message)
    } finally {
      setSavingPrefs(false)
    }
  }

  function saved(f: Farm) {
    setSelected(f)
    setEditor(false)
    setExploreMode(false)
    setDraftPoints(undefined)
    setActiveTab('my-farm')
    navigate(`/farms/${f.id}`)
    void loadFarms()
    setRefreshKey(n => n + 1)
    notify(`${f.name} saved.`, 'success')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleAnalysesSync = useCallback((items: Analysis[], current: Analysis | null) => {
    setAnalyses(items)
    setActiveAnalysis(current)
    const sig = `${items.length}:${current?.id || ''}:${current?.state || ''}`
    if (sig !== syncSigRef.current) {
      syncSigRef.current = sig
      setRefreshKey(n => n + 1)
    }
  }, [])

  const handleVisitsChange = useCallback(() => {
    setRefreshKey(n => n + 1)
  }, [])

  const handleWeatherSync = useCallback(
    (data: { weather: WeatherSnapshot; monitoring: MonitoringStatus; timeline: FarmTimeline }) => {
      setWeather(data.weather)
      setMonitoring(data.monitoring)
      setTimeline(data.timeline)
    },
    []
  )

  function switchTab(next: AppTab) {
    setEditor(false)
    setExploreMode(false)
    setActiveTab(next)
    if (next === 'home') navigate('/')
    else if (next === 'alerts') navigate('/alerts')
    else if (next === 'ask-ai') navigate('/ask-ai')
    else if (next === 'profile') navigate('/profile')
    else if (next === 'my-farm') {
      const target = selected || farms[0]
      if (target) {
        navigate(`/farms/${target.id}`)
        if (!selected) void openFarm(target.id)
      } else {
        navigate('/')
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleTabKeyDown(event: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIdx = (idx + 1) % TAB_ORDER.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length
    else if (event.key === 'Home') nextIdx = 0
    else if (event.key === 'End') nextIdx = TAB_ORDER.length - 1
    if (nextIdx !== null) {
      event.preventDefault()
      const targetTab = TAB_ORDER[nextIdx]
      switchTab(targetTab)
      tabRefs.current[targetTab]?.focus()
    }
  }

  const unreadAlertsCount = useMemo(
    () => (timeline?.alerts || []).filter(a => !a.acknowledged).length,
    [timeline]
  )

  const initials = useMemo(() => {
    const parts = (user?.display_name || 'F').trim().split(/\s+/)
    return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('')
  }, [user?.display_name])

  const tabIcon = (tab: AppTab) => {
    if (tab === 'home') return <Home size={17} aria-hidden="true" />
    if (tab === 'my-farm') return <MapIcon size={17} aria-hidden="true" />
    if (tab === 'alerts') return <Bell size={17} aria-hidden="true" />
    if (tab === 'ask-ai') return <Bot size={17} aria-hidden="true" />
    return <UserIcon size={17} aria-hidden="true" />
  }

  const renderEmptyOnboarding = () => (
    <section className="empty-farms">
      <span className="empty-icon">
        <MapPin size={27} aria-hidden="true" />
      </span>
      <h2>{copy.home.emptyHeading}</h2>
      <p>{copy.home.emptyBody}</p>
      <button
        type="button"
        onClick={() => {
          setEditing(undefined)
          setDraftPoints(undefined)
          setEditor(true)
          navigate('/farms/new')
        }}
      >
        <Plus size={18} aria-hidden="true" />
        {copy.addFirstFarm}
      </button>
    </section>
  )

  /* Public / Sign-in Shell */
  if (!loading && !user) {
    return (
      <div className={`farm-app ${sunlightMode ? 'sunlight-mode' : ''}`}>
        <a className="skip-link" href="#main-content">{copy.skipToContent}</a>
        <header className="public-header">
          <a className="rail-brand" href="/">
            <span className="rail-brand-mark">
              <Sprout size={19} aria-hidden="true" />
            </span>
            <span translate="no">
              {copy.brandName}
              <small>S2 · S1 OBSERVATION</small>
            </span>
          </a>
          <div className="public-header-actions">
            <button
              type="button"
              className="secondary"
              aria-label={sunlightMode ? 'Switch to dark mode' : 'Switch to daylight mode'}
              onClick={() => setSunlightMode(!sunlightMode)}
            >
              {sunlightMode ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
              <span>{sunlightMode ? 'Dark' : 'Light'}</span>
            </button>
            <a className="public-status-link" href="/status" aria-label={copy.systemStatus}>
              <Activity size={15} aria-hidden="true" />
              <span>{copy.systemStatus}</span>
            </a>
          </div>
        </header>
        {error && (
          <div className="global-error" role="alert">
            <span>{error}</span>
          </div>
        )}
        <AccountForm
          onUser={u => {
            setError('')
            setFarmsLoaded(false)
            setUser(u)
            setActiveTab('home')
            navigate('/', { replace: true })
          }}
        />
        <footer className="farm-footer">
          <span translate="no">
            <Sprout size={14} aria-hidden="true" /> Crop Health Monitor
          </span>
          <span>Know your field. Grow with care.</span>
        </footer>
      </div>
    )
  }

  /* Authenticated Earth Observation Mission Console Shell */
  return (
    <div
      className={`farm-app is-authenticated ${user?.large_text ? 'large-text' : ''} ${
        sunlightMode ? 'sunlight-mode' : ''
      }`.trim()}
    >
      <ScrollProgressBar />
      <a className="skip-link" href="#main-content">
        {copy.skipToContent}
      </a>

      {/* Desktop Left Sidebar Rail (transforms into frosted bottom dock on mobile <= 900px) */}
      <aside className="app-rail" aria-label="Workspace navigation">
        <a
          className="rail-brand"
          href="/"
          onClick={e => {
            e.preventDefault()
            setSelected(null)
            setEditor(false)
            setExploreMode(false)
            setActiveTab('home')
            navigate('/')
          }}
        >
          <span className="rail-brand-mark">
            <Sprout size={19} aria-hidden="true" />
          </span>
          <span translate="no">
            {copy.brandName}
            <small>EO MONITOR</small>
          </span>
        </a>

        <span className="rail-section-label">Workspace</span>
        <nav className="farmer-tabs" role="tablist" aria-label="Farmer navigation">
          {TAB_ORDER.map((tabId, idx) => {
            const isSelected = activeTab === tabId && !editor && !exploreMode
            const meta = copy.tabs[tabId]
            return (
              <button
                key={tabId}
                ref={el => {
                  tabRefs.current[tabId] = el
                }}
                id={`tab-${tabId}`}
                role="tab"
                type="button"
                aria-selected={isSelected}
                aria-controls={`panel-${tabId}`}
                tabIndex={isSelected ? 0 : -1}
                className={`farmer-tab-btn ${isSelected ? 'active' : ''}`}
                onClick={() => switchTab(tabId)}
                onKeyDown={e => handleTabKeyDown(e, idx)}
              >
                {tabIcon(tabId)}
                <span className="tab-text">{meta.label}</span>
                {tabId === 'alerts' && user?.alerts_enabled && unreadAlertsCount > 0 && (
                  <span className="tab-badge" aria-label={`${unreadAlertsCount} unread`}>
                    {unreadAlertsCount}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="rail-controls">
          <button
            type="button"
            className="rail-action-btn"
            onClick={() => setSunlightMode(!sunlightMode)}
          >
            {sunlightMode ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
            <span>{sunlightMode ? 'Obsidian dark mode' : 'Daylight field mode'}</span>
          </button>

          <a className="rail-status-link" href="/status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
              <Activity size={16} aria-hidden="true" />
              <span>{copy.systemStatus}</span>
            </span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>

          <button type="button" className="rail-action-btn" onClick={logout} disabled={busy}>
            <LogOut size={16} aria-hidden="true" />
            <span>{copy.signOut}</span>
          </button>

          {user && (
            <div className="rail-user-card">
              <span className="rail-avatar" aria-hidden="true">{initials}</span>
              <div className="rail-user-meta">
                <strong>{user.display_name}</strong>
                <small>@{user.username}</small>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="mobile-topbar">
        <a
          className="rail-brand"
          href="/"
          style={{ padding: 0 }}
          onClick={e => {
            e.preventDefault()
            switchTab('home')
          }}
        >
          <span className="rail-brand-mark">
            <Sprout size={18} aria-hidden="true" />
          </span>
          <span translate="no">{copy.brandName}</span>
        </a>
        <div className="mobile-topbar-actions">
          <button
            type="button"
            className="secondary"
            style={{ padding: '0 10px' }}
            aria-label={sunlightMode ? 'Switch to dark mode' : 'Switch to daylight mode'}
            onClick={() => setSunlightMode(!sunlightMode)}
          >
            {sunlightMode ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="text-button"
            aria-label={copy.signOut}
            onClick={logout}
            disabled={busy}
          >
            <LogOut size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="workspace-column">
        {error && (
          <div className="global-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => (user ? void loadFarms() : void loadUser())}
            >
              Try again
            </button>
          </div>
        )}

        <main className="farm-main" id="main-content">
          {loading || !farmsLoaded ? (
            <WorkspaceSkeleton label="Opening your farms…" />
          ) : editor ? (
            <ErrorBoundary fallbackTitle="Boundary editor could not load">
              <Suspense fallback={<WorkspaceSkeleton label="Loading editor…" />}>
                <BoundaryEditor
                  farm={editing}
                  initialPoints={draftPoints}
                  onSaved={saved}
                  onCancel={() => {
                    setEditor(false)
                    setDraftPoints(undefined)
                    navigate(editing ? `/farms/${editing.id}` : '/')
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          ) : exploreMode ? (
            <ErrorBoundary fallbackTitle="Area explorer could not load">
              <Suspense fallback={<WorkspaceSkeleton label="Loading explorer…" />}>
                <ExploreArea
                  onSaveAsFarm={pts => {
                    setEditing(undefined)
                    setDraftPoints(pts)
                    setExploreMode(false)
                    setEditor(true)
                    navigate('/farms/new')
                  }}
                  onClose={() => {
                    setExploreMode(false)
                    navigate('/')
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          ) : user && (
            <>
              {activeTab === 'home' && (
                <div role="tabpanel" id="panel-home" aria-labelledby="tab-home">
                  <HomeView
                    lang={lang}
                    user={user}
                    farms={farms}
                    total={total}
                    busy={busy}
                    activeFarm={activeFarm}
                    analyses={analyses}
                    activeAnalysis={activeAnalysis}
                    zonesData={zonesData}
                    weather={weather}
                    monitoring={monitoring}
                    timeline={timeline}
                    onSelectFarm={id => void selectHomeFarm(id)}
                    onOpenFarm={id => void openFarm(id)}
                    onAddFarm={() => {
                      setEditing(undefined)
                      setDraftPoints(undefined)
                      setEditor(true)
                      navigate('/farms/new')
                    }}
                    onExploreArea={() => {
                      setExploreMode(true)
                      navigate('/explore')
                    }}
                    onLoadMore={() => void loadFarms(true)}
                    onNavigate={switchTab}
                  />
                </div>
              )}

              {activeTab === 'my-farm' && (
                <div role="tabpanel" id="panel-my-farm" aria-labelledby="tab-my-farm">
                  {activeFarm ? (
                    <ErrorBoundary fallbackTitle="Farm details could not load">
                      <Suspense fallback={<WorkspaceSkeleton label="Loading farm details…" />}>
                        <FarmDetail
                          key={activeFarm.id + '-' + activeFarm.boundary_version}
                          farm={activeFarm}
                          lang={lang}
                          onBack={() => {
                            setSelected(null)
                            setActiveTab('home')
                            navigate('/')
                          }}
                          onRefresh={f => {
                            setSelected(f)
                            void loadFarms()
                          }}
                          onEdit={() => {
                            setEditing(activeFarm)
                            setEditor(true)
                            navigate(`/farms/${activeFarm.id}/edit`)
                          }}
                          onAnalysesSync={handleAnalysesSync}
                          onZonesSync={setZonesData}
                          onVisitsChange={handleVisitsChange}
                        />
                      </Suspense>
                    </ErrorBoundary>
                  ) : (
                    renderEmptyOnboarding()
                  )}
                </div>
              )}

              {activeTab === 'alerts' && (
                <div role="tabpanel" id="panel-alerts" aria-labelledby="tab-alerts">
                  {activeFarm ? (
                    <>
                      {farms.length > 1 && (
                        <div className="tab-farm-bar">
                          <label className="home-farm-picker">
                            {copy.home.selectActiveFarm}
                            <select
                              value={activeFarm.id}
                              onChange={e => void selectHomeFarm(e.target.value)}
                            >
                              {farms.map(f => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                      <ErrorBoundary fallbackTitle="Alerts could not load">
                        <Suspense fallback={<WorkspaceSkeleton label="Loading alerts…" />}>
                          <WeatherMonitoring
                            farm={activeFarm}
                            activeAnalysis={activeAnalysis}
                            lang={lang}
                            alertsEnabled={user.alerts_enabled}
                            refreshKey={refreshKey}
                            onSync={handleWeatherSync}
                          />
                        </Suspense>
                      </ErrorBoundary>
                    </>
                  ) : (
                    renderEmptyOnboarding()
                  )}
                </div>
              )}

              {activeTab === 'ask-ai' && (
                <div role="tabpanel" id="panel-ask-ai" aria-labelledby="tab-ask-ai">
                  {activeFarm ? (
                    <>
                      {farms.length > 1 && (
                        <div className="tab-farm-bar">
                          <label className="home-farm-picker">
                            {copy.home.selectActiveFarm}
                            <select
                              value={activeFarm.id}
                              onChange={e => void selectHomeFarm(e.target.value)}
                            >
                              {farms.map(f => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                      <ErrorBoundary fallbackTitle="Ask AI could not load">
                        <Suspense fallback={<WorkspaceSkeleton label="Loading AI tools…" />}>
                          <AiEvaluation
                            farm={activeFarm}
                            activeAnalysis={activeAnalysis}
                            lang={lang}
                            readAloudEnabled={user.read_aloud}
                            onGoToMyFarm={() => switchTab('my-farm')}
                          />
                        </Suspense>
                      </ErrorBoundary>
                    </>
                  ) : (
                    renderEmptyOnboarding()
                  )}
                </div>
              )}

              {activeTab === 'profile' && (
                <div role="tabpanel" id="panel-profile" aria-labelledby="tab-profile">
                  <ErrorBoundary fallbackTitle="Profile could not load">
                    <Suspense fallback={<WorkspaceSkeleton label="Loading profile…" />}>
                      <ProfileView
                        user={user}
                        lang={lang}
                        farmsCount={total || farms.length}
                        savingPrefs={savingPrefs}
                        prefsMessage={prefsMessage}
                        busy={busy}
                        sunlightMode={sunlightMode}
                        onToggleSunlightMode={setSunlightMode}
                        onUpdatePreferences={updatePreferences}
                        onLogout={logout}
                      />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <footer className="farm-footer">
        <span translate="no">
          <Sprout size={14} aria-hidden="true" /> Crop Health Monitor
        </span>
        <span>Know your field. Grow with care.</span>
      </footer>
    </div>
  )
}
