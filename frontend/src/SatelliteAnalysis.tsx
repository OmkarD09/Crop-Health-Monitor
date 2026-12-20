import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { Eye, Layers, Map as MapIcon, RefreshCw, Satellite, Search } from 'lucide-react'
import {
  api,
  acres,
  hectares,
  type Analysis,
  type AnalysisGrid,
  type AvailableLayer,
  type Farm,
  type ImageryHistoryResponse,
  type SceneSearchItem,
  type SceneSearchResponse,
  type SourceEvaluation,
  type Version,
} from './api'
import { mountBasemap, type BasemapId } from './basemaps'
import BasemapSwitch from './BasemapSwitch'
import type { SceneFootprintOverlay } from './FarmMap'

type ViewMode = 'visible' | 'compare' | 'inspect'

type SelectedSpot = {
  row: number
  col: number
  value: number | null
  status: number
  label: string
}

const STATUS_VALID = 1
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))

const SOURCE_TITLES: Record<string, string> = {
  'sentinel-2': 'Sentinel-2 Optical (10 m / 20 m)',
  'sentinel-1': 'Sentinel-1 Radar (10 m)',
  'hls-landsat': 'HLS / Landsat Optical (30 m)',
  'resourcesat-2a-liss4': 'Resourcesat-2A LISS-IV (5.8 m)',
  'enmap': 'EnMAP Hyperspectral (30 m)',
}

const STATUS_TEXT: Record<string, string> = {
  ready: 'Available',
  partial: 'Partial coverage',
  no_data: 'No usable data',
  blocked: 'Blocked',
  insufficient_pixels: 'Too small for 30 m',
  failed: 'Unavailable',
}

