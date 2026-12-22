import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type Analysis, type Farm, type Version } from '../../api'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'
import OrbitalCompare from '../components/OrbitalCompare'

const SatelliteAnalysis = lazy(() => import('../../SatelliteAnalysis'))

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    openDossier: string
    imageryNote: string
    archiveHeading: string
    colDate: string
    colSat: string
    colRes: string
    colClear: string
    colRain: string
    colGreen: string
    latestTag: string
  }
> = {
  en: {
    title: 'Orbital Compare',
    lead: 'Drag across natural colour, canopy shift, and radar moisture lenses, then review dated satellite passes below.',
    openDossier: 'Open field dossier',
    imageryNote:
      'Layer imagery is illustrative photography. Coordinates, MGRS tile dates, tile cloud %, and 7-day ERA5 rain totals below are real public Copernicus Sentinel & Open-Meteo records (fetched Dec 22, 2026). Sign in for pixel-level raster diffs.',
    archiveHeading: 'Observation pass archive',
    colDate: 'Date',
    colSat: 'Satellite',
    colRes: 'Resolution',
    colClear: 'Clear sky',
    colRain: 'Rain (7d)',
    colGreen: 'Median greenness',
    latestTag: 'Latest',
  },
  mr: {
    title: 'उपग्रह तुलना',
    lead: 'नैसर्गिक रंग, हिरवळ बदल आणि रडार ओलावा स्लायडरवर पहा आणि खालील तारखांची यादी तपासा.',
    openDossier: 'शेताची संपूर्ण माहिती',
    imageryNote: 'प्रतिमा संदर्भासाठी आहे; खालील MGRS तारखा, ढग प्रमाण व ७ दिवसांचा पाऊस खरे Copernicus Sentinel आणि Open-Meteo डेटा आहेत. थेट पिक्सेल विश्लेषणासाठी लॉगिन करा.',
    archiveHeading: 'उपग्रह प्रतिमा तारीख यादी',
    colDate: 'तारीख',
    colSat: 'उपग्रह',
    colRes: 'रिझोल्यूशन',
    colClear: 'स्वच्छ आकाश',
    colRain: 'पाऊस (७ दि.)',
    colGreen: 'सरासरी हिरवळ',
    latestTag: 'नवीनतम',
  },
  hi: {
    title: 'सैटेलाइट तुलना',
    lead: 'प्राकृतिक रंग, हरियाली बदलाव और रडार नमी स्लाइडर से जाँचें और नीचे तारीखों की पूरी तालिका देखें।',
    openDossier: 'खेत विवरण खोलें',
    imageryNote: 'तस्वीर संदर्भ के लिए है; नीचे MGRS पास तारीखें, बादल % व 7 दिन की बारिश असली Copernicus Sentinel और Open-Meteo रिकॉर्ड हैं। लाइव पिक्सेल विश्लेषण के लिए साइन इन करें।',
    archiveHeading: 'अवलोकन पास तालिका',
    colDate: 'तारीख़',
    colSat: 'सैटेलाइट',
    colRes: 'रिज़ॉल्यूशन',
    colClear: 'साफ़ दृश्य',
    colRain: 'बारिश (7 दि.)',
    colGreen: 'औसत हरियाली',
    latestTag: 'नवीनतम',
  },
}

