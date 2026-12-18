import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { CheckCircle2, ClipboardList, Droplets, MapPin } from 'lucide-react'
import {
  api,
  acres,
  hectares,
  type Analysis,
  type Farm,
  type InspectionRecord,
  type ZoneClass,
  type ZoneItem,
  type ZonesPayload,
} from './api'

const ZONE_COLORS: Record<ZoneClass, string> = {
  check_first: '#de4f2b',
  moderate_decline: '#e6862e',
  watch: '#e4b340',
  stable: '#16835b',
  insufficient_data: '#96a39b',
  possible_water: '#2e78b8',
}

const CONDITION_LABELS: Record<string, string> = {
  pest_or_disease: 'Pest or disease signs',
  water_stress: 'Dry soil / water stress',
  waterlogging: 'Waterlogging / drainage issue',
  nutrient: 'Possible nutrient issue',
  soil_or_weed: 'Soil variation or weeds',
  normal_growth: 'Normal crop stage / harvest',
  unknown: 'Uncertain / needs recheck',
}

const RECOVERY_LABELS: Record<string, string> = {
  pending_recheck: 'Pending next image',
  improving: 'Measured improving',
  stable: 'Measured stable',
  worsening: 'Measured worsening',
  inconclusive: 'Inconclusive',
}