function describeReading(value: number, layerKey: string): { label: string; detail: string; unit: string } {
  if (layerKey.startsWith('radar')) {
    return {
      label: layerKey === 'radar_change' ? 'Radar change (ΔVH)' : 'Radar VH/VV ratio',
      detail: 'Radar backscatter reflects soil moisture, surface roughness and crop structure separately from optical greenness.',
      unit: ' dB',
    }
  }
  if (layerKey === 'ndwi' || layerKey === 'ndmi') {
    if (value >= 0.25) {
      return {
        label: layerKey === 'ndwi' ? 'High surface water signal' : 'High canopy moisture',
        detail: 'Strong moisture or open-water reflectance. Check drainage and soil conditions in person.',
        unit: '',
      }
    }
    if (value >= 0.0) {
      return {
        label: 'Moderate moisture signal',
        detail: 'Intermediate water/moisture index. Compare against nearby healthy rows.',
        unit: '',
      }
    }
    return {
      label: 'Dry / low moisture signal',
      detail: 'Low moisture or bare soil reflectance. Confirm soil moisture on foot.',
      unit: '',
    }
  }
  if (value >= 0.6) {
    return {
      label: 'Dense green cover',
      detail: 'Strong leafy vegetation signal. Compare with nearby rows if a patch looks different.',
      unit: '',
    }
  }
  if (value >= 0.3) {
    return {
      label: 'Moderate greenness',
      detail: 'Active crop or mixed canopy cover. Check spacing, moisture or growth stage on foot.',
      unit: '',
    }
  }
  if (value >= 0.0) {
    return {
      label: 'Sparse cover or soil',
      detail: 'Thin canopy, bare soil or early growth. Inspect seedlings, soil moisture and edges.',
      unit: '',
    }
  }
  return {
    label: 'Very low greenness',
    detail: 'Standing water, wet dark soil or non-vegetated surface.',
    unit: '',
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
  activeLayer,
  boundary,
  grid,
  mode,
  basemap,
  leftLayerUrl,
  leftBoundsRaw,
  leftBadgeLabel,
  overlayVisible,
  overlayOpacity,
  footprint,
  onHideFootprint,
  spot,
  onSelectSpot,
}: {
  analysis: Analysis
  activeLayer: AvailableLayer | null
  boundary: [number, number][]
  grid: AnalysisGrid | null
  mode: ViewMode
  basemap: BasemapId
  leftLayerUrl: string | null
  leftBoundsRaw: [[number, number], [number, number]] | null
  leftBadgeLabel: string
  overlayVisible: boolean
  overlayOpacity: number
  footprint: SceneFootprintOverlay | null
  onHideFootprint?: () => void
  spot: SelectedSpot | null
  onSelectSpot: (row: number, col: number) => void
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const mapHostRef = useRef<HTMLDivElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const basemapCleanupRef = useRef<(() => void) | null>(null)
  const visibleOverlayRef = useRef<L.ImageOverlay | null>(null)
  const ndviImgRef = useRef<HTMLImageElement | null>(null)
  const overlayLayerRef = useRef<L.ImageOverlay | null>(null)
  const footprintGroupRef = useRef<L.LayerGroup | null>(null)
  const pinRef = useRef<L.CircleMarker | null>(null)

  const [fraction, setFraction] = useState(0.5)
  const [dragging, setDragging] = useState(false)
  const [tileError, setTileError] = useState(false)

  const modeRef = useRef(mode)
  const fractionRef = useRef(fraction)
  const gridRef = useRef(grid)
  const onSelectRef = useRef(onSelectSpot)
    const basemapRef = useRef(basemap)
  const modeRef2 = useRef(mode)
  const overlayVisibleRef = useRef(overlayVisible)
  const overlayOpacityValRef = useRef(overlayOpacity)
  const overlayOpacityRef = useRef(overlayVisible ? overlayOpacity : 0)
  modeRef.current = mode
  modeRef2.current = mode
  fractionRef.current = fraction
  gridRef.current = grid
  onSelectRef.current = onSelectSpot
  basemapRef.current = basemap
  overlayVisibleRef.current = overlayVisible
  overlayOpacityValRef.current = overlayOpacity
  overlayOpacityRef.current = overlayVisible ? overlayOpacity : 0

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
    const overlayBoundsRaw = activeLayer?.bounds_wgs84 || layers?.bounds_wgs84
    if (!mapHostRef.current || !overlayBoundsRaw) return

    const bounds = L.latLngBounds(overlayBoundsRaw[0], overlayBoundsRaw[1])
    const m = L.map(mapHostRef.current, {
      zoomControl: false,
      scrollWheelZoom: true,
      touchZoom: true,
      doubleClickZoom: true,
      zoomAnimation: false,
      fadeAnimation: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(m)
    mapRef.current = m

    basemapCleanupRef.current = mountBasemap(m, basemapRef.current, setTileError)

    const visiblePane = m.createPane('satVisiblePane')
    visiblePane.style.zIndex = '410'
    const ndviPane = m.createPane('satNdviPane')
    ndviPane.style.zIndex = '420'
    const footprintPane = m.createPane('satFootprintPane')
    footprintPane.style.zIndex = '425'
    footprintPane.style.pointerEvents = 'none'
    footprintGroupRef.current = L.layerGroup().addTo(m)
    const outlinePane = m.createPane('satOutlinePane')
    outlinePane.style.zIndex = '430'
    outlinePane.style.pointerEvents = 'none'

    const initialOpacity = overlayOpacityRef.current

    const overlayUrl = activeLayer?.image_url || layers?.ndvi_url
    if (overlayUrl) {
      const ndviOverlay = L.imageOverlay(overlayUrl, bounds, {
        pane: 'satNdviPane',
        className: 'sat-pixel-layer',
        opacity: initialOpacity,
        interactive: false,
      }).addTo(m)
      overlayLayerRef.current = ndviOverlay
      ndviOverlay.on('load', () => {
        ndviImgRef.current = ndviOverlay.getElement() || null
        syncClip()
      })
      ndviImgRef.current = ndviOverlay.getElement() || null
    }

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
      basemapCleanupRef.current?.()
      basemapCleanupRef.current = null
      m.remove()
      mapRef.current = null
      visibleOverlayRef.current = null
      overlayLayerRef.current = null
      footprintGroupRef.current = null
      ndviImgRef.current = null
      pinRef.current = null
    }
  }, [analysis.id, analysis.layers, activeLayer?.layer_key, boundary, syncClip])

  // Render optional scene footprint without altering active layer, mode, or zooming away from field.
  useEffect(() => {
    const group = footprintGroupRef.current
    if (!group) return
    group.clearLayers()
    if (!footprint?.geometry) return
    L.geoJSON(footprint.geometry as GeoJSON.GeoJsonObject, {
      pane: 'satFootprintPane',
      style: {
        color: '#0f4c5c',
        weight: 2.5,
        dashArray: '6 5',
        fillColor: '#0f4c5c',
        fillOpacity: 0.05,
      },
      interactive: false,
    }).addTo(group)
  }, [footprint])

  useEffect(() => {
    const m = mapRef.current
    if (!m) return
    if (visibleOverlayRef.current) {
      visibleOverlayRef.current.removeFrom(m)
      visibleOverlayRef.current = null
    }
    if (leftLayerUrl && leftBoundsRaw) {
      const visBounds = L.latLngBounds(leftBoundsRaw[0], leftBoundsRaw[1])
      const visOp = overlayVisibleRef.current && modeRef2.current !== 'inspect' ? overlayOpacityValRef.current : 0
      const visibleOverlay = L.imageOverlay(leftLayerUrl, visBounds, {
        pane: 'satVisiblePane',
        className: 'sat-pixel-layer',
        opacity: visOp,
        interactive: false,
      }).addTo(m)
      visibleOverlayRef.current = visibleOverlay
      visibleOverlay.on('load', syncClip)
    }
  }, [analysis.id, activeLayer?.layer_key, leftLayerUrl, leftBoundsRaw, syncClip])

  useEffect(() => {
    const m = mapRef.current
    if (!m) return
    basemapCleanupRef.current?.()
    setTileError(false)
    basemapCleanupRef.current = mountBasemap(m, basemap, setTileError)
  }, [basemap])

  useEffect(() => {
    const effective = overlayVisible ? overlayOpacity : 0
    visibleOverlayRef.current?.setOpacity(mode === 'inspect' ? 0 : effective)
    overlayLayerRef.current?.setOpacity(effective)
  }, [overlayVisible, overlayOpacity, mode])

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
        {overlayVisible && mode !== 'inspect' && leftLayerUrl && (
          <span className="sat-badge sat-badge-left">{leftBadgeLabel}</span>
        )}
        {overlayVisible && mode !== 'visible' && (
          <span className="sat-badge sat-badge-right">
            {activeLayer?.label || 'Greenness (NDVI)'}
          </span>
        )}
        {!overlayVisible && (
          <span className="sat-badge sat-badge-left">Crop overlay hidden · Background map only</span>
        )}
      </div>
      <div className="map-tools">
        <button type="button" className="secondary" onClick={resetFit}>
          Fit field
        </button>
        {footprint?.geometry && onHideFootprint && (
          <button type="button" className="secondary" onClick={onHideFootprint}>
            Hide footprint
          </button>
        )}
        <span>
          {footprint?.geometry && (
            <>
              <strong>Satellite scene footprint</strong> ({footprint.sceneId}) ·{' '}
            </>
          )}
          {!overlayVisible
            ? 'Crop-analysis overlay hidden. Use "Show overlay" above to compare with the background map.'
            : mode === 'compare'
              ? 'Scroll to zoom, drag to pan, or drag the divider to compare. Click in the field to inspect.'
              : mode === 'visible'
                ? 'Natural colour (red, green, blue at 10 m). Click a spot to inspect its reading.'
                : 'Click any pixel or press arrow keys on the map to inspect its measured NDVI or exclusion reason.'}
        </span>
      </div>
      {tileError && (
        <p className="map-note" role="status">
          Background {basemap === 'street' ? 'street' : 'satellite'} map tiles could not load.
          Your aligned satellite analysis overlays and boundary remain active.
        </p>
      )}
    </div>
  )
}

