import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Database,
  Globe2,
  Laptop,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Server,
  Sprout,
  X,
} from 'lucide-react'
import { checking, checkServices, type State } from './health'
import { useSunlightMode } from './hooks/useSunlightMode'

const components = [
  {
    name: 'Web interface',
    tech: 'React · Vite',
    icon: Monitor,
    label: 'Running',
    detail:
      'This page runs in your browser on port 5174. The interface checks the API through the local Vite proxy.',
  },
  {
    name: 'Backend API',
    tech: 'FastAPI',
    icon: Server,
    label: 'Connected',
    detail:
      'FastAPI answers GET /api/health on port 8001. If it stops responding, check the startup terminal.',
  },
  {
    name: 'Database',
    tech: 'PostgreSQL',
    icon: Database,
    label: 'Connected',
    detail:
      'The API runs a database query on each check. If unavailable, check the db service in Docker Compose.',
  },
  {
    name: 'Spatial extension',
    tech: 'PostGIS',
    icon: Globe2,
    label: 'Available',
    detail:
      'The API queries the PostGIS library version. The extension supports farm boundaries and area measurements.',
  },
]

const icons = { checking: LoaderCircle, online: Check, offline: X, unknown: CircleHelp }

function Service({ index, state }: { index: number; state: State }) {
  const { name, tech, icon: Icon, detail, label } = components[index]
  const Status = icons[state]
  const labels = { online: label, checking: 'Checking', offline: 'Unavailable', unknown: 'Unknown' }
  return (
    <details>
      <summary>
        <span className="service-icon">
          <Icon size={20} aria-hidden="true" />
        </span>
        <span className="service-name">
          {name}
          <small>{tech}</small>
        </span>
        <span className={'badge ' + state}>
          {state === 'online' ? (
            <span className="pulse-dot is-live" aria-hidden="true" />
          ) : (
            <Status size={14} className={state === 'checking' ? 'sat-spin' : ''} aria-hidden="true" />
          )}
          {labels[state]}
        </span>
        <ChevronDown className="chevron" size={18} aria-hidden="true" />
      </summary>
      <p>{detail}</p>
    </details>
  )
}

export default function App() {
  const [result, setResult] = useState({ services: checking, time: '' })
  const [busy, setBusy] = useState(true)
  const [sunlightMode] = useSunlightMode()
  const running = useRef(false)

  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode)
  }, [sunlightMode])

  const refresh = useCallback(async (manual = false) => {
    if (running.current) return
    running.current = true
    if (manual) setBusy(true)
    const services = await checkServices()
    setResult({ services, time: new Date().toLocaleTimeString() })
    setBusy(false)
    running.current = false
  }, [])

  useEffect(() => {
    document.title = 'System status · Crop Health Monitor'
    void refresh()
    const timer = setInterval(() => void refresh(), 30000)
    return () => clearInterval(timer)
  }, [refresh])

  const states = busy ? checking : result.services
  const failed = states.indexOf('offline')
  const healthy = failed === -1
  const SummaryIcon = busy ? LoaderCircle : healthy ? Check : AlertTriangle

  return (
    <div className="status-page">
      <header>
        <div className="wrap">
          <a className="brand" href="/">
            <span>
              <Sprout size={23} aria-hidden="true" />
            </span>
            Crop Health Monitor
          </a>
          <span className="local">
            <Laptop size={16} aria-hidden="true" /> Local development
          </span>
        </div>
      </header>
      <main className="wrap view-enter">
        <div className="toolbar">
          <h1>System status</h1>
          <button type="button" onClick={() => void refresh(true)} disabled={busy}>
            <RefreshCw size={15} className={busy ? 'sat-spin' : ''} aria-hidden="true" />
            {busy ? 'Checking' : 'Check again'}
          </button>
        </div>
        <section className={'hero' + (healthy ? '' : ' warning')} role="status">
          <div className="message">
            <span className="status-icon">
              <SummaryIcon
                size={25}
                strokeWidth={2.5}
                className={busy ? 'sat-spin' : ''}
                aria-hidden="true"
              />
            </span>
            <div>
              <h2>
                {busy
                  ? 'Checking services'
                  : healthy
                    ? 'All systems operational'
                    : components[failed].name + ' unavailable'}
              </h2>
              <p>
                {busy
                  ? 'Waiting for a response…'
                  : healthy
                    ? 'All four services are working.'
                    : [
                        '',
                        'Check the API process and try again.',
                        'Check the database in Docker and retry.',
                        'Check the PostGIS installation and retry.',
                      ][failed]}
              </p>
            </div>
          </div>
        </section>
        <div className="subhead">
          <h2>Services</h2>
          <span>{result.time && 'Last checked ' + result.time}</span>
        </div>
        <section className="services" aria-label="Service details">
          {states.map((state, i) => (
            <Service key={i} index={i} state={state} />
          ))}
        </section>
        <footer>
          <a href="/">My farms</a>
          <span>
            <Clock3 size={15} aria-hidden="true" /> Checks every 30 seconds
          </span>
          <a href="/api/health" target="_blank" rel="noreferrer">
            View API response <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </footer>
      </main>
    </div>
  )
}
