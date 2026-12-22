import type { Point } from '../api'

export type LandAreaUnit = 'hectare_are' | 'guntha' | 'acre'

export type LandRecordMeta = {
  district: string
  taluka: string
  village: string
  gatSurveyNo: string
  khata8aNo: string
  ferfarNo: string
  areaUnit: LandAreaUnit
  /** Primary value: Hectares for hectare_are, Guntha for guntha, Acres for acre */
  declaredPrimary: string
  /** Secondary value: Are (0–99) when areaUnit === 'hectare_are' */
  declaredAre: string
  updatedAt: string
}

export const EMPTY_LAND_RECORD: LandRecordMeta = {
  district: '',
  taluka: '',
  village: '',
  gatSurveyNo: '',
  khata8aNo: '',
  ferfarNo: '',
  areaUnit: 'hectare_are',
  declaredPrimary: '',
  declaredAre: '',
  updatedAt: '',
}

export const OFFICIAL_PORTALS = [
  {
    label: 'Mahabhulekh (7/12, 8A, Ferfar)',
    url: 'https://bhulekh.mahabhumi.gov.in/',
    note: 'Official Maharashtra portal for textual extracts (CAPTCHA-protected; manual lookup).',
  },
  {
    label: 'Maha Bhunaksha (Cadastral Map)',
    url: 'https://mahabhunakasha.mahabhumi.gov.in/',
    note: 'Official village plot layout map viewer for locating your Gat / Survey number.',
  },
  {
    label: 'Maharashtra AgriStack Farmer Registry',
    url: 'https://mhfr.agristack.gov.in/',
    note: 'Official consent-based 11-digit Farmer ID registry (API requires partner onboarding).',
  },
] as const

export function declaredAreaToM2(record: LandRecordMeta): number | null {
  const p = Number(record.declaredPrimary)
  if (!Number.isFinite(p) || p < 0) return null

  if (record.areaUnit === 'hectare_are') {
    const are = record.declaredAre.trim() ? Number(record.declaredAre) : 0
    if (!Number.isFinite(are) || are < 0) return null
    const totalHa = p + are / 100
    return totalHa > 0 ? totalHa * 10000 : null
  }
  if (record.areaUnit === 'guntha') {
    // 1 Guntha = 1 Are = 101.17 m² (standard Maharashtra revenue conversion: 40 guntha = 1 acre)
    return p > 0 ? p * (4046.8564224 / 40) : null
  }
  return p > 0 ? p * 4046.8564224 : null
}

export function formatMaharashtraArea(areaM2: number): {
  acres: string
  hectares: string
  guntha: string
  hectareAre: string
} {
  const safe = Math.max(0, areaM2)
  const ha = safe / 10000
  const wholeHa = Math.floor(ha)
  const remAre = Math.round((ha - wholeHa) * 100)
  const adjHa = remAre === 100 ? wholeHa + 1 : wholeHa
  const adjAre = remAre === 100 ? 0 : remAre
  const ac = safe / 4046.8564224
  return {
    acres: ac.toFixed(2),
    hectares: ha.toFixed(2),
    guntha: (ac * 40).toFixed(1),
    hectareAre: `${adjHa} Ha ${String(adjAre).padStart(2, '0')} R`,
  }
}

export function compareDeclaredArea(
  drawnM2: number,
  declaredM2: number,
  lang: 'en' | 'mr' | 'hi' = 'en'
): {
  status: 'match' | 'warn' | 'mismatch'
  deltaPct: number
  message: string
} {
  const deltaPct = ((drawnM2 - declaredM2) / declaredM2) * 100
  const abs = Math.abs(deltaPct)
  const dirEn = deltaPct > 0 ? 'larger' : 'smaller'
  const dirMr = deltaPct > 0 ? 'मोठे' : 'लहान'
  const dirHi = deltaPct > 0 ? 'बड़ा' : 'छोटा'
  if (abs <= 7) {
    if (lang === 'mr')
      return { status: 'match', deltaPct, message: `जुळणी योग्य: आखलेली सीमा ७/१२ क्षेत्रापासून ${abs.toFixed(1)}% च्या आत आहे.` }
    if (lang === 'hi')
      return { status: 'match', deltaPct, message: `सही मिलान: बनाई गई सीमा 7/12 क्षेत्र से ${abs.toFixed(1)}% के भीतर है।` }
    return {
      status: 'match',
      deltaPct,
      message: `Close match: drawn boundary is within ${abs.toFixed(1)}% of your recorded 7/12 area.`,
    }
  }
  if (abs <= 20) {
    if (lang === 'mr')
      return { status: 'warn', deltaPct, message: `आखलेली सीमा ७/१२ क्षेत्रापेक्षा ${abs.toFixed(1)}% ${dirMr} आहे. बांध किंवा पोटहिस्सा तपासा.` }
    if (lang === 'hi')
      return { status: 'warn', deltaPct, message: `बनाई गई सीमा 7/12 क्षेत्र से ${abs.toFixed(1)}% ${dirHi} है। मेड़ या उप-विभाजन जाँचें।` }
    return {
      status: 'warn',
      deltaPct,
      message: `Drawn boundary is ${abs.toFixed(1)}% ${dirEn} than your recorded 7/12 area. Check bund corners or sub-divisions.`,
    }
  }
  if (lang === 'mr')
    return { status: 'mismatch', deltaPct, message: `आखलेली सीमा ७/१२ क्षेत्रापेक्षा ${abs.toFixed(1)}% ${dirMr} आहे. गट/सर्वे क्रमांक व कोपरे काळजीपूर्वक तपासा.` }
  if (lang === 'hi')
    return { status: 'mismatch', deltaPct, message: `बनाई गई सीमा 7/12 क्षेत्र से ${abs.toFixed(1)}% ${dirHi} है। गट/सर्वे नंबर और कोने जाँचें।` }
  return {
    status: 'mismatch',
    deltaPct,
    message: `Drawn boundary is ${abs.toFixed(1)}% ${dirEn} than your recorded 7/12 area. Verify Gat / Survey number and plot corners carefully.`,
  }
}

