import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, RotateCcw } from 'lucide-react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import WeatherMonitoring from '../../WeatherMonitoring'
import { api, type Analysis, type FarmTimeline } from '../../api'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

type FilterMode = 'all' | 'unread' | 'high' | 'watch'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    openCount: (n: number) => string
    allReviewed: string
    filterAll: string
    filterUnread: string
    filterHigh: string
    filterWatch: string
    sevHigh: string
    sevWatch: string
    reviewed: string
    ackBtn: string
    unackBtn: string
    openFarm: string
    leadDisclaimer: string
    emptyAlerts: string
    weatherHeading: string
    weatherNote: string
    obsLabel: string
    fcstLabel: string
  }
> = {
  en: {
    title: 'Alerts & Weather',
    lead: 'Satellite flags stay tied to image dates and local rain context. Always confirm causes on foot before acting.',
    openCount: n => `${n} unreviewed inspection lead${n === 1 ? '' : 's'}`,
    allReviewed: 'All leads reviewed',
    filterAll: 'All',
    filterUnread: 'Unread',
    filterHigh: 'Check first',
    filterWatch: 'Watch',
    sevHigh: 'Check first',
    sevWatch: 'Watch',
    reviewed: 'Reviewed',
    ackBtn: 'Acknowledge',
    unackBtn: 'Mark unread',
    openFarm: 'Open field dossier',
    leadDisclaimer: 'Inspection lead — not a confirmed disease diagnosis.',
    emptyAlerts: 'No alerts match this filter.',
    weatherHeading: '7-day weather context',
    weatherNote: 'Real Open-Meteo observed (Dec 19–22) & forecast (Dec 23–25, 2026) weather fetched for each verified Maharashtra coordinate.',
    obsLabel: 'Observed',
    fcstLabel: 'Forecast',
  },
  mr: {
    title: 'सूचना आणि हवामान',
    lead: 'उपग्रह सूचना तारीख व पावसाच्या संदर्भासह दिल्या जातात. कृतीपूर्वी प्रत्यक्ष पाहणी करा.',
    openCount: n => `${n} बाकी पाहणी सूचना`,
    allReviewed: 'सर्व सूचना तपासल्या',
    filterAll: 'सर्व',
    filterUnread: 'न पाहिलेल्या',
    filterHigh: 'प्रथम तपासा',
    filterWatch: 'लक्ष ठेवा',
    sevHigh: 'प्रथम तपासा',
    sevWatch: 'लक्ष ठेवा',
    reviewed: 'तपासले',
    ackBtn: 'मान्य करा',
    unackBtn: 'पुन्हा उघडा',
    openFarm: 'शेत उघडा',
    leadDisclaimer: 'फक्त पाहणीसाठी सूचना — खात्रीशीर रोगनिदान नाही.',
    emptyAlerts: 'या फिल्टरमध्ये सूचना नाहीत.',
    weatherHeading: '७ दिवसांचे हवामान',
    weatherNote: 'प्रत्येक खऱ्या महाराष्ट्र निर्देशांकासाठी Open-Meteo हवामान (१९–२२ डिसें नोंद व २३–२५ डिसें अंदाज, २०२६).',
    obsLabel: 'नोंदवलेले',
    fcstLabel: 'अंदाज',
  },
  hi: {
    title: 'अलर्ट और मौसम',
    lead: 'सैटेलाइट संकेत तारीख़ और स्थानीय बारिश के संदर्भ से जुड़े रहते हैं। कार्रवाई से पहले खेत में पुष्टि करें।',
    openCount: n => `${n} बिना देखे जाँच संकेत`,
    allReviewed: 'सभी संकेत देखे गए',
    filterAll: 'सभी',
    filterUnread: 'अपठित',
    filterHigh: 'पहले जांचें',
    filterWatch: 'निगरानी',
    sevHigh: 'पहले जांचें',
    sevWatch: 'निगरानी',
    reviewed: 'देखा गया',
    ackBtn: 'पुष्टि करें',
    unackBtn: 'अपठित करें',
    openFarm: 'खेत खोलें',
    leadDisclaimer: 'केवल जाँच संकेत — पक्का रोग निदान नहीं।',
    emptyAlerts: 'इस फ़िल्टर में कोई अलर्ट नहीं है।',
    weatherHeading: '7 दिन का मौसम संदर्भ',
    weatherNote: 'हर वास्तविक महाराष्ट्र निर्देशांक के लिए Open-Meteo मौसम (19–22 दिसं दर्ज व 23–25 दिसं अनुमान, 2026)।',
    obsLabel: 'दर्ज',
    fcstLabel: 'अनुमान',
  },
}