function LiveComparePanel({ farmId }: { farmId: string }) {
  const [liveFarm, setLiveFarm] = useState<Farm | null>(null)
  const [versions, setVersions] = useState<Version[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [, setAnalyses] = useState<Analysis[]>([])

  useEffect(() => {
    setLoading(true)
    setError('')
    Promise.all([
      api<Farm>(`/farms/${farmId}`),
      api<Version[]>(`/farms/${farmId}/boundaries`).catch(() => [] as Version[]),
    ])
      .then(([f, v]) => {
        setLiveFarm(f)
        setVersions(v)
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false))
  }, [farmId])

  if (loading) return <p style={{ color: 'var(--ink-muted)' }}>Loading live satellite comparison…</p>
  if (error || !liveFarm) return <p className="draw-error">{error || 'Could not load farm.'}</p>

  return (
    <div className="atlas-legacy">
      <Suspense fallback={<p style={{ color: 'var(--ink-muted)' }}>Loading satellite comparison…</p>}>
        <SatelliteAnalysis
          farm={liveFarm}
          versions={versions}
          onAnalysesChange={items => setAnalyses(items)}
        />
      </Suspense>
    </div>
  )
}

export default function ComparePage() {
  const { lang, isLive, liveFarms, farms } = useAtlas()
  const [params, setParams] = useSearchParams()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const requestedId = params.get('farm')
  const activeLiveFarm = liveFarms.find(f => f.id === requestedId) || liveFarms[0]
  const farm = farms.find(f => f.id === requestedId) || farms[0]

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  function selectFarm(farmId: string) {
    setParams({ farm: farmId }, { replace: true })
  }

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <div className="page-mast-row">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
          </div>

          <div className="farm-selector" role="group" aria-label="Choose field" style={{ marginTop: 24 }}>
            {isLive
              ? liveFarms.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    className="farm-pill"
                    aria-pressed={activeLiveFarm?.id === f.id}
                    onClick={() => selectFarm(f.id)}
                  >
                    {f.name}
                  </button>
                ))
              : farms.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    className="farm-pill"
                    aria-pressed={farm?.id === f.id}
                    onClick={() => selectFarm(f.id)}
                  >
                    {f.name}
                  </button>
                ))}
          </div>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            activeLiveFarm ? (
              <LiveComparePanel key={activeLiveFarm.id} farmId={activeLiveFarm.id} />
            ) : (
              <div className="empty-dossier">
                <h2>No saved fields yet</h2>
                <p>Draw your first boundary to search Sentinel-2 and Sentinel-1 passes and run pixel comparisons.</p>
                <Link className="btn-primary" to="/draw">Draw new field</Link>
              </div>
            )
          ) : (
            farm && (
              <>
                <div className="compare-context-bar">
                  <span>
                    <strong>{farm.name}</strong>
                  </span>
                  <span>{farm.village}</span>
                  <span>{farm.crop[lang]}</span>
                  <span>{farm.scenes.length ? `${farm.clearPct}% clear` : 'No scenes yet'}</span>
                  {farm.mgrsTile && <span className="mono">{farm.mgrsTile}</span>}
                  <span className="mono">{farm.coords}</span>
                  <Link className="inline-text-link" to={`/farms/${farm.id}`}>
                    {t.openDossier}
                  </Link>
                </div>

                <OrbitalCompare key={farm.id} farm={farm} lang={lang} />
                <p className="compare-note">{t.imageryNote}</p>

                {farm.scenes.length > 0 && (
                <div style={{ marginTop: 56 }}>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 28, margin: '0 0 12px' }}>
                    {t.archiveHeading}
                  </h2>
                  <div className="archive-table-wrap">
                    <table className="archive-table">
                      <thead>
                        <tr>
                          <th>{t.colDate}</th>
                          <th>{t.colSat}</th>
                          <th>{t.colRes}</th>
                          <th>{t.colClear}</th>
                          <th>{t.colRain}</th>
                          <th>{t.colGreen}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...farm.scenes]
                          .sort((a, b) => b.date.localeCompare(a.date))
                          .map((scene, idx) => (
                            <tr key={scene.date} className={idx === 0 ? 'is-latest' : undefined}>
                              <td className="archive-num">
                                {scene.date}{' '}
                                {idx === 0 && (
                                  <strong style={{ color: 'var(--moss)', fontFamily: 'var(--font-sans)', fontSize: 12 }}>
                                    ({t.latestTag})
                                  </strong>
                                )}
                              </td>
                              <td>{scene.satellite}</td>
                              <td className="archive-num">{scene.resolution}</td>
                              <td className="archive-num">{scene.clearPct}%</td>
                              <td className="archive-num">{scene.rain7dMm} mm</td>
                              <td className="archive-num">{scene.medianGreenness.toFixed(2)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                )}
              </>
            )
          )}
        </div>
      </section>
    </>
  )
}
