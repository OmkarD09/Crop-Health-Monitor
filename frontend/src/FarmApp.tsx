import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Leaf, LogOut, MapPin, Plus, Sprout } from 'lucide-react'
import { api, ApiError, session, acres, hectares, type Analysis, type User, type Farm, type Version, type Season } from './api'
import FarmMap from './FarmMap'
import BoundaryEditor from './BoundaryEditor'
import SatelliteAnalysis from './SatelliteAnalysis'
import InspectionZones from './InspectionZones'
import AiEvaluation from './AiEvaluation'
import WeatherMonitoring from './WeatherMonitoring'

function AccountForm({ onUser }: { onUser: (u: User) => void }) {
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const data = { username: form.get('username'), password: form.get('password'),
        ...(register ? { display_name: form.get('display_name') } : {}) }
      const u = await api<User>('/auth/' + (register ? 'register' : 'login'), 'POST', data)
      session(u); onUser(u)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <main className="account-layout">
    <section className="account-story">
      <p className="eyebrow">YOUR FIELD. YOUR STARTING POINT.</p>
      <h1>Good care starts <br />with knowing<br /><em>your ground.</em></h1>
      <p>Keep your fields, boundaries and crop seasons together. Begin by adding your first farm.</p>
      <div className="field-art" aria-hidden="true" />
      <span className="story-caption"><Leaf size={17} /> Built around your farm</span>
    </section>
    <section className="account-panel">
      <div className="account-switch" role="group" aria-label="Account action">
        <button className={!register ? 'selected' : ''} onClick={() => { setRegister(false); setError('') }}>Sign in</button>
        <button className={register ? 'selected' : ''} onClick={() => { setRegister(true); setError('') }}>Create account</button>
      </div>
      <h2>{register ? 'Let’s get you growing' : 'Welcome back'}</h2>
      <p>{register ? 'Create your account to start saving your farms.' : 'Sign in to see your farms and crop seasons.'}</p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          {register && <label>Your name<input name="display_name" autoComplete="name" required maxLength={80} /></label>}
          <label>Username<input name="username" autoComplete="username" required minLength={3} maxLength={32} pattern="[a-zA-Z0-9_]+" autoCapitalize="none" spellCheck={false} /></label>
          {register && <small>3–32 letters, numbers or underscores.</small>}
          <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={12} maxLength={128} /></label>
          {register && <small>Use a memorable phrase of at least 12 characters.</small>}
          <button className="wide" type="submit">{busy ? 'Please wait…' : register ? 'Create my account' : 'Sign in to my farms'}<ArrowUpRight size={18} /></button>
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
      </form>
      <p className="account-footnote">This account is stored on this installation. Keep your password safe. Password recovery is not available yet.</p>
    </section>
  </main>
}

