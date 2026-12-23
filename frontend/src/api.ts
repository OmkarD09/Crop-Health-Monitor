export type Lang = 'en' | 'mr' | 'hi'
export type User = {
  id: string
  username: string
  display_name: string
  preferred_language: Lang
  large_text: boolean
  read_aloud: boolean
  alerts_enabled: boolean
  csrf_token: string
}
export type Point = [number, number]
export type Boundary = { type: 'Polygon'; coordinates: Point[][] }
export type Season = { id: string; crop: string; sowing_date: string; end_date: string | null }
export type LandRecordApi = {
  district: string
  taluka: string
  village: string
  gatSurveyNo: string
  khata8aNo: string
  ferfarNo: string
  areaUnit: 'hectare_are' | 'guntha' | 'acre'
  declaredPrimary: string
  declaredAre: string
  updatedAt: string
}
export type Farm = {
  id: string
  name: string
  area_m2: number
  boundary_version: number
  boundary: Boundary
  seasons?: Season[]
  land_record?: LandRecordApi | null
  split_role?: 'evaluation' | 'training' | 'unassigned'
  consent_recorded?: boolean
  consent_note?: string | null
  consented_at?: string | null
}
export type Version = { version: number; area_m2: number; valid_from: string; boundary: Boundary }
export type AnalysisState = 'queued' | 'running' | 'ready' | 'partial' | 'no_data' | 'failed'
export type AnalysisSource = {
  provider: string
  product: string
  scene_id: string | null
  observed_at: string | null
  native_resolution_m: number | null
  crs: string | null
  cloud_cover: number | null
  reason: string | null
}
export type AvailableLayer = {
  layer_key: string
  source: string
  label: string
  native_resolution_m: number
  observed_at?: string | null
  coverage_fraction?: number | null
  quality_note?: string | null
  image_url: string
  grid_url: string
  bounds_wgs84: [[number, number], [number, number]]
  stats: { min: number | null; max: number | null; mean: number | null; median: number | null; valid_fraction?: number }
}
export type SourceEvaluation = {
  source?: string
  status: string
  resolution_m?: number
  reason?: string
  note?: string
  scene_id?: string
  observed_at?: string
  pair_note?: string
  adequacy?: { pure_unmixed_pixels: number; min_required_pixels: number; adequate: boolean }
}
export type GeoJsonFootprint = {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: unknown
}
export type SceneSearchItem = {
  provider: 'earth-search'
  product: 'sentinel-2-l2a'
  scene_id: string
  acquired_at: string
  native_resolution_m: number
  crs: string | null
  cloud_cover: number | null
  footprint: GeoJsonFootprint | null
  analysis_status?: AnalysisState | 'not_analysed'
  existing_analysis_id?: string | null
  existing_boundary_version?: number | null
  usable_coverage_fraction?: number | null
}
export type SceneSearchResponse = {
  farm_id?: string
  boundary_version?: number
  truncated: boolean
  limit_reason: string | null
  pages_fetched: number
  items: SceneSearchItem[]
}
export type DiscoveredSceneHistoryItem = {
  provider: string
  product: string
  scene_id: string
  acquired_at: string
  native_resolution_m: number
  crs: string | null
  cloud_cover: number | null
  footprint: GeoJsonFootprint | null
  boundary_version: number
  first_discovered_at: string
  last_seen_at: string
  analysis_status: AnalysisState | 'not_analysed'
  analysis_id: string | null
  usable_coverage_fraction: number | null
}
export type ImageryHistoryResponse = {
  farm_id: string
  active_boundary_version: number
  discovered_scenes: DiscoveredSceneHistoryItem[]
  analyses: {
    id: string
    boundary_version: number
    season_id: string | null
    start_date: string
    end_date: string
    state: AnalysisState
    target_scene_id: string | null
    primary_scene_id: string | null
    observed_at: string | null
    product: string
    usable_coverage_fraction: number | null
    error: string | null
    created_at: string
  }[]
}
export type Analysis = {
  id: string
  farm_id: string
  boundary_version: number
  season_id: string | null
  start_date: string
  end_date: string
  state: AnalysisState
  algorithm_version: string
  target_scene_id?: string | null
  reused?: boolean
  coverage_fraction: number
  valid_area_m2: number
  unknown_area_m2: number
  field_area_m2: number
  ndvi_stats: { min: number | null; max: number | null; mean: number | null; median: number | null } | null
  sources: AnalysisSource[]
  sources_status?: Record<string, SourceEvaluation>
  contributing_sources?: string[]
  excluded_sources?: { source: string; status: string; reason?: string; note?: string }[]
  four_source_combined?: boolean
  exclusions: Record<string, number> | null
  layers: {
    visible_url: string | null
    ndvi_url: string | null
    grid_url: string | null
    bounds_wgs84: [[number, number], [number, number]]
    resolution_m: number
    crs: string
  } | null
  available_layers?: AvailableLayer[]
  baseline_analysis_id?: string | null
  comparison_summary?: Record<string, unknown>
  advisory: string | null
  error: string | null
  created_at: string
  started_at: string | null
  completed_at: string | null
}
export type ZoneClass = 'check_first' | 'moderate_decline' | 'watch' | 'stable' | 'insufficient_data' | 'possible_water'
export type ZoneItem = {
  id: string
  zone_class: ZoneClass
  label: string
  is_overlay: boolean
  area_m2: number
  geometry: { type: 'MultiPolygon'; coordinates: Point[][][] }
  evidence: {
    patch_number?: number
    sources?: string[]
    latest_date?: string | null
    baseline_date?: string | null
    delta_ndvi_mean?: number | null
    ndvi_latest_mean?: number | null
    ndvi_baseline_mean?: number | null
    radar_delta_db?: number | null
    confidence?: string
    withheld_reason?: string | null
    reason?: string
    next_step?: string
  }
}
export type ZonesPayload = {
  analysis_id: string
  baseline_analysis_id: string | null
  comparison_summary: {
    confidence?: string
    independent_sources?: string[]
    withhold_all?: boolean
    reasons?: string[]
    field_area_m2?: number
    reconciled_total_m2?: number
    water_overlay_m2?: number
    zone_totals_m2?: Record<string, number>
  }
  zones: ZoneItem[]
}
export type InspectionRecord = {
  id: string
  farm_id: string
  analysis_id: string | null
  zone_id: string | null
  visited_at: string
  patch_label: string | null
  findings: string
  condition_tag: string
  follow_up: string | null
  recovery_status: string
  created_at: string
}
export type MlCandidateEval = {
  name: string
  decision: string
  runtime_ms: number
  peak_memory_kb: number
  flagged_pixels: number
  true_positives_vs_rules: number
  false_alarms_vs_rules: number
  misses_vs_rules: number
  agreement_rate: number
  reason: string
}
export type XgboostGate = {
  model: string
  decision: string
  ready: boolean
  counts: { total_visits: number; labeled_visits: number; labeled_farms: number; labeled_seasons: number }
  thresholds: { min_farms: number; min_visits: number; min_seasons: number }
  missing_evidence: string[]
  reason: string
}
export type MlEvalReport = {
  status: string
  valid_pixels: number
  feature_names: string[]
  rule_baseline: { name?: string; decision: string; flagged_pixels: number; reason?: string }
  candidates: MlCandidateEval[]
  xgboost_gate: XgboostGate
  summary: string
}
export type AssistantCandidate = {
  candidate: string
  model: string
  language: 'en' | 'mr' | 'hi'
  status: string
  runtime_ms: number
  decision: string
  reason: string
}
export type AssistantReport = {
  analysis_id: string
  language: 'en' | 'mr' | 'hi'
  question: string | null
  source_used: string
  answer: string
  facts?: { latest_date?: string | null; coverage_pct?: number; farm_name?: string }
  candidates: AssistantCandidate[]
}
export type WeatherDay = {
  date: string
  kind: 'observation' | 'forecast'
  temp_max_c: number | null
  temp_min_c: number | null
  precip_mm: number | null
  et0_mm: number | null
}
export type WeatherSnapshot = {
  farm_id: string
  status: 'available' | 'unavailable'
  cached: boolean
  stale: boolean
  provider: string
  attribution: string
  grid_lat: number
  grid_lon: number
  location_precision_km: number
  fetched_at: string
  units: Record<string, string>
  daily: WeatherDay[]
  error: string | null
}
export type MonitoringStatus = {
  farm_id: string
  last_successful_check: string | null
  latest_check: {
    checked_at: string
    status: 'ok' | 'degraded' | 'offline'
    weather_ok: boolean
    satellite_ok: boolean
    new_alerts_count: number
    downtime_reason: string | null
  } | null
  downtime_active: boolean
  offline_gaps: { checked_at: string; status: string; reason: string }[]
}
export type TimelineEvent = {
  id: string
  raw_id: string
  kind: 'alert' | 'visit' | 'recovery' | 'measurement'
  event_at: string
  title: string
  detail: string
  severity?: string
  scene_id?: string | null
  affected_area_m2?: number
  acknowledged?: boolean
  recovery_status?: string
}
export type FarmTimeline = {
  farm_id: string
  alerts: {
    id: string
    event_type: string
    severity: string
    title: string
    message: string
    scene_id: string | null
    affected_area_m2: number
    observed_at: string | null
    acknowledged: boolean
  }[]
  events: TimelineEvent[]
}
export type AnalysisGrid = {
  layer_key?: string
  source?: string
  label?: string
  width: number
  height: number
  bounds_wgs84: [[number, number], [number, number]]
  pixel_size_m: number
  crs: string
  ndvi: (number | null)[]
  values?: (number | null)[]
  status: number[]
  status_labels: Record<string, string>
}
export type ValidationSample = {
  id: string
  farm_id: string
  season_id: string | null
  analysis_id: string | null
  zone_id: string | null
  inspection_id: string | null
  consent_granted: boolean
  dataset_split: 'evaluation' | 'training'
  sample_group: 'flagged_patch' | 'typical_patch'
  predicted_flagged: boolean
  scene_date: string | null
  visit_date: string
  crop_stage: string | null
  ground_outcome: 'confirmed_issue' | 'no_issue_normal' | 'unknown'
  notes: string | null
  created_at: string
}
export type ValidationReport = {
  release_classification: 'research_prototype' | 'pilot_evaluated'
  effectiveness_claims_open: boolean
  summary: string
  sample_sizes: {
    total_farms: number
    consented_farms: number
    evaluation_designated_farms: number
    training_designated_farms: number
    evaluation_total_samples: number
    evaluation_labeled_samples: number
    evaluation_unknown_excluded: number
    evaluation_flagged_sampled: number
    evaluation_typical_sampled: number
    evaluation_labeled_farms: number
    evaluation_labeled_seasons: number
    training_samples_isolated: number
  }
  thresholds: { min_eval_farms: number; min_eval_labeled: number; min_eval_seasons: number; adequate: boolean }
  confusion_matrix: {
    true_positives: number
    false_alarms: number
    missed_cases: number
    verified_stable: number
    unknown_excluded: number
  }
  rates: {
    false_discovery_rate: number | null
    missed_case_rate: number | null
    sensitivity: number | null
    specificity: number | null
  }
  untested_claims: string[]
  known_limitations: string[]
  laptop_resources: {
    cpu_cores: number
    process_rss_mb: number | null
    process_peak_rss_mb: number | null
    traced_heap_kb: number | null
    traced_peak_kb: number | null
    db_ping_ms: number
    postgis_query_ms: number
    postgis_version: string
    raster_cache_mb: number
    raster_cache_files: number
    disk_free_gb: number | null
    gpu_required: boolean
  }
}

