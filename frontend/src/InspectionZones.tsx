import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { CheckCircle2, ClipboardList, Download, Droplets, FlaskConical, MapPin, Printer } from 'lucide-react'
import {
  api,
  acres,
  hectares,
  type Analysis,
  type Farm,
  type InspectionRecord,
  type Lang,
  type ValidationSample,
  type ZoneClass,
  type ZoneItem,
  type ZonesPayload,
} from './api'
import { ZONE_CLASS_NAMES, ZONE_SYMBOLS } from './i18n'
import { mountBasemap, type BasemapId } from './basemaps'
import BasemapSwitch from './BasemapSwitch'
import ZoneBreakdownChart from './components/charts/ZoneBreakdownChart'

const ZONE_COLORS: Record<ZoneClass, string> = {
  check_first: '#fb7185',
  moderate_decline: '#f59e0b',
  watch: '#eab308',
  stable: '#34d399',
  insufficient_data: '#64748b',
  possible_water: '#38bdf8',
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
  showPriorityZones,
  zoneOpacity,
  basemap,
  onSelect,
}: {
  zones: ZoneItem[]
  selectedId: string | null
  showWater: boolean
  showPriorityZones: boolean
  zoneOpacity: number
  basemap: BasemapId
  onSelect: (zone: ZoneItem) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const basemapCleanupRef = useRef<(() => void) | null>(null)
  const groupRef = useRef<L.LayerGroup | null>(null)
  const fittedRef = useRef(false)
  const [tileError, setTileError] = useState(false)
  const basemapRef = useRef(basemap)
  const onSelectRef = useRef(onSelect)
  basemapRef.current = basemap
  onSelectRef.current = onSelect

  useEffect(() => {
    if (!hostRef.current) return
    const m = L.map(hostRef.current, {
      zoomControl: false,
      scrollWheelZoom: true,
      touchZoom: true,
      doubleClickZoom: true,
      zoomAnimation: false,
      fadeAnimation: false,
    }).setView([20.1, 75.2], 7)
    L.control.zoom({ position: 'bottomright' }).addTo(m)
    mapRef.current = m
    basemapCleanupRef.current = mountBasemap(m, basemapRef.current, setTileError)
    groupRef.current = L.layerGroup().addTo(m)
    const obs = new ResizeObserver(() => m.invalidateSize())
    obs.observe(hostRef.current)
    return () => {
      obs.disconnect()
      basemapCleanupRef.current?.()
      basemapCleanupRef.current = null
      m.remove()
      mapRef.current = null
      groupRef.current = null
      fittedRef.current = false
    }
  }, [])

  useEffect(() => {
    const m = mapRef.current
    if (!m) return
    basemapCleanupRef.current?.()
    setTileError(false)
    basemapCleanupRef.current = mountBasemap(m, basemap, setTileError)
  }, [basemap])

  useEffect(() => {
    const m = mapRef.current
    const group = groupRef.current
    if (!m || !group) return
    group.clearLayers()

    const visible = zones.filter(z => (z.is_overlay ? showWater : showPriorityZones))
    const bounds = L.latLngBounds([])

    visible.forEach(z => {
      const color = ZONE_COLORS[z.zone_class]
      const isSelected = z.id === selectedId
      const baseFill = z.is_overlay ? 0.42 : isSelected ? 0.92 : 0.72
      const layer = L.geoJSON(z.geometry as GeoJSON.GeoJsonObject, {
        style: {
          color: isSelected ? '#102b25' : z.is_overlay ? '#1f5a8f' : '#ffffff',
          weight: isSelected ? 3 : z.is_overlay ? 2 : 1.2,
          dashArray: z.is_overlay ? '5 4' : undefined,
          fillColor: color,
          fillOpacity: Number((baseFill * zoneOpacity).toFixed(2)),
        },
      }).addTo(group)

      layer.on('click', () => onSelectRef.current(z))
      bounds.extend(layer.getBounds())
    })

    if (bounds.isValid() && !fittedRef.current) {
      m.fitBounds(bounds, { padding: [24, 24], maxZoom: 18, animate: false })
      fittedRef.current = true
    }
  }, [zones, selectedId, showWater, showPriorityZones, zoneOpacity])

  return (
    <div className="zone-map-wrap">
      <div className="map-canvas zone-map-canvas" ref={hostRef} aria-label="Priority inspection zones map" />
      {tileError && (
        <p className="map-note" role="status">
          Background {basemap === 'street' ? 'street' : 'satellite'} map tiles could not load.
          Your field inspection zone polygons remain active.
        </p>
      )}
    </div>
  )
}

