import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { Eye, Layers, RefreshCw, Satellite, Search } from 'lucide-react'
import { api, acres, hectares, type Analysis, type AnalysisGrid, type Farm, type Version } from './api'

type ViewMode = 'visible' | 'compare' | 'inspect'

type SelectedSpot = {
  row: number
  col: number
  ndvi: number | null
  status: number
  label: string
}

const STATUS_VALID = 1
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))

function describeNdvi(value: number): { label: string; detail: string } {
  if (value >= 0.6) {
    return {
      label: 'Dense green cover',
      detail: 'Strong leafy vegetation signal. Compare with nearby rows if a patch looks different.',
    }
  }
  if (value >= 0.3) {
    return {
      label: 'Moderate greenness',
      detail: 'Active crop or mixed canopy cover. Check spacing, moisture or growth stage on foot.',
    }
  }
  if (value >= 0.0) {
    return {
      label: 'Sparse cover or soil',
      detail: 'Thin canopy, bare soil or early growth. Inspect seedlings, soil moisture and edges.',
    }
  }
  return {
    label: 'Very low greenness',
    detail: 'Standing water, wet dark soil or non-vegetated surface.',
  }
}

function defaultWindow(farm: Farm, seasonId: string): { start: string; end: string } {
  const today = new Date().toISOString().slice(0, 10)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10)
  const season = farm.seasons?.find(s => s.id === seasonId)
  if (!season) return { start: thirtyDaysAgo, end: today }
  const end = season.end_date && season.end_date < today ? season.end_date : today
  const start = season.sowing_date > thirtyDaysAgo ? season.sowing_date : thirtyDaysAgo
  return { start: start <= end ? start : season.sowing_date, end }
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return iso.slice(0, 10)
}

