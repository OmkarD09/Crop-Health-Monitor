import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Map as MapIcon, Plus } from 'lucide-react'
import { acres, hectares, type Boundary } from '../../api'
import { SITE_COPY, type DemoFarm, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    drawNew: string
    exploreArea: string
    searchLabel: string
    searchPlaceholder: string
    allCrops: string
    acres: string
    clearSky: string
    lastPass: string
    savedFields: string
    totalArea: string
    openAlerts: string
    checkFirst: string
    watch: string
    stable: string
    emptyTitle: string
    emptyBody: string
    clearFilters: string
    signInPrompt: string
    signInLink: string
    liveBadge: string
    loadMore: string
  }
> = {
  en: {
    title: 'My Fields',
    lead: 'Open any saved boundary to inspect satellite history, priority walk patches, and field visit notes.',
    drawNew: 'Draw new field',
    exploreArea: 'Explore area',
    searchLabel: 'Search fields',
    searchPlaceholder: 'Search by plot name, village, or crop…',
    allCrops: 'All crops',
    acres: 'Area',
    clearSky: 'Clear sky',
    lastPass: 'Last pass',
    savedFields: 'saved fields',
    totalArea: 'total acres',
    openAlerts: 'open check leads',
    checkFirst: 'Check first',
    watch: 'Watch',
    stable: 'Stable',
    emptyTitle: 'No matching fields',
    emptyBody: 'Try another search term or clear the crop filter to view every saved boundary.',
    clearFilters: 'Clear filters',
    signInPrompt: 'Public Maharashtra reference plots with real coordinates, Sentinel tile metadata & Open-Meteo weather. Sign in for your PostGIS farms.',
    signInLink: 'Sign in',
    liveBadge: 'Live PostGIS workspace',
    loadMore: 'Load more fields',
  },
  mr: {
    title: 'माझी शेते',
    lead: 'उपग्रह इतिहास, पाहणीचे भाग आणि भेटींच्या नोंदी पाहण्यासाठी कोणतेही शेत उघडा.',
    drawNew: 'नवीन सीमा आखा',
    exploreArea: 'नकाशा पहा',
    searchLabel: 'शेते शोधा',
    searchPlaceholder: 'नाव, गाव किंवा पीक शोधा…',
    allCrops: 'सर्व पिके',
    acres: 'क्षेत्रफळ',
    clearSky: 'स्वच्छ आकाश',
    lastPass: 'शेवटची प्रतिमा',
    savedFields: 'जतन केलेली शेते',
    totalArea: 'एकूण एकर',
    openAlerts: 'बाकी सूचना',
    checkFirst: 'प्रथम तपासा',
    watch: 'लक्ष ठेवा',
    stable: 'स्थिर',
    emptyTitle: 'जुळणारे शेत आढळले नाही',
    emptyBody: 'सर्व शेते पाहण्यासाठी दुसरा शब्द शोधा किंवा फिल्टर काढा.',
    clearFilters: 'फिल्टर काढा',
    signInPrompt: 'सार्वजनिक महाराष्ट्र संदर्भ शेते (खरे निर्देशांक, Sentinel तारखा व Open-Meteo हवामान). तुमच्या PostGIS शेतांसाठी लॉगिन करा.',
    signInLink: 'लॉगिन करा',
    liveBadge: 'थेट PostGIS खाते',
    loadMore: 'अजून शेते पहा',
  },
  hi: {
    title: 'मेरे खेत',
    lead: 'सैटेलाइट इतिहास, प्राथमिकता वाले हिस्से और दौरे की टिप्पणियाँ देखने के लिए कोई भी खेत खोलें।',
    drawNew: 'नई सीमा बनाएँ',
    exploreArea: 'नक्शा देखें',
    searchLabel: 'खेत खोजें',
    searchPlaceholder: 'खेत का नाम, गाँव या फसल खोजें…',
    allCrops: 'सभी फसलें',
    acres: 'रकबा',
    clearSky: 'साफ़ दृश्य',
    lastPass: 'आख़िरी पास',
    savedFields: 'सहेजे गए खेत',
    totalArea: 'कुल एकड़',
    openAlerts: 'खुले संकेत',
    checkFirst: 'पहले जांचें',
    watch: 'निगरानी',
    stable: 'स्थिर',
    emptyTitle: 'कोई मेल खाता खेत नहीं',
    emptyBody: 'सभी खेत देखने के लिए दूसरा शब्द आज़माएँ या फ़िल्टर हटाएँ।',
    clearFilters: 'फ़िल्टर हटाएँ',
    signInPrompt: 'सार्वजनिक महाराष्ट्र संदर्भ खेत (असली निर्देशांक, Sentinel पास व Open-Meteo मौसम)। अपने PostGIS खेतों के लिए साइन इन करें।',
    signInLink: 'साइन इन करें',
    liveBadge: 'लाइव PostGIS कार्यक्षेत्र',
    loadMore: 'और खेत लोड करें',
  },
}

