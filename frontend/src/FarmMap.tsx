import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Point } from './api'

type Props = { points: Point[]; editable?: boolean; drawing?: boolean; onChange?: (p: Point[]) => void }
export default function FarmMap({ points, editable = false, drawing = false, onChange }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const current = useRef({ points, drawing, onChange })
  current.current = { points, drawing, onChange }
  const [tileError, setTileError] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    if (!container.current) return
    const m = L.map(container.current, { scrollWheelZoom: false, doubleClickZoom: false,
      zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false })
      .setView([20.1, 75.2], 7)
    map.current = m
    const tiles = L.tileLayer(import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    tiles.on('tileerror', () => setTileError(true))
    tiles.on('tileload', () => setTileError(false))
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (event: L.LeafletMouseEvent) => {
      const c = current.current
      if (c.drawing && c.points.length < 1000) {
        c.onChange?.([...c.points, [Number(event.latlng.lng.toFixed(7)), Number(event.latlng.lat.toFixed(7))]])
      }
    })
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(container.current)
    return () => { observer.disconnect(); m.remove(); map.current = null }
  }, [])

  const fitted = useRef(false)
  useEffect(() => {
    const m = map.current, group = layer.current
    if (!m || !group) return
    group.clearLayers()
    const valid = points.filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90)
    const latlngs = valid.map(([lon, lat]): L.LatLngTuple => [lat, lon])
    if (latlngs.length >= 3) L.polygon(latlngs, { color: '#146448', weight: 3, fillOpacity: .2 }).addTo(group)
    else if (latlngs.length) L.polyline(latlngs, { color: '#146448' }).addTo(group)
    latlngs.forEach((ll, i) => {
      const marker = L.marker(ll, {
        draggable: editable,
        icon: L.divIcon({ className: 'corner-marker', html: '<span>' + (i + 1) + '</span>', iconSize: [28,28], iconAnchor: [14,14] }),
        title: 'Corner ' + (i + 1),
      }).addTo(group)
      marker.on('dragend', () => {
        const value = marker.getLatLng()
        const updated = [...current.current.points]
        updated[i] = [Number(value.lng.toFixed(7)), Number(value.lat.toFixed(7))]
        current.current.onChange?.(updated)
      })
    })
    if (latlngs.length >= 4 && !fitted.current) {
      m.fitBounds(L.latLngBounds(latlngs), { padding: [40,40], maxZoom: 18, animate: false })
      fitted.current = true
    }
  }, [points, editable])

  function fit() {
    if (points.length) map.current?.fitBounds(L.latLngBounds(points.map(([lon, lat]) => [lat, lon])), { padding: [35,35], maxZoom: 18, animate: false })
  }
  function locate() {
    setLocationError('')
    if (!navigator.geolocation) { setLocationError('Location is unavailable. Enter coordinates instead.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(p => {
      map.current?.setView([p.coords.latitude, p.coords.longitude], 17)
      setLocating(false)
    }, () => { setLocating(false); setLocationError('Location could not be found. Enter coordinates or move the map.'); },
    { timeout: 10000 })
  }
  return <div className="map-block">
    <div className="map-canvas" ref={container} aria-label={editable ? 'Farm boundary map' : 'Saved farm map'} />
    <div className="map-tools">
      {editable && <button type="button" className="secondary" onClick={locate} disabled={locating}>{locating ? 'Finding location…' : 'Use my location'}</button>}
      {!!points.length && <button type="button" className="secondary" onClick={fit}>Fit boundary</button>}
      <span>{drawing ? 'Tap the map to add corners' : editable ? 'Drag numbered corners to adjust' : 'Saved field boundary'}</span>
    </div>
    {tileError && <p className="map-note">{editable ? 'The base map could not load. You can still enter coordinates and review your outline.' : 'The base map could not load. Your saved outline is still shown.'}</p>}
    {locationError && <p role="alert" className="map-note">{locationError}</p>}
  </div>
}
