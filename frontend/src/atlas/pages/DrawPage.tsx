import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, RotateCcw, Undo2, Upload } from 'lucide-react'
import BoundaryEditor from '../../BoundaryEditor'
import FarmMap, { type MapEditMode } from '../../FarmMap'
import { api, type Farm, type Point } from '../../api'
import { SITE_COPY, type DemoFarm, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'
import {
  downloadBoundaryGeoJson,
  formatMaharashtraArea,
  parseBoundaryFile,
} from '../landRecords'
import LandRecordPanel from '../components/LandRecordPanel'

function approxAreaM2LatLon(pts: Point[]): number {
  if (pts.length < 3) return 0
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length
  const lonToM = 111320 * Math.cos((lat0 * Math.PI) / 180)
  const latToM = 110540
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    sum += x1 * lonToM * (y2 * latToM) - x2 * lonToM * (y1 * latToM)
  }
  return Math.abs(sum) / 2
}

// ~5.4-acre rectangular plot in open farmland northeast of Paithan town
const DEFAULT_DEMO_POINTS: Point[] = [
  [75.4052, 19.4874],
  [75.4067, 19.4874],
  [75.4068, 19.4861],
  [75.4053, 19.4861],
]

function normalizeToPercent(pts: Point[]): Array<[number, number]> {
  const lons = pts.map(p => p[0])
  const lats = pts.map(p => p[1])
  const minLon = Math.min(...lons)
  const maxLon = Math.max(...lons)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const dx = Math.max(maxLon - minLon, 0.0001)
  const dy = Math.max(maxLat - minLat, 0.0001)
  return pts.map(([lon, lat]) => [
    Math.round(14 + ((lon - minLon) / dx) * 72),
    Math.round(86 - ((lat - minLat) / dy) * 72),
  ])
}

const COPY: Record<
  Lang,
  {
    title: string
    editTitle: string
    lead: string
    guestNote: string
    signInLink: string
    calcArea: string
    undo: string
    clear: string
    reset: string
    farmName: string
    farmNamePlaceholder: string
    village: string
    villagePlaceholder: string
    crop: string
    cropPlaceholder: string
    sownDate: string
    saveBtn: string
    errCorners: string
    errFields: string
  }
> = {
  en: {
    title: 'Draw Field Boundary',
    editTitle: 'Edit Field Boundary',
    lead: 'Search your village on real Street / Satellite / Hybrid maps, place corners, verify area, and save your field boundary.',
    guestNote: 'Preview mode saves new plots in your browser. Sign in on Profile to save versioned boundaries to PostGIS with UTM geodesic area checks.',
    signInLink: 'Sign in for PostGIS storage',
    calcArea: 'Estimated field area',
    undo: 'Undo corner',
    clear: 'Clear',
    reset: 'Reset sample',
    farmName: 'Field name',
    farmNamePlaceholder: 'Example: Wardha Cotton West',
    village: 'Village / District',
    villagePlaceholder: 'Example: Hinganghat, Maharashtra',
    crop: 'Crop',
    cropPlaceholder: 'Example: Cotton, Soybean, Onion',
    sownDate: 'Sowing date',
    saveBtn: 'Save to My Fields',
    errCorners: 'Place at least 3 boundary corners before saving.',
    errFields: 'Enter a field name, village, and crop to save this plot.',
  },
  mr: {
    title: 'शेताची सीमा आखा',
    editTitle: 'सीमा अद्ययावत करा',
    lead: 'रस्ता किंवा उपग्रह नकाशावर गाव शोधा, कोपरे ठेवा आणि क्षेत्रफळ तपासून जतन करा.',
    guestNote: 'पूर्वावलोकन मोडमध्ये सीमा ब्राउझरमध्ये जतन होते. PostGIS साठी लॉगिन करा.',
    signInLink: 'लॉगिन करा',
    calcArea: 'अंदाजे क्षेत्रफळ',
    undo: 'मागील कोपरा काढा',
    clear: 'साफ करा',
    reset: 'नमुना पुन्हा आणा',
    farmName: 'शेताचे नाव',
    farmNamePlaceholder: 'उदा: वर्धा कापूस पश्चिम',
    village: 'गाव / जिल्हा',
    villagePlaceholder: 'उदा: हिंगणघाट, महाराष्ट्र',
    crop: 'पीक',
    cropPlaceholder: 'उदा: कापूस, सोयाबीन, कांदा',
    sownDate: 'पेरणीची तारीख',
    saveBtn: 'माझी शेते मध्ये जतन करा',
    errCorners: 'जतन करण्यापूर्वी किमान ३ कोपरे निवडा.',
    errFields: 'कृपया शेताचे नाव, गाव आणि पीक भरा.',
  },
  hi: {
    title: 'खेत की सीमा बनाएँ',
    editTitle: 'खेत की सीमा संपादित करें',
    lead: 'स्ट्रीट या सैटेलाइट मानचित्र पर गाँव खोजें, कोने लगाएँ, रकबा जाँचें और सीमा सहेजें।',
    guestNote: 'पूर्वावलोकन मोड में खेत ब्राउज़र में सहेजे जाते हैं। PostGIS के लिए साइन इन करें।',
    signInLink: 'साइन इन करें',
    calcArea: 'अनुमानित रकबा',
    undo: 'पिछला कोना हटाएँ',
    clear: 'साफ़ करें',
    reset: 'नमूना रीसेट',
    farmName: 'खेत का नाम',
    farmNamePlaceholder: 'जैसे: वर्धा कपास पश्चिम',
    village: 'गाँव / ज़िला',
    villagePlaceholder: 'जैसे: हिंगणघाट, महाराष्ट्र',
    crop: 'फसल',
    cropPlaceholder: 'जैसे: कपास, सोयाबीन, प्याज़',
    sownDate: 'बुवाई की तारीख़',
    saveBtn: 'मेरे खेत में सहेजें',
    errCorners: 'सहेजने से पहले कम से कम 3 कोने चुनें।',
    errFields: 'कृपया खेत का नाम, गाँव और फसल लिखें।',
  },
}

