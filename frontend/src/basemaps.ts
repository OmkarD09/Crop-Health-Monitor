import L from 'leaflet'

export type BasemapId = 'street' | 'satellite' | 'hybrid'

export type BasemapSpec = {
  id: BasemapId
  label: string
  url: string
  labelsUrl?: string
  attribution: string
  maxZoom: number
  maxNativeZoom?: number
  unavailableNote: string
}

const ESRI_SAT_URL =
  import.meta.env.VITE_SAT_TILE_URL ||
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const ESRI_LABELS_URL =
  import.meta.env.VITE_SAT_LABELS_URL ||
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'

export const BASEMAPS: Record<BasemapId, BasemapSpec> = {
  street: {
    id: 'street',
    label: 'Street',
    url: import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    maxNativeZoom: 19,
    unavailableNote: 'Street map tiles could not load.',
  },
  satellite: {
    id: 'satellite',
    label: 'Satellite',
    url: ESRI_SAT_URL,
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
    maxNativeZoom: 18,
    unavailableNote:
      'Satellite background imagery could not load right now. Switch to Street view or enter coordinates.',
  },
  hybrid: {
    id: 'hybrid',
    label: 'Satellite + Labels',
    url: ESRI_SAT_URL,
    labelsUrl: ESRI_LABELS_URL,
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, World Boundaries and Places',
    maxZoom: 19,
    maxNativeZoom: 18,
    unavailableNote:
      'Satellite + Labels imagery could not load right now. Switch to Street view or enter coordinates.',
  },
}

export function createBasemapLayer(id: BasemapId): L.TileLayer {
  const spec = BASEMAPS[id]
  return L.tileLayer(spec.url, {
    maxZoom: spec.maxZoom,
    maxNativeZoom: spec.maxNativeZoom,
    attribution: spec.attribution,
  })
}

export function mountBasemap(
  map: L.Map,
  id: BasemapId,
  onTileStatus: (failed: boolean) => void,
  sendToBack = false
): () => void {
  const spec = BASEMAPS[id]
  const baseLayer = createBasemapLayer(id)
  baseLayer.on('tileerror', () => onTileStatus(true))
  baseLayer.on('tileload', () => onTileStatus(false))
  baseLayer.addTo(map)
  if (sendToBack) baseLayer.bringToBack()

  let labelsLayer: L.TileLayer | null = null
  if (spec.labelsUrl) {
    labelsLayer = L.tileLayer(spec.labelsUrl, {
      maxZoom: spec.maxZoom,
      maxNativeZoom: spec.maxNativeZoom,
      attribution: '',
      zIndex: 2,
    }).addTo(map)
  }

  return () => {
    baseLayer.remove()
    labelsLayer?.remove()
  }
}
