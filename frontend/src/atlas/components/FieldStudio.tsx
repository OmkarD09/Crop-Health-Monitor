import { useEffect, useState } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ClipboardList, MessageSquare, PenTool, Printer, TrendingUp } from 'lucide-react'
import {
  answerDemoQuestion,
  DEMO_FARMS,
  SITE_COPY,
  type DemoFarm,
  type DemoVisit,
  type Lang,
} from '../../data/demoFarms'
import BoundarySketcher from './BoundarySketcher'

type StudioTab = 'overview' | 'visits' | 'sketch' | 'ask'

const STORAGE_KEY = 'chm_atlas_demo_visits_v1'

function loadStoredVisits(): Record<string, DemoVisit[]> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, DemoVisit[]>
  } catch {
    return {}
  }
}

export default function FieldStudio({
  lang,
  activeFarmId,
  onSelectFarm,
}: {
  lang: Lang
  activeFarmId: string
  onSelectFarm: (id: string) => void
}) {
  const copy = SITE_COPY[lang]
  const farm: DemoFarm = DEMO_FARMS.find(f => f.id === activeFarmId) || DEMO_FARMS[0]

  const [tab, setTab] = useState<StudioTab>('overview')
  const [sceneIdx, setSceneIdx] = useState(farm.scenes.length - 1)
  const [storedVisits, setStoredVisits] = useState<Record<string, DemoVisit[]>>(loadStoredVisits)
  const [patchInput, setPatchInput] = useState('Patch #1')
  const [outcomeInput, setOutcomeInput] = useState<DemoVisit['outcome']>('dry_soil')
  const [noteInput, setNoteInput] = useState('')
  const [question, setQuestion] = useState(copy.askSamples[0])
  const [answer, setAnswer] = useState(() => answerDemoQuestion(farm, lang, copy.askSamples[0]))

  useEffect(() => {
    setSceneIdx(farm.scenes.length - 1)
    setQuestion(copy.askSamples[0])
    setAnswer(answerDemoQuestion(farm, lang, copy.askSamples[0]))
  }, [farm.id, lang, copy.askSamples])

  const farmVisits = [...(storedVisits[farm.id] || []), ...farm.initialVisits]
  const activeScene = farm.scenes[Math.min(sceneIdx, farm.scenes.length - 1)]

  function saveVisit(e: React.FormEvent) {
    e.preventDefault()
    if (!noteInput.trim()) return
    const nextVisit: DemoVisit = {
      id: `v-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      patch: patchInput,
      outcome: outcomeInput,
      note: noteInput.trim(),
    }
    const nextMap = {
      ...storedVisits,
      [farm.id]: [nextVisit, ...(storedVisits[farm.id] || [])],
    }
    setStoredVisits(nextMap)
    setNoteInput('')
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextMap))
    } catch {
      /* Ignore storage limits. */
    }
  }

  function handleAsk(q: string) {
    setQuestion(q)
    setAnswer(answerDemoQuestion(farm, lang, q))
  }

  const polygonStr = farm.polygon.map(([x, y]) => `${x * 4},${y * 3}`).join(' ')

  return (
    <div className="studio-shell">
      <div className="studio-topbar">
        <div className="farm-selector" role="group" aria-label="Select demo farm">
          {DEMO_FARMS.map(f => (
            <button
              key={f.id}
              type="button"
              className="farm-pill"
              aria-pressed={f.id === farm.id}
              onClick={() => onSelectFarm(f.id)}
            >
              {f.name}
            </button>
          ))}
        </div>
        <button type="button" className="btn-outline" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print walk sheet
        </button>
      </div>

      <div className="studio-tabs" role="tablist" aria-label="Field studio sections">
        <button
          type="button"
          role="tab"
          className="studio-tab"
          aria-selected={tab === 'overview'}
          onClick={() => setTab('overview')}
        >
          <TrendingUp size={16} aria-hidden="true" /> Overview & charts
        </button>
        <button
          type="button"
          role="tab"
          className="studio-tab"
          aria-selected={tab === 'visits'}
          onClick={() => setTab('visits')}
        >
          <ClipboardList size={16} aria-hidden="true" /> Visit log ({farmVisits.length})
        </button>
        <button
          type="button"
          role="tab"
          className="studio-tab"
          aria-selected={tab === 'sketch'}
          onClick={() => setTab('sketch')}
        >
          <PenTool size={16} aria-hidden="true" /> Draw boundary
        </button>
        <button
          type="button"
          role="tab"
          className="studio-tab"
          aria-selected={tab === 'ask'}
          onClick={() => setTab('ask')}
        >
          <MessageSquare size={16} aria-hidden="true" /> {copy.askHeading}
        </button>
      </div>

      <div className="studio-body">
        {tab === 'overview' && (
          <div className="studio-overview-grid">
            <div className="studio-summary-col">
              <div className="studio-farm-head">
                <div>
                  <h3>{farm.name}</h3>
                  <p>
                    {farm.crop[lang]}, {farm.village}, sown {farm.sownDate}
                  </p>
                </div>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-soft)' }}>
                  {farm.coords}
                </span>
              </div>

              <p style={{ fontSize: 15, color: 'var(--ink-muted)', margin: 0 }}>
                {farm.summary[lang]}
              </p>

              <dl className="studio-stat-row">
                <div className="studio-stat">
                  <dt>Saved area</dt>
                  <dd>{farm.acres} ac</dd>
                </div>
                <div className="studio-stat">
                  <dt>Clear sky</dt>
                  <dd>{activeScene.clearPct}%</dd>
                </div>
                <div className="studio-stat">
                  <dt>Median greenness</dt>
                  <dd>{activeScene.medianGreenness.toFixed(2)}</dd>
                </div>
              </dl>

              <div className="studio-chart-box">
                <h4>Season greenness & rainfall (synthetic demo passes)</h4>
                <div className="studio-chart-wrap">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={farm.scenes} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'var(--ink-soft)' }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} />
                      <YAxis yAxisId="g" domain={[0.3, 0.85]} tick={{ fontSize: 12, fill: 'var(--moss)' }} axisLine={false} tickLine={false} />
                      <YAxis yAxisId="r" orientation="right" domain={[0, 'dataMax + 6']} tick={{ fontSize: 11, fill: 'var(--river)' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--paper-elevated)',
                          border: '1px solid var(--line-strong)',
                          borderRadius: 6,
                          color: 'var(--ink)',
                          fontSize: 12,
                        }}
                      />
                      <Bar yAxisId="r" dataKey="rain7dMm" name="7d rain (mm)" fill="var(--river)" fillOpacity={0.35} radius={[3, 3, 0, 0]} maxBarSize={28} />
                      <Line yAxisId="g" type="monotone" dataKey="medianGreenness" name="Greenness" stroke="var(--moss)" strokeWidth={2.6} dot={{ r: 4, fill: 'var(--moss)' }} activeDot={{ r: 6 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                <div className="scene-strip" role="group" aria-label="Select satellite observation date">
                  {farm.scenes.map((s, idx) => (
                    <button
                      key={s.date}
                      type="button"
                      className="scene-chip"
                      aria-pressed={idx === sceneIdx}
                      onClick={() => setSceneIdx(idx)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <p style={{ fontSize: 12, color: 'var(--ink-soft)', margin: '8px 0 0' }}>
                  Viewing {activeScene.satellite} pass on {activeScene.date} ({activeScene.resolution} resolution).
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gap: 20 }}>
              <div className="studio-poly-box">
                <svg className="studio-poly-svg" viewBox="0 0 400 300" role="img" aria-label={`${farm.name} saved polygon boundary`}>
                  <polygon
                    points={polygonStr}
                    fill="rgba(40, 86, 54, 0.45)"
                    stroke="#f2efe7"
                    strokeWidth="2"
                  />
                  {farm.zones.map(z => (
                    <g key={z.id}>
                      <circle
                        cx={z.xPct * 4}
                        cy={z.yPct * 3}
                        r={z.radiusPct * 2.1}
                        fill={
                          z.severity === 'high'
                            ? 'rgba(185, 61, 34, 0.42)'
                            : z.severity === 'watch'
                              ? 'rgba(156, 110, 24, 0.36)'
                              : z.severity === 'water'
                                ? 'rgba(38, 89, 118, 0.42)'
                                : 'rgba(40, 86, 54, 0.25)'
                        }
                        stroke={
                          z.severity === 'high'
                            ? '#f28b73'
                            : z.severity === 'watch'
                              ? '#e3c072'
                              : '#a9c7d8'
                        }
                        strokeWidth="1.5"
                      />
                      <text
                        x={z.xPct * 4}
                        y={z.yPct * 3 + 4}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="700"
                        fill="#f5f2eb"
                      >
                        {z.number}
                      </text>
                    </g>
                  ))}
                </svg>
                <div className="studio-poly-meta">
                  <span>{farm.hectares} hectares</span>
                  <span className="mono">{farm.coords}</span>
                </div>
              </div>

              <div>
                <h4 style={{ fontSize: 14, fontWeight: 600, margin: '0 0 10px' }}>
                  7-day weather context
                </h4>
                <div style={{ display: 'grid', gap: 6 }}>
                  {farm.weather.map(d => (
                    <div
                      key={d.date}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 13,
                        padding: '6px 0',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <span style={{ color: 'var(--ink-muted)' }}>
                        {d.day}, {d.date} ({d.kind === 'obs' ? 'observed' : 'forecast'})
                      </span>
                      <span className="mono">
                        {d.minC}–{d.maxC}°C, {d.rainMm} mm
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'visits' && (
          <div className="visits-layout">
            <form className="atlas-form" onSubmit={saveVisit}>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 22, margin: 0 }}>
                Record a field walk
              </h3>
              <label>
                Patch checked
                <select value={patchInput} onChange={e => setPatchInput(e.target.value)}>
                  {farm.zones.map(z => (
                    <option key={z.id} value={`Patch #${z.number}`}>
                      Patch #{z.number} ({z.label[lang]})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                What did you find on foot?
                <select value={outcomeInput} onChange={e => setOutcomeInput(e.target.value as DemoVisit['outcome'])}>
                  <option value="dry_soil">Dry soil or blocked dripper</option>
                  <option value="pest_signs">Pest or leaf stress signs</option>
                  <option value="drainage">Standing water or drainage</option>
                  <option value="normal">Looks normal in person</option>
                  <option value="recheck">Uncertain — recheck later</option>
                </select>
              </label>
              <label>
                Notes
                <textarea
                  rows={3}
                  required
                  value={noteInput}
                  onChange={e => setNoteInput(e.target.value)}
                  placeholder="Example: Checked row 4 emitters; cleared salt deposit…"
                />
              </label>
              <button type="submit" className="btn-primary">
                Save visit locally
              </button>
              <p style={{ fontSize: 12, color: 'var(--ink-soft)', margin: 0 }}>
                Saved in your browser storage only. Recovery is tracked separately after the next satellite image.
              </p>
            </form>

            <div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 22, margin: '0 0 12px' }}>
                Recorded visits for {farm.name}
              </h3>
              {farmVisits.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)' }}>No ground visits logged yet for this sample plot.</p>
              ) : (
                <div className="visit-entries">
                  {farmVisits.map(v => (
                    <article key={v.id} className="visit-entry">
                      <div className="visit-entry-head">
                        <strong>{v.patch}</strong>
                        <span className="mono" style={{ fontSize: 12, color: 'var(--ink-soft)' }}>
                          {v.date}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-muted)' }}>{v.note}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'sketch' && <BoundarySketcher />}

        {tab === 'ask' && (
          <div className="qa-layout">
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 24, margin: 0 }}>
              {copy.askHeading} for {farm.name}
            </h3>
            <div className="qa-samples">
              {copy.askSamples.map(sample => (
                <button
                  key={sample}
                  type="button"
                  className="btn-outline"
                  onClick={() => handleAsk(sample)}
                >
                  {sample}
                </button>
              ))}
            </div>
            <form
              className="qa-input-row"
              onSubmit={e => {
                e.preventDefault()
                handleAsk(question)
              }}
            >
              <label className="sr-only" htmlFor="studio-qa-input">
                {copy.askPlaceholder}
              </label>
              <input
                id="studio-qa-input"
                value={question}
                onChange={e => setQuestion(e.target.value)}
                placeholder={copy.askPlaceholder}
              />
              <button type="submit" className="btn-primary">
                {copy.askSend}
              </button>
            </form>
            <div className="qa-answer" role="status" aria-live="polite">
              {answer}
            </div>
            <p style={{ fontSize: 12, color: 'var(--ink-soft)', margin: 0 }}>
              Deterministic grounded response from this demo plot’s numbers. No AI guessing or disease diagnosis.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
