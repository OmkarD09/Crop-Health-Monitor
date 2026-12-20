import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Bot,
  Home,
  Leaf,
  LogOut,
  Map as MapIcon,
  MapPin,
  Plus,
  Sprout,
  User as UserIcon,
} from 'lucide-react'
import {
  api,
  ApiError,
  session,
  acres,
  hectares,
  type Analysis,
  type Farm,
  type FarmTimeline,
  type Lang,
  type MonitoringStatus,
  type Point,
  type Season,
  type User,
  type Version,
  type WeatherSnapshot,
  type ZonesPayload,
} from './api'
import { TAB_ORDER, UI_COPY, type AppTab } from './i18n'
import FarmMap, { type SceneFootprintOverlay } from './FarmMap'
import HomeView from './HomeView'

const SatelliteAnalysis = lazy(() => import('./SatelliteAnalysis'))
const InspectionZones = lazy(() => import('./InspectionZones'))
const BoundaryEditor = lazy(() => import('./BoundaryEditor'))
const AiEvaluation = lazy(() => import('./AiEvaluation'))
const WeatherMonitoring = lazy(() => import('./WeatherMonitoring'))
const ProfileView = lazy(() => import('./ProfileView'))
const ExploreArea = lazy(() => import('./ExploreArea'))

function AccountForm({ onUser }: { onUser: (u: User) => void }) {
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const data = {
        username: form.get('username'),
        password: form.get('password'),
        ...(register ? { display_name: form.get('display_name') } : {}),
      }
      const u = await api<User>('/auth/' + (register ? 'register' : 'login'), 'POST', data)
      session(u)
      onUser(u)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="account-layout" id="main-content">
      <section className="account-story">
        <p className="eyebrow">YOUR FIELD. YOUR STARTING POINT.</p>
        <h1>
          Good care starts <br />
          with knowing
          <br />
          <em>your ground.</em>
        </h1>
        <p>Keep your fields, boundaries and crop seasons together. Begin by adding your first farm.</p>
        <div className="field-art" aria-hidden="true" />
        <span className="story-caption">
          <Leaf size={17} /> Built around your farm
        </span>
      </section>
      <section className="account-panel">
        <div className="account-switch" role="group" aria-label="Account action">
          <button
            className={!register ? 'selected' : ''}
            onClick={() => {
              setRegister(false)
              setError('')
            }}
          >
            Sign in
          </button>
          <button
            className={register ? 'selected' : ''}
            onClick={() => {
              setRegister(true)
              setError('')
            }}
          >
            Create account
          </button>
        </div>
        <h2>{register ? 'Let’s get you growing' : 'Welcome back'}</h2>
        <p>
          {register
            ? 'Create your account to start saving your farms.'
            : 'Sign in to see your farms and crop seasons.'}
        </p>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            {register && (
              <label>
                Your name
                <input name="display_name" autoComplete="name" required maxLength={80} />
              </label>
            )}
            <label>
              Username
              <input
                name="username"
                autoComplete="username"
                required
                minLength={3}
                maxLength={32}
                pattern="[a-zA-Z0-9_]+"
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            {register && <small>3–32 letters, numbers or underscores.</small>}
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                required
                minLength={12}
                maxLength={128}
              />
            </label>
            {register && <small>Use a memorable phrase of at least 12 characters.</small>}
            <button className="wide" type="submit">
              {busy ? 'Please wait…' : register ? 'Create my account' : 'Sign in to my farms'}
              <ArrowUpRight size={18} />
            </button>
          </fieldset>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
        <p className="account-footnote">
          This account is stored on this installation. Keep your password safe. Password recovery is not available yet.
        </p>
      </section>
    </main>
  )
}