export type HyperspectralLabResult = {
  research_only: boolean
  disclaimer: string
  filename: string
  raster_metadata: {
    width: number
    height: number
    sampled_width: number
    sampled_height: number
    band_count: number
    crs: string | null
    resolution: number[]
    valid_pixels: number
  }
  band_selection: {
    mode: string
    red_band: number
    nir_band: number
    red_edge_band: number | null
    has_envi_hdr: boolean
  }
  ndvi_stats: { min: number; max: number; mean: number; median: number }
  ndre_stats: { mean: number; median: number; band_index: number } | null
  pca_explained_variance_ratio: number[]
  kmeans_clusters: Record<string, number>
  anomaly_pixels: number
  anomaly_percentage: number
  spectral_profile: { band: number; wavelength_nm: number | null; mean_reflectance: number }[]
  ndvi_preview_data_url: string
}

let csrf = ''
export function session(user: User | null) { csrf = user?.csrf_token || '' }
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method: 'POST',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(30000),
      headers: { 'X-CSRF-Token': csrf },
      body: formData,
    })
  } catch { throw new ApiError(0, 'Could not reach the app. Check the connection and try again.') }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('session-expired'))
    let message = 'Upload failed. Check the GeoTIFF format and try again.'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') message = body.detail
    } catch { /* ignore */ }
    throw new ApiError(response.status, message)
  }
  return response.json() as Promise<T>
}
export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  const reqSignal = signal ? AbortSignal.any([AbortSignal.timeout(15000), signal]) : AbortSignal.timeout(15000)
  try {
    response = await fetch('/api' + path, {
      method, credentials: 'same-origin', signal: reqSignal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(0, 'Could not reach the app. Check the connection and try again.')
  }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('session-expired'))
    let message = 'Something went wrong. Please try again.'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) message = body.detail.map((e: { field: string; message: string }) =>
        e.field + ' — ' + e.message.replace('Value error, ', '')).join(' ')
    } catch { /* Proxy may return HTML during downtime. */ }
    throw new ApiError(response.status, message)
  }
  return response.status === 204 ? undefined as T : response.json()
}
export const acres = (area: number) => (area / 4046.8564224).toLocaleString(undefined, { maximumFractionDigits: 3 })
export const hectares = (area: number) => (area / 10000).toLocaleString(undefined, { maximumFractionDigits: 3 })