function ZoneMap({
  zones,
  selectedId,
  showWater,
  onSelect,
}: {
  zones: ZoneItem[]
  selectedId: string | null
  showWater: boolean
  onSelect: (zone: ZoneItem) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const groupRef = useRef<L.LayerGroup | null>(null)
  const fittedRef = useRef(false)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  useEffect(() => {
    if (!hostRef.current) return
    const m = L.map(hostRef.current, {
      scrollWheelZoom: false,
      doubleClickZoom: false,
      zoomAnimation: false,
      fadeAnimation: false,
    }).setView([20.1, 75.2], 7)
    mapRef.current = m
    L.tileLayer(import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(m)
    groupRef.current = L.layerGroup().addTo(m)
    const obs = new ResizeObserver(() => m.invalidateSize())
    obs.observe(hostRef.current)
    return () => {
      obs.disconnect()
      m.remove()
      mapRef.current = null
      groupRef.current = null
      fittedRef.current = false
    }
  }, [])

  useEffect(() => {
    const m = mapRef.current
    const group = groupRef.current
    if (!m || !group) return
    group.clearLayers()

    const visible = zones.filter(z => !z.is_overlay || showWater)
    const bounds = L.latLngBounds([])

    visible.forEach(z => {
      const color = ZONE_COLORS[z.zone_class]
      const isSelected = z.id === selectedId
      const layer = L.geoJSON(z.geometry as GeoJSON.GeoJsonObject, {
        style: {
          color: isSelected ? '#102b25' : z.is_overlay ? '#1f5a8f' : '#ffffff',
          weight: isSelected ? 3 : z.is_overlay ? 2 : 1.2,
          dashArray: z.is_overlay ? '5 4' : undefined,
          fillColor: color,
          fillOpacity: z.is_overlay ? 0.35 : isSelected ? 0.85 : 0.65,
        },
      }).addTo(group)

      layer.on('click', () => onSelectRef.current(z))
      bounds.extend(layer.getBounds())
    })

    if (bounds.isValid() && !fittedRef.current) {
      m.fitBounds(bounds, { padding: [24, 24], maxZoom: 18, animate: false })
      fittedRef.current = true
    }
  }, [zones, selectedId, showWater])

  return <div className="map-canvas zone-map-canvas" ref={hostRef} aria-label="Priority inspection zones map" />
}

export default function InspectionZones({
  farm,
  analyses,
  activeAnalysis,
  onVisitsChange,
}: {
  farm: Farm
  analyses: Analysis[]
  activeAnalysis: Analysis | null
  onVisitsChange?: () => void
}) {
  const [zonesData, setZonesData] = useState<ZonesPayload | null>(null)
  const [selectedZone, setSelectedZone] = useState<ZoneItem | null>(null)
  const [showWater, setShowWater] = useState(true)
  const [baselineId, setBaselineId] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [inspections, setInspections] = useState<InspectionRecord[]>([])
  const [findings, setFindings] = useState('')
  const [conditionTag, setConditionTag] = useState('unknown')
  const [followUp, setFollowUp] = useState('')
  const [savingVisit, setSavingVisit] = useState(false)

  const compatibleBaselines = useMemo(() => {
    if (!activeAnalysis) return []
    return analyses.filter(
      a =>
        a.id !== activeAnalysis.id &&
        (a.state === 'ready' || a.state === 'partial') &&
        a.boundary_version === activeAnalysis.boundary_version
    )
  }, [analyses, activeAnalysis])

  const loadInspections = useCallback(async () => {
    try {
      const list = await api<InspectionRecord[]>(`/farms/${farm.id}/inspections`)
      setInspections(list)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [farm.id])

  useEffect(() => {
    void loadInspections()
  }, [loadInspections])

  useEffect(() => {
    if (!activeAnalysis || (activeAnalysis.state !== 'ready' && activeAnalysis.state !== 'partial')) {
      setZonesData(null)
      setSelectedZone(null)
      return
    }
    let cancelled = false
    api<ZonesPayload>(`/analyses/${activeAnalysis.id}/zones`)
      .then(payload => {
        if (cancelled) return
        setZonesData(payload)
        setBaselineId(payload.baseline_analysis_id || '')
        const firstActionable =
          payload.zones.find(z => !z.is_overlay && z.zone_class !== 'stable') || payload.zones[0] || null
        setSelectedZone(firstActionable)
      })
      .catch(e => {
        if (!cancelled) setError((e as Error).message)
      })
    return () => {
      cancelled = true
    }
  }, [activeAnalysis?.id, activeAnalysis?.state])

  async function recomputeZones(nextBaselineId?: string, excludeSources: string[] = []) {
    if (!activeAnalysis) return
    setBusy(true)
    setError('')
    try {
      const payload = await api<ZonesPayload>(`/analyses/${activeAnalysis.id}/zones`, 'POST', {
        baseline_analysis_id: nextBaselineId || baselineId || null,
        exclude_sources: excludeSources,
      })
      setZonesData(payload)
      setSelectedZone(
        payload.zones.find(z => !z.is_overlay && z.zone_class !== 'stable') || payload.zones[0] || null
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function saveInspection(event: React.FormEvent) {
    event.preventDefault()
    if (!findings.trim()) return
    setSavingVisit(true)
    setError('')
    try {
      const patchLabel = selectedZone
        ? `${selectedZone.label}${selectedZone.evidence.patch_number ? ` #${selectedZone.evidence.patch_number}` : ''} · ${acres(selectedZone.area_m2)} ac`
        : null
      const saved = await api<InspectionRecord>(`/farms/${farm.id}/inspections`, 'POST', {
        analysis_id: activeAnalysis?.id || null,
        zone_id: selectedZone?.id || null,
        patch_label: patchLabel,
        findings,
        condition_tag: conditionTag,
        follow_up: followUp || null,
      })
      setInspections(prev => [saved, ...prev])
      setFindings('')
      setFollowUp('')
      onVisitsChange?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSavingVisit(false)
    }
  }

  async function updateRecovery(id: string, recoveryStatus: string) {
    try {
      const updated = await api<InspectionRecord>(`/inspections/${id}`, 'PATCH', {
        recovery_status: recoveryStatus,
      })
      setInspections(prev => prev.map(item => (item.id === id ? updated : item)))
      onVisitsChange?.()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const priorityZones = useMemo(() => (zonesData?.zones || []).filter(z => !z.is_overlay), [zonesData])
  const waterZones = useMemo(() => (zonesData?.zones || []).filter(z => z.is_overlay), [zonesData])
  const summary = zonesData?.comparison_summary

  return (
    <section className="panel zone-section" aria-labelledby="zones-heading">
      <div className="sat-header">
        <div>
          <p className="eyebrow">PHASE 5 · FIELD WALK PRIORITIES & VISITS</p>
          <h2 id="zones-heading">Where to walk first</h2>
          <p className="sat-subtitle">
            Non-overlapping inspection zones from comparable observations, plus your field visit log.
          </p>
        </div>

        {activeAnalysis && (activeAnalysis.state === 'ready' || activeAnalysis.state === 'partial') && (
          <div className="zone-controls">
            <label>
              Compare baseline
              <select
                value={baselineId}
                onChange={e => {
                  setBaselineId(e.target.value)
                  void recomputeZones(e.target.value)
                }}
                disabled={busy}
              >
                <option value="">Auto-select compatible date</option>
                {compatibleBaselines.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.start_date} to {b.end_date} ({b.state})
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="secondary" onClick={() => void recomputeZones()} disabled={busy}>
              {busy ? 'Updating…' : 'Refresh zones'}
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {zonesData && (
        <div className="zone-workspace">
          <div>
            <div className="zone-toolbar">
              <div className="sat-legend" aria-label="Priority zone legend">
                <span><i style={{ background: ZONE_COLORS.check_first }} /> Check first</span>
                <span><i style={{ background: ZONE_COLORS.moderate_decline }} /> Moderate decline</span>
                <span><i style={{ background: ZONE_COLORS.watch }} /> Watch</span>
                <span><i style={{ background: ZONE_COLORS.stable }} /> Stable</span>
                <span><i style={{ background: ZONE_COLORS.insufficient_data }} /> Insufficient data</span>
                {!!waterZones.length && (
                  <span><i style={{ background: ZONE_COLORS.possible_water }} /> Possible water (overlay)</span>
                )}
              </div>
              {!!waterZones.length && (
                <label className="zone-water-toggle">
                  <input
                    type="checkbox"
                    checked={showWater}
                    onChange={e => setShowWater(e.target.checked)}
                  />
                  <Droplets size={15} /> Show possible surface water overlay
                </label>
              )}
            </div>

            <ZoneMap
              zones={zonesData.zones}
              selectedId={selectedZone?.id || null}
              showWater={showWater}
              onSelect={setSelectedZone}
            />

            {summary && (
              <div className="zone-reconcile">
                <span>
                  Priority area total:{' '}
                  <strong>{acres(summary.reconciled_total_m2 || 0)} acres</strong> (saved field:{' '}
                  {acres(summary.field_area_m2 || farm.area_m2)} acres)
                </span>
                {!!summary.water_overlay_m2 && (
                  <span>
                    Possible water overlay: <strong>{acres(summary.water_overlay_m2)} ac</strong> (not double-counted)
                  </span>
                )}
                <span>
                  Certainty: <strong>{summary.confidence || 'insufficient'}</strong>
                  {summary.independent_sources?.length
                    ? ` · Sources: ${summary.independent_sources.join(', ')}`
                    : ''}
                </span>
              </div>
            )}

            <div className="zone-patch-list" role="list" aria-label="Priority patches">
              {priorityZones.map(z => (
                <button
                  key={z.id}
                  type="button"
                  className={`zone-patch-btn ${selectedZone?.id === z.id ? 'selected' : ''}`}
                  onClick={() => setSelectedZone(z)}
                >
                  <span className="zone-dot" style={{ background: ZONE_COLORS[z.zone_class] }} />
                  <div>
                    <strong>
                      {z.label}
                      {z.evidence.patch_number ? ` #${z.evidence.patch_number}` : ''}
                    </strong>
                    <small>
                      {acres(z.area_m2)} ac ({hectares(z.area_m2)} ha)
                      {z.evidence.delta_ndvi_mean != null
                        ? ` · ΔNDVI ${z.evidence.delta_ndvi_mean >= 0 ? '+' : ''}${z.evidence.delta_ndvi_mean.toFixed(2)}`
                        : ''}
                    </small>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <aside className="zone-side">
            {selectedZone && (
              <div className="zone-detail-card">
                <div className="sat-spot-head">
                  <strong>
                    {selectedZone.label}
                    {selectedZone.evidence.patch_number ? ` #${selectedZone.evidence.patch_number}` : ''}
                  </strong>
                  <span>{acres(selectedZone.area_m2)} acres</span>
                </div>
                <p className="zone-next-step">
                  <MapPin size={16} /> {selectedZone.evidence.next_step}
                </p>
                <p className="zone-reason">{selectedZone.evidence.reason}</p>
                <small>
                  Dates:{' '}
                  {selectedZone.evidence.baseline_date
                    ? `${selectedZone.evidence.baseline_date.slice(0, 10)} → `
                    : ''}
                  {selectedZone.evidence.latest_date
                    ? selectedZone.evidence.latest_date.slice(0, 10)
                    : '—'}
                </small>
              </div>
            )}

            <form className="visit-form" onSubmit={e => void saveInspection(e)}>
              <h3><ClipboardList size={17} /> Record field visit</h3>
              <p className="hint">
                Save what you saw on the ground. Recovery is tracked separately after a later image.
              </p>
              <label>
                What did you observe?
                <textarea
                  rows={3}
                  value={findings}
                  onChange={e => setFindings(e.target.value)}
                  placeholder="Example: Lower leaves yellowing along east irrigation row; soil is dry."
                  required
                  maxLength={1000}
                />
              </label>
              <label>
                Field note category
                <select value={conditionTag} onChange={e => setConditionTag(e.target.value)}>
                  {Object.entries(CONDITION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Follow-up plan <small>Optional</small>
                <input
                  value={followUp}
                  onChange={e => setFollowUp(e.target.value)}
                  placeholder="Check again after irrigation"
                  maxLength={500}
                />
              </label>
              <button type="submit" className="wide" disabled={savingVisit}>
                {savingVisit ? 'Saving visit…' : 'Save visit findings'}
              </button>
            </form>
          </aside>
        </div>
      )}

      <div className="visit-history">
        <h3><CheckCircle2 size={17} /> Recorded field visits ({inspections.length})</h3>
        {!inspections.length ? (
          <p className="hint">No visits logged yet for {farm.name}.</p>
        ) : (
          <ol className="visit-list">
            {inspections.map(item => (
              <li key={item.id} className="visit-card">
                <div className="visit-head">
                  <strong>{item.patch_label || 'Whole field walk'}</strong>
                  <small>{item.visited_at.slice(0, 10)} · {CONDITION_LABELS[item.condition_tag] || item.condition_tag}</small>
                </div>
                <p>{item.findings}</p>
                {item.follow_up && <small>Follow-up: {item.follow_up}</small>}
                <label className="visit-recovery">
                  Subsequent measurement status
                  <select
                    value={item.recovery_status}
                    onChange={e => void updateRecovery(item.id, e.target.value)}
                  >
                    {Object.entries(RECOVERY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