function FarmDetail({
  farm,
  lang,
  onEdit,
  onBack,
  onRefresh,
  onAnalysesSync,
  onZonesSync,
  onVisitsChange,
}: {
  farm: Farm
  lang: Lang
  onEdit: () => void
  onBack: () => void
  onRefresh: (f: Farm) => void
  onAnalysesSync: (items: Analysis[], current: Analysis | null) => void
  onZonesSync: (z: ZonesPayload | null) => void
  onVisitsChange: () => void
}) {
  const copy = UI_COPY[lang]
  const [versions, setVersions] = useState<Version[]>([])
  const [version, setVersion] = useState<number>(farm.boundary_version)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addSeason, setAddSeason] = useState(false)
  const [farmAnalyses, setFarmAnalyses] = useState<Analysis[]>([])
  const [activeAnalysis, setActiveAnalysis] = useState<Analysis | null>(null)
  const [previewFootprint, setPreviewFootprint] = useState<SceneFootprintOverlay | null>(null)

  const handleAnalysesChange = useCallback(
    (items: Analysis[], current: Analysis | null) => {
      setFarmAnalyses(items)
      setActiveAnalysis(current)
      onAnalysesSync(items, current)
    },
    [onAnalysesSync]
  )

  useEffect(() => {
    api<Version[]>('/farms/' + farm.id + '/boundaries')
      .then(setVersions)
      .catch(e => setError(e.message))
  }, [farm.id, farm.boundary_version])

  const selected = versions.find(v => v.version === version)
  const boundary = selected?.boundary || farm.boundary

  async function saveSeason(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await api<Season>('/farms/' + farm.id + '/seasons', 'POST', {
        crop: data.get('crop'),
        sowing_date: data.get('sowing_date'),
        end_date: data.get('end_date') || null,
      })
      onRefresh(await api<Farm>('/farms/' + farm.id))
      setAddSeason(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button className="text-button back" onClick={onBack}>
        <ArrowLeft size={16} /> {copy.allFarms}
      </button>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{copy.tabs['my-farm'].question.toUpperCase()}</p>
          <h1>{farm.name}</h1>
          <p>Your saved boundary, priority inspection checklist and crop seasons.</p>
        </div>
        <button className="secondary" onClick={onEdit}>
          {copy.editBoundary}
        </button>
      </div>
      <div className="editor-grid">
        <section className="panel map-panel">
          <div className="panel-title">
            <h2>Field boundary</h2>
            <span>Version {version}</span>
          </div>
          <FarmMap
            key={farm.id + '-' + version}
            points={boundary.coordinates[0].slice(0, -1)}
            footprint={previewFootprint}
            onHideFootprint={() => setPreviewFootprint(null)}
          />
          <div className="detail-bottom">
            <div>
              <p className="eyebrow">FIELD AREA</p>
              <strong>{acres(selected?.area_m2 || farm.area_m2)} acres</strong>
              <p>{hectares(selected?.area_m2 || farm.area_m2)} hectares</p>
            </div>
            <label>
              Boundary history
              <select value={version} onChange={e => setVersion(Number(e.target.value))}>
                {(versions.length ? versions : [{ version: farm.boundary_version }]).map(v => (
                  <option key={v.version} value={v.version}>
                    Version {v.version}
                    {v.version === farm.boundary_version ? ' · Current' : ' · Archived'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {version !== farm.boundary_version && (
            <p className="hint">
              Viewing an earlier boundary. Your current saved outline is version {farm.boundary_version}.
            </p>
          )}
        </section>
        <aside className="panel season-panel">
          <div className="panel-title">
            <h2>Crop seasons</h2>
            <Sprout size={22} />
          </div>
          <p>Keep a record of what you grow and when you sow.</p>
          <ol className="seasons">
            {farm.seasons?.map(s => (
              <li key={s.id}>
                <span className="season-dot">
                  <Leaf size={18} />
                </span>
                <div>
                  <h3>{s.crop}</h3>
                  <p>Sown {s.sowing_date}</p>
                  {s.end_date && <small>Ended {s.end_date}</small>}
                </div>
              </li>
            ))}
          </ol>
          {!addSeason ? (
            <button className="secondary wide" onClick={() => setAddSeason(true)}>
              <Plus size={17} />
              Add season
            </button>
          ) : (
            <form onSubmit={saveSeason}>
              <fieldset disabled={busy}>
                <label>
                  Crop
                  <input name="crop" required maxLength={80} />
                </label>
                <label>
                  Sowing date
                  <input name="sowing_date" type="date" required />
                </label>
                <label>
                  End date <small>Optional</small>
                  <input name="end_date" type="date" />
                </label>
                <button className="wide" type="submit">
                  {busy ? 'Saving…' : 'Save season'}
                </button>
                <button type="button" className="text-button" onClick={() => setAddSeason(false)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </aside>
      </div>
      <Suspense fallback={<p className="loading" role="status">Loading satellite workspace…</p>}>
        <SatelliteAnalysis
          farm={farm}
          versions={versions}
          footprint={previewFootprint}
          onFootprintChange={setPreviewFootprint}
          onAnalysesChange={handleAnalysesChange}
        />
        <InspectionZones
          farm={farm}
          analyses={farmAnalyses}
          activeAnalysis={activeAnalysis}
          lang={lang}
          onVisitsChange={onVisitsChange}
          onZonesChange={onZonesSync}
        />
      </Suspense>
    </div>
  )
}

export default function FarmApp() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [farms, setFarms] = useState<Farm[]>([])
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<Farm | null>(null)
  const [activeTab, setActiveTab] = useState<AppTab>('home')
  const [editor, setEditor] = useState(false)
  const [editing, setEditing] = useState<Farm | undefined>()
  const [draftPoints, setDraftPoints] = useState<Point[] | undefined>()
  const [exploreMode, setExploreMode] = useState(false)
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

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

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
      setActiveTab('home')
      setError('Your session ended. Please sign in again.')
    }
    window.addEventListener('session-expired', expired)
    return () => window.removeEventListener('session-expired', expired)
  }, [])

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

  // Keep Home / Alerts / Ask AI workspace context live for whichever field is selected.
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
      setActiveTab('my-farm')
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
      setActiveTab('home')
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
      const nextLang = updated.preferred_language
      setPrefsMessage(UI_COPY[nextLang].profileTab.savedNote)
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
    void loadFarms()
    setRefreshKey(n => n + 1)
    window.scrollTo(0, 0)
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
    if (next === 'my-farm' && !selected && farms[0]) {
      void openFarm(farms[0].id)
    }
    window.scrollTo(0, 0)
  }

  function handleTabKeyDown(event: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length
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

  const renderEmptyOnboarding = () => (
    <section className="empty-farms">
      <div className="empty-illustration" aria-hidden="true" />
      <span className="empty-icon">
        <MapPin size={27} />
      </span>
      <p className="eyebrow">{copy.home.eyebrow}</p>
      <h2>{copy.home.emptyHeading}</h2>
      <p>{copy.home.emptyBody}</p>
      <button
        onClick={() => {
          setEditing(undefined)
          setEditor(true)
        }}
      >
        <Plus size={18} />
        {copy.addFirstFarm}
      </button>
    </section>
  )

  const tabIcon = (tab: AppTab) => {
    if (tab === 'home') return <Home size={17} aria-hidden="true" />
    if (tab === 'my-farm') return <MapIcon size={17} aria-hidden="true" />
    if (tab === 'alerts') return <Bell size={17} aria-hidden="true" />
    if (tab === 'ask-ai') return <Bot size={17} aria-hidden="true" />
    return <UserIcon size={17} aria-hidden="true" />
  }

  return (
    <div className={`farm-app ${user?.large_text ? 'large-text' : ''}`}>
      <a className="skip-link" href="#main-content">
        {copy.skipToContent}
      </a>

      <header className="farm-header">
        <a
          className="brand"
          href="/"
          onClick={e => {
            if (user) {
              e.preventDefault()
              setSelected(null)
              setEditor(false)
              setActiveTab('home')
            }
          }}
        >
          <span>
            <Sprout size={24} />
          </span>
          {copy.brandName}
        </a>
        <nav aria-label="Account controls">
          {user && (
            <>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setSelected(null)
                  setEditor(false)
                  setActiveTab('home')
                }}
              >
                {copy.myFarms}
              </button>
              <span className="user-name">{user.display_name}</span>
              <button type="button" className="text-button" onClick={logout} disabled={busy}>
                <LogOut size={16} />
                {copy.signOut}
              </button>
            </>
          )}
          <a className="status-link" href="/status">
            {copy.systemStatus} <ArrowUpRight size={14} />
          </a>
        </nav>
      </header>

      {user && (
        <div className="farmer-tabs-shell">
          <div className="farmer-tabs" role="tablist" aria-label="Farmer navigation">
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
                  {tabId === 'alerts' && user.alerts_enabled && unreadAlertsCount > 0 && (
                    <span className="tab-badge" aria-label={`${unreadAlertsCount} unread`}>
                      {unreadAlertsCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {loading ? (
        <p className="loading" role="status">
          Opening your farms…
        </p>
      ) : (
        <>
          {error && (
            <div className="global-error" role="alert">
              {error}{' '}
              <button
                className="text-button"
                onClick={() => (user ? void loadFarms() : void loadUser())}
              >
                Try again
              </button>
            </div>
          )}

          {!user ? (
            <AccountForm
              onUser={u => {
                setError('')
                setFarmsLoaded(false)
                setUser(u)
                setActiveTab('home')
              }}
            />
          ) : !farmsLoaded ? (
            <p className="loading" role="status">
              Opening your farms…
            </p>
          ) : editor ? (
            <main className="farm-main" id="main-content">
              <Suspense fallback={<p className="loading" role="status">Loading editor…</p>}>
                <BoundaryEditor
                  farm={editing}
                  initialPoints={draftPoints}
                  onSaved={saved}
                  onCancel={() => {
                    setEditor(false)
                    setDraftPoints(undefined)
                  }}
                />
              </Suspense>
            </main>
          ) : exploreMode ? (
            <main className="farm-main" id="main-content">
              <Suspense fallback={<p className="loading" role="status">Loading explorer…</p>}>
                <ExploreArea
                  onSaveAsFarm={pts => {
                    setEditing(undefined)
                    setDraftPoints(pts)
                    setExploreMode(false)
                    setEditor(true)
                  }}
                  onClose={() => setExploreMode(false)}
                />
              </Suspense>
            </main>
          ) : (
            <main className="farm-main" id="main-content">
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
                    }}
                    onExploreArea={() => setExploreMode(true)}
                    onLoadMore={() => void loadFarms(true)}
                    onNavigate={switchTab}
                  />
                </div>
              )}

              {activeTab === 'my-farm' && (
                <div role="tabpanel" id="panel-my-farm" aria-labelledby="tab-my-farm">
                  {activeFarm ? (
                    <FarmDetail
                      key={activeFarm.id + '-' + activeFarm.boundary_version}
                      farm={activeFarm}
                      lang={lang}
                      onBack={() => {
                        setSelected(null)
                        setActiveTab('home')
                      }}
                      onRefresh={f => {
                        setSelected(f)
                        void loadFarms()
                      }}
                      onEdit={() => {
                        setEditing(activeFarm)
                        setEditor(true)
                      }}
                      onAnalysesSync={handleAnalysesSync}
                      onZonesSync={setZonesData}
                      onVisitsChange={handleVisitsChange}
                    />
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
                      <Suspense fallback={<p className="loading" role="status">Loading alerts…</p>}>
                        <WeatherMonitoring
                          farm={activeFarm}
                          activeAnalysis={activeAnalysis}
                          lang={lang}
                          alertsEnabled={user.alerts_enabled}
                          refreshKey={refreshKey}
                          onSync={handleWeatherSync}
                        />
                      </Suspense>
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
                      <Suspense fallback={<p className="loading" role="status">Loading AI tools…</p>}>
                        <AiEvaluation
                          farm={activeFarm}
                          activeAnalysis={activeAnalysis}
                          lang={lang}
                          readAloudEnabled={user.read_aloud}
                          onGoToMyFarm={() => switchTab('my-farm')}
                        />
                      </Suspense>
                    </>
                  ) : (
                    renderEmptyOnboarding()
                  )}
                </div>
              )}

              {activeTab === 'profile' && (
                <div role="tabpanel" id="panel-profile" aria-labelledby="tab-profile">
                  <Suspense fallback={<p className="loading" role="status">Loading profile…</p>}>
                    <ProfileView
                      user={user}
                      lang={lang}
                      farmsCount={total || farms.length}
                      savingPrefs={savingPrefs}
                      prefsMessage={prefsMessage}
                      busy={busy}
                      onUpdatePreferences={updatePreferences}
                      onLogout={logout}
                    />
                  </Suspense>
                </div>
              )}
            </main>
          )}
        </>
      )}
      <footer className="farm-footer">
        <span>
          <Sprout size={16} /> Crop Health Monitor
        </span>
        <span>Know your field. Grow with care.</span>
      </footer>
    </div>
  )
}