function FarmDetail({ farm, onEdit, onBack, onRefresh }: {
  farm: Farm; onEdit: () => void; onBack: () => void; onRefresh: (f: Farm) => void
}) {
  const [versions, setVersions] = useState<Version[]>([])
  const [version, setVersion] = useState<number>(farm.boundary_version)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addSeason, setAddSeason] = useState(false)
  const [farmAnalyses, setFarmAnalyses] = useState<Analysis[]>([])
  const [activeAnalysis, setActiveAnalysis] = useState<Analysis | null>(null)
  const [timelineRefresh, setTimelineRefresh] = useState(0)
  const handleAnalysesChange = useCallback((items: Analysis[], current: Analysis | null) => {
    setFarmAnalyses(items)
    setActiveAnalysis(current)
  }, [])
  const handleVisitsChange = useCallback(() => setTimelineRefresh(n => n + 1), [])
  useEffect(() => {
    api<Version[]>('/farms/' + farm.id + '/boundaries').then(setVersions).catch(e => setError(e.message))
  }, [farm.id, farm.boundary_version])
  const selected = versions.find(v => v.version === version)
  const boundary = selected?.boundary || farm.boundary
  async function saveSeason(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await api<Season>('/farms/' + farm.id + '/seasons', 'POST', {
        crop: data.get('crop'), sowing_date: data.get('sowing_date'), end_date: data.get('end_date') || null,
      })
      onRefresh(await api<Farm>('/farms/' + farm.id))
      setAddSeason(false)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <main className="farm-main">
    <button className="text-button back" onClick={onBack}><ArrowLeft size={16} /> All farms</button>
    <div className="page-heading"><div><p className="eyebrow">MY FARMS / FIELD DETAILS</p><h1>{farm.name}</h1><p>Your saved boundary and crop seasons.</p></div>
      <button className="secondary" onClick={onEdit}>Edit boundary</button></div>
    <div className="editor-grid">
      <section className="panel map-panel">
        <div className="panel-title"><h2>Field boundary</h2><span>Version {version}</span></div>
        <FarmMap key={farm.id + '-' + version} points={boundary.coordinates[0].slice(0,-1)} />
        <div className="detail-bottom">
          <div><p className="eyebrow">FIELD AREA</p><strong>{acres(selected?.area_m2 || farm.area_m2)} acres</strong><p>{hectares(selected?.area_m2 || farm.area_m2)} hectares</p></div>
          <label>Boundary history<select value={version} onChange={e => setVersion(Number(e.target.value))}>
            {(versions.length ? versions : [{ version: farm.boundary_version }]).map(v => <option key={v.version} value={v.version}>Version {v.version}{v.version === farm.boundary_version ? ' · Current' : ' · Archived'}</option>)}
          </select></label>
        </div>
        {version !== farm.boundary_version && <p className="hint">Viewing an earlier boundary. Your current saved outline is version {farm.boundary_version}.</p>}
      </section>
      <aside className="panel season-panel">
        <div className="panel-title"><h2>Crop seasons</h2><Sprout size={22} /></div>
        <p>Keep a record of what you grow and when you sow.</p>
        <ol className="seasons">{farm.seasons?.map(s => <li key={s.id}>
          <span className="season-dot"><Leaf size={18} /></span><div><h3>{s.crop}</h3><p>Sown {s.sowing_date}</p>{s.end_date && <small>Ended {s.end_date}</small>}</div>
        </li>)}</ol>
        {!addSeason ? <button className="secondary wide" onClick={() => setAddSeason(true)}><Plus size={17} />Add season</button> :
          <form onSubmit={saveSeason}><fieldset disabled={busy}>
            <label>Crop<input name="crop" required maxLength={80} /></label>
            <label>Sowing date<input name="sowing_date" type="date" required /></label>
            <label>End date <small>Optional</small><input name="end_date" type="date" /></label>
            <button className="wide" type="submit">{busy ? 'Saving…' : 'Save season'}</button>
            <button type="button" className="text-button" onClick={() => setAddSeason(false)}>Cancel</button>
          </fieldset></form>}
        {error && <p role="alert" className="error">{error}</p>}
      </aside>
    </div>
    <SatelliteAnalysis farm={farm} versions={versions} onAnalysesChange={handleAnalysesChange} />
    <InspectionZones farm={farm} analyses={farmAnalyses} activeAnalysis={activeAnalysis} onVisitsChange={handleVisitsChange} />
    <AiEvaluation farm={farm} activeAnalysis={activeAnalysis} />
    <WeatherMonitoring farm={farm} activeAnalysis={activeAnalysis} refreshKey={timelineRefresh} />
  </main>
}

