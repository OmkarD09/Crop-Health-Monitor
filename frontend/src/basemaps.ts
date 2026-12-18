import L from 'leaflet'

export type BasemapId = 'street' | 'satellite'

export type BasemapSpec = {
  id: BasemapId
  label: string
  url: string
  attribution: string
  maxZoom: number
  maxNativeZoom?: number
  unavailableNote: string
}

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
    url:
      import.meta.env.VITE_SAT_TILE_URL ||
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19,
    maxNativeZoom: 18,
    unavailableNote:
      'Satellite background imagery could not load right now. Switch to Street view or enter coordinates.',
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