function SatelliteStage({
  analysis,
  boundary,
  grid,
  mode,
  spot,
  onSelectSpot,
}: {
  analysis: Analysis
  boundary: [number, number][]
  grid: AnalysisGrid | null
  mode: ViewMode
  spot: SelectedSpot | null
  onSelectSpot: (row: number, col: number) => void
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const mapHostRef = useRef<HTMLDivElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const ndviImgRef = useRef<HTMLImageElement | null>(null)
  const pinRef = useRef<L.CircleMarker | null>(null)

  const [fraction, setFraction] = useState(0.5)
  const [dragging, setDragging] = useState(false)
  const [tileError, setTileError] = useState(false)

  const modeRef = useRef(mode)
  const fractionRef = useRef(fraction)
  const gridRef = useRef(grid)
  const onSelectRef = useRef(onSelectSpot)
  modeRef.current = mode
  fractionRef.current = fraction
  gridRef.current = grid
  onSelectRef.current = onSelectSpot

  const syncClip = useCallback(() => {
    const img = ndviImgRef.current
    const stage = stageRef.current
    if (!img || !stage) return
    if (modeRef.current === 'visible') {
      img.style.clipPath = 'inset(0 0 0 100%)'
      return
    }
    if (modeRef.current === 'inspect') {
      img.style.clipPath = 'none'
      return
    }
    const stageRect = stage.getBoundingClientRect()
    const imgRect = img.getBoundingClientRect()
    if (imgRect.width <= 0) {
      img.style.clipPath = 'none'
      return
    }
    const splitX = stageRect.left + stageRect.width * fractionRef.current
    const clipLeft = clamp(splitX - imgRect.left, 0, imgRect.width)
    img.style.clipPath = `inset(0 0 0 ${clipLeft}px)`
  }, [])

  useEffect(() => {
    const layers = analysis.layers
    if (!mapHostRef.current || !layers?.bounds_wgs84) return

    const bounds = L.latLngBounds(layers.bounds_wgs84[0], layers.bounds_wgs84[1])
    const m = L.map(mapHostRef.current, {
      scrollWheelZoom: false,
      doubleClickZoom: false,
      zoomAnimation: false,
      fadeAnimation: false,
    })
    mapRef.current = m

    const tiles = L.tileLayer(
      import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }
    ).addTo(m)
    tiles.on('tileerror', () => setTileError(true))
    tiles.on('tileload', () => setTileError(false))

    const visiblePane = m.createPane('satVisiblePane')
    visiblePane.style.zIndex = '410'
    const ndviPane = m.createPane('satNdviPane')
    ndviPane.style.zIndex = '420'
    const outlinePane = m.createPane('satOutlinePane')
    outlinePane.style.zIndex = '430'
    outlinePane.style.pointerEvents = 'none'

    const visibleOverlay = L.imageOverlay(layers.visible_url, bounds, {
      pane: 'satVisiblePane',
      className: 'sat-pixel-layer',
      interactive: false,
    }).addTo(m)

    const ndviOverlay = L.imageOverlay(layers.ndvi_url, bounds, {
      pane: 'satNdviPane',
      className: 'sat-pixel-layer',
      interactive: false,
    }).addTo(m)

    ndviOverlay.on('load', () => {
      ndviImgRef.current = ndviOverlay.getElement() || null
      syncClip()
    })
    visibleOverlay.on('load', syncClip)
    ndviImgRef.current = ndviOverlay.getElement() || null

    if (boundary.length >= 3) {
      L.polygon(
        boundary.map(([lon, lat]): L.LatLngTuple => [lat, lon]),
        { pane: 'satOutlinePane', color: '#ffffff', weight: 2.5, fill: false }
      ).addTo(m)
    }

    m.fitBounds(bounds, { padding: [24, 24], maxZoom: 18, animate: false })
    m.on('move zoom viewreset resize', syncClip)

    m.on('click', (event: L.LeafletMouseEvent) => {
      const g = gridRef.current
      if (!g) return
      const [[south, west], [north, east]] = g.bounds_wgs84
      const col = Math.floor(((event.latlng.lng - west) / (east - west)) * g.width)
      const row = Math.floor(((north - event.latlng.lat) / (north - south)) * g.height)
      if (row >= 0 && row < g.height && col >= 0 && col < g.width) {
        onSelectRef.current(row, col)
      }
    })

    const observer = new ResizeObserver(() => {
      m.invalidateSize()
      syncClip()
    })
    observer.observe(mapHostRef.current)

    return () => {
      observer.disconnect()
      m.remove()
      mapRef.current = null
      ndviImgRef.current = null
      pinRef.current = null
    }
  }, [analysis.id, analysis.layers, boundary, syncClip])

  useEffect(() => {
    syncClip()
  }, [mode, fraction, syncClip])

  useEffect(() => {
    const m = mapRef.current
    if (!m || !grid || !spot) return
    const [[south, west], [north, east]] = grid.bounds_wgs84
    const lat = north - ((spot.row + 0.5) / grid.height) * (north - south)
    const lng = west + ((spot.col + 0.5) / grid.width) * (east - west)
    if (!pinRef.current) {
      pinRef.current = L.circleMarker([lat, lng], {
        radius: 7,
        color: '#ffffff',
        weight: 3,
        fillColor: '#142f2d',
        fillOpacity: 1,
        pane: 'satOutlinePane',
      }).addTo(m)
    } else {
      pinRef.current.setLatLng([lat, lng])
    }
  }, [spot, grid])

  function updateSplitFromPointer(clientX: number) {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    setFraction(clamp((clientX - rect.left) / rect.width, 0.02, 0.98))
  }

  function handleSliderKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.04
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setFraction(f => clamp(f - step, 0.02, 0.98))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setFraction(f => clamp(f + step, 0.02, 0.98))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setFraction(0.02)
    } else if (event.key === 'End') {
      event.preventDefault()
      setFraction(0.98)
    }
  }

  function handleStageKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!grid || !spot) return
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }
    const delta = moves[event.key]
    if (!delta) return
    event.preventDefault()
    const nextRow = clamp(spot.row + delta[0], 0, grid.height - 1)
    const nextCol = clamp(spot.col + delta[1], 0, grid.width - 1)
    onSelectSpot(nextRow, nextCol)
  }

  function resetFit() {
    if (mapRef.current && analysis.layers?.bounds_wgs84) {
      const b = L.latLngBounds(analysis.layers.bounds_wgs84[0], analysis.layers.bounds_wgs84[1])
      mapRef.current.fitBounds(b, { padding: [24, 24], maxZoom: 18, animate: false })
    }
  }

  return (
    <div className="sat-stage-wrap">
      <div
        className="sat-stage"
        ref={stageRef}
        tabIndex={0}
        onKeyDown={handleStageKey}
        aria-label="Satellite field comparison map. Click to inspect a spot or use arrow keys to move the marker."
      >
        <div className="sat-map-host" ref={mapHostRef} />
        {mode === 'compare' && (
          <div
            ref={splitRef}
            className="sat-split"
            style={{ left: `${fraction * 100}%` }}
            role="slider"
            tabIndex={0}
            aria-label="Natural colour versus greenness divider"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(fraction * 100)}
            onKeyDown={handleSliderKey}
            onPointerDown={e => {
              e.stopPropagation()
              setDragging(true)
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={e => {
              if (dragging) updateSplitFromPointer(e.clientX)
            }}
            onLostPointerCapture={() => setDragging(false)}
          />
        )}
        {mode !== 'inspect' && <span className="sat-badge sat-badge-left">Visible (natural colour)</span>}
        {mode !== 'visible' && <span className="sat-badge sat-badge-right">Greenness (NDVI)</span>}
      </div>
      <div className="map-tools">
        <button type="button" className="secondary" onClick={resetFit}>
          Fit field
        </button>
        <span>
          {mode === 'compare'
            ? 'Drag the divider (or use arrow keys on it) to compare. Click anywhere in the field to inspect.'
            : mode === 'visible'
              ? 'Natural colour (red, green, blue at 10 m). Click a spot to inspect its reading.'
              : 'Click any pixel or press arrow keys on the map to inspect its measured NDVI or exclusion reason.'}
        </span>
      </div>
      {tileError && (
        <p className="map-note">
          Background street map tiles could not load. Your aligned Sentinel-2 layers and boundary remain active.
        </p>
      )}
    </div>
  )
}

