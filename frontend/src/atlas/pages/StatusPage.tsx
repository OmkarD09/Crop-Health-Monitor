import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Database,
  Globe2,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Server,
  X,
} from 'lucide-react'
import { checking, checkServices, type State } from '../../health'
import { SITE_COPY } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const COMPONENTS = [
  {
    name: 'Web interface',
    tech: 'React · Vite',
    icon: Monitor,
    label: 'Running',
    detail: 'This Field Atlas UI runs on port 5174 and proxies /api requests to FastAPI.',
  },
  {
    name: 'Backend API',
    tech: 'FastAPI',
    icon: Server,
    label: 'Connected',
    detail: 'FastAPI answers GET /api/health on port 8001. Check the startup terminal if unavailable.',
  },
  {
    name: 'Database',
    tech: 'PostgreSQL',
    icon: Database,
    label: 'Connected',
    detail: 'The API runs a live database query on every check. Check Docker Compose if offline.',
  },
  {
    name: 'Spatial extension',
    tech: 'PostGIS',
    icon: Globe2,
    label: 'Available',
    detail: 'PostGIS supports geodesic area measurements, polygon versioning, and spatial zone layers.',
  },
]

const STATUS_ICONS = {
  checking: LoaderCircle,
  online: Check,
  offline: X,
  unknown: CircleHelp,
}

export default function StatusPage() {
  const { lang } = useAtlas()
  const site = SITE_COPY[lang]
  const [result, setResult] = useState({ services: checking, time: '' })
  const [busy, setBusy] = useState(true)
  const running = useRef(false)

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
    document.title = `System status — ${site.brand}`
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30000)
    return () => window.clearInterval(timer)
  }, [refresh, site.brand])

  const states: State[] = busy ? checking : result.services
  const failed = states.indexOf('offline')
  const healthy = failed === -1
  const SummaryIcon = busy ? LoaderCircle : healthy ? Check : AlertTriangle

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <div className="page-mast-row">
            <div>
              <h1>System status</h1>
              <p>Live connectivity diagnostics for the React UI, FastAPI server, PostgreSQL database, and PostGIS extension.</p>
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void refresh(true)}
            >
              <RefreshCw size={16} className={busy ? 'sat-spin' : ''} aria-hidden="true" />
              {busy ? 'Checking…' : 'Check again'}
            </button>
          </div>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container" style={{ maxWidth: 900 }}>
          <div className={`status-hero-card ${!busy && !healthy ? 'is-warning' : ''}`} role="status">
            <SummaryIcon size={28} className={busy ? 'sat-spin' : ''} aria-hidden="true" />
            <div>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 26, margin: 0 }}>
                {busy
                  ? 'Checking services…'
                  : healthy
                    ? 'All systems operational'
                    : `${COMPONENTS[failed].name} unavailable`}
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: 'var(--ink-muted)' }}>
                {busy
                  ? 'Waiting for /api/health response…'
                  : healthy
                    ? 'All four local services responded cleanly.'
                    : 'Start Docker Compose and the FastAPI server, then retry.'}
              </p>
            </div>
          </div>

          <div className="status-service-list">
            {states.map((state, idx) => {
              const comp = COMPONENTS[idx]
              const Icon = comp.icon
              const BadgeIcon = STATUS_ICONS[state]
              const label =
                state === 'online'
                  ? comp.label
                  : state === 'checking'
                    ? 'Checking'
                    : state === 'offline'
                      ? 'Unavailable'
                      : 'Unknown'
              return (
                <details key={comp.name} className="status-service-item">
                  <summary>
                    <Icon size={20} aria-hidden="true" />
                    <span>
                      <strong>{comp.name}</strong>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--ink-soft)' }}>
                        {comp.tech}
                      </span>
                    </span>
                    <span
                      className={`visit-outcome-tag ${
                        state === 'offline' ? 'is-pest' : state === 'unknown' ? 'is-dry' : ''
                      }`}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <BadgeIcon size={13} className={state === 'checking' ? 'sat-spin' : ''} aria-hidden="true" />
                      {label}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                  </summary>
                  <p>{comp.detail}</p>
                </details>
              )
            })}
          </div>

          <div
            style={{
              marginTop: 28,
              paddingTop: 18,
              borderTop: '1px solid var(--line)',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              fontSize: 13,
              color: 'var(--ink-muted)',
            }}
          >
            <Link className="inline-text-link" to="/farms">
              Back to My Fields
            </Link>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Clock3 size={14} aria-hidden="true" />
              {result.time ? `Last checked ${result.time} · refreshes every 30s` : 'Refreshes every 30s'}
            </span>
            <a className="inline-text-link" href="/api/health" target="_blank" rel="noreferrer">
              View raw JSON <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </>
  )
}
