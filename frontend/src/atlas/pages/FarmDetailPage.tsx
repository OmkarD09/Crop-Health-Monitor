import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, MessageSquareText, Printer, SlidersHorizontal, Trash2 } from 'lucide-react'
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
import FarmDetail from '../../features/farm/FarmDetail'
import { api, type Analysis, type Farm, type ZonesPayload } from '../../api'
import { SITE_COPY, type DemoVisit, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'
import { downloadBoundaryGeoJson } from '../landRecords'
import LandRecordPanel from '../components/LandRecordPanel'

const OUTCOME_LABELS: Record<DemoVisit['outcome'], Record<Lang, string>> = {
  dry_soil: { en: 'Dry soil', mr: 'कोरडी माती', hi: 'सूखी मिट्टी' },
  pest_signs: { en: 'Pest signs', mr: 'कीड लक्षणे', hi: 'कीट संकेत' },
  drainage: { en: 'Drainage issue', mr: 'निचरा समस्या', hi: 'जल निकासी' },
  normal: { en: 'Looks normal', mr: 'सामान्य आहे', hi: 'सामान्य है' },
  recheck: { en: 'Recheck next pass', mr: 'पुढील वेळी पहा', hi: 'अगले पास में जांचें' },
}

const COPY: Record<
  Lang,
  {
    back: string
    notFoundTitle: string
    notFoundBody: string
    compareBtn: string
    askBtn: string
    printBtn: string
    chartHeading: string
    boundaryHeading: string
    zonesHeading: string
    visitsHeading: string
    date: string
    patch: string
    wholePlot: string
    outcome: string
    note: string
    notePlaceholder: string
    saveVisit: string
    noVisits: string
    savedNotice: string
    acres: string
    hectares: string
    clearSky: string
    lastPass: string
    sown: string
  }
> = {
  en: {
    back: 'All fields',
    notFoundTitle: 'Field not found',
    notFoundBody: 'This boundary may have been cleared from browser storage or the link is incomplete.',
    compareBtn: 'Compare imagery',
    askBtn: 'Ask about this field',
    printBtn: 'Print walk sheet',
    chartHeading: 'Greenness & 7-day rainfall trend',
    boundaryHeading: 'Saved boundary & inspection markers',
    zonesHeading: 'Priority inspection zones',
    visitsHeading: 'Field visit log',
    date: 'Visit date',
    patch: 'Patch visited',
    wholePlot: 'Whole plot',
    outcome: 'What you found',
    note: 'Field note',
    notePlaceholder: 'Example: Two blocked drippers flushed along row 4…',
    saveVisit: 'Save visit note',
    noVisits: 'No visits logged yet for this plot.',
    savedNotice: 'Saved locally in your browser.',
    acres: 'Acres',
    hectares: 'Hectares',
    clearSky: 'Clear sky',
    lastPass: 'Last clear pass',
    sown: 'Sown',
  },
  mr: {
    back: 'सर्व शेते',
    notFoundTitle: 'शेत सापडले नाही',
    notFoundBody: 'ब्राउझर स्टोरेज साफ झाल्यामुळे किंवा चुकीच्या लिंकमुळे ही सीमा सापडली नाही.',
    compareBtn: 'प्रतिमा तुलना करा',
    askBtn: 'या शेताबद्दल विचारा',
    printBtn: 'पाहणी यादी प्रिंट करा',
    chartHeading: 'हिरवळ आणि ७ दिवसांचा पाऊस',
    boundaryHeading: 'जतन केलेली सीमा व पाहणी खूणा',
    zonesHeading: 'प्रथम तपासण्याचे भाग',
    visitsHeading: 'प्रत्यक्ष भेट नोंदी',
    date: 'भेटीची तारीख',
    patch: 'पाहिलेला भाग',
    wholePlot: 'संपूर्ण शेत',
    outcome: 'प्रत्यक्ष स्थिती',
    note: 'नोंद',
    notePlaceholder: 'उदा: ओळ ४ मध्ये दोन बंद ठिबक स्वच्छ केले…',
    saveVisit: 'नोंद जतन करा',
    noVisits: 'या शेतासाठी अद्याप भेट नोंद नाही.',
    savedNotice: 'तुमच्या ब्राउझरमध्ये जतन केले आहे.',
    acres: 'एकर',
    hectares: 'हेक्टर',
    clearSky: 'स्वच्छ आकाश',
    lastPass: 'शेवटची प्रतिमा',
    sown: 'पेरणी',
  },
  hi: {
    back: 'सभी खेत',
    notFoundTitle: 'खेत नहीं मिला',
    notFoundBody: 'ब्राउज़र स्टोरेज साफ़ होने या अधूरे लिंक के कारण यह सीमा उपलब्ध नहीं है।',
    compareBtn: 'दृश्य तुलना करें',
    askBtn: 'इस खेत के बारे में पूछें',
    printBtn: 'वॉक शीट प्रिंट करें',
    chartHeading: 'हरियाली और 7 दिन की बारिश',
    boundaryHeading: 'सहेजी गई सीमा और जाँच चिह्न',
    zonesHeading: 'प्राथमिकता जाँच क्षेत्र',
    visitsHeading: 'खेत दौरा लॉग',
    date: 'दौरे की तारीख़',
    patch: 'जाँचा गया हिस्सा',
    wholePlot: 'पूरा खेत',
    outcome: 'क्या पाया गया',
    note: 'टिप्पणी',
    notePlaceholder: 'जैसे: कतार 4 में दो बंद ड्रिप साफ़ किए गए…',
    saveVisit: 'दौरा दर्ज करें',
    noVisits: 'इस खेत के लिए अभी कोई दौरा दर्ज नहीं है।',
    savedNotice: 'आपके ब्राउज़र में सहेजा गया।',
    acres: 'एकड़',
    hectares: 'हेक्टेयर',
    clearSky: 'साफ़ दृश्य',
    lastPass: 'आख़िरी साफ़ पास',
    sown: 'बुवाई',
  },
}

function LiveFarmDetailView({ farmId }: { farmId: string }) {
  const { lang, upsertLiveFarm } = useAtlas()
  const navigate = useNavigate()
  const [liveFarm, setLiveFarm] = useState<Farm | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [, setAnalyses] = useState<Analysis[]>([])
  const [, setZones] = useState<ZonesPayload | null>(null)

  useEffect(() => {
    setLoading(true)
    setError('')
    api<Farm>(`/farms/${farmId}`)
      .then(f => {
        setLiveFarm(f)
        upsertLiveFarm(f)
        document.title = `${f.name} — Crop Health Monitor`
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false))
  }, [farmId, upsertLiveFarm])

  const handleAnalysesSync = useCallback((items: Analysis[]) => setAnalyses(items), [])
  const handleZonesSync = useCallback((z: ZonesPayload | null) => setZones(z), [])

  if (loading) {
    return (
      <section className="atlas-band">
        <div className="atlas-container">
          <p style={{ color: 'var(--ink-muted)' }}>Loading live farm dossier…</p>
        </div>
      </section>
    )
  }

  if (error || !liveFarm) {
    return (
      <section className="atlas-band">
        <div className="atlas-container">
          <div className="empty-dossier">
            <h1>Could not open field</h1>
            <p>{error || 'Field not found.'}</p>
            <Link className="btn-primary" to="/farms">
              <ArrowLeft size={16} aria-hidden="true" /> All fields
            </Link>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="atlas-band">
      <div className="atlas-container">
        <div className="mode-strip is-live" role="status">
          <span>
            <span className="mode-dot" aria-hidden="true" />
            Live PostGIS farm dossier — full Sentinel scene picker, pixel inspector, zones, walk sheet, and visit log.
          </span>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn-outline"
              style={{ minHeight: 36, padding: '6px 12px', fontSize: 13 }}
              onClick={() =>
                downloadBoundaryGeoJson(
                  liveFarm.name,
                  liveFarm.boundary.coordinates[0] || [],
                  { boundary_version: liveFarm.boundary_version, area_m2: liveFarm.area_m2 }
                )
              }
            >
              <Download size={14} aria-hidden="true" />{' '}
              {lang === 'mr' ? 'GeoJSON डाउनलोड' : lang === 'hi' ? 'GeoJSON डाउनलोड' : 'Export GeoJSON'}
            </button>
            <Link className="inline-text-link" to={`/compare?farm=${liveFarm.id}`}>
              Compare
            </Link>
            <Link className="inline-text-link" to={`/ask?farm=${liveFarm.id}`}>
              Ask AI & ML Eval
            </Link>
          </div>
        </div>

        <div className="atlas-legacy">
          <FarmDetail
            farm={liveFarm}
            lang={lang}
            onEdit={() => navigate(`/farms/${liveFarm.id}/edit`)}
            onBack={() => navigate('/farms')}
            onRefresh={f => {
              setLiveFarm(f)
              upsertLiveFarm(f)
            }}
            onAnalysesSync={handleAnalysesSync}
            onZonesSync={handleZonesSync}
            onVisitsChange={() => {
              /* timeline refreshes inside Alerts page */
            }}
          />
        </div>

        <div style={{ marginTop: 28 }}>
          <LandRecordPanel
            farmKey={liveFarm.id}
            drawnAreaM2={liveFarm.area_m2}
            remoteMode
            initialRemoteRecord={liveFarm.land_record ?? null}
            onSavedRemote={updated => {
              setLiveFarm(updated)
              upsertLiveFarm(updated)
            }}
          />
        </div>
      </div>
    </section>
  )
}

export default function FarmDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { lang, isLive, farms, customFarmIds, removeCustomFarm, visitsForFarm, addVisit } = useAtlas()
  const t = COPY[lang]
  const site = SITE_COPY[lang]
  const farm = farms.find(f => f.id === id)
  const isCustomPreview = Boolean(farm && customFarmIds.includes(farm.id))
  const [confirmRemove, setConfirmRemove] = useState(false)

  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0)
  const [selectedZoneId, setSelectedZoneId] = useState('')
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [visitPatch, setVisitPatch] = useState('Patch #1')
  const [visitOutcome, setVisitOutcome] = useState<DemoVisit['outcome']>('dry_soil')
  const [visitNote, setVisitNote] = useState('')
  const [savedMsg, setSavedMsg] = useState(false)

  useEffect(() => {
    if (isLive) return
    if (farm) {
      document.title = `${farm.name} — ${site.brand}`
      setSelectedSceneIdx(Math.max(0, farm.scenes.length - 1))
      setSelectedZoneId(farm.zones[0]?.id ?? '')
      setVisitPatch(farm.zones[0] ? `Patch #${farm.zones[0].number}` : t.wholePlot)
    } else {
      document.title = `${t.notFoundTitle} — ${site.brand}`
    }
  }, [isLive, farm, site.brand, t.notFoundTitle, t.wholePlot])

  if (isLive && id) {
    return <LiveFarmDetailView farmId={id} />
  }

  if (!farm) {
    return (
      <section className="atlas-band">
        <div className="atlas-container">
          <div className="empty-dossier">
            <h1>{t.notFoundTitle}</h1>
            <p>{t.notFoundBody}</p>
            <Link className="btn-primary" to="/farms">
              <ArrowLeft size={16} aria-hidden="true" /> {t.back}
            </Link>
          </div>
        </div>
      </section>
    )
  }

  const visits = visitsForFarm(farm.id)
  const activeScene = farm.scenes[selectedSceneIdx] ?? farm.scenes[farm.scenes.length - 1]
  const pts = farm.polygon.map(([x, y]) => `${x * 4},${y * 3}`).join(' ')

  function handleSaveVisit(e: React.FormEvent) {
    e.preventDefault()
    if (!farm) return
    const trimmed = visitNote.trim()
    if (!trimmed) return
    addVisit(farm.id, {
      id: `v-${Date.now()}`,
      date: visitDate,
      patch: visitPatch,
      outcome: visitOutcome,
      note: trimmed,
    })
    setVisitNote('')
    setSavedMsg(true)
    window.setTimeout(() => setSavedMsg(false), 3200)
  }

  return (
    <>
      <section className="page-mast page-mast-dark detail-screen-only">
        <div className="atlas-container">
          <Link className="back-link" to="/farms">
            <ArrowLeft size={16} aria-hidden="true" /> {t.back}
          </Link>

          <div className="page-mast-row">
            <div>
              <h1>{farm.name}</h1>
              <p>{farm.summary[lang]}</p>
              <div className="detail-mast-facts">
                <span>{farm.village}</span>
                <span>{farm.crop[lang]}</span>
                <span className="mono">{farm.coords}</span>
                {farm.elevationM != null && <span>{farm.elevationM} m</span>}
                {farm.mgrsTile && <span className="mono">{farm.mgrsTile}</span>}
                <span>
                  {farm.cycleLabel?.[lang] ?? t.sown}: {farm.sownDate}
                </span>
              </div>
            </div>

            <div className="mast-actions">
              <Link className="btn-primary" to={`/compare?farm=${farm.id}`}>
                <SlidersHorizontal size={16} aria-hidden="true" /> {t.compareBtn}
              </Link>
              <Link className="btn-ghost-light" to={`/ask?farm=${farm.id}`}>
                <MessageSquareText size={16} aria-hidden="true" /> {t.askBtn}
              </Link>
              <button
                type="button"
                className="btn-ghost-light"
                onClick={() => window.print()}
              >
                <Printer size={16} aria-hidden="true" /> {t.printBtn}
              </button>
              {isCustomPreview && !confirmRemove && (
                <button
                  type="button"
                  className="btn-ghost-light"
                  onClick={() => setConfirmRemove(true)}
                >
                  <Trash2 size={16} aria-hidden="true" />{' '}
                  {lang === 'mr' ? 'काढा' : lang === 'hi' ? 'हटाएँ' : 'Remove'}
                </button>
              )}
              {isCustomPreview && confirmRemove && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    removeCustomFarm(farm.id)
                    navigate('/farms')
                  }}
                >
                  {lang === 'mr' ? 'काढण्याची खात्री करा' : lang === 'hi' ? 'हटाने की पुष्टि करें' : 'Confirm remove'}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="atlas-band detail-screen-only">
        <div className="atlas-container">
          <div className="mode-strip" role="note">
            <span>
              {farm.dataSourceNote?.[lang] ??
                'Reference dossier using real coordinates and public Sentinel/Open-Meteo metadata. Sign in on Profile for live pixel analysis, boundary versioning, and crop seasons.'}
            </span>
            <Link className="inline-text-link" to="/profile">Sign in</Link>
          </div>

          <div className="detail-grid">
            <div>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 26, margin: '0 0 14px' }}>
                {t.chartHeading}
              </h2>
              {farm.scenes.length === 0 ? (
                <div className="empty-dossier" style={{ marginTop: 8 }}>
                  <p>
                    No Copernicus Sentinel passes have been fetched for this custom boundary yet. Sign in on Profile to search live Sentinel-2 L2A &amp; Sentinel-1 scenes for {farm.coords}.
                  </p>
                  <Link className="btn-outline" to="/profile">Sign in for live scenes</Link>
                </div>
              ) : (
                <>
                  <div className="studio-chart-wrap" style={{ height: 260 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={farm.scenes} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: 'var(--ink-soft)', fontSize: 12 }} />
                        <YAxis
                          yAxisId="left"
                          domain={[0.15, 0.9]}
                          tick={{ fill: 'var(--ink-soft)', fontSize: 12 }}
                        />
                        <YAxis
                          yAxisId="right"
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
                          yAxisId="right"
                          dataKey="rain7dMm"
                          name="7d rain (mm)"
                          fill="var(--river)"
                          fillOpacity={0.35}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={false}
                        />
                        <Line
                          yAxisId="left"
                          type="monotone"
                          dataKey="medianGreenness"
                          name="Reference greenness"
                          stroke="var(--moss)"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: 'var(--moss)' }}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="scene-strip" role="group" aria-label="Observation pass dates">
                    {farm.scenes.map((scene, idx) => (
                      <button
                        key={scene.date}
                        type="button"
                        className="scene-chip"
                        aria-pressed={selectedSceneIdx === idx}
                        onClick={() => setSelectedSceneIdx(idx)}
                      >
                        {scene.label}
                      </button>
                    ))}
                  </div>

                  {activeScene && (
                    <div className="scene-detail-strip" aria-live="polite">
                      <span>
                        <strong>{activeScene.date}</strong>
                      </span>
                      <span>{activeScene.satellite}</span>
                      <span>{activeScene.resolution}</span>
                      <span>{activeScene.clearPct}% clear</span>
                      <span>Ref greenness {activeScene.medianGreenness}</span>
                      <span>Rain 7d: {activeScene.rain7dMm} mm</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <aside className="detail-poly-card">
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 20, margin: '0 0 12px' }}>
                {t.boundaryHeading}
              </h2>
              <div className="studio-poly-box">
                <svg
                  className="studio-poly-svg"
                  viewBox="0 0 400 300"
                  role="img"
                  aria-label={`Boundary polygon for ${farm.name}`}
                >
                  {[100, 200, 300].map(x => (
                    <line
                      key={x}
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={300}
                      style={{ stroke: 'var(--soil-line)' }}
                      strokeWidth="1"
                    />
                  ))}
                  {[75, 150, 225].map(y => (
                    <line
                      key={y}
                      x1={0}
                      y1={y}
                      x2={400}
                      y2={y}
                      style={{ stroke: 'var(--soil-line)' }}
                      strokeWidth="1"
                    />
                  ))}
                  <polygon
                    points={pts}
                    style={{
                      fill: 'var(--moss)',
                      fillOpacity: 0.45,
                      stroke: 'var(--soil-ink)',
                    }}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                  />
                  {farm.zones.map(zone => (
                    <g
                      key={zone.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedZoneId(zone.id)}
                    >
                      <circle
                        cx={zone.xPct * 4}
                        cy={zone.yPct * 3}
                        r={selectedZoneId === zone.id ? 15 : 12}
                        style={{
                          fill:
                            zone.severity === 'high'
                              ? 'var(--vermilion)'
                              : zone.severity === 'watch'
                                ? 'var(--ochre)'
                                : zone.severity === 'water'
                                  ? 'var(--river)'
                                  : 'var(--moss)',
                          stroke: 'var(--white)',
                        }}
                        strokeWidth={selectedZoneId === zone.id ? 3 : 2}
                      />
                      <text
                        x={zone.xPct * 4}
                        y={zone.yPct * 3 + 4}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="700"
                        style={{ fill: 'var(--white)' }}
                      >
                        {zone.number}
                      </text>
                    </g>
                  ))}
                </svg>
                <div className="studio-poly-meta">
                  <span className="mono">{farm.coords}</span>
                  <span>{farm.clearPct}% clear</span>
                </div>
              </div>

              <dl className="detail-facts-grid">
                <div>
                  <dt>{t.acres}</dt>
                  <dd>{farm.acres.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>{t.hectares}</dt>
                  <dd>{farm.hectares.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>{t.clearSky}</dt>
                  <dd>{farm.clearPct}%</dd>
                </div>
                <div>
                  <dt>{t.lastPass}</dt>
                  <dd>{farm.lastClearDate}</dd>
                </div>
              </dl>
            </aside>
          </div>

          <div className="detail-section" style={{ marginTop: 40 }}>
            <h2>{t.zonesHeading}</h2>
            <div className="zone-list-clean">
              {farm.zones.map(zone => (
                <article
                  key={zone.id}
                  className={`zone-item-row ${selectedZoneId === zone.id ? 'is-selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selectedZoneId === zone.id}
                  onClick={() => setSelectedZoneId(zone.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedZoneId(zone.id)
                    }
                  }}
                >
                  <span className={`zone-item-num tone-${zone.severity}`}>{zone.number}</span>
                  <div className="zone-item-body">
                    <h3>
                      {zone.label[lang]} — {zone.acres.toFixed(2)} ac
                    </h3>
                    <p className="zone-action-text">{zone.action[lang]}</p>
                    <p className="zone-evidence-text">{zone.evidence[lang]}</p>
                  </div>
                  <div className="zone-item-delta">
                    <strong>{zone.deltaNdvi > 0 ? `+${zone.deltaNdvi}` : zone.deltaNdvi}</strong>
                    <span>greenness delta</span>
                  </div>
                </article>
              ))}
            </div>
          </div>

            <div className="detail-section">
              <LandRecordPanel
                farmKey={farm.id}
                drawnAreaM2={farm.acres * 4046.8564224}
              />
            </div>

          <div className="detail-section">
            <h2>{t.visitsHeading}</h2>
            <div className="visits-layout">
              <form className="atlas-form" onSubmit={handleSaveVisit}>
                <label>
                  <span>{t.date}</span>
                  <input
                    type="date"
                    value={visitDate}
                    onChange={e => setVisitDate(e.target.value)}
                    required
                  />
                </label>
                <label>
                  <span>{t.patch}</span>
                  <select value={visitPatch} onChange={e => setVisitPatch(e.target.value)}>
                    {farm.zones.map(z => (
                      <option key={z.id} value={`Patch #${z.number}`}>
                        Patch #{z.number} — {z.label[lang]}
                      </option>
                    ))}
                    <option value={t.wholePlot}>{t.wholePlot}</option>
                  </select>
                </label>
                <label>
                  <span>{t.outcome}</span>
                  <select
                    value={visitOutcome}
                    onChange={e => setVisitOutcome(e.target.value as DemoVisit['outcome'])}
                  >
                    {(Object.keys(OUTCOME_LABELS) as DemoVisit['outcome'][]).map(key => (
                      <option key={key} value={key}>
                        {OUTCOME_LABELS[key][lang]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{t.note}</span>
                  <textarea
                    rows={3}
                    placeholder={t.notePlaceholder}
                    value={visitNote}
                    onChange={e => setVisitNote(e.target.value)}
                    required
                  />
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                  <button type="submit" className="btn-primary">
                    {t.saveVisit}
                  </button>
                  {savedMsg && (
                    <span role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600 }}>
                      {t.savedNotice}
                    </span>
                  )}
                </div>
              </form>

              <div className="visit-entries">
                {visits.length === 0 ? (
                  <p style={{ color: 'var(--ink-muted)', margin: 0 }}>{t.noVisits}</p>
                ) : (
                  visits.map(v => {
                    const tagClass =
                      v.outcome === 'dry_soil'
                        ? 'is-dry'
                        : v.outcome === 'pest_signs'
                          ? 'is-pest'
                          : v.outcome === 'drainage'
                            ? 'is-drain'
                            : ''
                    return (
                      <article key={v.id} className="visit-entry">
                        <div className="visit-entry-head">
                          <strong>
                            {v.patch} ({v.date})
                          </strong>
                          <span className={`visit-outcome-tag ${tagClass}`}>
                            {OUTCOME_LABELS[v.outcome][lang]}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                          {v.note}
                        </p>
                      </article>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="print-only-sheet" aria-label="Printable walk sheet">
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 28, margin: '0 0 6px' }}>
          {farm.name} — Walk Sheet
        </h1>
        <p style={{ margin: '0 0 10px' }}>
          {farm.village} | {farm.crop[lang]} | {farm.acres.toFixed(2)} acres | Last clear pass:{' '}
          {farm.lastClearDate} ({farm.clearPct}% clear)
        </p>
        <p style={{ margin: '0 0 12px', fontSize: 12 }}>
          Inspection leads only — not a confirmed disease diagnosis. Check plants and soil on foot before taking action.
        </p>
        <table>
          <thead>
            <tr>
              <th>Done</th>
              <th>Patch</th>
              <th>Area (ac)</th>
              <th>Delta</th>
              <th>What to check</th>
              <th>Ground notes</th>
            </tr>
          </thead>
          <tbody>
            {farm.zones.map(z => (
              <tr key={z.id}>
                <td style={{ width: 42 }}>[ ]</td>
                <td>
                  #{z.number} {z.label[lang]}
                </td>
                <td>{z.acres.toFixed(2)}</td>
                <td>{z.deltaNdvi > 0 ? `+${z.deltaNdvi}` : z.deltaNdvi}</td>
                <td>{z.action[lang]}</td>
                <td style={{ width: 160 }}>&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
