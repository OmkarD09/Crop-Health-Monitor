import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Bell, CalendarClock, CloudRain, RefreshCw } from 'lucide-react'
import {
  api,
  acres,
  type Analysis,
  type Farm,
  type FarmTimeline,
  type MonitoringStatus,
  type WeatherSnapshot,
} from './api'

export default function WeatherMonitoring({
  farm,
  activeAnalysis,
  refreshKey = 0,
}: {
  farm: Farm
  activeAnalysis: Analysis | null
  refreshKey?: number
}) {
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null)
  const [monitoring, setMonitoring] = useState<MonitoringStatus | null>(null)
  const [timeline, setTimeline] = useState<FarmTimeline | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  const loadAll = useCallback(async () => {
    try {
      const [w, m, t] = await Promise.all([
        api<WeatherSnapshot>(`/farms/${farm.id}/weather`),
        api<MonitoringStatus>(`/farms/${farm.id}/monitoring`),
        api<FarmTimeline>(`/farms/${farm.id}/timeline`),
      ])
      setWeather(w)
      setMonitoring(m)
      setTimeline(t)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [farm.id])

  useEffect(() => {
    void loadAll()
  }, [loadAll, activeAnalysis?.id, activeAnalysis?.state, refreshKey])

  async function runCheck() {
    setChecking(true)
    setError('')
    try {
      const res = await api<{ monitoring: MonitoringStatus; weather: WeatherSnapshot }>(
        `/farms/${farm.id}/monitoring/check`,
        'POST'
      )
      setMonitoring(res.monitoring)
      setWeather(res.weather)
      setTimeline(await api<FarmTimeline>(`/farms/${farm.id}/timeline`))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }

  async function acknowledge(alertId: string) {
    try {
      await api(`/alerts/${alertId}/acknowledge`, 'PATCH')
      setTimeline(await api<FarmTimeline>(`/farms/${farm.id}/timeline`))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const recentObs = (weather?.daily || []).filter(d => d.kind === 'observation').slice(-4)
  const forecast = (weather?.daily || []).filter(d => d.kind === 'forecast').slice(0, 4)

  return (
    <section className="panel wm-section" aria-labelledby="wm-heading">
      <div className="sat-header">
        <div>
          <p className="eyebrow">PHASE 7 · WEATHER, MONITORING & HISTORY</p>
          <h2 id="wm-heading">Weather and monitoring timeline</h2>
          <p className="sat-subtitle">
            Attributed local weather context, scheduled check status, deduplicated alerts and recovery history.
          </p>
        </div>
        <button type="button" className="secondary" onClick={() => void runCheck()} disabled={checking}>
          <RefreshCw size={15} className={checking ? 'sat-spin' : ''} />
          {checking ? 'Checking…' : 'Run monitoring check'}
        </button>
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className="wm-grid">
        <div className="ai-card">
          <div className="ai-card-head">
            <h3><CloudRain size={17} /> Local weather context</h3>
            {weather && (
              <span className={`sat-status-pill sat-status-${weather.status === 'available' ? 'ready' : 'failed'}`}>
                {weather.status === 'available' ? 'Available' : 'Unavailable'}
              </span>
            )}
          </div>

          {weather?.error && (
            <div className="map-note" role="status">
              <AlertTriangle size={14} /> {weather.error}
            </div>
          )}

          {weather && !!weather.daily.length && (
            <>
              <div className="wm-weather-cols">
                <div>
                  <span className="eyebrow">RECENT OBSERVED</span>
                  <ul className="wm-day-list">
                    {recentObs.map(d => (
                      <li key={d.date}>
                        <span>{d.date}</span>
                        <strong>
                          {d.temp_min_c ?? '—'}–{d.temp_max_c ?? '—'}°C · {d.precip_mm ?? 0} mm rain
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <span className="eyebrow">FORECAST</span>
                  <ul className="wm-day-list">
                    {forecast.map(d => (
                      <li key={d.date}>
                        <span>{d.date}</span>
                        <strong>
                          {d.temp_min_c ?? '—'}–{d.temp_max_c ?? '—'}°C · {d.precip_mm ?? 0} mm rain
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <small className="wm-attrib">
                {weather.attribution} · ~{weather.location_precision_km} km grid ({weather.grid_lat.toFixed(2)}, {weather.grid_lon.toFixed(2)}) · Updated {weather.fetched_at.slice(0, 16).replace('T', ' ')} UTC
              </small>
            </>
          )}

          {monitoring && (
            <div className="wm-monitor-box">
              <div className="visit-head">
                <strong>Monitoring health</strong>
                <span className={`sat-status-pill sat-status-${monitoring.latest_check?.status === 'ok' ? 'ready' : monitoring.downtime_active ? 'failed' : 'blocked'}`}>
                  {monitoring.latest_check ? monitoring.latest_check.status : 'Not checked yet'}
                </span>
              </div>
              <small>
                Last successful check:{' '}
                {monitoring.last_successful_check
                  ? monitoring.last_successful_check.slice(0, 16).replace('T', ' ') + ' UTC'
                  : 'None recorded yet'}
              </small>
              {monitoring.downtime_active && monitoring.latest_check?.downtime_reason && (
                <p className="map-note">
                  Visible downtime: {monitoring.latest_check.downtime_reason}
                </p>
              )}
              {!!monitoring.offline_gaps.length && (
                <small>
                  Recent outage/degraded checks logged: {monitoring.offline_gaps.length}
                </small>
              )}
            </div>
          )}
        </div>

        <div className="ai-card">
          <div className="ai-card-head">
            <h3><CalendarClock size={17} /> Alerts, visits & recovery timeline</h3>
            <span className="sat-status-pill">
              <Bell size={12} /> {timeline?.alerts.length || 0} alert(s)
            </span>
          </div>

          {!!timeline?.alerts.length && (
            <div className="wm-alerts-box" aria-label="Deduplicated alerts">
              {timeline.alerts.map(a => (
                <div key={a.id} className="wm-alert-row">
                  <div>
                    <strong>{a.title}</strong>
                    <small>
                      {a.observed_at ? a.observed_at.slice(0, 10) : '—'} · {acres(a.affected_area_m2)} ac ·{' '}
                      {a.scene_id || 'analysis'}
                    </small>
                    <p>{a.message}</p>
                  </div>
                  {!a.acknowledged ? (
                    <button type="button" className="secondary" onClick={() => void acknowledge(a.id)}>
                      Acknowledge
                    </button>
                  ) : (
                    <span className="sat-status-pill">Acknowledged</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {!timeline?.events.length ? (
            <p className="hint">No alerts, field visits or satellite observations recorded yet.</p>
          ) : (
            <ol className="wm-timeline" aria-label="Farm history timeline">
              {timeline.events.map(ev => (
                <li key={ev.id} className={`wm-event wm-event-${ev.kind}`}>
                  <div className="visit-head">
                    <strong>{ev.title}</strong>
                    <small>{ev.event_at.slice(0, 10)} · {ev.kind}</small>
                  </div>
                  <p>{ev.detail}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  )
}