export default function FarmApp() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [farms, setFarms] = useState<Farm[]>([])
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<Farm | null>(null)
  const [editor, setEditor] = useState(false)
  const [editing, setEditing] = useState<Farm | undefined>()
  const [busy, setBusy] = useState(false)
  async function loadUser() {
    setLoading(true); setError('')
    try { const u = await api<User>('/auth/me'); session(u); setUser(u) }
    catch (e) { if (!(e instanceof ApiError && e.status === 401)) setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { document.title = 'My farms · Crop Health Monitor'; void loadUser() }, [])
  useEffect(() => {
    function expired() { setUser(null); session(null); setFarms([]); setSelected(null); setEditor(false); setError('Your session ended. Please sign in again.') }
    window.addEventListener('session-expired', expired)
    return () => window.removeEventListener('session-expired', expired)
  }, [])
  async function loadFarms(more = false) {
    setBusy(true); setError('')
    try {
      const result = await api<{ items: Farm[]; total: number }>('/farms?offset=' + (more ? farms.length : 0))
      setFarms(more ? [...farms, ...result.items] : result.items); setTotal(result.total)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  useEffect(() => { if (user) void loadFarms() }, [user])
  async function openFarm(id: string) {
    setBusy(true); setError('')
    try { setSelected(await api<Farm>('/farms/' + id)) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  async function logout() {
    setBusy(true); setError('')
    try { await api('/auth/logout', 'POST'); session(null); setUser(null); setSelected(null); setFarms([]); setEditor(false) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  function saved(f: Farm) { setSelected(f); setEditor(false); void loadFarms(); window.scrollTo(0,0) }
  return <div className="farm-app">
    <header className="farm-header"><a className="brand" href="/"><span><Sprout size={24} /></span>Crop Health Monitor</a>
      <nav aria-label="Main navigation">{user && <><button className="nav-active" onClick={() => { setSelected(null); setEditor(false) }}>My farms</button><span className="user-name">{user.display_name}</span><button className="text-button" onClick={logout} disabled={busy}><LogOut size={16} />Sign out</button></>}
        <a className="status-link" href="/status">System status <ArrowUpRight size={14} /></a></nav></header>
    {loading ? <p className="loading" role="status">Opening your farms…</p> : <>
      {error && <div className="global-error" role="alert">{error} <button className="text-button" onClick={() => user ? void loadFarms() : void loadUser()}>Try again</button></div>}
      {!user ? <AccountForm onUser={u => { setError(''); setUser(u) }} /> :
      editor ? <main className="farm-main"><BoundaryEditor farm={editing} onSaved={saved} onCancel={() => setEditor(false)} /></main> :
      selected ? <FarmDetail key={selected.id + '-' + selected.boundary_version} farm={selected} onBack={() => setSelected(null)} onRefresh={setSelected} onEdit={() => { setEditing(selected); setEditor(true) }} /> :
      <main className="farm-main">
        <div className="page-heading"><div><p className="eyebrow">YOUR GROWING SPACE</p><h1>My farms</h1><p>A clear picture of every field you care for.</p></div>
          <button onClick={() => { setEditing(undefined); setEditor(true) }}><Plus size={18} />Add farm</button></div>
        {busy && <p role="status" className="hint">Loading your farms…</p>}
        {!farms.length && !busy && !error ? <section className="empty-farms">
          <div className="empty-illustration" aria-hidden="true" />
          <span className="empty-icon"><MapPin size={27} /></span>
          <p className="eyebrow">EVERY FIELD STARTS WITH A BOUNDARY</p><h2>Your first farm belongs here</h2>
          <p>Give your farm a name, mark its corners and see its area.<br />We’ll keep the details ready for your next visit.</p>
          <button onClick={() => { setEditing(undefined); setEditor(true) }}><Plus size={18} />Add your first farm</button>
        </section> : <>
          <div className="farm-summary"><span><b>{total}</b> saved {total === 1 ? 'farm' : 'farms'}</span><span>Only your farms appear here</span></div>
          <div className="farm-cards">{farms.map((farm,i) => <button key={farm.id} className="farm-card" onClick={() => void openFarm(farm.id)} disabled={busy}>
            <div className={'farm-card-art art-' + i%3}><Sprout size={37} /><span>Boundary saved</span></div>
            <div className="farm-card-body"><h2>{farm.name}</h2><p><MapPin size={15} />{acres(farm.area_m2)} acres <span>· {hectares(farm.area_m2)} ha</span></p><div>Open farm <ArrowUpRight size={19} /></div></div>
          </button>)}</div>
          {farms.length < total && <button className="secondary" disabled={busy} onClick={() => void loadFarms(true)}>Load more farms</button>}
        </>}
        <div className="farm-help"><Leaf size={19} /><p>Your boundary and crop records form the starting point for future field monitoring.</p></div>
      </main>}
    </>}
    <footer className="farm-footer"><span><Sprout size={16} /> Crop Health Monitor</span><span>Know your field. Grow with care.</span></footer>
  </div>
}
