import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bot,
  CloudRain,
  Compass,
  MapPin,
  Plus,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  acres,
  hectares,
  type Analysis,
  type Farm,
  type FarmTimeline,
  type Lang,
  type MonitoringStatus,
  type User,
  type WeatherSnapshot,
  type ZonesPayload,
} from './api'
import { ageInDays, UI_COPY, ZONE_CLASS_NAMES, ZONE_SYMBOLS, type AppTab } from './i18n'
import { speakText, stopSpeaking } from './speech'
import AnimatedNumber from './components/ui/AnimatedNumber'
import CoverageRing from './components/visual/CoverageRing'
import FarmPolygonPreview from './components/visual/FarmPolygonPreview'
import OrbitalFieldVisual from './components/visual/OrbitalFieldVisual'

const STALE_IMAGE_DAYS = 14
const ACCENTS: Array<'emerald' | 'sky' | 'amber'> = ['emerald', 'sky', 'amber']

export default function HomeView({
  lang,
  user,
  farms,
  total,
  busy,
  activeFarm,
  analyses,
  activeAnalysis,
  zonesData,
  weather,
  monitoring,
  timeline,
  onSelectFarm,
  onOpenFarm,
  onAddFarm,
  onExploreArea,
  onLoadMore,
  onNavigate,
}: {
  lang: Lang
  user: User
  farms: Farm[]
  total: number
  busy: boolean
  activeFarm: Farm | null
  analyses: Analysis[]
  activeAnalysis: Analysis | null
  zonesData: ZonesPayload | null
  weather: WeatherSnapshot | null
  monitoring: MonitoringStatus | null
  timeline: FarmTimeline | null
  onSelectFarm: (farmId: string) => void
  onOpenFarm: (farmId: string) => void
  onAddFarm: () => void
  onExploreArea?: () => void
  onLoadMore: () => void
  onNavigate: (tab: AppTab) => void
}) {
  const copy = UI_COPY[lang]
  const h = copy.home
  const [speaking, setSpeaking] = useState(false)
  const [speechUnsupported, setSpeechUnsupported] = useState(false)
  const [showTranscript, setShowTranscript] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => () => stopSpeaking(), [activeFarm?.id, lang])

  const filteredFarms = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return farms
    return farms.filter(f => f.name.toLowerCase().includes(q))
  }, [farms, query])

  const summary = useMemo(() => {
    if (!activeFarm) return null

    const topPatch =
      zonesData?.zones.find(
        z =>
          !z.is_overlay &&
          (z.zone_class === 'check_first' ||
            z.zone_class === 'moderate_decline' ||
            z.zone_class === 'watch')
      ) || null

    const latestUsable =
      activeAnalysis && (activeAnalysis.state === 'ready' || activeAnalysis.state === 'partial')
        ? activeAnalysis
        : analyses.find(a => a.state === 'ready' || a.state === 'partial') || null

    const s2Source = latestUsable?.sources?.find(s => s.provider === 'earth-search' || s.observed_at)
    const obsDate =
      (latestUsable?.comparison_summary?.latest_date as string | undefined)?.slice(0, 10) ||
      s2Source?.observed_at?.slice(0, 10) ||
      null
    const ageDays = ageInDays(obsDate)
    const isStale = ageDays !== null && ageDays > STALE_IMAGE_DAYS
    const covPct = latestUsable ? Math.round(latestUsable.coverage_fraction * 100) : null
    const unknownPct = covPct !== null ? Math.max(0, 100 - covPct) : null

    let badgeText = h.priorityBadgeEmpty
    let badgeTone: 'high' | 'clear' | 'empty' | 'unclear' = 'empty'
    let title = h.noAnalysisYetTitle
    let step = h.noAnalysisYetStep

    if (
      activeAnalysis &&
      (activeAnalysis.state === 'no_data' || activeAnalysis.state === 'failed') &&
      !latestUsable
    ) {
      badgeText = h.priorityBadgeUnclear
      badgeTone = 'unclear'
      title = h.cloudyTitle
      step = activeAnalysis.advisory || h.cloudyStep
    } else if (latestUsable && topPatch) {
      const zName = ZONE_CLASS_NAMES[lang][topPatch.zone_class]
      const patchNum = topPatch.evidence?.patch_number ? ` #${topPatch.evidence.patch_number}` : ''
      badgeText = `${ZONE_SYMBOLS[topPatch.zone_class]} ${zName}`
      badgeTone = 'high'
      title = `${activeFarm.name} · ${zName}${patchNum} (${acres(topPatch.area_m2)} ${
        lang === 'mr' ? 'एकर' : lang === 'hi' ? 'एकड़' : 'acres'
      })`
      step =
        (lang === 'en' && topPatch.evidence?.next_step) ||
        timeline?.alerts[0]?.message ||
        h.openPriorityPatch
    } else if (latestUsable) {
      badgeText = h.priorityBadgeClear
      badgeTone = 'clear'
      title = `${activeFarm.name} · ${h.clearFieldTitle}`
      step = h.clearFieldStep
    }

    const latestForecast =
      (weather?.daily || []).find(d => d.kind === 'forecast') || (weather?.daily || [])[0]
    const weatherTemp =
      weather?.status === 'available' && latestForecast
        ? `${latestForecast.temp_min_c ?? '—'}–${latestForecast.temp_max_c ?? '—'}°C`
        : copy.alertsTab.unavailable
    const weatherLine =
      weather?.status === 'available' && latestForecast
        ? `${latestForecast.date} · ${latestForecast.precip_mm ?? 0} mm rain (${weather.attribution})`
        : h.weatherUnavailable

    const speechParts = [
      title,
      `${h.actionWalkPrefix} ${step}`,
      obsDate
        ? `${h.lastUsableImage}: ${obsDate}, ${covPct}% ${h.clearCoverage}.`
        : `${h.lastUsableImage}: ${h.noUsableDate}.`,
      isStale && obsDate && ageDays !== null ? h.staleWarning(ageDays, obsDate) : '',
      h.checkOnFootReminder,
    ].filter(Boolean)

    return {
      topPatch,
      latestUsable,
      obsDate,
      ageDays,
      isStale,
      covPct,
      unknownPct,
      badgeText,
      badgeTone,
      title,
      step,
      weatherTemp,
      weatherLine,
      spokenText: speechParts.join(' '),
    }
  }, [activeFarm, analyses, activeAnalysis, zonesData, weather, timeline, lang, h, copy.alertsTab.unavailable])

  function toggleSpeech() {
    if (!summary) return
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    setShowTranscript(true)
    const ok = speakText(summary.spokenText, lang, {
      onStart: () => {
        setSpeaking(true)
        setSpeechUnsupported(false)
      },
      onEnd: () => setSpeaking(false),
      onUnsupported: () => {
        setSpeaking(false)
        setSpeechUnsupported(true)
      },
    })
    if (!ok) {
      setSpeaking(false)
      setSpeechUnsupported(true)
    }
  }

  if (!farms.length) {
    return (
      <motion.section
        aria-labelledby="empty-farm-heading"
        initial={{ opacity: 0.9, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
      >
        <div className="empty-farms">
          <OrbitalFieldVisual />
          <span className="empty-icon">
            <MapPin size={27} aria-hidden="true" />
          </span>
          <h1 id="empty-farm-heading">{h.emptyHeading}</h1>
          <p>{h.emptyBody}</p>
          <div className="button-row" style={{ justifyContent: 'center' }}>
            <button type="button" onClick={onAddFarm}>
              <Plus size={18} aria-hidden="true" />
              {copy.addFirstFarm}
            </button>
            {onExploreArea && (
              <button type="button" className="secondary" onClick={onExploreArea}>
                <Compass size={17} aria-hidden="true" /> Explore an area
              </button>
            )}
          </div>
        </div>
      </motion.section>
    )
  }

  return (
    <div className="home-view">
      <div className="page-heading">
        <div>
          <h1>{h.title}</h1>
          <p>{h.subtitle}</p>
        </div>
        {farms.length > 1 && activeFarm && (
          <label className="home-farm-picker">
            {h.selectActiveFarm}
            <select value={activeFarm.id} onChange={e => onSelectFarm(e.target.value)}>
              {farms.map(f => (
                <option key={f.id} value={f.id}>
                  {f.name} ({acres(f.area_m2)} ac)
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {summary && activeFarm && (
        <motion.div
          className="home-bento"
          initial={{ opacity: 0.9, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
        >
          <section
            className={`panel home-priority-card home-tone-${summary.badgeTone}`}
            aria-labelledby="home-priority-title"
          >
            <div className="home-priority-top">
              <span className={`home-priority-badge tone-${summary.badgeTone}`}>
                {summary.badgeText}
              </span>
              {user.read_aloud && (
                <div className="home-voice-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={toggleSpeech}
                    aria-pressed={speaking}
                  >
                    {speaking ? (
                      <VolumeX size={16} aria-hidden="true" />
                    ) : (
                      <Volume2 size={16} aria-hidden="true" />
                    )}
                    {speaking ? h.stopReading : h.listenAloud}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    aria-expanded={showTranscript}
                    onClick={() => setShowTranscript(v => !v)}
                  >
                    {h.showTranscript}
                  </button>
                </div>
              )}
            </div>

            <h2 id="home-priority-title">{summary.title}</h2>
            <p className="home-next-action">
              <strong>{h.actionWalkPrefix}</strong> {summary.step}
            </p>

            {summary.isStale && summary.obsDate && summary.ageDays !== null && (
              <div className="home-stale-warning" role="status">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{h.staleWarning(summary.ageDays, summary.obsDate)}</span>
              </div>
            )}

            {(showTranscript || speechUnsupported) && (
              <div className="home-transcript" role="region" aria-label={h.transcriptLabel}>
                <strong>{h.transcriptLabel}</strong>
                {speechUnsupported && <small>{h.speechUnsupportedNote}</small>}
                <p>{summary.spokenText}</p>
              </div>
            )}

            <div className="home-cta-row">
              <button type="button" onClick={() => onOpenFarm(activeFarm.id)}>
                {summary.latestUsable ? h.openPriorityPatch : h.getSatelliteImage}
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
              <button type="button" className="secondary" onClick={() => onNavigate('ask-ai')}>
                <Bot size={16} aria-hidden="true" />
                {h.askAiField}
              </button>
            </div>
            <p className="hint" style={{ marginTop: 2 }}>{h.checkOnFootReminder}</p>
          </section>

          <div className="home-telemetry-stack">
            <div className="home-fact-box">
              <div className="home-fact-row">
                <div>
                  <span className="eyebrow">{h.lastUsableImage}</span>
                  <strong className="mono">{summary.obsDate || h.noUsableDate}</strong>
                </div>
                <CoverageRing percent={summary.covPct} />
              </div>
              <small>
                {summary.covPct !== null
                  ? `${summary.covPct}% ${h.clearCoverage} · ${summary.unknownPct}% ${h.unknownCoverage}`
                  : activeAnalysis?.state === 'no_data'
                    ? h.cloudyTitle
                    : h.noAnalysisYetTitle}
              </small>
            </div>

            <div className="home-fact-box">
              <span className="eyebrow">{h.weatherSummary}</span>
              <strong>
                <CloudRain size={18} aria-hidden="true" style={{ color: 'var(--sky)' }} />
                <span>{summary.weatherTemp}</span>
              </strong>
              <small>
                {summary.weatherLine}
                {monitoring?.downtime_active ? ` · ! ${monitoring.latest_check?.status}` : ''}
              </small>
            </div>
          </div>
        </motion.div>
      )}

      <motion.section
        className="home-farms-section"
        aria-labelledby="saved-farms-heading"
        initial={{ opacity: 0.9, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.08 }}
        transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
      >
        <div className="page-heading" style={{ marginBottom: 4 }}>
          <div>
            <h2 id="saved-farms-heading">{h.savedFieldsHeading}</h2>
          </div>
          <div className="button-row" style={{ margin: 0 }}>
            {onExploreArea && (
              <button type="button" className="secondary" onClick={onExploreArea}>
                <Compass size={17} aria-hidden="true" /> Explore an area
              </button>
            )}
            <button type="button" onClick={onAddFarm}>
              <Plus size={18} aria-hidden="true" />
              {copy.addFarm}
            </button>
          </div>
        </div>

        <div className="farm-summary">
          <span>
            <b>
              <AnimatedNumber value={total || farms.length} />
            </b>{' '}
            {h.savedFarmsCount(total || farms.length)} · {h.ownerPrivacyNote}
          </span>
          {farms.length > 2 && (
            <label className="farm-search-inline">
              <span className="sr-only">Filter farms</span>
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                placeholder="Find a farm…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </label>
          )}
        </div>

        <div className="farm-cards">
          {filteredFarms.map((farm, i) => (
            <motion.button
              key={farm.id}
              type="button"
              className="farm-card interactive-lift"
              onClick={() => onOpenFarm(farm.id)}
              disabled={busy}
              initial={{ opacity: 0.9, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{
                duration: 0.3,
                delay: Math.min(i * 0.05, 0.25),
                ease: [0.23, 1, 0.32, 1],
              }}
            >
              <div className="farm-card-art-wrap">
                <FarmPolygonPreview boundary={farm.boundary} accent={ACCENTS[i % 3]} />
                <span className="farm-card-pill">{h.boundarySaved}</span>
              </div>
              <div className="farm-card-body">
                <h3>{farm.name}</h3>
                <p>
                  <MapPin size={14} aria-hidden="true" />
                  <span>{acres(farm.area_m2)} acres</span>
                  <span>· {hectares(farm.area_m2)} ha</span>
                </p>
                <div>
                  <span>{h.openFarm}</span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </div>
              </div>
            </motion.button>
          ))}
        </div>

        {!filteredFarms.length && query.trim() && (
          <p className="hint" role="status">
            No saved farms match “{query}”.
          </p>
        )}

        {farms.length < total && (
          <div>
            <button type="button" className="secondary" disabled={busy} onClick={onLoadMore}>
              {h.loadMoreFarms}
            </button>
          </div>
        )}
      </motion.section>

      <motion.div
        className="quick-actions-strip"
        aria-label="Quick workspace actions"
        initial={{ opacity: 0.9, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1] }}
      >
        <button type="button" className="quick-action-tile interactive-lift" onClick={onAddFarm}>
          <Plus size={16} aria-hidden="true" style={{ color: 'var(--brand)' }} />
          <span>{copy.addFarm}</span>
        </button>
        {onExploreArea && (
          <button
            type="button"
            className="quick-action-tile interactive-lift"
            onClick={onExploreArea}
          >
            <Compass size={16} aria-hidden="true" style={{ color: 'var(--sky)' }} />
            <span>Explore an area</span>
          </button>
        )}
        <button
          type="button"
          className="quick-action-tile interactive-lift"
          onClick={() => onNavigate('alerts')}
        >
          <Bell size={16} aria-hidden="true" style={{ color: 'var(--warn)' }} />
          <span>{copy.tabs.alerts.label}</span>
        </button>
        <button
          type="button"
          className="quick-action-tile interactive-lift"
          onClick={() => onNavigate('ask-ai')}
        >
          <Bot size={16} aria-hidden="true" style={{ color: 'var(--brand)' }} />
          <span>{copy.tabs['ask-ai'].label}</span>
        </button>
      </motion.div>
    </div>
  )
}