const ZONE_UI_COPY: Record<
  Lang,
  {
    eyebrow: string
    heading: string
    subtitle: string
    waterOverlay: string
    priorityPatchesLabel: string
    walkChecklistHeading: string
    walkSubtitle: string
    observeLabel: string
    categoryLabel: string
    followUpLabel: string
    saveVisit: string
    savingVisit: string
    recordedVisits: string
    recoveryLabel: string
  }
> = {
  en: {
    eyebrow: 'PHASE 5 · FIELD WALK PRIORITIES & VISITS',
    heading: 'Where to walk first',
    subtitle: 'Non-overlapping inspection zones from comparable observations, plus your field visit log.',
    waterOverlay: 'Show possible surface water overlay',
    priorityPatchesLabel: 'Priority patches',
    walkChecklistHeading: 'Record field visit',
    walkSubtitle: 'Save what you saw on the ground. Recovery is tracked separately after a later image.',
    observeLabel: 'What did you observe?',
    categoryLabel: 'Field note category',
    followUpLabel: 'Follow-up plan',
    saveVisit: 'Save visit findings',
    savingVisit: 'Saving visit…',
    recordedVisits: 'Recorded field visits',
    recoveryLabel: 'Subsequent measurement status',
  },
  mr: {
    eyebrow: 'शेत पाहणी प्राधान्य आणि नोंदी',
    heading: 'प्रथम कोठे चालत जावे',
    subtitle: 'मागील आणि नवीन स्वच्छ प्रतिमांमधील बदललेले भाग आणि तुमची प्रत्यक्ष पाहणी नोंद.',
    waterOverlay: 'संभाव्य पृष्ठभाग पाणी आवरण दाखवा',
    priorityPatchesLabel: 'प्राधान्य भाग',
    walkChecklistHeading: 'शेतातील पाहणी नोंदवा',
    walkSubtitle: 'शेतात जे दिसले ते नोंदवा. पुढील सुधारणा नंतरच्या प्रतिमेवर वेगळी नोंदवली जाते.',
    observeLabel: 'तुम्हाला शेतात काय दिसले?',
    categoryLabel: 'पाहणी प्रकार',
    followUpLabel: 'पुढील नियोजन',
    saveVisit: 'पाहणी नोंद जतन करा',
    savingVisit: 'जतन होत आहे…',
    recordedVisits: 'नोंदवलेल्या शेत पाहण्या',
    recoveryLabel: 'पुढील मोजमाप स्थिती',
  },
  hi: {
    eyebrow: 'खेत भ्रमण प्राथमिकता और निरीक्षण लॉग',
    heading: 'पहले कहाँ चलकर देखें',
    subtitle: 'पिछली और नई साफ छवियों की तुलना से निकले हिस्से और आपका प्रत्यक्ष खेत दौरा लॉग।',
    waterOverlay: 'संभावित सतही पानी परत दिखाएं',
    priorityPatchesLabel: 'प्राथमिकता हिस्से',
    walkChecklistHeading: 'खेत दौरा दर्ज करें',
    walkSubtitle: 'खेत में जो देखा वह दर्ज करें। अगली छवि के बाद सुधार की स्थिति अलग से दर्ज होती है।',
    observeLabel: 'आपने खेत में क्या देखा?',
    categoryLabel: 'निरीक्षण श्रेणी',
    followUpLabel: 'अगली योजना',
    saveVisit: 'निरीक्षण निष्कर्ष सहेजें',
    savingVisit: 'सहेजा जा रहा है…',
    recordedVisits: 'दर्ज किए गए खेत दौरे',
    recoveryLabel: 'अगली माप स्थिति',
  },
}

