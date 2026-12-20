import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { LocateFixed, Maximize2 } from 'lucide-react'
import type { GeoJsonFootprint, Point } from './api'
import { BASEMAPS, mountBasemap, type BasemapId } from './basemaps'
import BasemapSwitch from './BasemapSwitch'
import LocationSearch from './LocationSearch'

export type MapEditMode = 'explore' | 'drawing' | 'editing_corners'
export type SceneFootprintOverlay = {
  sceneId: string
  geometry: GeoJsonFootprint | null
}

type Props = {
  points: Point[]
  editable?: boolean
  mode?: MapEditMode
  onChange?: (p: Point[]) => void
  footprint?: SceneFootprintOverlay | null
  onHideFootprint?: () => void
}

export default function FarmMap({
  points,
  editable = false,
  mode = 'explore',
  onChange,
  footprint = null,
  onHideFootprint,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const basemapCleanup = useRef<(() => void) | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const footprintLayer = useRef<L.LayerGroup | null>(null)
  const current = useRef({ points, editable, mode, onChange })
  current.current = { points, editable, mode, onChange }

  const [basemap, setBasemap] = useState<BasemapId>('street')
  const [tileError, setTileError] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    if (!container.current) return
    const m = L.map(container.current, {
      scrollWheelZoom: true,
      touchZoom: true,
      dragging: true,
      doubleClickZoom: true,
      zoomControl: false,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    }).setView([20.1, 75.2], 7)
    map.current = m
    L.control.zoom({ position: 'bottomright' }).addTo(m)

    const footprintPane = m.createPane('sceneFootprintPane')
    footprintPane.style.zIndex = '415'
    footprintPane.style.pointerEvents = 'none'
    footprintLayer.current = L.layerGroup().addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (event: L.LeafletMouseEvent) => {
      const c = current.current
      if (c.editable && c.mode === 'drawing' && c.points.length < 1000) {
        c.onChange?.([
          ...c.points,
          [Number(event.latlng.lng.toFixed(7)), Number(event.latlng.lat.toFixed(7))],
        ])
      }
    })
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      basemapCleanup.current?.()
      basemapCleanup.current = null
      m.remove()
      map.current = null
      layer.current = null
      footprintLayer.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    basemapCleanup.current?.()
    setTileError(false)
    basemapCleanup.current = mountBasemap(m, basemap, setTileError, true)
  }, [basemap])

  const fitted = useRef(false)
  useEffect(() => {
    const m = map.current
    const group = layer.current
    if (!m || !group) return
    group.clearLayers()
    const valid = points.filter(
      ([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90
    )
    const latlngs = valid.map(([lon, lat]): L.LatLngTuple => [lat, lon])
    if (latlngs.length >= 3) {
      L.polygon(latlngs, { color: '#146448', weight: 3, fillOpacity: 0.2 }).addTo(group)
    } else if (latlngs.length) {
      L.polyline(latlngs, { color: '#146448' }).addTo(group)
    }
    const allowDrag = Boolean(editable && mode === 'editing_corners')
    latlngs.forEach((ll, i) => {
      const marker = L.marker(ll, {
        draggable: allowDrag,
        icon: L.divIcon({
          className: `corner-marker${allowDrag ? ' editable' : ''}`,
          html: '<span>' + (i + 1) + '</span>',
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        title: 'Corner ' + (i + 1),
      }).addTo(group)
      marker.on('dragend', () => {
        if (current.current.mode !== 'editing_corners') return
        const value = marker.getLatLng()
        const updated = [...current.current.points]
        updated[i] = [Number(value.lng.toFixed(7)), Number(value.lat.toFixed(7))]
        current.current.onChange?.(updated)
      })
    })
    if (latlngs.length >= 3 && !fitted.current) {
      m.fitBounds(L.latLngBounds(latlngs), { padding: [44, 44], maxZoom: 18, animate: false })
      fitted.current = true
    }
  }, [points, editable, mode])

  // Optional satellite scene footprint overlay: never auto-fits camera away from the farm.
  useEffect(() => {
    const group = footprintLayer.current
    if (!group) return
    group.clearLayers()
    if (!footprint?.geometry) return
    L.geoJSON(footprint.geometry as GeoJSON.GeoJsonObject, {
      pane: 'sceneFootprintPane',
      style: {
        color: '#0f4c5c',
        weight: 2.5,
        dashArray: '6 5',
        fillColor: '#0f4c5c',
        fillOpacity: 0.06,
      },
      interactive: false,
    }).addTo(group)
  }, [footprint])
  function fit() {
    if (points.length) {
      map.current?.fitBounds(
        L.latLngBounds(points.map(([lon, lat]) => [lat, lon])),
        { padding: [36, 36], maxZoom: 18, animate: false }
      )
    }
  }

  function locate() {
    setLocationError('')
    if (!navigator.geolocation) {
      setLocationError('Location is unavailable. Search by village name or enter coordinates.')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      p => {
        map.current?.setView([p.coords.latitude, p.coords.longitude], 17, { animate: false })
        setLocating(false)
      },
      () => {
        setLocating(false)
        setLocationError('Location could not be found. Enter coordinates or search a nearby town.')
      },
      { timeout: 10000 }
    )
  }

  const modeHint = !editable
    ? 'Saved field boundary — drag to pan, scroll or pinch to zoom'
    : mode === 'drawing'
      ? 'Corner-adding active — click or tap inside the map to place corners'
      : mode === 'editing_corners'
        ? 'Edit boundary active — drag numbered corners to adjust positions'
        : 'Explore mode — pan, zoom or search freely (clicks will not add corners)'

  return (
    <div className={`map-block gmap-shell ${mode === 'drawing' ? 'gmap-drawing' : ''}`}>
      <div className="gmap-top-bar">
        {editable ? (
          <LocationSearch
            onSelect={place => map.current?.setView([place.lat, place.lon], 16, { animate: false })}
          />
        ) : (
          <span className="gmap-view-pill">Saved outline</span>
        )}
        <BasemapSwitch basemap={basemap} onChange={setBasemap} ariaLabel="Background map layer" />
      </div>

      <div className="gmap-canvas-wrap">
        <div
          className="map-canvas"
          ref={container}
          aria-label={editable ? 'Farm boundary map' : 'Saved farm map'}
        />
        <div className="gmap-bottom-controls">
          {editable && (
            <button type="button" className="gmap-float-btn" onClick={locate} disabled={locating}>
              <LocateFixed size={15} aria-hidden="true" />
              <span>{locating ? 'Locating…' : 'Use my location'}</span>
            </button>
          )}
          {!!points.length && (
            <button type="button" className="gmap-float-btn" onClick={fit}>
              <Maximize2 size={15} aria-hidden="true" />
              <span>Fit boundary</span>
            </button>
          )}
        </div>
      </div>

      <div
        className={`gmap-mode-banner mode-${editable ? mode : 'explore'}`}
        role="status"
        aria-live="polite"
      >
        <span>{modeHint}</span>
      </div>

      {footprint?.geometry && (
        <div className="footprint-banner" role="status">
          <span>
            <i className="footprint-swatch" aria-hidden="true" />
            <strong>Satellite scene footprint</strong> · {footprint.sceneId}
          </span>
          {onHideFootprint && (
            <button type="button" className="text-button" onClick={onHideFootprint}>
              Hide footprint
            </button>
          )}
        </div>
      )}

      {tileError && (
        <p className="map-note" role="status">
          {editable
            ? `${BASEMAPS[basemap].unavailableNote} You can still enter coordinates and review your outline.`
            : `${BASEMAPS[basemap].unavailableNote} Your saved outline is still shown.`}
        </p>
      )}
      {locationError && (
        <p role="alert" className="map-note">
          {locationError}
        </p>
      )}
    </div>
  )
}
