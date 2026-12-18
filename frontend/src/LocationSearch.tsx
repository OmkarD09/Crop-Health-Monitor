import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'

type Place = { name: string; lat: number; lon: number }
const cache = new Map<string, Place[]>()

export default function LocationSearch({ onSelect }: { onSelect: (place: Place) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Place[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function search() {
    const q = query.trim()
    if (q.length < 3) {
      setMessage('Enter at least 3 letters, such as your village and district.')
      return
    }
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setResults([])
    setMessage('')
    const timeout = setTimeout(() => controller.abort(), 12000)
    try {
      let places = cache.get(q.toLocaleLowerCase())
      if (!places) {
        const url = new URL(import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/')
        url.searchParams.set('q', q)
        url.searchParams.set('limit', '5')
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new Error('Search unavailable')
        const data = await response.json()
        if (!Array.isArray(data.features)) throw new Error('Invalid response')
        places = data.features.flatMap(
          (f: { geometry?: { coordinates?: number[] }; properties?: Record<string, unknown> }) => {
            const [lon, lat] = f.geometry?.coordinates || []
            if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
              return []
            const p = f.properties || {}
            const name = [
              ...new Set([p.name, p.city, p.district, p.state, p.country].filter(v => typeof v === 'string' && v)),
            ].join(', ')
            return name ? [{ name, lat, lon }] : []
          }
        )
        if (cache.size >= 50) cache.clear()
        cache.set(q.toLocaleLowerCase(), places!)
      }
      if (request.current !== controller) return
      setResults(places!)
      setMessage(
        places!.length
          ? 'Choose a location below; existing corners will stay intact.'
          : 'No places found. Try the village name with its district or a nearby town.'
      )
    } catch {
      if (request.current === controller)
        setMessage('Search could not connect. Try again, or use “Use my location”.')
    } finally {
      clearTimeout(timeout)
      if (request.current === controller) setBusy(false)
    }
  }

  return (
    <div className="location-search gmap-search-box">
      <div className="location-search-row">
        <label className="sr-only" htmlFor="farm-location-search-input">
          Find your farm location
        </label>
        <input
          id="farm-location-search-input"
          value={query}
          placeholder="Search village, town or landmark"
          maxLength={180}
          onChange={e => {
            request.current?.abort()
            request.current = null
            setBusy(false)
            setQuery(e.target.value)
            setResults([])
            setMessage('')
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void search()
            }
          }}
        />
        {(query || message || !!results.length) && (
          <button
            type="button"
            className="text-button gmap-clear-btn"
            aria-label="Clear search"
            onClick={() => {
              setQuery('')
              setResults([])
              setMessage('')
            }}
          >
            <X size={16} />
          </button>
        )}
        <button type="button" onClick={() => void search()} disabled={busy}>
          <Search size={15} aria-hidden="true" />
          <span>{busy ? 'Searching…' : 'Search'}</span>
        </button>
      </div>
      {(message || !!results.length) && (
        <div className="gmap-search-dropdown">
          {message && (
            <p role="status" className="map-note">
              {message}
            </p>
          )}
          {!!results.length && (
            <ul className="location-results" aria-label="Location results">
              {results.map((place, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      onSelect(place)
                      setResults([])
                      setMessage(`Moved to ${place.name}. Existing corners preserved.`)
                    }}
                  >
                    {place.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <small className="gmap-geocoder-attrib">
            Search: <a href="https://photon.komoot.io" target="_blank" rel="noreferrer">Photon</a> / OSM
          </small>
        </div>
      )}
    </div>
  )
}