function highestSeverity(farm: DemoFarm): 'high' | 'watch' | 'stable' {
  if (farm.zones.some(z => z.severity === 'high')) return 'high'
  if (farm.zones.some(z => z.severity === 'watch')) return 'watch'
  return 'stable'
}

function boundarySvgPoints(boundary: Boundary): string {
  const ring = boundary.coordinates?.[0] || []
  if (!ring.length) return ''
  const lons = ring.map(p => p[0])
  const lats = ring.map(p => p[1])
  const minLon = Math.min(...lons)
  const maxLon = Math.max(...lons)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const dx = Math.max(maxLon - minLon, 0.0001)
  const dy = Math.max(maxLat - minLat, 0.0001)
  return ring
    .map(([lon, lat]) => `${Math.round(36 + ((lon - minLon) / dx) * 248)},${Math.round(172 - ((lat - minLat) / dy) * 144)}`)
    .join(' ')
}

export default function FarmsPage() {
  const {
    lang,
    isLive,
    user,
    liveFarms,
    liveTotal,
    liveLoading,
    liveError,
    refreshLiveFarms,
    loadMoreLiveFarms,
    farms,
    unreadAlertCount,
  } = useAtlas()
  const t = COPY[lang]
  const site = SITE_COPY[lang]
  const [query, setQuery] = useState('')
  const [cropFilter, setCropFilter] = useState<string>('__all__')

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  useEffect(() => {
    if (isLive) {
      void refreshLiveFarms()
    }
  }, [isLive, refreshLiveFarms])

  const cropOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const farm of farms) {
      const key = farm.crop.en.toLowerCase()
      if (!seen.has(key)) seen.set(key, farm.crop[lang])
    }
    return Array.from(seen.entries())
  }, [farms, lang])

  const filteredDemo = useMemo(() => {
    const q = query.trim().toLowerCase()
    return farms.filter(f => {
      if (cropFilter !== '__all__' && f.crop.en.toLowerCase() !== cropFilter) return false
      if (!q) return true
      return (
        f.name.toLowerCase().includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.crop[lang].toLowerCase().includes(q) ||
        f.crop.en.toLowerCase().includes(q)
      )
    })
  }, [farms, query, cropFilter, lang])

  const filteredLive = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return liveFarms
    return liveFarms.filter(
      f =>
        f.name.toLowerCase().includes(q) ||
        (f.seasons || []).some(s => s.crop.toLowerCase().includes(q))
    )
  }, [liveFarms, query])

  const totalDemoAcres = useMemo(() => farms.reduce((sum, f) => sum + f.acres, 0), [farms])
  const totalLiveAcres = useMemo(
    () => liveFarms.reduce((sum, f) => sum + f.area_m2 / 4046.8564224, 0),
    [liveFarms]
  )

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <div className="page-mast-row">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <div className="mast-actions">
              <Link className="btn-outline" to="/explore">
                <MapIcon size={16} aria-hidden="true" /> {t.exploreArea}
              </Link>
              <Link className="btn-primary" to="/draw">
                <Plus size={16} aria-hidden="true" /> {t.drawNew}
              </Link>
            </div>
          </div>
          <div className="farms-meta-summary">
            <span>
              <strong>{isLive ? liveTotal : farms.length}</strong> {t.savedFields}
            </span>
            <span>
              <strong>{(isLive ? totalLiveAcres : totalDemoAcres).toFixed(2)}</strong> {t.totalArea}
            </span>
            <span>
              <strong>{unreadAlertCount}</strong> {t.openAlerts}
            </span>
          </div>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            <div className="mode-strip is-live" role="status">
              <span>
                <span className="mode-dot" aria-hidden="true" />
                <strong>{t.liveBadge}</strong> — signed in as @{user?.username}
              </span>
              <Link className="inline-text-link" to="/profile">
                Account & Research Lab
              </Link>
            </div>
          ) : (
            <div className="mode-strip" role="note">
              <span>{t.signInPrompt}</span>
              <Link className="inline-text-link" to="/profile">
                {t.signInLink}
              </Link>
            </div>
          )}

          <div className="farms-toolbar">
            <label htmlFor="farm-search" className="sr-only">
              {t.searchLabel}
            </label>
            <input
              id="farm-search"
              type="search"
              className="farms-search"
              placeholder={t.searchPlaceholder}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />

            {!isLive && (
              <div className="farm-selector" role="group" aria-label="Filter by crop">
                <button
                  type="button"
                  className="farm-pill"
                  aria-pressed={cropFilter === '__all__'}
                  onClick={() => setCropFilter('__all__')}
                >
                  {t.allCrops}
                </button>
                {cropOptions.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="farm-pill"
                    aria-pressed={cropFilter === key}
                    onClick={() => setCropFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {isLive ? (
            liveError && liveFarms.length === 0 ? (
              <div className="empty-dossier" role="alert">
                <h2>Could not load saved farms</h2>
                <p>{liveError}</p>
                <button type="button" className="btn-outline" onClick={() => void refreshLiveFarms()}>
                  Try again
                </button>
              </div>
            ) : liveLoading && liveFarms.length === 0 ? (
              <p style={{ color: 'var(--ink-muted)' }}>Loading saved PostGIS fields…</p>
            ) : filteredLive.length === 0 ? (
              <div className="empty-dossier">
                <h2>{liveFarms.length === 0 ? 'No saved farms yet' : t.emptyTitle}</h2>
                <p>
                  {liveFarms.length === 0
                    ? 'Draw your first field boundary on the Leaflet map or explore an area first.'
                    : t.emptyBody}
                </p>
                {liveFarms.length === 0 ? (
                  <Link className="btn-primary" to="/draw">
                    <Plus size={16} aria-hidden="true" /> {t.drawNew}
                  </Link>
                ) : (
                  <button type="button" className="btn-outline" onClick={() => setQuery('')}>
                    {t.clearFilters}
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="farms-grid">
                  {filteredLive.map(farm => {
                    const hasSeasons = Array.isArray(farm.seasons)
                    const latestCrop = hasSeasons ? (farm.seasons?.[0]?.crop || 'No season yet') : 'Saved plot'
                    return (
                      <Link key={farm.id} className="farm-dossier-card" to={`/farms/${farm.id}`}>
                        <div className="farm-dossier-map">
                          <svg
                            viewBox="0 0 320 200"
                            role="img"
                            aria-label={`Saved boundary map for ${farm.name}`}
                          >
                            {[80, 160, 240].map(x => (
                              <line
                                key={x}
                                x1={x}
                                y1={0}
                                x2={x}
                                y2={200}
                                style={{ stroke: 'var(--soil-line)' }}
                                strokeWidth="1"
                              />
                            ))}
                            {[50, 100, 150].map(y => (
                              <line
                                key={y}
                                x1={0}
                                y1={y}
                                x2={320}
                                y2={y}
                                style={{ stroke: 'var(--soil-line)' }}
                                strokeWidth="1"
                              />
                            ))}
                            <polygon
                              points={boundarySvgPoints(farm.boundary)}
                              style={{
                                fill: 'var(--moss)',
                                fillOpacity: 0.48,
                                stroke: 'var(--soil-ink)',
                              }}
                              strokeWidth="2.5"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span className="farm-status-tag">v{farm.boundary_version}</span>
                        </div>

                        <div className="farm-dossier-body">
                          <div className="farm-card-meta">
                            <span>PostGIS boundary</span>
                            <span>{latestCrop}</span>
                          </div>
                          <h2>{farm.name}</h2>
                          <p>Open for Sentinel-2/1 scene search, zone inspection map, visit logs, and crop seasons.</p>

                          <dl className="farm-dossier-facts">
                            <div>
                              <dt>{t.acres}</dt>
                              <dd>{acres(farm.area_m2)} ac</dd>
                            </div>
                            <div>
                              <dt>Hectares</dt>
                              <dd>{hectares(farm.area_m2)} ha</dd>
                            </div>
                            <div>
                              <dt>{hasSeasons ? 'Seasons' : 'Boundary'}</dt>
                              <dd>{hasSeasons ? farm.seasons?.length : `v${farm.boundary_version}`}</dd>
                            </div>
                          </dl>
                        </div>
                      </Link>
                    )
                  })}
                </div>

                {liveFarms.length < liveTotal && (
                  <div style={{ marginTop: 28, textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn-outline"
                      disabled={liveLoading}
                      onClick={() => void loadMoreLiveFarms()}
                    >
                      {liveLoading ? 'Loading…' : t.loadMore}
                    </button>
                  </div>
                )}
              </>
            )
          ) : filteredDemo.length === 0 ? (
            <div className="empty-dossier">
              <h2>{t.emptyTitle}</h2>
              <p>{t.emptyBody}</p>
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  setQuery('')
                  setCropFilter('__all__')
                }}
              >
                {t.clearFilters}
              </button>
            </div>
          ) : (
            <div className="farms-grid">
              {filteredDemo.map(farm => {
                const sev = highestSeverity(farm)
                const statusLabel = sev === 'high' ? t.checkFirst : sev === 'watch' ? t.watch : t.stable
                const pts = farm.polygon.map(([x, y]) => `${x * 3.2},${y * 2}`).join(' ')

                return (
                  <Link key={farm.id} className="farm-dossier-card" to={`/farms/${farm.id}`}>
                    <div className="farm-dossier-map">
                      <svg
                        viewBox="0 0 320 200"
                        role="img"
                        aria-label={`Saved boundary map for ${farm.name}`}
                      >
                        {[80, 160, 240].map(x => (
                          <line
                            key={x}
                            x1={x}
                            y1={0}
                            x2={x}
                            y2={200}
                            style={{ stroke: 'var(--soil-line)' }}
                            strokeWidth="1"
                          />
                        ))}
                        {[50, 100, 150].map(y => (
                          <line
                            key={y}
                            x1={0}
                            y1={y}
                            x2={320}
                            y2={y}
                            style={{ stroke: 'var(--soil-line)' }}
                            strokeWidth="1"
                          />
                        ))}
                        <polygon
                          points={pts}
                          style={{
                            fill: sev === 'watch' ? 'var(--river)' : 'var(--moss)',
                            fillOpacity: 0.48,
                            stroke: 'var(--soil-ink)',
                          }}
                          strokeWidth="2.5"
                          strokeLinejoin="round"
                        />
                        {farm.zones.map(zone => (
                          <circle
                            key={zone.id}
                            cx={zone.xPct * 3.2}
                            cy={zone.yPct * 2}
                            r="7"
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
                            strokeWidth="2"
                          />
                        ))}
                      </svg>
                      <span className={`farm-status-tag tone-${sev}`}>{statusLabel}</span>
                    </div>

                    <div className="farm-dossier-body">
                      <div className="farm-card-meta">
                        <span>{farm.village}</span>
                        <span>{farm.crop[lang]}</span>
                      </div>
                      <h2>{farm.name}</h2>
                      <p>{farm.summary[lang]}</p>

                      <dl className="farm-dossier-facts">
                        <div>
                          <dt>{t.acres}</dt>
                          <dd>{farm.acres.toFixed(2)} ac</dd>
                        </div>
                        <div>
                          <dt>{t.clearSky}</dt>
                          <dd>{farm.scenes.length ? `${farm.clearPct}%` : '—'}</dd>
                        </div>
                        <div>
                          <dt>{t.lastPass}</dt>
                          <dd>{farm.scenes.length ? farm.lastClearDate.slice(5) : '—'}</dd>
                        </div>
                      </dl>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
