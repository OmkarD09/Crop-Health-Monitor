import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Leaf, Plus, Sprout } from 'lucide-react'
import {
  api,
  acres,
  hectares,
  type Analysis,
  type Farm,
  type Lang,
  type Season,
  type Version,
  type ZonesPayload,
} from '../../api'
import { UI_COPY } from '../../i18n'
import FarmMap, { type SceneFootprintOverlay } from '../../FarmMap'
import ErrorBoundary from '../../components/ui/ErrorBoundary'
import ScrollReveal from '../../components/ui/ScrollReveal'
import { WorkspaceSkeleton } from '../../components/ui/Skeleton'
import { useToast } from '../../components/ui/ToastProvider'
import SceneTrendChart from '../../components/charts/SceneTrendChart'

const SatelliteAnalysis = lazy(() => import('../../SatelliteAnalysis'))
const InspectionZones = lazy(() => import('../../InspectionZones'))

export default function FarmDetail({
  farm,
  lang,
  onEdit,
  onBack,
  onRefresh,
  onAnalysesSync,
  onZonesSync,
  onVisitsChange,
}: {
  farm: Farm
  lang: Lang
  onEdit: () => void
  onBack: () => void
  onRefresh: (f: Farm) => void
  onAnalysesSync: (items: Analysis[], current: Analysis | null) => void
  onZonesSync: (z: ZonesPayload | null) => void
  onVisitsChange: () => void
}) {
  const copy = UI_COPY[lang]
  const { notify } = useToast()
  const [versions, setVersions] = useState<Version[]>([])
  const [version, setVersion] = useState<number>(farm.boundary_version)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addSeason, setAddSeason] = useState(false)
  const [farmAnalyses, setFarmAnalyses] = useState<Analysis[]>([])
  const [activeAnalysis, setActiveAnalysis] = useState<Analysis | null>(null)
  const [previewFootprint, setPreviewFootprint] = useState<SceneFootprintOverlay | null>(null)

  const handleAnalysesChange = useCallback(
    (items: Analysis[], current: Analysis | null) => {
      setFarmAnalyses(items)
      setActiveAnalysis(current)
      onAnalysesSync(items, current)
    },
    [onAnalysesSync]
  )

  useEffect(() => {
    api<Version[]>('/farms/' + farm.id + '/boundaries')
      .then(setVersions)
      .catch(e => setError(e.message))
  }, [farm.id, farm.boundary_version])

  const selected = versions.find(v => v.version === version)
  const boundary = selected?.boundary || farm.boundary

  async function saveSeason(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await api<Season>('/farms/' + farm.id + '/seasons', 'POST', {
        crop: data.get('crop'),
        sowing_date: data.get('sowing_date'),
        end_date: data.get('end_date') || null,
      })
      onRefresh(await api<Farm>('/farms/' + farm.id))
      setAddSeason(false)
      notify('Crop season saved.', 'success')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="view-enter">
      <button type="button" className="text-button back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> {copy.allFarms}
      </button>

      <div className="page-heading">
        <div>
          <h1>{farm.name}</h1>
          <p>Your saved boundary, priority inspection checklist and crop seasons.</p>
        </div>
        <button type="button" className="secondary" onClick={onEdit}>
          {copy.editBoundary}
        </button>
      </div>

      <div className="editor-grid">
        <section className="panel map-panel">
          <div className="panel-title">
            <h2>Field boundary</h2>
            <span>Version {version}</span>
          </div>
          <FarmMap
            key={farm.id + '-' + version}
            points={boundary.coordinates[0].slice(0, -1)}
            footprint={previewFootprint}
            onHideFootprint={() => setPreviewFootprint(null)}
          />
          <div className="detail-bottom">
            <div>
              <p className="eyebrow">FIELD AREA</p>
              <strong>{acres(selected?.area_m2 || farm.area_m2)} acres</strong>
              <p>{hectares(selected?.area_m2 || farm.area_m2)} hectares</p>
            </div>
            <label>
              Boundary history
              <select value={version} onChange={e => setVersion(Number(e.target.value))}>
                {(versions.length ? versions : [{ version: farm.boundary_version }]).map(v => (
                  <option key={v.version} value={v.version}>
                    Version {v.version}
                    {v.version === farm.boundary_version ? ' · Current' : ' · Archived'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {version !== farm.boundary_version && (
            <p className="hint">
              Viewing an earlier boundary. Your current saved outline is version {farm.boundary_version}.
            </p>
          )}
        </section>

        <aside className="panel season-panel">
          <div className="panel-title">
            <h2>Crop seasons</h2>
            <Sprout size={21} aria-hidden="true" />
          </div>
          <p>Keep a record of what you grow and when you sow.</p>
          <ol className="seasons">
            {farm.seasons?.map(s => (
              <li key={s.id}>
                <span className="season-dot">
                  <Leaf size={17} aria-hidden="true" />
                </span>
                <div>
                  <h3>{s.crop}</h3>
                  <p>Sown {s.sowing_date}</p>
                  {s.end_date && <small>Ended {s.end_date}</small>}
                </div>
              </li>
            ))}
          </ol>
          {!addSeason ? (
            <button type="button" className="secondary wide" onClick={() => setAddSeason(true)}>
              <Plus size={17} aria-hidden="true" />
              Add season
            </button>
          ) : (
            <form onSubmit={saveSeason}>
              <fieldset disabled={busy}>
                <label>
                  Crop
                  <input name="crop" required maxLength={80} />
                </label>
                <label>
                  Sowing date
                  <input name="sowing_date" type="date" required />
                </label>
                <label>
                  End date <small>Optional</small>
                  <input name="end_date" type="date" />
                </label>
                <button className="wide" type="submit">
                  {busy ? 'Saving…' : 'Save season'}
                </button>
                <button type="button" className="text-button" onClick={() => setAddSeason(false)}>
                  Cancel
                </button>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </aside>
      </div>

      {farmAnalyses.filter(a => a.state === 'ready' || a.state === 'partial').length >= 2 && (
        <ScrollReveal delayMs={60}>
          <div style={{ marginTop: 22 }}>
            <SceneTrendChart analyses={farmAnalyses} />
          </div>
        </ScrollReveal>
      )}

      <ErrorBoundary fallbackTitle="Satellite workspace could not load">
        <Suspense fallback={<WorkspaceSkeleton label="Loading satellite workspace…" />}>
          <ScrollReveal delayMs={80}>
            <SatelliteAnalysis
              farm={farm}
              versions={versions}
              footprint={previewFootprint}
              onFootprintChange={setPreviewFootprint}
              onAnalysesChange={handleAnalysesChange}
            />
          </ScrollReveal>
          <ScrollReveal delayMs={120}>
            <InspectionZones
              farm={farm}
              analyses={farmAnalyses}
              activeAnalysis={activeAnalysis}
              lang={lang}
              onVisitsChange={onVisitsChange}
              onZonesChange={onZonesSync}
            />
          </ScrollReveal>
        </Suspense>
      </ErrorBoundary>
    </div>
  )
}