export default function SatelliteAnalysis({
  farm,
  versions,
}: {
  farm: Farm
  versions: Version[]
}) {
  const initialSeason = farm.seasons?.[0]?.id || ''
  const initialDates = defaultWindow(farm, initialSeason)

  const [seasonId, setSeasonId] = useState(initialSeason)
  const [startDate, setStartDate] = useState(initialDates.start)
  const [endDate, setEndDate] = useState(initialDates.end)

  const [analyses, setAnalyses] = useState<Analysis[]>([])
  const [active, setActive] = useState<Analysis | null>(null)
  const [grid, setGrid] = useState<AnalysisGrid | null>(null)
  const [spot, setSpot] = useState<SelectedSpot | null>(null)
  const [mode, setMode] = useState<ViewMode>('compare')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const loadList = useCallback(async () => {
    try {
      const items = await api<Analysis[]>(`/farms/${farm.id}/analyses`)
      setAnalyses(items)
      if (items.length) setActive(prev => (prev ? items.find(i => i.id === prev.id) || items[0] : items[0]))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [farm.id])

  useEffect(() => {
    setActive(null)
    setGrid(null)
    setSpot(null)
    setError('')
    void loadList()
  }, [loadList])

  // Poll while queued or running.
  useEffect(() => {
    if (!active || (active.state !== 'queued' && active.state !== 'running')) return
    const timer = window.setInterval(async () => {
      try {
        const updated = await api<Analysis>(`/analyses/${active.id}`)
        setActive(updated)
        setAnalyses(prev => prev.map(a => (a.id === updated.id ? updated : a)))
      } catch (e) {
        setError((e as Error).message)
      }
    }, 1200)
    return () => window.clearInterval(timer)
  }, [active?.id, active?.state])

  // Fetch inspection grid once layers are ready.
  useEffect(() => {
    if (!active?.layers?.grid_url) {
      setGrid(null)
      setSpot(null)
      return
    }
    let cancelled = false
    api<AnalysisGrid>(active.layers.grid_url.replace(/^\/api/, ''))
      .then(g => {
        if (cancelled) return
        setGrid(g)
        const firstValid = g.status.findIndex(s => s === STATUS_VALID)
        const idx = firstValid >= 0 ? firstValid : g.status.findIndex(s => s !== 0)
        if (idx >= 0) {
          const row = Math.floor(idx / g.width)
          const col = idx % g.width
          setSpot({
            row,
            col,
            ndvi: g.ndvi[idx],
            status: g.status[idx],
            label: g.status_labels[String(g.status[idx])] || 'Observation',
          })
        }
      })
      .catch(e => {
        if (!cancelled) setError((e as Error).message)
      })
    return () => {
      cancelled = true
    }
  }, [active?.id, active?.layers?.grid_url])

  function handleSeasonChange(nextSeasonId: string) {
    setSeasonId(nextSeasonId)
    const dates = defaultWindow(farm, nextSeasonId)
    setStartDate(dates.start)
    setEndDate(dates.end)
  }

  async function requestImage(event?: React.FormEvent) {
    event?.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const created = await api<Analysis>(`/farms/${farm.id}/analyses`, 'POST', {
        season_id: seasonId || null,
        start_date: startDate,
        end_date: endDate,
      })
      setActive(created)
      setAnalyses(prev => [created, ...prev])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  function selectSpot(row: number, col: number) {
    if (!grid) return
    const idx = row * grid.width + col
    const st = grid.status[idx]
    setSpot({
      row,
      col,
      ndvi: grid.ndvi[idx],
      status: st,
      label: grid.status_labels[String(st)] || 'Unknown',
    })
  }

  function jumpToExtreme(kind: 'min' | 'max') {
    if (!grid) return
    let bestIdx = -1
    let bestVal = kind === 'min' ? Infinity : -Infinity
    for (let i = 0; i < grid.ndvi.length; i++) {
      const v = grid.ndvi[i]
      if (grid.status[i] !== STATUS_VALID || v === null) continue
      if ((kind === 'min' && v < bestVal) || (kind === 'max' && v > bestVal)) {
        bestVal = v
        bestIdx = i
      }
    }
    if (bestIdx >= 0) {
      setMode('inspect')
      selectSpot(Math.floor(bestIdx / grid.width), bestIdx % grid.width)
    }
  }

  const analysedBoundary = useMemo(() => {
    const version = active?.boundary_version || farm.boundary_version
    const match = versions.find(v => v.version === version)
    return (match?.boundary || farm.boundary).coordinates[0].slice(0, -1)
  }, [active?.boundary_version, farm.boundary, farm.boundary_version, versions])

  const primarySource = active?.sources?.[0]
  const usablePct = active ? Math.round(active.coverage_fraction * 100) : 0
  const unknownPct = 100 - usablePct
  const spotMeta = spot?.status === STATUS_VALID && spot.ndvi !== null ? describeNdvi(spot.ndvi) : null

  return (
    <section className="panel sat-section" aria-labelledby="sat-heading">
      <div className="sat-header">
        <div>
          <p className="eyebrow">SENTINEL-2 LEVEL-2A · 10 M OBSERVATION</p>
          <h2 id="sat-heading">Satellite view and greenness</h2>
          <p className="sat-subtitle">
            Compare natural colour with NDVI greenness over your exact saved boundary.
          </p>
        </div>
        {analyses.length > 1 && (
          <label className="sat-history">
            Saved requests
            <select
              value={active?.id || ''}
              onChange={e => setActive(analyses.find(a => a.id === e.target.value) || null)}
            >
              {analyses.map(a => (
                <option key={a.id} value={a.id}>
                  {a.start_date} to {a.end_date} · {a.state} (v{a.boundary_version})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <form className="sat-controls" onSubmit={e => void requestImage(e)}>
        {!!farm.seasons?.length && (
          <label>
            Season
            <select value={seasonId} onChange={e => handleSeasonChange(e.target.value)}>
              <option value="">Any season</option>
              {farm.seasons.map(s => (
                <option key={s.id} value={s.id}>
                  {s.crop} (sown {s.sowing_date})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          From date
          <input
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            required
          />
        </label>
        <label>
          To date
          <input
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={submitting || active?.state === 'queued' || active?.state === 'running'}>
          <Satellite size={17} />
          {submitting ? 'Requesting…' : 'Get satellite image'}
        </button>
      </form>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {!active && (
        <div className="sat-empty">
          <p>
            Select a crop season and date window above to search free Sentinel-2 imagery for{' '}
            <strong>{farm.name}</strong>.
          </p>
        </div>
      )}

      {active && (active.state === 'queued' || active.state === 'running') && (
        <div className="sat-status-box" role="status">
          <RefreshCw size={18} className="sat-spin" />
          <div>
            <strong>Checking Sentinel-2 observations…</strong>
            <p>
              Searching scenes between {active.start_date} and {active.end_date}, masking clouds and
              aligning 10 m bands.
            </p>
          </div>
        </div>
      )}

      {active && active.state === 'failed' && (
        <div className="error" role="alert">
          <strong>Satellite retrieval failed.</strong>{' '}
          <span>{active.error || 'The satellite provider could not be reached.'}</span>
          <div className="button-row">
            <button type="button" className="secondary" onClick={() => void requestImage()}>
              Try again
            </button>
          </div>
        </div>
      )}

      {active && active.state === 'no_data' && (
        <div className="sat-empty" role="status">
          <strong>No clear observation available ({active.start_date} to {active.end_date})</strong>
          <p>{active.advisory}</p>
          <p className="hint">
            Unknown coverage: 100% ({acres(active.field_area_m2)} acres). Missing or cloudy pixels
            are never shown as healthy vegetation.
          </p>
        </div>
      )}

      {active && (active.state === 'ready' || active.state === 'partial') && active.layers && (
        <div className="sat-results">
          {active.boundary_version !== farm.boundary_version && (
            <p className="map-note">
              This image was analysed using boundary version {active.boundary_version}. Your current
              saved outline is version {farm.boundary_version}.
            </p>
          )}

          <div className="sat-meta-bar">
            <div>
              <span className="eyebrow">ACQUISITION DATE</span>
              <strong>{formatDate(primarySource?.observed_at)}</strong>
              <small>
                {primarySource?.provider || 'earth-search'} · Sentinel-2 L2A ·{' '}
                {active.layers.resolution_m} m
              </small>
            </div>
            <div>
              <span className="eyebrow">USABLE COVERAGE</span>
              <strong>
                {usablePct}% clear ({acres(active.valid_area_m2)} ac)
              </strong>
              <small>
                Unknown / cloud: {unknownPct}% ({acres(active.unknown_area_m2)} ac) · Total{' '}
                {hectares(active.field_area_m2)} ha
              </small>
            </div>
            <div>
              <span className="eyebrow">GREENNESS (NDVI)</span>
              <strong>
                {active.ndvi_stats?.median != null
                  ? `${active.ndvi_stats.median.toFixed(2)} median`
                  : '—'}
              </strong>
              <small>
                Range{' '}
                {active.ndvi_stats?.min != null && active.ndvi_stats?.max != null
                  ? `${active.ndvi_stats.min.toFixed(2)} to ${active.ndvi_stats.max.toFixed(2)}`
                  : '—'}
              </small>
            </div>
          </div>

          <div className="sat-workspace">
            <div>
              <div className="sat-toolbar">
                <div className="sat-mode-group" role="group" aria-label="Satellite map view">
                  <button
                    type="button"
                    aria-pressed={mode === 'visible'}
                    onClick={() => setMode('visible')}
                  >
                    <Eye size={15} /> Visible
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'compare'}
                    onClick={() => setMode('compare')}
                  >
                    <Layers size={15} /> Compare
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'inspect'}
                    onClick={() => setMode('inspect')}
                  >
                    <Search size={15} /> Inspect
                  </button>
                </div>
                {grid && (
                  <div className="sat-jumps">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => jumpToExtreme('min')}
                    >
                      Lowest greenness
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => jumpToExtreme('max')}
                    >
                      Highest greenness
                    </button>
                  </div>
                )}
              </div>

              <SatelliteStage
                analysis={active}
                boundary={analysedBoundary}
                grid={grid}
                mode={mode}
                spot={spot}
                onSelectSpot={selectSpot}
              />

              <div className="sat-legend" aria-label="Greenness and coverage legend">
                <span>
                  <i style={{ background: '#0d5232' }} /> Dense green (&gt; 0.6)
                </span>
                <span>
                  <i style={{ background: '#3c9658' }} /> Moderate (0.3–0.6)
                </span>
                <span>
                  <i style={{ background: '#d8b25c' }} /> Sparse / soil (0.0–0.3)
                </span>
                <span>
                  <i style={{ background: '#5a7d9a' }} /> Very low / water (&lt; 0.0)
                </span>
                <span>
                  <i style={{ background: '#96a39b' }} /> Cloud / unknown (excluded)
                </span>
              </div>
            </div>

            <aside className="sat-inspector">
              <h3>Selected spot</h3>
              {!spot ? (
                <p className="hint">Click or tap inside the field outline to read a pixel.</p>
              ) : spotMeta && spot.ndvi !== null ? (
                <div className="sat-spot-card">
                  <div className="sat-spot-head">
                    <strong>{spot.ndvi.toFixed(2)}</strong>
                    <span>{spotMeta.label}</span>
                  </div>
                  <p>{spotMeta.detail}</p>
                  {active.ndvi_stats?.median != null && (
                    <small>
                      Field median is {active.ndvi_stats.median.toFixed(2)} (row {spot.row + 1}, col{' '}
                      {spot.col + 1}).
                    </small>
                  )}
                </div>
              ) : (
                <div className="sat-spot-card sat-spot-unknown">
                  <div className="sat-spot-head">
                    <strong>Unknown</strong>
                    <span>{spot.label}</span>
                  </div>
                  <p>
                    No reliable ground reflectance was measured at this point. It is excluded from
                    field greenness statistics.
                  </p>
                </div>
              )}

              <div className="sat-advisory">
                <h4>What this image shows</h4>
                <p>{active.advisory}</p>
                {primarySource?.scene_id && (
                  <small className="sat-scene-id">Scene: {primarySource.scene_id}</small>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}
    </section>
  )
}