export default function DrawPage() {
  const { id } = useParams<{ id?: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const { lang, isLive, upsertLiveFarm, addCustomFarm } = useAtlas()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const initialPointsFromExplore = (location.state as { initialPoints?: Point[] } | null)?.initialPoints

  // Live edit mode fetch
  const [editingFarm, setEditingFarm] = useState<Farm | undefined>()
  const [loadingFarm, setLoadingFarm] = useState(Boolean(id && isLive))
  const [loadError, setLoadError] = useState('')

  // Preview map state
  const [points, setPoints] = useState<Point[]>(
    initialPointsFromExplore && initialPointsFromExplore.length >= 3
      ? initialPointsFromExplore
      : DEFAULT_DEMO_POINTS
  )
  const [mode, setMode] = useState<MapEditMode>('explore')
  const drawSnapshotRef = useRef<Point[] | null>(null)
  const [name, setName] = useState('')
  const [village, setVillage] = useState('')
  const [cropName, setCropName] = useState('')
  const [sownDate, setSownDate] = useState('2026-07-10')
  const [draftLon, setDraftLon] = useState('')
  const [draftLat, setDraftLat] = useState('')
  const [error, setError] = useState('')
  const [savingPreview, setSavingPreview] = useState(false)
  const [importNotice, setImportNotice] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [importedLivePoints, setImportedLivePoints] = useState<Point[] | undefined>()

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const tag = (document.activeElement?.tagName || '').toLowerCase()
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return
        if (!isLive && points.length > 0) {
          e.preventDefault()
          setPoints(prev => prev.slice(0, -1))
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isLive, points.length])

  async function handleBoundaryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    setImportNotice('')
    try {
      const { points: parsed, sourceName } = await parseBoundaryFile(file)
      if (isLive) {
        setImportedLivePoints(parsed)
      } else {
        setPoints(parsed)
      }
      setImportNotice(`Loaded ${parsed.length} corners from ${sourceName}.`)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  useEffect(() => {
    document.title = `${id ? t.editTitle : t.title} — ${site.brand}`
  }, [id, t.editTitle, t.title, site.brand])

  useEffect(() => {
    if (!id || !isLive) {
      setEditingFarm(undefined)
      setLoadingFarm(false)
      return
    }
    setLoadingFarm(true)
    setLoadError('')
    api<Farm>(`/farms/${id}`)
      .then(setEditingFarm)
      .catch(e => setLoadError((e as Error).message))
      .finally(() => setLoadingFarm(false))
  }, [id, isLive])

  function handleAddManualCorner() {
    const lon = Number(draftLon)
    const lat = Number(draftLat)
    if (!draftLon.trim() || !draftLat.trim() || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      setError('Enter valid longitude (−180 to 180) and latitude (−90 to 90).')
      return
    }
    setPoints(prev => [...prev, [Number(lon.toFixed(7)), Number(lat.toFixed(7))]])
    setDraftLon('')
    setDraftLat('')
    setError('')
  }

  async function handlePreviewSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (points.length < 3) {
      setError(t.errCorners)
      return
    }
    const cleanName = name.trim()
    const cleanVillage = village.trim()
    const cleanCrop = cropName.trim()
    if (!cleanName || !cleanVillage || !cleanCrop) {
      setError(t.errFields)
      return
    }

    const areaM2 = approxAreaM2LatLon(points)
    const acres = Number(Math.max(0.01, areaM2 / 4046.8564224).toFixed(2))
    const hectares = Number(Math.max(0.01, areaM2 / 10000).toFixed(2))
    const avgLon = points.reduce((s, p) => s + p[0], 0) / points.length
    const avgLat = points.reduce((s, p) => s + p[1], 0) / points.length
    const pctPoly = normalizeToPercent(points)
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const newId = `${slug || 'field'}-${Date.now().toString(36)}`

    // Attempt live public Open-Meteo fetch for the drawn centroid (no API key, CORS-enabled).
    setSavingPreview(true)
    let weatherDays: DemoFarm['weather'] = []
    let elevationM: number | undefined
    try {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), 5000)
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${avgLat.toFixed(4)}&longitude=${avgLon.toFixed(4)}&past_days=3&forecast_days=4&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FKolkata`,
        { signal: controller.signal }
      )
      window.clearTimeout(timer)
      if (res.ok) {
        const json = (await res.json()) as {
          elevation?: number
          daily?: {
            time: string[]
            temperature_2m_min: number[]
            temperature_2m_max: number[]
            precipitation_sum: number[]
          }
        }
        elevationM = typeof json.elevation === 'number' ? Math.round(json.elevation) : undefined
        const d = json.daily
        if (d?.time?.length) {
          const todayIso = new Date().toISOString().slice(0, 10)
          weatherDays = d.time.map((iso, i) => {
            const dt = new Date(`${iso}T12:00:00`)
            const day = dt.toLocaleDateString('en-US', { weekday: 'short' })
            const date = dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit' })
            return {
              day,
              date,
              kind: iso <= todayIso ? 'obs' : 'fcst',
              minC: Number(d.temperature_2m_min[i].toFixed(1)),
              maxC: Number(d.temperature_2m_max[i].toFixed(1)),
              rainMm: Number(d.precipitation_sum[i].toFixed(1)),
            }
          })
        }
      }
    } catch {
      /* offline or aborted: leave weather empty rather than inventing fake values */
    }

    const newFarm: DemoFarm = {
      id: newId,
      name: cleanName,
      village: cleanVillage,
      crop: { en: cleanCrop, mr: cleanCrop, hi: cleanCrop },
      sownDate,
      acres,
      hectares,
      coords: `${avgLat.toFixed(4)}°N  ${avgLon.toFixed(4)}°E`,
      lat: Number(avgLat.toFixed(4)),
      lon: Number(avgLon.toFixed(4)),
      elevationM,
      dataSourceNote: {
        en: weatherDays.length
          ? 'Real drawn coordinates & live Open-Meteo weather. Satellite passes require signing in to PostGIS mode.'
          : 'Real drawn coordinates stored locally. Sign in to fetch live Open-Meteo weather and Copernicus Sentinel-2/1 passes.',
        mr: weatherDays.length
          ? 'खरे काढलेले निर्देशांक व थेट Open-Meteo हवामान. उपग्रह पाससाठी लॉगिन करा.'
          : 'खरे निर्देशांक ब्राउझरमध्ये जतन झाले. थेट हवामान व उपग्रह पाससाठी लॉगिन करा.',
        hi: weatherDays.length
          ? 'वास्तविक खींचे गए निर्देशांक व लाइव Open-Meteo मौसम। सैटेलाइट पास के लिए साइन इन करें।'
          : 'वास्तविक निर्देशांक स्थानीय रूप से सहेजे गए। लाइव मौसम व सैटेलाइट पास के लिए साइन इन करें।',
      },
      polygon: pctPoly,
      summary: {
        en: 'Custom boundary saved in browser preview. Sign in on Profile to query Copernicus Sentinel-2 and Sentinel-1 scenes for these exact coordinates.',
        mr: 'नवीन सीमा ब्राउझरमध्ये जतन केली आहे. या निर्देशांकांसाठी थेट उपग्रह प्रतिमा पाहण्याकरिता लॉगिन करा.',
        hi: 'नई सीमा ब्राउज़र में सहेजी गई है। इन निर्देशांकों के लाइव सैटेलाइट दृश्यों के लिए साइन इन करें।',
      },
      lastClearDate: '—',
      clearPct: 0,
      zones: [
        {
          id: `${newId}-z1`,
          number: 1,
          label: { en: 'Baseline check', mr: 'प्राथमिक तपासणी', hi: 'प्रारंभिक जांच' },
          severity: 'stable',
          acres,
          deltaNdvi: 0.0,
          xPct: 50,
          yPct: 50,
          radiusPct: 12,
          action: {
            en: 'Walk the plot perimeter once to verify corners against physical bunds.',
            mr: 'बांधानुसार सीमेचे कोपरे प्रत्यक्ष तपासून घ्या.',
            hi: 'मेड़ के अनुसार सीमा के कोनों की पुष्टि कर लें।',
          },
          evidence: {
            en: 'Baseline boundary drawn on Leaflet map. No satellite scenes analyzed yet.',
            mr: 'नकाशावर काढलेली सीमा. अद्याप उपग्रह विश्लेषण झालेले नाही.',
            hi: 'नक्शे पर बनाई गई सीमा। अभी सैटेलाइट विश्लेषण नहीं हुआ है।',
          },
        },
      ],
      scenes: [],
      weather: weatherDays,
      initialVisits: [],
    }

    setSavingPreview(false)
    addCustomFarm(newFarm)
    navigate(`/farms/${newId}`)
  }

  const areaM2 = approxAreaM2LatLon(points)
  const areaUnits = formatMaharashtraArea(areaM2)
  const liveEditorInitial = importedLivePoints || initialPointsFromExplore

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <Link className="back-link" to="/farms">
            <ArrowLeft size={16} aria-hidden="true" /> My Fields
          </Link>
          <h1>{id ? t.editTitle : t.title}</h1>
          <p>{t.lead}</p>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            loadingFarm ? (
              <p style={{ color: 'var(--ink-muted)' }}>Loading farm boundary…</p>
            ) : loadError ? (
              <div className="empty-dossier">
                <p>{loadError}</p>
                <Link className="btn-primary" to="/farms">Back to My Fields</Link>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 20 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml"
                    className="sr-only"
                    onChange={e => void handleBoundaryUpload(e)}
                  />
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={15} aria-hidden="true" />{' '}
                    {lang === 'mr' ? 'GeoJSON / KML आयात' : lang === 'hi' ? 'GeoJSON / KML आयात' : 'Import GeoJSON / KML'}
                  </button>
                  {importNotice && (
                    <span role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600 }}>
                      {importNotice}
                    </span>
                  )}
                  {error && (
                    <span role="alert" style={{ fontSize: 13, color: 'var(--vermilion)', fontWeight: 600 }}>
                      {error}
                    </span>
                  )}
                </div>

                <div className="atlas-legacy">
                  <BoundaryEditor
                    key={importedLivePoints ? `imp-${importedLivePoints.length}-${importedLivePoints[0][0]}` : (editingFarm?.id || 'new')}
                    farm={editingFarm}
                    initialPoints={liveEditorInitial}
                    onSaved={saved => {
                      upsertLiveFarm(saved)
                      navigate(`/farms/${saved.id}`)
                    }}
                    onCancel={() => navigate(editingFarm ? `/farms/${editingFarm.id}` : '/farms')}
                  />
                </div>
              </div>
            )
          ) : (
            <>
              <div className="mode-strip" role="note">
                <span>{t.guestNote}</span>
                <Link className="inline-text-link" to="/profile">
                  {t.signInLink}
                </Link>
              </div>

              <div className="draw-layout">
                <div className="atlas-legacy">
                  <div className="panel">
                    <div className="panel-title">
                      <h2>Interactive Leaflet boundary map</h2>
                      <span>{points.length} corners</span>
                    </div>

                    <FarmMap
                      points={points}
                      editable={true}
                      mode={mode}
                      onChange={next => {
                        setPoints(next)
                        setError('')
                      }}
                    />

                    <div className="button-row" role="group" aria-label="Map drawing tools">
                      {mode !== 'drawing' ? (
                        <>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              drawSnapshotRef.current = points.map(([lon, lat]) => [lon, lat] as Point)
                              setMode('drawing')
                            }}
                          >
                            Draw corners on map
                          </button>
                          {points.length > 0 && (
                            <button
                              type="button"
                              className="secondary"
                              aria-pressed={mode === 'editing_corners'}
                              onClick={() =>
                                setMode(m => (m === 'editing_corners' ? 'explore' : 'editing_corners'))
                              }
                            >
                              {mode === 'editing_corners' ? 'Finish editing corners' : 'Drag corners'}
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              drawSnapshotRef.current = null
                              setMode('explore')
                            }}
                          >
                            Finish drawing
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              if (drawSnapshotRef.current) setPoints(drawSnapshotRef.current)
                              drawSnapshotRef.current = null
                              setMode('explore')
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="secondary"
                        disabled={!points.length}
                        onClick={() => setPoints(prev => prev.slice(0, -1))}
                      >
                        <Undo2 size={15} aria-hidden="true" /> {t.undo}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setPoints([])}
                      >
                        {t.clear}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setPoints(DEFAULT_DEMO_POINTS)
                          setError('')
                        }}
                      >
                        <RotateCcw size={15} aria-hidden="true" /> {t.reset}
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml"
                        className="sr-only"
                        onChange={e => void handleBoundaryUpload(e)}
                      />
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload size={15} aria-hidden="true" />{' '}
                    {lang === 'mr' ? 'GeoJSON / KML आयात' : lang === 'hi' ? 'GeoJSON / KML आयात' : 'Import GeoJSON / KML'}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={points.length < 3}
                        onClick={() => downloadBoundaryGeoJson(name.trim() || 'field-boundary', points)}
                      >
                        <Download size={15} aria-hidden="true" />{' '}
                        {lang === 'mr' ? 'GeoJSON डाउनलोड' : lang === 'hi' ? 'GeoJSON डाउनलोड' : 'Export GeoJSON'}
                      </button>
                    </div>
                    {importNotice && (
                      <p role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600, margin: 0 }}>
                        {importNotice}
                      </p>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 8,
                        alignItems: 'flex-end',
                        paddingTop: 12,
                        borderTop: '1px solid var(--line)',
                      }}
                    >
                      <label style={{ flex: '1 1 130px' }}>
                        Longitude
                        <input
                          type="number"
                          step="any"
                          placeholder="75.406"
                          value={draftLon}
                          onChange={e => setDraftLon(e.target.value)}
                        />
                      </label>
                      <label style={{ flex: '1 1 130px' }}>
                        Latitude
                        <input
                          type="number"
                          step="any"
                          placeholder="19.487"
                          value={draftLat}
                          onChange={e => setDraftLat(e.target.value)}
                        />
                      </label>
                      <button type="button" className="secondary" onClick={handleAddManualCorner}>
                        Add coordinate corner
                      </button>
                    </div>
                  </div>
                </div>

                <div className="draw-form-card">
                  <div>
                    <span style={{ fontSize: 13, color: 'var(--ink-soft)' }}>{t.calcArea}</span>
                    <div className="sketcher-area-num">{areaUnits.acres} acres</div>
                    <div className="mono" style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 4 }}>
                      {areaUnits.hectareAre} ({areaUnits.guntha} guntha, {points.length} corners)
                    </div>
                  </div>

                  <form className="atlas-form" onSubmit={handlePreviewSubmit}>
                    <label>
                      <span>{t.farmName}</span>
                      <input
                        type="text"
                        placeholder={t.farmNamePlaceholder}
                        value={name}
                        onChange={e => {
                          setName(e.target.value)
                          setError('')
                        }}
                      />
                    </label>
                    <label>
                      <span>{t.village}</span>
                      <input
                        type="text"
                        placeholder={t.villagePlaceholder}
                        value={village}
                        onChange={e => {
                          setVillage(e.target.value)
                          setError('')
                        }}
                      />
                    </label>
                    <label>
                      <span>{t.crop}</span>
                      <input
                        type="text"
                        placeholder={t.cropPlaceholder}
                        value={cropName}
                        onChange={e => {
                          setCropName(e.target.value)
                          setError('')
                        }}
                      />
                    </label>
                    <label>
                      <span>{t.sownDate}</span>
                      <input
                        type="date"
                        value={sownDate}
                        onChange={e => setSownDate(e.target.value)}
                      />
                    </label>

                    {error && (
                      <p className="draw-error" role="alert">
                        {error}
                      </p>
                    )}

                    <button type="submit" className="btn-primary" disabled={savingPreview}>
                      {savingPreview ? 'Saving & checking weather…' : t.saveBtn}
                    </button>
                  </form>
                </div>
              </div>

              <div style={{ marginTop: 28 }}>
                <LandRecordPanel farmKey="draft-boundary" drawnAreaM2={areaM2} compact />
              </div>
            </>
          )}
        </div>
      </section>
    </>
  )
}
