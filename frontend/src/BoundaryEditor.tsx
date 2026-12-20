import { useRef, useState } from 'react'
import FarmMap, { type MapEditMode } from './FarmMap'
import { api, acres, hectares, type Boundary, type Farm, type Point } from './api'

export default function BoundaryEditor({
  farm,
  initialPoints,
  onSaved,
  onCancel,
}: {
  farm?: Farm
  initialPoints?: Point[]
  onSaved: (farm: Farm) => void
  onCancel: () => void
}) {
  const [points, setPoints] = useState<Point[]>(
    farm ? farm.boundary.coordinates[0].slice(0, -1) : (initialPoints || [])
  )
  const [mode, setMode] = useState<MapEditMode>('explore')
  const drawSnapshotRef = useRef<Point[] | null>(null)
  const [name, setName] = useState('')
  const [crop, setCrop] = useState('')
  const [date, setDate] = useState('')
  const [preview, setPreview] = useState<{ area_m2: number; boundary: Boundary } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState({ lon: '', lat: '' })

  function change(p: Point[]) {
    setPoints(p)
    setPreview(null)
    setError('')
  }

  function startDrawing() {
    drawSnapshotRef.current = points.map(([lon, lat]) => [lon, lat] as Point)
    setMode('drawing')
    setError('')
  }

  function finishDrawing() {
    drawSnapshotRef.current = null
    setMode('explore')
  }

  function cancelDrawing() {
    if (drawSnapshotRef.current !== null) {
      change(drawSnapshotRef.current)
    }
    drawSnapshotRef.current = null
    setMode('explore')
  }

  function addCorner() {
    if (!draft.lon.trim() || !draft.lat.trim()) {
      setError('Enter both longitude and latitude.')
      return
    }
    const lon = Number(draft.lon)
    const lat = Number(draft.lat)
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      setError('Enter a valid longitude (−180 to 180) and latitude (−90 to 90).')
      return
    }
    change([...points, [lon, lat]])
    setDraft({ lon: '', lat: '' })
  }

  async function review() {
    setBusy(true)
    setError('')
    try {
      setPreview(await api('/farms/preview', 'POST', { type: 'Polygon', coordinates: [points] }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!preview) {
      setError('Review the boundary before saving.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const saved = await api<Farm>(
        farm ? '/farms/' + farm.id + '/boundary' : '/farms',
        farm ? 'PUT' : 'POST',
        farm
          ? { boundary: preview.boundary, expected_version: farm.boundary_version }
          : { name, crop, sowing_date: date, boundary: preview.boundary }
      )
      onSaved(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const effectiveMode: MapEditMode = busy ? 'explore' : mode

  return (
    <section className="editor">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MY FARMS / {farm ? 'EDIT BOUNDARY' : 'ADD FARM'}</p>
          <h1>{farm ? 'Update your boundary' : 'A place for your farm'}</h1>
          <p>
            Navigate freely in Explore mode, then use Add farm corners or Edit boundary to set at least three distinct corners.
          </p>
        </div>
        <button className="secondary" type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="editor-grid">
            <div className="panel map-panel">
              <div className="panel-title">
                <h2>Field boundary</h2>
                <span>{points.length} corners</span>
              </div>

              <FarmMap points={points} editable={!busy} mode={effectiveMode} onChange={change} />

              <div className="button-row" role="group" aria-label="Corner drawing and editing tools">
                {mode !== 'drawing' ? (
                  <>
                    <button type="button" className="secondary" onClick={startDrawing}>
                      Add farm corners
                    </button>
                    {points.length > 0 && (
                      <button
                        type="button"
                        className={mode === 'editing_corners' ? '' : 'secondary'}
                        aria-pressed={mode === 'editing_corners'}
                        onClick={() => setMode(m => (m === 'editing_corners' ? 'explore' : 'editing_corners'))}
                      >
                        {mode === 'editing_corners' ? 'Finish editing corners' : 'Edit boundary'}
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
                  onClick={() => change(points.slice(0, -1))}
                >
                  Undo last corner
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={!points.length || mode === 'drawing'}
                  onClick={() => {
                    change([])
                    setMode('explore')
                  }}
                >
                  Clear outline
                </button>
              </div>

              <details className="coordinates" open>
                <summary>
                  Enter or correct coordinates <span>Longitude, then latitude</span>
                </summary>
                <p>
                  Use at least three distinct corners. Remove a corner below to replace it, or use Edit boundary to drag corners.
                </p>
                <div className="coordinate-add">
                  <label>
                    Longitude
                    <input
                      aria-label="Longitude"
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                      value={draft.lon}
                      onChange={e => setDraft({ ...draft, lon: e.target.value })}
                    />
                  </label>
                  <label>
                    Latitude
                    <input
                      aria-label="Latitude"
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                      value={draft.lat}
                      onChange={e => setDraft({ ...draft, lat: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    disabled={points.length >= 1000}
                    onClick={addCorner}
                  >
                    Add corner
                  </button>
                </div>
                {!!points.length && (
                  <ol className="corner-list">
                    {points.map(([lon, lat], i) => (
                      <li key={i}>
                        <span>
                          <b>{i + 1}</b> {lon.toFixed(6)}, {lat.toFixed(6)}
                        </span>
                        <button
                          type="button"
                          className="text-button"
                          aria-label={'Remove corner ' + (i + 1)}
                          onClick={() => change(points.filter((_, j) => i !== j))}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </details>
            </div>
            <aside>
              <div className="panel farm-inputs">
                <p className="eyebrow">{farm ? farm.name : 'FARM DETAILS'}</p>
                <h2>{farm ? 'Keep an accurate outline' : 'Make it yours'}</h2>
                {farm ? (
                  <p>
                    Saving creates boundary version {farm.boundary_version + 1}. Earlier versions remain in the history.
                  </p>
                ) : (
                  <>
                    <label>
                      Farm name
                      <input
                        required
                        maxLength={100}
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="For example, Riverside field"
                      />
                    </label>
                    <label>
                      Crop
                      <input
                        required
                        maxLength={80}
                        value={crop}
                        onChange={e => setCrop(e.target.value)}
                        placeholder="For example, Cotton"
                      />
                    </label>
                    <label>
                      Sowing date
                      <input type="date" required value={date} onChange={e => setDate(e.target.value)} />
                    </label>
                  </>
                )}
                <div className="area-review">
                  <h3>Review your area</h3>
                  <p>Check the outline and coordinates before saving.</p>
                  <button type="button" className="secondary" disabled={points.length < 3} onClick={review}>
                    Calculate area
                  </button>
                  {preview && (
                    <div role="status" className="area-result">
                      <strong>{acres(preview.area_m2)} acres</strong>
                      <span>{hectares(preview.area_m2)} hectares</span>
                      <small>Boundary checked · {points.length} corners</small>
                    </div>
                  )}
                </div>
                <button className="wide" type="submit" disabled={!preview}>
                  {busy ? 'Please wait…' : farm ? 'Save boundary' : 'Save farm'}
                </button>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
              </div>
              <p className="hint">
                A map helps you locate your field. The saved outline determines the area used in future analysis.
              </p>
            </aside>
          </div>
        </fieldset>
      </form>
    </section>
  )
}
