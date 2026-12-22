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
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    checkAgain: string
    checking: string
    checkingServices: string
    allOperational: string
    allOkBody: string
    waitingBody: string
    offlineBody: string
    unavailable: string
    unknown: string
    backToFields: string
    refreshesEvery: string
    lastChecked: string
    rawJson: string
    components: Array<{ name: string; tech: string; label: string; detail: string }>
  }
> = {
  en: {
    title: 'System status',
    lead: 'Live connectivity diagnostics for the React UI, FastAPI server, PostgreSQL database, and PostGIS extension.',
    checkAgain: 'Check again',
    checking: 'Checking…',
    checkingServices: 'Checking services…',
    allOperational: 'All systems operational',
    allOkBody: 'All four local services responded cleanly.',
    waitingBody: 'Waiting for /api/health response…',
    offlineBody: 'Start Docker Compose and the FastAPI server, then retry.',
    unavailable: 'Unavailable',
    unknown: 'Unknown',
    backToFields: 'Back to My Fields',
    refreshesEvery: 'Refreshes every 30s',
    lastChecked: 'Last checked',
    rawJson: 'View raw JSON',
    components: [
      { name: 'Web interface', tech: 'React · Vite', label: 'Running', detail: 'This Field Atlas UI runs on port 5174 and proxies /api requests to FastAPI.' },
      { name: 'Backend API', tech: 'FastAPI', label: 'Connected', detail: 'FastAPI answers GET /api/health on port 8001. Check the startup terminal if unavailable.' },
      { name: 'Database', tech: 'PostgreSQL', label: 'Connected', detail: 'The API runs a live database query on every check. Check Docker Compose if offline.' },
      { name: 'Spatial extension', tech: 'PostGIS', label: 'Available', detail: 'PostGIS supports geodesic area measurements, polygon versioning, and spatial zone layers.' },
    ],
  },
  mr: {
    title: 'सिस्टम स्थिती',
    lead: 'React UI, FastAPI सर्व्हर, PostgreSQL डेटाबेस आणि PostGIS यांची थेट तपासणी.',
    checkAgain: 'पुन्हा तपासा',
    checking: 'तपासत आहे…',
    checkingServices: 'सेवा तपासत आहे…',
    allOperational: 'सर्व सेवा सुरळीत सुरू आहेत',
    allOkBody: 'सर्व चार स्थानिक सेवा कार्यरत आहेत.',
    waitingBody: '/api/health प्रतिसादाची प्रतीक्षा…',
    offlineBody: 'Docker Compose व FastAPI सर्व्हर सुरू करून पुन्हा प्रयत्न करा.',
    unavailable: 'अनुपलब्ध',
    unknown: 'अज्ञात',
    backToFields: 'माझ्या शेतांकडे परत',
    refreshesEvery: 'दर ३० सेकंदांनी अद्ययावत',
    lastChecked: 'शेवटची तपासणी',
    rawJson: 'मूळ JSON पहा',
    components: [
      { name: 'वेब इंटरफेस', tech: 'React · Vite', label: 'सुरू', detail: 'पोर्ट 5174 वर सुरू असून /api विनंत्या FastAPI कडे पाठवतो.' },
      { name: 'बॅकएंड API', tech: 'FastAPI', label: 'जोडलेले', detail: 'पोर्ट 8001 वर GET /api/health प्रतिसाद देते.' },
      { name: 'डेटाबेस', tech: 'PostgreSQL', label: 'जोडलेले', detail: 'प्रत्येक तपासणीस थेट क्वेरी चालवली जाते.' },
      { name: 'भौगोलिक विस्तार', tech: 'PostGIS', label: 'उपलब्ध', detail: 'क्षेत्रफळ मोजमाप व सीमा आवृत्तीसाठी वापरले जाते.' },
    ],
  },
  hi: {
    title: 'सिस्टम स्थिति',
    lead: 'React UI, FastAPI सर्वर, PostgreSQL डेटाबेस और PostGIS एक्सटेंशन की लाइव जाँच।',
    checkAgain: 'फिर से जाँचें',
    checking: 'जाँच रहे हैं…',
    checkingServices: 'सेवाएँ जाँच रहे हैं…',
    allOperational: 'सभी सेवाएँ सामान्य रूप से चालू हैं',
    allOkBody: 'चारों स्थानीय सेवाओं ने सही जवाब दिया।',
    waitingBody: '/api/health जवाब की प्रतीक्षा…',
    offlineBody: 'Docker Compose और FastAPI सर्वर शुरू करके पुनः प्रयास करें।',
    unavailable: 'अनुपलब्ध',
    unknown: 'अज्ञात',
    backToFields: 'मेरे खेतों पर लौटें',
    refreshesEvery: 'हर 30 सेकंड में अपडेट',
    lastChecked: 'अंतिम जाँच',
    rawJson: 'रॉ JSON देखें',
    components: [
      { name: 'वेब इंटरफ़ेस', tech: 'React · Vite', label: 'चालू', detail: 'पोर्ट 5174 पर चलता है और /api अनुरोध FastAPI को भेजता है।' },
      { name: 'बैकएंड API', tech: 'FastAPI', label: 'जुड़ा हुआ', detail: 'पोर्ट 8001 पर GET /api/health का जवाब देता है।' },
      { name: 'डेटाबेस', tech: 'PostgreSQL', label: 'जुड़ा हुआ', detail: 'हर जाँच पर लाइव डेटाबेस क्वेरी चलाता है।' },
      { name: 'स्थानिक एक्सटेंशन', tech: 'PostGIS', label: 'उपलब्ध', detail: 'रकबा गणना और सीमा संस्करणों के लिए उपयोग होता है।' },
    ],
  },
}

const COMP_ICONS = [Monitor, Server, Database, Globe2]
const STATUS_ICONS = {
  checking: LoaderCircle,
  online: Check,
  offline: X,
  unknown: CircleHelp,
}

export default function StatusPage() {
  const { lang } = useAtlas()
  const site = SITE_COPY[lang]
  const t = COPY[lang]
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
    document.title = `${t.title} — ${site.brand}`
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30000)
    return () => window.clearInterval(timer)
  }, [refresh, site.brand, t.title])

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
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void refresh(true)}
            >
              <RefreshCw size={16} className={busy ? 'sat-spin' : ''} aria-hidden="true" />
              {busy ? t.checking : t.checkAgain}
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
                  ? t.checkingServices
                  : healthy
                    ? t.allOperational
                    : `${t.components[failed].name} — ${t.unavailable}`}
              </h2>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: 'var(--ink-muted)' }}>
                {busy ? t.waitingBody : healthy ? t.allOkBody : t.offlineBody}
              </p>
            </div>
          </div>

          <div className="status-service-list">
            {states.map((state, idx) => {
              const comp = t.components[idx]
              const Icon = COMP_ICONS[idx]
              const BadgeIcon = STATUS_ICONS[state]
              const label =
                state === 'online'
                  ? comp.label
                  : state === 'checking'
                    ? t.checking
                    : state === 'offline'
                      ? t.unavailable
                      : t.unknown
              return (
                <details key={comp.tech} className="status-service-item">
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
              {t.backToFields}
            </Link>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Clock3 size={14} aria-hidden="true" />
              {result.time ? `${t.lastChecked} ${result.time} · ${t.refreshesEvery}` : t.refreshesEvery}
            </span>
            <a className="inline-text-link" href="/api/health" target="_blank" rel="noreferrer">
              {t.rawJson} <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </>
  )
}
