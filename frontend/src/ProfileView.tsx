import { useEffect, useState } from 'react'
import { ArrowUpRight, Bell, FlaskConical, Globe, LogOut, ShieldAlert, Sun, Type, Volume2 } from 'lucide-react'
import { api, apiUpload, type HyperspectralLabResult, type Lang, type User, type ValidationReport } from './api'
import { LANG_LABELS, UI_COPY } from './i18n'
import SpectralProfileChart from './components/charts/SpectralProfileChart'

export default function ProfileView({
  user,
  lang,
  farmsCount,
  savingPrefs,
  prefsMessage,
  busy,
  sunlightMode = false,
  onToggleSunlightMode,
  onUpdatePreferences,
  onLogout,
}: {
  user: User
  lang: Lang
  farmsCount: number
  savingPrefs: boolean
  prefsMessage: string
  busy: boolean
  sunlightMode?: boolean
  onToggleSunlightMode?: (enabled: boolean) => void
  onUpdatePreferences: (patch: {
    preferred_language?: Lang
    large_text?: boolean
    read_aloud?: boolean
    alerts_enabled?: boolean
  }) => Promise<void>
  onLogout: () => Promise<void>
}) {
  const p = UI_COPY[lang].profileTab
  const copy = UI_COPY[lang]
  const [report, setReport] = useState<ValidationReport | null>(null)
  const [labTif, setLabTif] = useState<File | null>(null)
  const [labHdr, setLabHdr] = useState<File | null>(null)
  const [labBusy, setLabBusy] = useState(false)
  const [labError, setLabError] = useState('')
  const [labResult, setLabResult] = useState<HyperspectralLabResult | null>(null)

  async function runHyperspectralLab(event: React.FormEvent) {
    event.preventDefault()
    if (!labTif) return
    setLabBusy(true)
    setLabError('')
    try {
      const form = new FormData()
      form.append('geotiff', labTif)
      if (labHdr) form.append('envi_hdr', labHdr)
      const res = await apiUpload<HyperspectralLabResult>('/hyperspectral/analyze', form)
      setLabResult(res)
    } catch (e) {
      setLabError((e as Error).message)
    } finally {
      setLabBusy(false)
    }
  }

  useEffect(() => {
    api<ValidationReport>('/validation/report')
      .then(setReport)
      .catch(() => {
        /* Report stays optional if endpoint unavailable during upgrade. */
      })
  }, [farmsCount])

  return (
    <div className="profile-view">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{p.eyebrow}</p>
          <h1>{p.heading}</h1>
          <p>{p.subtitle}</p>
        </div>
      </div>

      <div className="profile-grid">
        <section className="panel" aria-labelledby="profile-lang-heading">
          <div className="panel-title">
            <h2 id="profile-lang-heading">
              <Globe size={18} aria-hidden="true" /> {p.languageHeading}
            </h2>
          </div>
          <p className="hint">{p.languageHelp}</p>

          <div className="profile-lang-group" role="group" aria-label={p.languageHeading}>
            {(['en', 'mr', 'hi'] as Lang[]).map(code => (
              <button
                key={code}
                type="button"
                aria-pressed={lang === code}
                disabled={savingPrefs}
                onClick={() => void onUpdatePreferences({ preferred_language: code })}
              >
                {LANG_LABELS[code]}
              </button>
            ))}
          </div>

          <div className="profile-toggles">
            <h3>{p.accessibilityHeading}</h3>
            <label className="profile-toggle-row">
              <div>
                <strong>
                  <Type size={16} aria-hidden="true" /> {p.largeTextLabel}
                </strong>
                <small>{p.largeTextHelp}</small>
              </div>
              <input
                type="checkbox"
                checked={user.large_text}
                disabled={savingPrefs}
                onChange={e => void onUpdatePreferences({ large_text: e.target.checked })}
              />
            </label>

            <label className="profile-toggle-row">
              <div>
                <strong>
                  <Volume2 size={16} aria-hidden="true" /> {p.readAloudLabel}
                </strong>
                <small>{p.readAloudHelp}</small>
              </div>
              <input
                type="checkbox"
                checked={user.read_aloud}
                disabled={savingPrefs}
                onChange={e => void onUpdatePreferences({ read_aloud: e.target.checked })}
              />
            </label>

            <label className="profile-toggle-row">
              <div>
                <strong>
                  <Bell size={16} aria-hidden="true" /> {p.alertsLabel}
                </strong>
                <small>{p.alertsHelp}</small>
              </div>
              <input
                type="checkbox"
                checked={user.alerts_enabled}
                disabled={savingPrefs}
                onChange={e => void onUpdatePreferences({ alerts_enabled: e.target.checked })}
              />
            </label>

            {onToggleSunlightMode && (
              <label className="profile-toggle-row">
                <div>
                  <strong>
                    <Sun size={16} aria-hidden="true" /> Daylight field mode
                  </strong>
                  <small>Switches from Obsidian dark studio to crisp high-contrast daylight theme for bright outdoor phone reading. Saved on this device.</small>
                </div>
                <input
                  type="checkbox"
                  checked={sunlightMode}
                  onChange={e => onToggleSunlightMode(e.target.checked)}
                />
              </label>
            )}
          </div>

          {(savingPrefs || prefsMessage) && (
            <p className="hint" role="status">
              {savingPrefs ? p.savingNote : prefsMessage}
            </p>
          )}
        </section>

        <aside className="panel profile-side" aria-labelledby="profile-account-heading">
          <div className="panel-title">
            <h2 id="profile-account-heading">{p.accountHeading}</h2>
          </div>
          <dl className="profile-dl">
            <div>
              <dt>{copy.myFarms}</dt>
              <dd>{user.display_name}</dd>
            </div>
            <div>
              <dt>{p.usernameLabel}</dt>
              <dd>@{user.username}</dd>
            </div>
            <div>
              <dt>{p.farmsCountLabel}</dt>
              <dd>{farmsCount}</dd>
            </div>
          </dl>

          <div className="profile-safety-box">
            <strong>
              <ShieldAlert size={16} aria-hidden="true" /> {p.limitationTitle}
            </strong>
            <p>{p.limitationBody}</p>
          </div>

          <div className="profile-actions">
            <a className="secondary profile-link-btn" href="/status">
              {p.diagnosticsLink} <ArrowUpRight size={15} />
            </a>
            <button type="button" className="secondary wide" onClick={() => void onLogout()} disabled={busy}>
              <LogOut size={16} />
              {copy.signOut}
            </button>
          </div>
        </aside>
      </div>

      {report && (
        <section className="panel val-report-card" aria-labelledby="val-report-heading">
          <div className="panel-title">
            <h2 id="val-report-heading">
              <FlaskConical size={18} aria-hidden="true" /> Field validation & prototype report (V01 / V02)
            </h2>
            <span className={`sat-status-pill sat-status-${report.effectiveness_claims_open ? 'partial' : 'ready'}`}>
              {report.release_classification === 'research_prototype'
                ? '! Research prototype · claims open'
                : '✓ Pilot evaluated'}
            </span>
          </div>
          <p className="hint">{report.summary}</p>

          <div className="val-metrics-grid">
            <div className="home-fact-box">
              <span className="eyebrow">HELD-OUT EVALUATION SAMPLES</span>
              <strong>{report.sample_sizes.evaluation_labeled_samples} labeled</strong>
              <small>
                TP {report.confusion_matrix.true_positives} · False alarms {report.confusion_matrix.false_alarms} ·
                Missed {report.confusion_matrix.missed_cases} · Stable {report.confusion_matrix.verified_stable}
              </small>
            </div>
            <div className="home-fact-box">
              <span className="eyebrow">EXCLUDED & ISOLATED SPLITS</span>
              <strong>{report.sample_sizes.evaluation_unknown_excluded} unknown excluded</strong>
              <small>
                Training samples isolated: {report.sample_sizes.training_samples_isolated} · Flagged:{' '}
                {report.sample_sizes.evaluation_flagged_sampled} / Typical:{' '}
                {report.sample_sizes.evaluation_typical_sampled}
              </small>
            </div>
            <div className="home-fact-box">
              <span className="eyebrow">LAPTOP RESOURCES (CPU / RAM)</span>
              <strong>
                {report.laptop_resources.process_rss_mb !== null
                  ? `${report.laptop_resources.process_rss_mb} MB RSS`
                  : 'CPU-only worker'}
              </strong>
              <small>
                {report.laptop_resources.cpu_cores} cores · PostGIS {report.laptop_resources.postgis_query_ms} ms ·{' '}
                {report.laptop_resources.gpu_required ? 'GPU used' : 'GPU not required'}
              </small>
            </div>
          </div>

          <details className="val-limits-details">
            <summary>Untested claims & known limitations</summary>
            <ul>
              {report.untested_claims.map(c => (
                <li key={c}>Untested: {c}</li>
              ))}
              {report.known_limitations.map(l => (
                <li key={l}>Limit: {l}</li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <details className="panel val-report-card">
        <summary>
          <strong>Research Lab · Local GeoTIFF / ENVI Hyperspectral Analyzer</strong>
        </summary>
        <p className="hint" style={{ marginTop: 10 }}>
          Upload a local EnMAP, AVIRIS, or multi-band GeoTIFF (with optional ENVI `.hdr` wavelengths) to inspect
          PCA variance, K-Means clusters, Isolation Forest outliers, and NDVI/NDRE statistics locally at ₹0.
          Never alters farm field alerts.
        </p>
        <form className="sat-controls" style={{ marginTop: 12 }} onSubmit={e => void runHyperspectralLab(e)}>
          <label>
            GeoTIFF raster (.tif)
            <input
              type="file"
              accept=".tif,.tiff"
              onChange={e => setLabTif(e.target.files?.[0] || null)}
              required
            />
          </label>
          <label>
            Optional ENVI header (.hdr)
            <input
              type="file"
              accept=".hdr,.txt"
              onChange={e => setLabHdr(e.target.files?.[0] || null)}
            />
          </label>
          <button type="submit" className="secondary" disabled={!labTif || labBusy}>
            {labBusy ? 'Analyzing…' : 'Analyze GeoTIFF'}
          </button>
        </form>
        {labError && <p role="alert" className="error">{labError}</p>}
        {labResult && (
          <div className="sat-provenance-banner">
            <p>
              <strong>{labResult.filename}</strong> · {labResult.raster_metadata.width}×
              {labResult.raster_metadata.height} · {labResult.raster_metadata.band_count} bands · Band mode:{' '}
              <code>{labResult.band_selection.mode}</code> (Red #{labResult.band_selection.red_band}, NIR #
              {labResult.band_selection.nir_band})
            </p>
            <p>
              NDVI median <strong>{labResult.ndvi_stats.median.toFixed(3)}</strong> (
              {labResult.ndvi_stats.min.toFixed(2)} to {labResult.ndvi_stats.max.toFixed(2)})
              {labResult.ndre_stats ? ` · NDRE median ${labResult.ndre_stats.median.toFixed(3)}` : ''} · PCA
              variance: [{labResult.pca_explained_variance_ratio.join(', ')}] · Anomalies:{' '}
              {labResult.anomaly_percentage}%
            </p>
            <img
              src={labResult.ndvi_preview_data_url}
              alt={`Uploaded NDVI preview for ${labResult.filename}`}
              style={{ maxWidth: 220, borderRadius: 8, imageRendering: 'pixelated', marginTop: 6 }}
            />
            {labResult.spectral_profile?.length > 0 && (
              <SpectralProfileChart profile={labResult.spectral_profile} />
            )}
            <p className="hint">{labResult.disclaimer}</p>
          </div>
        )}
      </details>
    </div>
  )
}