function cleanRing(raw: unknown): Point[] | null {
  if (!Array.isArray(raw)) return null
  const pts: Point[] = []
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 2) continue
    const lon = Number(item[0])
    const lat = Number(item[1])
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    if (Math.abs(lon) > 180 || Math.abs(lat) > 90) continue
    pts.push([Number(lon.toFixed(7)), Number(lat.toFixed(7))])
  }
  if (pts.length > 1) {
    const first = pts[0]
    const last = pts[pts.length - 1]
    if (first[0] === last[0] && first[1] === last[1]) pts.pop()
  }
  if (pts.length < 3) return null
  if (pts.length > 1000) return pts.slice(0, 1000)
  return pts
}

function extractGeoJsonPolygon(obj: unknown): Point[] | null {
  if (!obj || typeof obj !== 'object') return null
  const rec = obj as Record<string, unknown>
  if (rec.type === 'FeatureCollection' && Array.isArray(rec.features)) {
    for (const f of rec.features) {
      const found = extractGeoJsonPolygon(f)
      if (found) return found
    }
    return null
  }
  if (rec.type === 'Feature') {
    return extractGeoJsonPolygon(rec.geometry)
  }
  if (rec.type === 'Polygon' && Array.isArray(rec.coordinates) && rec.coordinates.length > 0) {
    return cleanRing(rec.coordinates[0])
  }
  if (rec.type === 'MultiPolygon' && Array.isArray(rec.coordinates)) {
    let best: Point[] | null = null
    for (const poly of rec.coordinates) {
      if (Array.isArray(poly) && poly.length > 0) {
        const ring = cleanRing(poly[0])
        if (ring && (!best || ring.length > best.length)) best = ring
      }
    }
    return best
  }
  return null
}

function extractKmlPolygon(text: string): Point[] | null {
  const parser = new DOMParser()
  const doc = parser.parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) return null
  const coordNodes = Array.from(doc.getElementsByTagName('coordinates'))
  let best: Point[] | null = null
  for (const node of coordNodes) {
    const raw = (node.textContent || '').trim()
    if (!raw) continue
    const pairs = raw
      .split(/\s+/)
      .map(token => token.split(','))
      .filter(parts => parts.length >= 2)
      .map(([lonStr, latStr]) => [Number(lonStr), Number(latStr)])
    const ring = cleanRing(pairs)
    if (ring && (!best || ring.length > best.length)) best = ring
  }
  return best
}

export async function parseBoundaryFile(file: File): Promise<{ points: Point[]; sourceName: string }> {
  const maxBytes = 2 * 1024 * 1024
  if (file.size > maxBytes) {
    throw new Error('Boundary file is too large (max 2 MB).')
  }
  const text = await file.text()
  const lower = file.name.toLowerCase()

  let points: Point[] | null = null
  if (lower.endsWith('.kml') || text.trimStart().startsWith('<?xml') || text.includes('<kml')) {
    points = extractKmlPolygon(text)
  } else {
    try {
      const parsed = JSON.parse(text) as unknown
      points = extractGeoJsonPolygon(parsed)
    } catch {
      throw new Error('Could not parse file as GeoJSON or KML. Upload a valid .geojson, .json, or .kml polygon.')
    }
  }

  if (!points || points.length < 3) {
    throw new Error('No valid polygon with at least 3 corners was found in that file.')
  }
  return { points, sourceName: file.name }
}

export function downloadBoundaryGeoJson(
  farmName: string,
  points: Point[],
  properties: Record<string, string | number | null | undefined> = {}
): void {
  if (points.length < 3) return
  const first = points[0]
  const last = points[points.length - 1]
  const closed = first[0] === last[0] && first[1] === last[1] ? points : [...points, first]
  const feature = {
    type: 'Feature',
    properties: { name: farmName, ...properties },
    geometry: {
      type: 'Polygon',
      coordinates: [closed],
    },
  }
  const blob = new Blob([JSON.stringify(feature, null, 2)], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const slug = farmName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'field-boundary'
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug}.geojson`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