export default function InspectionZones({
  farm,
  analyses,
  activeAnalysis,
  lang = 'en',
  onVisitsChange,
  onZonesChange,
}: {
  farm: Farm
  analyses: Analysis[]
  activeAnalysis: Analysis | null
  lang?: Lang
  onVisitsChange?: () => void
  onZonesChange?: (z: ZonesPayload | null) => void
}) {
  const zCopy = ZONE_UI_COPY[lang]
  const zNames = ZONE_CLASS_NAMES[lang]
  const [zonesData, setZonesData] = useState<ZonesPayload | null>(null)
  const [selectedZone, setSelectedZone] = useState<ZoneItem | null>(null)
  const [showWater, setShowWater] = useState(true)
  const [showPriorityZones, setShowPriorityZones] = useState(true)
  const [zoneOpacity, setZoneOpacity] = useState(0.9)
  const [basemap, setBasemap] = useState<BasemapId>('street')
  const [baselineId, setBaselineId] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [inspections, setInspections] = useState<InspectionRecord[]>([])
  const [findings, setFindings] = useState('')
  const [conditionTag, setConditionTag] = useState('unknown')
  const [followUp, setFollowUp] = useState('')
  const [savingVisit, setSavingVisit] = useState(false)

  const [consentRecorded, setConsentRecorded] = useState(Boolean(farm.consent_recorded))
  const [splitRole, setSplitRole] = useState<'evaluation' | 'training' | 'unassigned'>(farm.split_role || 'evaluation')
  const [valSamples, setValSamples] = useState<ValidationSample[]>([])
  const [sampleGroup, setSampleGroup] = useState<'flagged_patch' | 'typical_patch'>('flagged_patch')
  const [groundOutcome, setGroundOutcome] = useState<'confirmed_issue' | 'no_issue_normal' | 'unknown'>('confirmed_issue')
  const [cropStage, setCropStage] = useState('')
  const [visitDateVal, setVisitDateVal] = useState(new Date().toISOString().slice(0, 10))
  const [savingVal, setSavingVal] = useState(false)
  const [valMessage, setValMessage] = useState('')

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
      const [list, samples] = await Promise.all([
        api<InspectionRecord[]>(`/farms/${farm.id}/inspections`),
        api<ValidationSample[]>(`/farms/${farm.id}/validation-samples`).catch(() => [] as ValidationSample[]),
      ])
      setInspections(list)
      setValSamples(samples)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [farm.id])

  useEffect(() => {
    setConsentRecorded(Boolean(farm.consent_recorded))
    setSplitRole(farm.split_role || 'evaluation')
  }, [farm.id, farm.consent_recorded, farm.split_role])

  async function saveValidationSettings(nextConsent: boolean, nextSplit: 'evaluation' | 'training' | 'unassigned') {
    const prevConsent = consentRecorded
    const prevSplit = splitRole
    setConsentRecorded(nextConsent)
    setSplitRole(nextSplit)
    setSavingVal(true)
    setError('')
    setValMessage('')
    try {
      const res = await api<{ consent_recorded: boolean; split_role: 'evaluation' | 'training' | 'unassigned' }>(
        `/farms/${farm.id}/validation-settings`,
        'PATCH',
        { consent_recorded: nextConsent, split_role: nextSplit }
      )
      setConsentRecorded(res.consent_recorded)
      setSplitRole(res.split_role)
      setValMessage('Validation settings saved.')
    } catch (e) {
      setConsentRecorded(prevConsent)
      setSplitRole(prevSplit)
      setError((e as Error).message)
    } finally {
      setSavingVal(false)
    }
  }

  async function saveValidationSample(event: React.FormEvent) {
    event.preventDefault()
    setSavingVal(true)
    setError('')
    setValMessage('')
    try {
      const sceneDate =
        selectedZone?.evidence?.latest_date?.slice(0, 10) ||
        activeAnalysis?.sources?.find(s => s.observed_at)?.observed_at?.slice(0, 10) ||
        null
      const created = await api<ValidationSample>(`/farms/${farm.id}/validation-samples`, 'POST', {
        season_id: farm.seasons?.[0]?.id || null,
        analysis_id: activeAnalysis?.id || null,
        zone_id: selectedZone?.id || null,
        consent_granted: true,
        sample_group: sampleGroup,
        predicted_flagged: sampleGroup === 'flagged_patch',
        scene_date: sceneDate,
        visit_date: visitDateVal,
        crop_stage: cropStage || null,
        ground_outcome: groundOutcome,
      })
      setValSamples(prev => [created, ...prev])
      setCropStage('')
      setValMessage('Consented validation sample saved.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSavingVal(false)
    }
  }

  useEffect(() => {
    void loadInspections()
  }, [loadInspections])

  useEffect(() => {
    if (!activeAnalysis || (activeAnalysis.state !== 'ready' && activeAnalysis.state !== 'partial')) {
      setZonesData(null)
      setSelectedZone(null)
      onZonesChange?.(null)
      return
    }
    let cancelled = false
    api<ZonesPayload>(`/analyses/${activeAnalysis.id}/zones`)
      .then(payload => {
        if (cancelled) return
        setZonesData(payload)
        onZonesChange?.(payload)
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
  }, [activeAnalysis?.id, activeAnalysis?.state, onZonesChange])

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
      onZonesChange?.(payload)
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

  async function exportCsv() {
    if (!activeAnalysis) return
    setError('')
    try {
      const resp = await fetch(`/api/analyses/${activeAnalysis.id}/export.csv`, {
        credentials: 'same-origin',
      })
      if (!resp.ok) throw new Error('Could not export suggestions CSV.')
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `farm-suggestions-${activeAnalysis.id}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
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
          <p className="eyebrow">{zCopy.eyebrow}</p>
          <h2 id="zones-heading">{zCopy.heading}</h2>
          <p className="sat-subtitle">{zCopy.subtitle}</p>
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
            {zonesData && (
              <>
                <button type="button" className="secondary" onClick={() => void exportCsv()}>
                  <Download size={15} aria-hidden="true" /> Export CSV
                </button>
                <button type="button" className="secondary" onClick={() => window.print()}>
                  <Printer size={15} aria-hidden="true" /> Print walk sheet
                </button>
              </>
            )}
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
              <div className="sat-layer-controls">
                <BasemapSwitch basemap={basemap} onChange={setBasemap} ariaLabel="Zones background map" />

                <div className="sat-overlay-controls" role="group" aria-label="Inspection zone overlay controls">
                  <label className="sat-overlay-toggle">
                    <input
                      type="checkbox"
                      checked={showPriorityZones}
                      onChange={e => setShowPriorityZones(e.target.checked)}
                    />
                    Show priority zone overlays
                  </label>
                  <label className="sat-opacity-control">
                    Zone opacity <span>{Math.round(zoneOpacity * 100)}%</span>
                    <input
                      type="range"
                      aria-label="Zone opacity"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(zoneOpacity * 100)}
                      onChange={e => setZoneOpacity(Number(e.target.value) / 100)}
                    />
                  </label>
                </div>
              </div>

              <div className="sat-legend" aria-label="Priority zone legend">
                <span><i className="sym-swatch" style={{ background: ZONE_COLORS.check_first }} aria-hidden="true">{ZONE_SYMBOLS.check_first}</i> {zNames.check_first}</span>
                <span><i className="sym-swatch" style={{ background: ZONE_COLORS.moderate_decline }} aria-hidden="true">{ZONE_SYMBOLS.moderate_decline}</i> {zNames.moderate_decline}</span>
                <span><i className="sym-swatch" style={{ background: ZONE_COLORS.watch }} aria-hidden="true">{ZONE_SYMBOLS.watch}</i> {zNames.watch}</span>
                <span><i className="sym-swatch" style={{ background: ZONE_COLORS.stable }} aria-hidden="true">{ZONE_SYMBOLS.stable}</i> {zNames.stable}</span>
                <span><i className="sym-swatch" style={{ background: ZONE_COLORS.insufficient_data }} aria-hidden="true">{ZONE_SYMBOLS.insufficient_data}</i> {zNames.insufficient_data}</span>
                {!!waterZones.length && (
                  <span><i className="sym-swatch" style={{ background: ZONE_COLORS.possible_water }} aria-hidden="true">{ZONE_SYMBOLS.possible_water}</i> {zNames.possible_water}</span>
                )}
              </div>
              {!!waterZones.length && (
                <label className="zone-water-toggle">
                  <input
                    type="checkbox"
                    checked={showWater}
                    onChange={e => setShowWater(e.target.checked)}
                  />
                  <Droplets size={15} /> {zCopy.waterOverlay}
                </label>
              )}
            </div>

            <ZoneMap
              zones={zonesData.zones}
              selectedId={selectedZone?.id || null}
              showWater={showWater}
              showPriorityZones={showPriorityZones}
              zoneOpacity={zoneOpacity}
              basemap={basemap}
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

            {summary?.zone_totals_m2 && (
              <div style={{ marginTop: 12 }}>
                <ZoneBreakdownChart totalsM2={summary.zone_totals_m2} lang={lang} />
              </div>
            )}

            <div className="zone-patch-list" role="list" aria-label={zCopy.priorityPatchesLabel}>
              {priorityZones.map(z => (
                <button
                  key={z.id}
                  type="button"
                  className={`zone-patch-btn ${selectedZone?.id === z.id ? 'selected' : ''}`}
                  onClick={() => setSelectedZone(z)}
                >
                  <span className="zone-dot" style={{ background: ZONE_COLORS[z.zone_class] }} aria-hidden="true">
                    {ZONE_SYMBOLS[z.zone_class]}
                  </span>
                  <div>
                    <strong>
                      {lang === 'en' ? z.label : zNames[z.zone_class]}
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
                  <MapPin size={16} /> <strong>Suggested field action:</strong> {selectedZone.evidence.next_step}
                </p>
                <p className="zone-reason">
                  <strong>Supporting measurement:</strong>{' '}
                  {selectedZone.evidence.delta_ndvi_mean != null
                    ? `Patch ΔNDVI ${selectedZone.evidence.delta_ndvi_mean >= 0 ? '+' : ''}${selectedZone.evidence.delta_ndvi_mean.toFixed(2)}`
                    : activeAnalysis?.ndvi_stats?.median != null
                      ? `Field NDVI median ${activeAnalysis.ndvi_stats.median.toFixed(2)}`
                      : selectedZone.evidence.reason}
                  {selectedZone.evidence.reason ? ` — ${selectedZone.evidence.reason}` : ''}
                </p>
                <dl className="zone-evidence-meta">
                  <div>
                    <dt>Observation date &amp; source</dt>
                    <dd>
                      {selectedZone.evidence.baseline_date
                        ? `${selectedZone.evidence.baseline_date.slice(0, 10)} → `
                        : ''}
                      {selectedZone.evidence.latest_date
                        ? selectedZone.evidence.latest_date.slice(0, 10)
                        : '—'}
                      {selectedZone.evidence.sources?.length ? ` · ${selectedZone.evidence.sources.join(', ')}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>Coverage &amp; uncertainty limitation</dt>
                    <dd>
                      {activeAnalysis
                        ? `${Math.round(activeAnalysis.coverage_fraction * 100)}% usable coverage`
                        : 'Unknown coverage'}{' '}
                      · Certainty: {selectedZone.evidence.confidence || summary?.confidence || 'insufficient'}
                      {(selectedZone.evidence.withheld_reason || summary?.reasons?.[0])
                        ? ` (${selectedZone.evidence.withheld_reason || summary?.reasons?.[0]})`
                        : ''}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            <form className="visit-form" onSubmit={e => void saveInspection(e)}>
              <h3><ClipboardList size={17} /> {zCopy.walkChecklistHeading}</h3>
              <p className="hint">{zCopy.walkSubtitle}</p>
              <label>
                {zCopy.observeLabel}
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
                {zCopy.categoryLabel}
                <select value={conditionTag} onChange={e => setConditionTag(e.target.value)}>
                  {Object.entries(CONDITION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {zCopy.followUpLabel} <small>Optional</small>
                <input
                  value={followUp}
                  onChange={e => setFollowUp(e.target.value)}
                  placeholder="Check again after irrigation"
                  maxLength={500}
                />
              </label>
              <button type="submit" className="wide" disabled={savingVisit}>
                {savingVisit ? zCopy.savingVisit : zCopy.saveVisit}
              </button>
            </form>
          </aside>
        </div>
      )}

      {zonesData && (
        <section className="print-walk-sheet" aria-label="Printable field walk checklist">
          <div className="print-sheet-header">
            <div>
              <h2>Crop Health Monitor · Field Walk Sheet</h2>
              <p>
                <strong>Farm:</strong> {farm.name} · <strong>Area:</strong> {acres(farm.area_m2)} acres (
                {hectares(farm.area_m2)} ha) · <strong>Outline:</strong> v
                {activeAnalysis?.boundary_version ?? farm.boundary_version}
              </p>
              <p>
                <strong>Certainty:</strong> {summary?.confidence || 'insufficient'}
                {summary?.independent_sources?.length
                  ? ` · Sources: ${summary.independent_sources.join(', ')}`
                  : ''}
              </p>
            </div>
            <small>Generated for offline walk-through inspection; verify on foot before treatment.</small>
          </div>
          <table className="print-sheet-table">
            <thead>
              <tr>
                <th>Check</th>
                <th>Priority Zone</th>
                <th>Area</th>
                <th>ΔNDVI</th>
                <th>What to Inspect / Reason</th>
                <th>Walk Notes</th>
              </tr>
            </thead>
            <tbody>
              {priorityZones.map(z => (
                <tr key={z.id}>
                  <td>[ ]</td>
                  <td>
                    {ZONE_SYMBOLS[z.zone_class]} {lang === 'en' ? z.label : zNames[z.zone_class]}
                    {z.evidence.patch_number ? ` #${z.evidence.patch_number}` : ''}
                  </td>
                  <td>{acres(z.area_m2)} ac</td>
                  <td>
                    {z.evidence.delta_ndvi_mean != null
                      ? `${z.evidence.delta_ndvi_mean >= 0 ? '+' : ''}${z.evidence.delta_ndvi_mean.toFixed(2)}`
                      : '—'}
                  </td>
                  <td>
                    <div>{z.evidence.next_step}</div>
                    <small>{z.evidence.reason}</small>
                  </td>
                  <td className="print-notes-cell" />
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="visit-history">
        <h3><CheckCircle2 size={17} /> {zCopy.recordedVisits} ({inspections.length})</h3>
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
                  {zCopy.recoveryLabel}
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

      <details className="val-trial-panel">
        <summary>
          <FlaskConical size={16} aria-hidden="true" /> Field validation consent & trial sample (V01 · {valSamples.length})
        </summary>
        <div className="val-trial-body">
          <div className="val-settings-row">
            <label className="zone-water-toggle">
              <input
                type="checkbox"
                checked={consentRecorded}
                disabled={savingVal}
                onChange={e => void saveValidationSettings(e.target.checked, splitRole)}
              />
              Farmer validation consent granted for {farm.name}
            </label>
            <label>
              Dataset split
              <select
                value={splitRole}
                disabled={savingVal}
                onChange={e => {
                  const next = e.target.value as 'evaluation' | 'training' | 'unassigned'
                  void saveValidationSettings(consentRecorded, next)
                }}
              >
                <option value="evaluation">Evaluation (held-out test farm)</option>
                <option value="training">Training examples</option>
                <option value="unassigned">Unassigned</option>
              </select>
            </label>
          </div>

          <form className="val-sample-form" onSubmit={e => void saveValidationSample(e)}>
            <label>
              Sampled area group
              <select
                value={sampleGroup}
                onChange={e => setSampleGroup(e.target.value as 'flagged_patch' | 'typical_patch')}
              >
                <option value="flagged_patch">Flagged patch (predicted alert)</option>
                <option value="typical_patch">Typical unflagged patch (control check)</option>
              </select>
            </label>
            <label>
              Ground validation outcome
              <select
                value={groundOutcome}
                onChange={e => setGroundOutcome(e.target.value as 'confirmed_issue' | 'no_issue_normal' | 'unknown')}
              >
                <option value="confirmed_issue">Confirmed issue on ground</option>
                <option value="no_issue_normal">No issue / normal field variation (false alarm check)</option>
                <option value="unknown">Unknown outcome (excluded from error rates)</option>
              </select>
            </label>
            <label>
              Visit date
              <input type="date" value={visitDateVal} onChange={e => setVisitDateVal(e.target.value)} required />
            </label>
            <label>
              Crop stage <small>Optional</small>
              <input
                value={cropStage}
                onChange={e => setCropStage(e.target.value)}
                placeholder="Vegetative / flowering / boll formation"
                maxLength={80}
              />
            </label>
            <button type="submit" className="secondary" disabled={savingVal || !consentRecorded}>
              {savingVal ? 'Saving…' : 'Record validation sample'}
            </button>
          </form>
          {!consentRecorded && (
            <p className="hint">Enable validation consent above before recording field trial outcomes.</p>
          )}
          {valMessage && <p className="hint" role="status">{valMessage}</p>}
          {!!valSamples.length && (
            <ol className="visit-list">
              {valSamples.map(s => (
                <li key={s.id} className="visit-card">
                  <div className="visit-head">
                    <strong>{s.sample_group === 'flagged_patch' ? 'Flagged patch' : 'Typical patch'} · {s.ground_outcome}</strong>
                    <small>{s.visit_date} · split: {s.dataset_split}{s.crop_stage ? ` · ${s.crop_stage}` : ''}</small>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </details>
    </section>
  )
}