export default function SatelliteAnalysis({
  farm,
  versions,
  footprint = null,
  onFootprintChange,
  onAnalysesChange,
}: {
  farm: Farm
  versions: Version[]
  footprint?: SceneFootprintOverlay | null
  onFootprintChange?: (fp: SceneFootprintOverlay | null) => void
  onAnalysesChange?: (analyses: Analysis[], active: Analysis | null) => void
}) {
  const initialSeason = farm.seasons?.[0]?.id || ''
  const initialDates = defaultWindow(farm, initialSeason)

  const [seasonId, setSeasonId] = useState(initialSeason)
  const [startDate, setStartDate] = useState(initialDates.start)
  const [endDate, setEndDate] = useState(initialDates.end)
  const [includeHlsFallback, setIncludeHlsFallback] = useState(false)

  const [analyses, setAnalyses] = useState<Analysis[]>([])
  const [active, setActive] = useState<Analysis | null>(null)
  const [selectedLayerKey, setSelectedLayerKey] = useState<string>('ndvi')
  const [grid, setGrid] = useState<AnalysisGrid | null>(null)
  const [spot, setSpot] = useState<SelectedSpot | null>(null)
  const [mode, setMode] = useState<ViewMode>('compare')
  const [compareLeftId, setCompareLeftId] = useState<string>('visible')
  const [basemap, setBasemap] = useState<BasemapId>('street')
  const [overlayVisible, setOverlayVisible] = useState(true)
  const [overlayOpacity, setOverlayOpacity] = useState(0.9)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const [scenes, setScenes] = useState<SceneSearchItem[]>([])
  const [searchingScenes, setSearchingScenes] = useState(false)
  const [searchTruncated, setSearchTruncated] = useState(false)
  const [searchPerformed, setSearchPerformed] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [history, setHistory] = useState<ImageryHistoryResponse | null>(null)
  const searchAbortRef = useRef<AbortController | null>(null)
  const searchSeqRef = useRef(0)
  const activeFarmIdRef = useRef(farm.id)
  activeFarmIdRef.current = farm.id

  const availableLayers = useMemo<AvailableLayer[]>(() => {
    if (!active) return []
    if (active.available_layers?.length) return active.available_layers
    if (active.layers?.ndvi_url && active.layers?.grid_url) {
      return [
        {
          layer_key: 'ndvi',
          source: 'sentinel-2',
          label: 'NDVI · Greenness (10 m)',
          native_resolution_m: active.layers.resolution_m,
          image_url: active.layers.ndvi_url,
          grid_url: active.layers.grid_url,
          bounds_wgs84: active.layers.bounds_wgs84,
          stats: active.ndvi_stats || { min: null, max: null, mean: null, median: null },
        },
      ]
    }
    return []
  }, [active])

  const activeLayer = useMemo(
    () => availableLayers.find(l => l.layer_key === selectedLayerKey) || availableLayers[0] || null,
    [availableLayers, selectedLayerKey]
  )

  const baselineCompareOptions = useMemo(
    () =>
      active
        ? analyses.filter(
            a =>
              a.id !== active.id &&
              (a.state === 'ready' || a.state === 'partial') &&
              a.boundary_version === active.boundary_version &&
              a.layers?.ndvi_url &&
              a.layers?.bounds_wgs84
          )
        : [],
    [analyses, active]
  )
  const compareBaseline = useMemo(
    () => (compareLeftId !== 'visible' ? baselineCompareOptions.find(b => b.id === compareLeftId) || null : null),
    [baselineCompareOptions, compareLeftId]
  )
  const leftLayerUrl = compareBaseline?.layers?.ndvi_url || active?.layers?.visible_url || null
  const leftBoundsRaw = compareBaseline?.layers?.bounds_wgs84 || active?.layers?.bounds_wgs84 || null
  const leftBadgeLabel = compareBaseline
    ? `Baseline NDVI (${formatDate(
        compareBaseline.sources?.find(s => s.product === 'sentinel-2-l2a')?.observed_at || compareBaseline.end_date
      )})`
    : 'Visible (natural colour)'

  useEffect(() => {
    if (compareLeftId !== 'visible' && !baselineCompareOptions.some(b => b.id === compareLeftId)) {
      setCompareLeftId('visible')
    }
  }, [baselineCompareOptions, compareLeftId])

  useEffect(() => {
    if (active?.layers && !leftLayerUrl && mode !== 'inspect') {
      setMode('inspect')
    }
  }, [active?.id, active?.layers, leftLayerUrl, mode])

  const loadList = useCallback(async () => {
    const reqFarmId = farm.id
    try {
      const [items, hist] = await Promise.all([
        api<Analysis[]>(`/farms/${reqFarmId}/analyses`),
        api<ImageryHistoryResponse>(`/farms/${reqFarmId}/imagery-history`).catch(() => null),
      ])
      if (activeFarmIdRef.current !== reqFarmId) return
      setAnalyses(items)
      if (hist) setHistory(hist)
      if (items.length) setActive(prev => (prev ? items.find(i => i.id === prev.id) || items[0] : items[0]))
    } catch (e) {
      if (activeFarmIdRef.current === reqFarmId) setError((e as Error).message)
    }
  }, [farm.id])

  useEffect(() => {
    searchAbortRef.current?.abort()
    searchSeqRef.current += 1
    setActive(null)
    setGrid(null)
    setSpot(null)
    setError('')
    setScenes([])
    setSearchError('')
    setSearchTruncated(false)
    setSearchPerformed(false)
    setHistory(null)
    onFootprintChange?.(null)
    void loadList()
    return () => {
      searchAbortRef.current?.abort()
    }
  }, [loadList, onFootprintChange])

  useEffect(() => {
    onAnalysesChange?.(analyses, active)
  }, [analyses, active, onAnalysesChange])

  // Poll while queued or running.
  useEffect(() => {
    if (!active || (active.state !== 'queued' && active.state !== 'running')) return
    const timer = window.setInterval(async () => {
      try {
        const updated = await api<Analysis>(`/analyses/${active.id}`)
        setActive(updated)
        setAnalyses(prev => prev.map(a => (a.id === updated.id ? updated : a)))
        if (updated.state !== 'queued' && updated.state !== 'running') {
          void api<ImageryHistoryResponse>(`/farms/${farm.id}/imagery-history`)
            .then(h => {
              if (activeFarmIdRef.current === farm.id) setHistory(h)
            })
            .catch(() => {})
        }
      } catch (e) {
        setError((e as Error).message)
      }
    }, 1200)
    return () => window.clearInterval(timer)
  }, [active?.id, active?.state, farm.id])

  // Fetch inspection grid for the selected layer once ready.
  useEffect(() => {
    const gridUrl = activeLayer?.grid_url || active?.layers?.grid_url
    setGrid(null)
    setSpot(null)
    if (!gridUrl) {
      return
    }
    let cancelled = false
    api<AnalysisGrid>(gridUrl.replace(/^\/api/, ''))
      .then(g => {
        if (cancelled) return
        setGrid(g)
        const vals = g.values || g.ndvi
        const firstValid = g.status.findIndex(s => s === STATUS_VALID)
        const idx = firstValid >= 0 ? firstValid : g.status.findIndex(s => s !== 0)
        if (idx >= 0) {
          const row = Math.floor(idx / g.width)
          const col = idx % g.width
          setSpot({
            row,
            col,
            value: vals[idx],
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
  }, [active?.id, activeLayer?.grid_url, active?.layers?.grid_url])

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
        ...(includeHlsFallback ? { include_hls_fallback: true } : {}),
      })
      setActive(created)
      setAnalyses(prev => [created, ...prev.filter(a => a.id !== created.id)])
      void api<ImageryHistoryResponse>(`/farms/${farm.id}/imagery-history`).then(setHistory).catch(() => {})
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function searchScenes() {
    searchAbortRef.current?.abort()
    const controller = new AbortController()
    searchAbortRef.current = controller
    const seq = ++searchSeqRef.current
    const reqFarmId = farm.id

    setSearchingScenes(true)
    setSearchError('')
    try {
      const res = await api<SceneSearchResponse>(
        `/farms/${reqFarmId}/scenes/search`,
        'POST',
        {
          season_id: seasonId || null,
          start_date: startDate,
          end_date: endDate,
        },
        controller.signal
      )
      if (seq !== searchSeqRef.current || activeFarmIdRef.current !== reqFarmId) return
      setScenes(res.items)
      setSearchTruncated(Boolean(res.truncated))
      setSearchPerformed(true)
      const hist = await api<ImageryHistoryResponse>(`/farms/${reqFarmId}/imagery-history`, 'GET', undefined, controller.signal).catch(() => null)
      if (hist && seq === searchSeqRef.current && activeFarmIdRef.current === reqFarmId) {
        setHistory(hist)
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      if (seq === searchSeqRef.current && activeFarmIdRef.current === reqFarmId) {
        setSearchError((e as Error).message)
      }
    } finally {
      if (seq === searchSeqRef.current && activeFarmIdRef.current === reqFarmId) {
        setSearchingScenes(false)
      }
    }
  }

  async function analyseSelectedScene(item: {
    provider: string
    product: string
    scene_id: string
    acquired_at: string
  }) {
    setSubmitting(true)
    setError('')
    const obsDay = item.acquired_at.slice(0, 10)
    try {
      const created = await api<Analysis>(`/farms/${farm.id}/analyses`, 'POST', {
        season_id: seasonId || null,
        start_date: obsDay,
        end_date: obsDay,
        ...(includeHlsFallback ? { include_hls_fallback: true } : {}),
        selected_scene: {
          provider: 'earth-search',
          product: 'sentinel-2-l2a',
          scene_id: item.scene_id,
        },
      })
      setActive(created)
      setAnalyses(prev => [created, ...prev.filter(a => a.id !== created.id)])
      const hist = await api<ImageryHistoryResponse>(`/farms/${farm.id}/imagery-history`).catch(() => null)
      if (hist) setHistory(hist)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function openHistoryAnalysis(analysisId: string) {
    setError('')
    const cached = analyses.find(a => a.id === analysisId)
    if (cached) setActive(cached)
    try {
      const full = await api<Analysis>(`/analyses/${analysisId}`)
      setActive(full)
      setAnalyses(prev => (prev.some(a => a.id === full.id) ? prev.map(a => (a.id === full.id ? full : a)) : [full, ...prev]))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function toggleFootprint(sceneId: string, geometry: SceneSearchItem['footprint']) {
    if (!onFootprintChange) return
    if (footprint?.sceneId === sceneId) {
      onFootprintChange(null)
    } else if (geometry) {
      onFootprintChange({ sceneId, geometry })
    }
  }

  function selectSpot(row: number, col: number) {
    if (!grid) return
    const idx = row * grid.width + col
    const st = grid.status[idx]
    const vals = grid.values || grid.ndvi
    setSpot({
      row,
      col,
      value: vals[idx],
      status: st,
      label: grid.status_labels[String(st)] || 'Unknown',
    })
  }

  function jumpToExtreme(kind: 'min' | 'max') {
    if (!grid) return
    const vals = grid.values || grid.ndvi
    let bestIdx = -1
    let bestVal = kind === 'min' ? Infinity : -Infinity
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i]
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

  const currentLayerKey = activeLayer?.layer_key || 'ndvi'
  const currentSourceKind = activeLayer?.source || 'sentinel-2'
  const primarySource =
    active?.sources?.find(s =>
      currentSourceKind === 'sentinel-1'
        ? s.product === 'sentinel-1-rtc'
        : currentSourceKind === 'hls-landsat'
          ? s.product.startsWith('hls') || s.product.startsWith('landsat')
          : s.product === 'sentinel-2-l2a'
    ) || active?.sources?.[0]
  const usablePct = active ? Math.round(active.coverage_fraction * 100) : 0
  const unknownPct = 100 - usablePct
  const spotMeta = spot?.status === STATUS_VALID && spot.value !== null ? describeReading(spot.value, currentLayerKey) : null
  const layerStats = activeLayer?.stats || active?.ndvi_stats
  const sourceEntries = Object.entries(active?.sources_status || {}) as [string, SourceEvaluation][]
  const contributingSources =
    active?.contributing_sources ??
    sourceEntries
      .filter(([, info]) => info.status === 'ready' || info.status === 'partial')
      .map(([key]) => key)
  const excludedSources =
    active?.excluded_sources ??
    sourceEntries
      .filter(([, info]) => info.status !== 'ready' && info.status !== 'partial')
      .map(([source, info]) => ({
        source,
        status: info.status,
        reason: info.reason || '',
        note: info.note || '',
      }))
  const layerObservedAt = activeLayer?.observed_at || primarySource?.observed_at
  const layerCoveragePct =
    activeLayer?.coverage_fraction != null
      ? Math.round(activeLayer.coverage_fraction * 100)
      : usablePct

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
        <button
          type="button"
          className="secondary"
          disabled={searchingScenes}
          onClick={() => void searchScenes()}
        >
          <Search size={17} />
          {searchingScenes ? 'Searching scenes…' : 'Search scenes'}
        </button>
        <label className="sat-overlay-toggle" style={{ flexBasis: '100%' }}>
          <input
            type="checkbox"
            checked={includeHlsFallback}
            onChange={e => setIncludeHlsFallback(e.target.checked)}
          />
          Check free 30 m HLS / Landsat backup if Sentinel-2 is cloudy
        </label>
      </form>

      <section className="sat-scene-picker" aria-label="Choose satellite image">
        <div className="sat-scene-picker-head">
          <div>
            <h3>Choose satellite image</h3>
            <p className="hint">
              Search available Sentinel-2 passes for the date range above, inspect footprints on the map, or analyse a chosen image.
            </p>
          </div>
          {footprint?.geometry && (
            <button
              type="button"
              className="secondary"
              onClick={() => onFootprintChange?.(null)}
            >
              Hide footprint
            </button>
          )}
        </div>

        {searchError && (
          <p role="alert" className="error">
            {searchError}
          </p>
        )}

        {searchTruncated && (
          <p className="map-note" role="status">
            Search results reached the page limit and were truncated. Narrow the date window to inspect additional passes.
          </p>
        )}

        {searchPerformed && !searchingScenes && scenes.length === 0 && !searchError && (
          <p className="hint">No Sentinel-2 scenes matched {startDate} to {endDate}.</p>
        )}

        {!!scenes.length && (
          <ul className="sat-scene-list">
            {scenes.map(item => {
              const isShowingFp = footprint?.sceneId === item.scene_id
              const isAnalysed = item.analysis_status === 'ready' || item.analysis_status === 'partial'
              const cloudTxt =
                item.cloud_cover != null ? `${Math.round(item.cloud_cover)}%` : 'unknown'
              return (
                <li key={item.scene_id} className="sat-scene-card">
                  <div className="sat-scene-meta">
                    <strong>
                      {item.product.toUpperCase()} · {formatDate(item.acquired_at)}
                    </strong>
                    <small>
                      Resolution: {item.native_resolution_m} m ·{' '}
                      <span>Cloud across the satellite scene: {cloudTxt}</span>
                    </small>
                    <small className="sat-scene-id">Scene: {item.scene_id}</small>
                    <div className="sat-scene-badges">
                      {isAnalysed ? (
                        <span className="sat-status-pill sat-status-ready">
                          Already analysed (v{item.existing_boundary_version}) ·{' '}
                          {item.usable_coverage_fraction != null
                            ? `${Math.round(item.usable_coverage_fraction * 100)}% usable farm coverage`
                            : 'coverage calculated'}
                        </span>
                      ) : item.analysis_status === 'queued' || item.analysis_status === 'running' ? (
                        <span className="sat-status-pill sat-status-partial">Processing on active outline…</span>
                      ) : item.analysis_status === 'no_data' ? (
                        <span className="sat-status-pill sat-status-no_data">Already checked · No usable data</span>
                      ) : item.analysis_status === 'failed' ? (
                        <span className="sat-status-pill sat-status-failed">Previous attempt failed</span>
                      ) : (
                        <span className="sat-status-pill">Not analysed for this farm</span>
                      )}
                    </div>
                  </div>
                  <div className="sat-scene-actions">
                    {item.footprint && (
                      <button
                        type="button"
                        className="secondary"
                        aria-pressed={isShowingFp}
                        onClick={() => toggleFootprint(item.scene_id, item.footprint)}
                      >
                        <MapIcon size={15} aria-hidden="true" />{' '}
                        {isShowingFp ? 'Hide footprint' : 'Show footprint'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void analyseSelectedScene(item)}
                    >
                      <Satellite size={15} aria-hidden="true" /> Analyse this image
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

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
                {primarySource?.provider ||
                  (currentSourceKind === 'sentinel-1' || currentSourceKind === 'hls-landsat'
                    ? 'planetary-computer'
                    : 'earth-search')}{' '}
                ·{' '}
                {currentSourceKind === 'sentinel-1'
                  ? 'Sentinel-1 RTC'
                  : currentSourceKind === 'hls-landsat'
                    ? (primarySource?.product || 'HLS / Landsat 30 m')
                    : 'Sentinel-2 L2A'}{' '}
                · {activeLayer?.native_resolution_m || active.layers.resolution_m} m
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
              <span className="eyebrow">{currentLayerKey.startsWith('radar') ? 'RADAR SIGNAL' : 'MEASUREMENT'}</span>
              <strong>
                {layerStats?.median != null
                  ? `${layerStats.median.toFixed(2)}${currentLayerKey.startsWith('radar') ? ' dB' : ''} median`
                  : '—'}
              </strong>
              <small>
                {activeLayer ? `${activeLayer.label} · ` : ''}
                Range{' '}
                {layerStats?.min != null && layerStats?.max != null
                  ? `${layerStats.min.toFixed(2)} to ${layerStats.max.toFixed(2)}`
                  : '—'}
              </small>
            </div>
          </div>

          <div className="sat-workspace">
            <div>
              <div className="sat-toolbar">
                <div className="sat-layer-controls">
                  <BasemapSwitch basemap={basemap} onChange={setBasemap} ariaLabel="Background map" />

                  <div className="sat-overlay-controls" role="group" aria-label="Crop-analysis overlay controls">
                    <label className="sat-overlay-toggle">
                      <input
                        type="checkbox"
                        checked={overlayVisible}
                        onChange={e => setOverlayVisible(e.target.checked)}
                      />
                      Show overlay
                    </label>
                    <label className="sat-opacity-control">
                      Overlay opacity <span>{Math.round(overlayOpacity * 100)}%</span>
                      <input
                        type="range"
                        aria-label="Overlay opacity"
                        min={10}
                        max={100}
                        step={5}
                        value={Math.round(overlayOpacity * 100)}
                        disabled={!overlayVisible}
                        onChange={e => setOverlayOpacity(Number(e.target.value) / 100)}
                      />
                    </label>
                  </div>
                </div>

                <div className="sat-mode-group" role="group" aria-label="Satellite map view">
                  {active.layers?.visible_url && (
                    <button
                      type="button"
                      aria-pressed={mode === 'visible'}
                      onClick={() => setMode('visible')}
                    >
                      <Eye size={15} /> Visible
                    </button>
                  )}
                  {(active.layers?.visible_url || baselineCompareOptions.length > 0) && (
                    <button
                      type="button"
                      aria-pressed={mode === 'compare'}
                      onClick={() => setMode('compare')}
                    >
                      <Layers size={15} /> Compare
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={mode === 'inspect'}
                    onClick={() => setMode('inspect')}
                  >
                    <Search size={15} /> Inspect
                  </button>
                </div>
                {mode === 'compare' && baselineCompareOptions.length > 0 && (
                  <div className="sat-layer-select">
                    <label htmlFor="sat-compare-left">Compare against</label>
                    <select
                      id="sat-compare-left"
                      value={compareLeftId}
                      onChange={e => setCompareLeftId(e.target.value)}
                    >
                      {active.layers?.visible_url && <option value="visible">Visible (natural colour)</option>}
                      {baselineCompareOptions.map(b => (
                        <option key={b.id} value={b.id}>
                          Baseline NDVI ({formatDate(b.sources?.find(s => s.product === 'sentinel-2-l2a')?.observed_at || b.end_date)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {availableLayers.length > 1 && (
                  <div className="sat-layer-select">
                    <label htmlFor="sat-layer-select">Layer</label>
                    <select
                      id="sat-layer-select"
                      value={currentLayerKey}
                      onChange={e => setSelectedLayerKey(e.target.value)}
                    >
                      {availableLayers.map(layer => (
                        <option key={layer.layer_key} value={layer.layer_key}>
                          {layer.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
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

              <div className="sat-layer-meta" aria-label="Selected overlay details">
                <span>
                  <strong>Source:</strong> {SOURCE_TITLES[currentSourceKind] || currentSourceKind}
                </span>
                <span>
                  <strong>Observed:</strong> {formatDate(layerObservedAt)}
                </span>
                <span>
                  <strong>Resolution:</strong> {activeLayer?.native_resolution_m || active.layers.resolution_m} m
                </span>
                <span>
                  <strong>Valid pixels:</strong> {layerCoveragePct}%
                </span>
                <p className="hint">
                  {activeLayer?.quality_note ||
                    'Cloudy, shadowed, and invalid pixels appear in gray (#96a39b) and are never shown as healthy crops.'}
                </p>
              </div>

              <SatelliteStage
                analysis={active}
                activeLayer={activeLayer}
                boundary={analysedBoundary}
                grid={grid}
                mode={mode}
                basemap={basemap}
                leftLayerUrl={leftLayerUrl}
                leftBoundsRaw={leftBoundsRaw}
                leftBadgeLabel={leftBadgeLabel}
                overlayVisible={overlayVisible}
                overlayOpacity={overlayOpacity}
                footprint={footprint}
                onHideFootprint={onFootprintChange ? () => onFootprintChange(null) : undefined}
                spot={spot}
                onSelectSpot={selectSpot}
              />

              <div className="sat-legend" aria-label="Greenness and coverage legend">
                {currentLayerKey.startsWith('radar') ? (
                  <>
                    <span><i style={{ background: '#2e365c' }} /> Low backscatter</span>
                    <span><i style={{ background: '#589e92' }} /> Moderate structure</span>
                    <span><i style={{ background: '#d6b056' }} /> Elevated backscatter</span>
                    <span><i style={{ background: '#c4543e' }} /> Strong / change</span>
                    <span><i style={{ background: '#96a39b' }} /> Invalid / outside</span>
                  </>
                ) : currentLayerKey === 'ndwi' || currentLayerKey === 'ndmi' ? (
                  <>
                    <span><i style={{ background: '#175994' }} /> High moisture / water</span>
                    <span><i style={{ background: '#389ab2' }} /> Moist canopy</span>
                    <span><i style={{ background: '#98ccb3' }} /> Moderate</span>
                    <span><i style={{ background: '#c68048' }} /> Dry / bare soil</span>
                    <span><i style={{ background: '#96a39b' }} /> Cloud / unknown (excluded)</span>
                  </>
                ) : (
                  <>
                    <span><i style={{ background: '#0d5232' }} /> Dense green (&gt; 0.6)</span>
                    <span><i style={{ background: '#3c9658' }} /> Moderate (0.3–0.6)</span>
                    <span><i style={{ background: '#d8b25c' }} /> Sparse / soil (0.0–0.3)</span>
                    <span><i style={{ background: '#5a7d9a' }} /> Very low / water (&lt; 0.0)</span>
                    <span><i style={{ background: '#96a39b' }} /> Cloud / unknown (excluded)</span>
                  </>
                )}
              </div>
            </div>

            <aside className="sat-inspector">
              <h3>Selected spot</h3>
              {!spot ? (
                <p className="hint">Click or tap inside the field outline to read a pixel.</p>
              ) : spotMeta && spot.value !== null ? (
                <div className="sat-spot-card">
                  <div className="sat-spot-head">
                    <strong>{spot.value.toFixed(2)}{spotMeta.unit}</strong>
                    <span>{spotMeta.label}</span>
                  </div>
                  <p>{spotMeta.detail}</p>
                  {layerStats?.median != null && (
                    <small>
                      Layer median is {layerStats.median.toFixed(2)}{spotMeta.unit} · native{' '}
                      {activeLayer?.native_resolution_m || 10} m (row {spot.row + 1}, col{' '}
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
                    No reliable ground measurement was recorded at this point. It is excluded from
                    field statistics.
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

          {(!!contributingSources.length || !!excludedSources.length) && (
            <div className="sat-provenance-banner" aria-label="Source contribution summary">
              <p>
                <strong>Contributing satellites:</strong>{' '}
                {contributingSources.length
                  ? contributingSources.map(s => SOURCE_TITLES[s] || s).join(', ')
                  : 'None verified for this window'}
              </p>
              {!!excludedSources.length && (
                <p>
                  <strong>Excluded from analysis:</strong>{' '}
                  {excludedSources
                    .map(item => `${SOURCE_TITLES[item.source] || item.source} (${item.note || item.reason || item.status})`)
                    .join(' · ')}
                </p>
              )}
              {active.four_source_combined === false && (
                <p className="hint">
                  Four-source fusion is inactive: only verified, free, accessible sources contributed to
                  these measurements.
                </p>
              )}
            </div>
          )}

          {!!sourceEntries.length && (
            <div className="sat-sources-grid" aria-label="Satellite source availability">
              {sourceEntries.map(([key, info]) => (
                <div key={key} className="sat-source-card">
                  <div className="sat-source-head">
                    <strong>{SOURCE_TITLES[key] || key}</strong>
                    <span className={`sat-status-pill sat-status-${info.status}`}>
                      <span aria-hidden="true">
                        {info.status === 'ready' ? '✓' : info.status === 'partial' ? '◐' : info.status === 'failed' ? '!' : '⊘'}
                      </span>{' '}
                      <span>{STATUS_TEXT[info.status] || info.status}</span>
                    </span>
                  </div>
                  <p>{info.pair_note || info.note || 'Checked for this date window.'}</p>
                  {info.observed_at && (
                    <small>Observed {formatDate(info.observed_at)} · {info.resolution_m ?? '—'} m</small>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {history && (history.analyses.length > 0 || history.discovered_scenes.length > 0) && (
        <section className="sat-history-panel" aria-labelledby="imagery-history-heading">
          <div className="sat-scene-picker-head">
            <div>
              <h3 id="imagery-history-heading">Imagery history</h3>
              <p className="hint">
                Completed analyses retain their original saved boundary version separately from newly discovered catalog scenes.
              </p>
            </div>
          </div>

          {history.analyses.length > 0 && (
            <div className="sat-history-table-wrap">
              <h4 className="sat-history-subhead">Analysed imagery</h4>
              <table className="sat-history-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Source</th>
                    <th>Analysis status</th>
                    <th>Usable farm coverage</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {history.analyses.map(row => (
                    <tr key={row.id} className={active?.id === row.id ? 'is-active-row' : ''}>
                      <td>{formatDate(row.observed_at || row.end_date)}</td>
                      <td>
                        <span>{row.product}</span>{' '}
                        <small>(v{row.boundary_version})</small>
                      </td>
                      <td>{row.state === 'no_data' ? 'No data' : row.state}</td>
                      <td>
                        {row.usable_coverage_fraction != null
                          ? `${Math.round(row.usable_coverage_fraction * 100)}%`
                          : '—'}
                      </td>
                      <td>
                        {row.state === 'queued' || row.state === 'running' ? (
                          <span>Processing…</span>
                        ) : row.state === 'failed' ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() =>
                              row.target_scene_id
                                ? void analyseSelectedScene({
                                    provider: 'earth-search',
                                    product: 'sentinel-2-l2a',
                                    scene_id: row.target_scene_id,
                                    acquired_at: row.observed_at || row.end_date,
                                  })
                                : void requestImage()
                            }
                          >
                            Retry
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void openHistoryAnalysis(row.id)}
                          >
                            Open result
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {history.discovered_scenes.some(d => d.analysis_status === 'not_analysed') && (
            <div className="sat-history-table-wrap">
              <h4 className="sat-history-subhead">Discovered scenes (not analysed)</h4>
              <table className="sat-history-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Source</th>
                    <th>Analysis status</th>
                    <th>Usable farm coverage</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {history.discovered_scenes
                    .filter(d => d.analysis_status === 'not_analysed')
                    .map(d => (
                      <tr key={`${d.boundary_version}-${d.scene_id}`}>
                        <td>{formatDate(d.acquired_at)}</td>
                        <td>
                          <span>{d.product}</span>{' '}
                          <small>(v{d.boundary_version})</small>
                        </td>
                        <td>Not analysed</td>
                        <td>—</td>
                        <td>
                          <div className="sat-history-actions">
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => void analyseSelectedScene(d)}
                            >
                              Analyse
                            </button>
                            {d.footprint && (
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => toggleFootprint(d.scene_id, d.footprint)}
                              >
                                {footprint?.sceneId === d.scene_id ? 'Hide footprint' : 'Show footprint'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  )
}
