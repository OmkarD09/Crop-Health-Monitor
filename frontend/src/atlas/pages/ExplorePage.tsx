import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import ExploreArea from '../../ExploreArea'
import FarmMap, { type MapEditMode } from '../../FarmMap'
import type { Point } from '../../api'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    guestNote: string
    signInLink: string
    saveAsFarm: string
  }
> = {
  en: {
    title: 'Explore an Area',
    lead: 'Search any village, switch Street / Satellite / Hybrid imagery, and draw a temporary polygon to check Sentinel-2 coverage before saving a farm.',
    guestNote: 'Sign in on Profile to query live Earth Search Sentinel-2 scenes & footprints. Map search, basemaps, and drawing work right now.',
    signInLink: 'Sign in for live scene search',
    saveAsFarm: 'Save this area as a farm',
  },
  mr: {
    title: 'नकाशावर क्षेत्र शोधा',
    lead: 'कोणतेही गाव शोधा, रस्ता / उपग्रह नकाशा बदला आणि तात्पुरती सीमा आखून Sentinel-2 प्रतिमा तपासा.',
    guestNote: 'थेट Sentinel-2 प्रतिमा शोधण्यासाठी प्रोफाईलवर लॉगिन करा. नकाशा शोध व सीमा आखणे आत्ताच सुरू आहे.',
    signInLink: 'लॉगिन करा',
    saveAsFarm: 'हे क्षेत्र शेत म्हणून जतन करा',
  },
  hi: {
    title: 'क्षेत्र का अन्वेषण करें',
    lead: 'किसी भी गाँव को खोजें, स्ट्रीट / सैटेलाइट मानचित्र बदलें और खेत सहेजे बिना अस्थायी सीमा पर Sentinel-2 दृश्य जाँचें।',
    guestNote: 'लाइव Sentinel-2 दृश्य खोजने के लिए प्रोफ़ाइल पर साइन इन करें। नक्शा खोज और सीमा बनाना अभी उपलब्ध है।',
    signInLink: 'साइन इन करें',
    saveAsFarm: 'इस क्षेत्र को खेत के रूप में सहेजें',
  },
}

export default function ExplorePage() {
  const { lang, isLive } = useAtlas()
  const navigate = useNavigate()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const [points, setPoints] = useState<Point[]>([])
  const [mode, setMode] = useState<MapEditMode>('explore')
  const drawSnapshotRef = useRef<Point[] | null>(null)

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  function handleSaveAsFarm(pts: Point[]) {
    navigate('/draw', { state: { initialPoints: pts } })
  }

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <h1>{t.title}</h1>
          <p>{t.lead}</p>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            <div className="atlas-legacy">
              <ExploreArea
                onSaveAsFarm={handleSaveAsFarm}
                onClose={() => navigate('/farms')}
              />
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 24 }}>
              <div className="mode-strip" role="note">
                <span>{t.guestNote}</span>
                <Link className="inline-text-link" to="/profile">
                  {t.signInLink}
                </Link>
              </div>

              <div className="atlas-legacy">
                <div className="panel">
                  <div className="panel-title">
                    <h2>Temporary map outline</h2>
                    <span>{points.length} corners</span>
                  </div>

                  <FarmMap
                    points={points}
                    editable={true}
                    mode={mode}
                    onChange={setPoints}
                  />

                  <div className="button-row" role="group" aria-label="Drawing controls">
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
                          Draw area corners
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
                            {mode === 'editing_corners' ? 'Finish editing corners' : 'Edit corners'}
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
                          Cancel drawing
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      disabled={!points.length}
                      onClick={() => setPoints(prev => prev.slice(0, -1))}
                    >
                      Undo last corner
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      disabled={!points.length || mode === 'drawing'}
                      onClick={() => setPoints([])}
                    >
                      Clear area
                    </button>
                    <button
                      type="button"
                      disabled={points.length < 3}
                      onClick={() => handleSaveAsFarm(points)}
                    >
                      <Plus size={16} aria-hidden="true" /> {t.saveAsFarm}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