export default function AlertsPage() {
  const {
    lang,
    isLive,
    user,
    liveFarms,
    setLiveUnreadAlerts,
    farms,
    alerts,
    unreadAlertCount,
    toggleAlertAck,
  } = useAtlas()
  const t = COPY[lang]
  const site = SITE_COPY[lang]
  const [filter, setFilter] = useState<FilterMode>('all')
  const [weatherFarmId, setWeatherFarmId] = useState(farms[0]?.id ?? '')
  const [liveFarmId, setLiveFarmId] = useState('')
  const [liveAnalysis, setLiveAnalysis] = useState<Analysis | null>(null)

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  useEffect(() => {
    if (isLive && liveFarms.length > 0 && !liveFarms.some(f => f.id === liveFarmId)) {
      setLiveFarmId(liveFarms[0].id)
    }
  }, [isLive, liveFarms, liveFarmId])

  useEffect(() => {
    if (!isLive || !liveFarmId) return
    api<Analysis[]>(`/farms/${liveFarmId}/analyses`)
      .then(list => setLiveAnalysis(list.find(a => a.state === 'ready' || a.state === 'partial') || list[0] || null))
      .catch(() => setLiveAnalysis(null))
  }, [isLive, liveFarmId])

  const filteredAlerts = useMemo(() => {
    return alerts.filter(a => {
      if (filter === 'unread') return !a.acknowledged
      if (filter === 'high') return a.severity === 'high'
      if (filter === 'watch') return a.severity === 'watch'
      return true
    })
  }, [alerts, filter])

  const weatherFarm = farms.find(f => f.id === weatherFarmId) || farms[0]
  const activeLiveFarm = liveFarms.find(f => f.id === liveFarmId) || liveFarms[0]

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <div className="page-mast-row">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <span
              className="demo-note"
              style={{
                margin: 0,
                background: unreadAlertCount > 0 ? 'var(--vermilion-soft)' : 'var(--moss-soft)',
                color: unreadAlertCount > 0 ? 'var(--vermilion)' : 'var(--moss)',
              }}
            >
              {unreadAlertCount > 0 ? t.openCount(unreadAlertCount) : t.allReviewed}
            </span>
          </div>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            activeLiveFarm ? (
              <div style={{ display: 'grid', gap: 24 }}>
                <div className="farm-selector" role="group" aria-label="Select field">
                  {liveFarms.map(f => (
                    <button
                      key={f.id}
                      type="button"
                      className="farm-pill"
                      aria-pressed={activeLiveFarm.id === f.id}
                      onClick={() => setLiveFarmId(f.id)}
                    >
                      {f.name}
                    </button>
                  ))}
                </div>

                <div className="atlas-legacy">
                  <WeatherMonitoring
                    farm={activeLiveFarm}
                    activeAnalysis={liveAnalysis}
                    lang={lang}
                    alertsEnabled={user?.alerts_enabled ?? true}
                    onSync={({ timeline }: { timeline: FarmTimeline }) => {
                      setLiveUnreadAlerts((timeline.alerts || []).filter(a => !a.acknowledged).length)
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="empty-dossier">
                <h2>No saved fields yet</h2>
                <p>Draw your first boundary to enable live Open-Meteo weather caching, monitoring checks, and alert timelines.</p>
                <Link className="btn-primary" to="/draw">Draw new field</Link>
              </div>
            )
          ) : (
            <div className="alerts-grid">
              <div>
                <div className="alert-filter-row" role="group" aria-label="Filter alerts">
                  {(
                    [
                      ['all', t.filterAll],
                      ['unread', t.filterUnread],
                      ['high', t.filterHigh],
                      ['watch', t.filterWatch],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className="farm-pill"
                      aria-pressed={filter === mode}
                      onClick={() => setFilter(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {filteredAlerts.length === 0 ? (
                  <div className="empty-dossier">
                    <p>{t.emptyAlerts}</p>
                  </div>
                ) : (
                  filteredAlerts.map(alert => (
                    <article
                      key={alert.id}
                      className={`alert-card tone-${alert.severity} ${alert.acknowledged ? 'is-acked' : 'is-unread'}`}
                    >
                      <div className="alert-card-head">
                        <div>
                          <div className="alert-meta-row">
                            <span
                              className={`alert-severity-tag ${alert.acknowledged ? 'is-acked' : `tone-${alert.severity}`}`}
                            >
                              {alert.acknowledged
                                ? t.reviewed
                                : alert.severity === 'high'
                                  ? t.sevHigh
                                  : t.sevWatch}
                            </span>
                            <span>{alert.date}</span>
                            <span>{alert.areaAc.toFixed(2)} ac</span>
                          </div>
                          <h3 style={{ marginTop: 8 }}>{alert.title[lang]}</h3>
                        </div>

                        <button
                          type="button"
                          className="btn-outline"
                          onClick={() => toggleAlertAck(alert.id)}
                        >
                          {alert.acknowledged ? (
                            <>
                              <RotateCcw size={15} aria-hidden="true" /> {t.unackBtn}
                            </>
                          ) : (
                            <>
                              <Check size={15} aria-hidden="true" /> {t.ackBtn}
                            </>
                          )}
                        </button>
                      </div>

                      <p>{alert.message[lang]}</p>

                      <div className="alert-actions-row">
                        <Link className="inline-text-link" to={`/farms/${alert.farmId}`}>
                          {alert.farmName} — {t.openFarm}
                        </Link>
                        {alert.severity === 'high' && (
                          <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>
                            {t.leadDisclaimer}
                          </span>
                        )}
                      </div>
                    </article>
                  ))
                )}
              </div>

              {weatherFarm && (
                <aside className="weather-panel" aria-label={t.weatherHeading}>
                  <div>
                    <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 24, margin: '0 0 6px' }}>
                      {t.weatherHeading}
                    </h2>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)' }}>
                      {t.weatherNote}
                    </p>
                  </div>

                    <div className="farm-selector" role="group" aria-label="Weather location">
                      {farms
                        .filter(f => f.weather.length > 0)
                        .map(f => (
                          <button
                            key={f.id}
                            type="button"
                            className="scene-chip"
                            aria-pressed={weatherFarm.id === f.id}
                            onClick={() => setWeatherFarmId(f.id)}
                          >
                            {f.name}
                          </button>
                        ))}
                    </div>

                  <div className="weather-chart-wrap">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={weatherFarm.weather}
                        margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="day" tick={{ fill: 'var(--ink-soft)', fontSize: 12 }} />
                        <YAxis
                          yAxisId="temp"
                          domain={['dataMin - 4', 'dataMax + 4']}
                          tick={{ fill: 'var(--ink-soft)', fontSize: 12 }}
                        />
                        <YAxis
                          yAxisId="rain"
                          orientation="right"
                          domain={[0, 'dataMax + 6']}
                          tick={{ fill: 'var(--river)', fontSize: 12 }}
                        />
                        <Tooltip
                          contentStyle={{
                            background: 'var(--paper-elevated)',
                            border: '1px solid var(--line-strong)',
                            borderRadius: 6,
                            color: 'var(--ink)',
                            fontSize: 13,
                          }}
                        />
                        <Bar
                          yAxisId="rain"
                          dataKey="rainMm"
                          name="Rain (mm)"
                          fill="var(--river)"
                          fillOpacity={0.35}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={false}
                        />
                        <Line
                          yAxisId="temp"
                          type="monotone"
                          dataKey="maxC"
                          name="Max °C"
                          stroke="var(--vermilion)"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                          isAnimationActive={false}
                        />
                        <Line
                          yAxisId="temp"
                          type="monotone"
                          dataKey="minC"
                          name="Min °C"
                          stroke="var(--moss)"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="weather-list">
                    {weatherFarm.weather.map(day => (
                      <div key={day.date} className="weather-row">
                        <strong>
                          {day.day} {day.date.slice(4)}
                        </strong>
                        <span className={`weather-kind ${day.kind === 'fcst' ? 'is-fcst' : ''}`}>
                          {day.kind === 'fcst' ? t.fcstLabel : t.obsLabel}
                        </span>
                        <span>
                          {day.minC}° / {day.maxC}°C
                        </span>
                        <span className="mono">{day.rainMm} mm</span>
                      </div>
                    ))}
                  </div>
                </aside>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
