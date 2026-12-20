import { useRef, useState } from 'react'
import { ArrowLeft, Map as MapIcon, Plus, Search } from 'lucide-react'
import FarmMap, { type MapEditMode, type SceneFootprintOverlay } from './FarmMap'
import { api, type Point, type SceneSearchItem, type SceneSearchResponse } from './api'

function defaultExploreDates(): { start: string; end: string } {
  const end = new Date().toISOString().slice(0, 10)
  const start = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)
  return { start, end }
}

export default function ExploreArea({
  onSaveAsFarm,
  onClose,
}: {
  onSaveAsFarm: (points: Point[]) => void
  onClose: () => void
}) {
  const initial = defaultExploreDates()
  const [points, setPoints] = useState<Point[]>([])
  const [mode, setMode] = useState<MapEditMode>('explore')
  const drawSnapshotRef = useRef<Point[] | null>(null)
  const [startDate, setStartDate] = useState(initial.start)
  const [endDate, setEndDate] = useState(initial.end)
  const [items, setItems] = useState<SceneSearchItem[]>([])
  const [truncated, setTruncated] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [footprint, setFootprint] = useState<SceneFootprintOverlay | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  function updatePoints(next: Point[]) {
    setPoints(next)
    setError('')
  }

  function startDrawing() {
    drawSnapshotRef.current = points.map(([lon, lat]) => [lon, lat] as Point)
    setMode('drawing')
  }

  function finishDrawing() {
    drawSnapshotRef.current = null
    setMode('explore')
  }

  function cancelDrawing() {
    if (drawSnapshotRef.current !== null) updatePoints(drawSnapshotRef.current)
    drawSnapshotRef.current = null
    setMode('explore')
  }

  async function searchTemporaryScenes(event: React.FormEvent) {
    event.preventDefault()
    if (points.length < 3) {
      setError('Draw or place at least 3 corners before searching scenes.')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setSearching(true)
    setError('')
    try {
      const closedRing = [...points, points[0]]
      const res = await api<SceneSearchResponse>(
        '/explore/scenes/search',
        'POST',
        {
          geometry: { type: 'Polygon', coordinates: [closedRing] },
          start_date: startDate,
          end_date: endDate,
        },
        controller.signal
      )
      setItems(res.items)
      setTruncated(Boolean(res.truncated))
      setSearched(true)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setError((e as Error).message)
    } finally {
      setSearching(false)
    }
  }

  return (
    <section className="editor" aria-labelledby="explore-area-heading">
      <button type="button" className="text-button back" onClick={onClose}>
        <ArrowLeft size={16} /> Back to My farms
      </button>

      <div className="page-heading">
        <div>
          <p className="eyebrow">TEMPORARY EXPLORATION · NO SAVED FARM REQUIRED</p>
          <h1 id="explore-area-heading">Explore an area</h1>
          <p>
            Draw a temporary polygon to check available Sentinel-2 passes and scene footprints without changing your saved farms.
          </p>
        </div>
        <button
          type="button"
          disabled={points.length < 3}
          onClick={() => onSaveAsFarm(points)}
        >
          <Plus size={17} /> Save this area as a farm
        </button>
      </div>

      <div className="editor-grid">
        <div className="panel map-panel">
          <div className="panel-title">
            <h2>Temporary outline</h2>
            <span>{points.length} corners</span>
          </div>

          <FarmMap
            points={points}
            editable={true}
            mode={mode}
            onChange={updatePoints}
            footprint={footprint}
            onHideFootprint={() => setFootprint(null)}
          />

          <div className="button-row" role="group" aria-label="Temporary polygon drawing tools">
            {mode !== 'drawing' ? (
              <>
                <button type="button" className="secondary" onClick={startDrawing}>
                  Draw area corners
                </button>
                {points.length > 0 && (
                  <button
                    type="button"
                    className={mode === 'editing_corners' ? '' : 'secondary'}
                    aria-pressed={mode === 'editing_corners'}
                    onClick={() => setMode(m => (m === 'editing_corners' ? 'explore' : 'editing_corners'))}
                  >
                    {mode === 'editing_corners' ? 'Finish editing corners' : 'Edit corners'}
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" onClick={finishDrawing}>
                  Finish drawing
                </button>
                <button type="button" className="secondary" onClick={cancelDrawing}>
                  Cancel drawing
                </button>
              </>
            )}
            <button
              type="button"
              className="secondary"
              disabled={!points.length}
              onClick={() => updatePoints(points.slice(0, -1))}
            >
              Undo last corner
            </button>
            <button
              type="button"
              className="text-button"
              disabled={!points.length || mode === 'drawing'}
              onClick={() => {
                updatePoints([])
                setItems([])
                setSearched(false)
                setFootprint(null)
              }}
            >
              Clear area
            </button>
          </div>
        </div>

        <aside className="panel sat-section">
          <h2>Available satellite scenes</h2>
          <p className="hint">
            Searches here stay temporary and do not create a farm or pixel analysis. Saving the boundary is always an explicit step.
          </p>

          <form className="sat-controls" onSubmit={e => void searchTemporaryScenes(e)}>
            <label>
              From date
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} required />
            </label>
            <label>
              To date
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} required />
            </label>
            <button type="submit" disabled={searching || points.length < 3}>
              <Search size={16} /> {searching ? 'Searching…' : 'Search temporary area'}
            </button>
          </form>

          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {truncated && (
            <p className="map-note" role="status">
              Results hit the search page limit; narrow dates for more scenes.
            </p>
          )}
          {searched && !searching && items.length === 0 && !error && (
            <p className="hint">No scenes matched this temporary polygon in {startDate} to {endDate}.</p>
          )}

          {!!items.length && (
            <ul className="sat-scene-list">
              {items.map(item => {
                const isShowing = footprint?.sceneId === item.scene_id
                const cloudTxt = item.cloud_cover != null ? `${Math.round(item.cloud_cover)}%` : 'unknown'
                return (
                  <li key={item.scene_id} className="sat-scene-card">
                    <div className="sat-scene-meta">
                      <strong>
                        {item.product.toUpperCase()} · {item.acquired_at.slice(0, 10)}
                      </strong>
                      <small>
                        Resolution: {item.native_resolution_m} m · Cloud across the satellite scene: {cloudTxt}
                      </small>
                      <small className="sat-scene-id">Scene: {item.scene_id}</small>
                    </div>
                    <div className="sat-scene-actions">
                      {item.footprint && (
                        <button
                          type="button"
                          className="secondary"
                          aria-pressed={isShowing}
                          onClick={() =>
                            setFootprint(isShowing ? null : { sceneId: item.scene_id, geometry: item.footprint })
                          }
                        >
                          <MapIcon size={15} /> {isShowing ? 'Hide footprint' : 'Show footprint'}
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </aside>
      </div>
    </section>
  )
}
