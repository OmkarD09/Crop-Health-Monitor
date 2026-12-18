import { useEffect, useState } from 'react'
import { Bot, Cpu, MessageSquare, ShieldCheck } from 'lucide-react'
import {
  api,
  type Analysis,
  type AssistantReport,
  type Farm,
  type MlEvalReport,
} from './api'

type Lang = 'en' | 'mr' | 'hi'

const LANG_LABELS: Record<Lang, string> = {
  en: 'English',
  mr: 'मराठी',
  hi: 'हिन्दी',
}

export default function AiEvaluation({
  farm,
  activeAnalysis,
}: {
  farm: Farm
  activeAnalysis: Analysis | null
}) {
  const [lang, setLang] = useState<Lang>('en')
  const [question, setQuestion] = useState('Where should I walk first?')
  const [asking, setAsking] = useState(false)
  const [assistantReport, setAssistantReport] = useState<AssistantReport | null>(null)

  const [runningMl, setRunningMl] = useState(false)
  const [mlReport, setMlReport] = useState<MlEvalReport | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setAssistantReport(null)
    setMlReport(null)
    setError('')
    if (!activeAnalysis || (activeAnalysis.state !== 'ready' && activeAnalysis.state !== 'partial')) return
    api<MlEvalReport | null>(`/analyses/${activeAnalysis.id}/ml-eval`)
      .then(r => {
        if (r) setMlReport(r)
      })
      .catch(() => {
        /* Evaluation is optional until requested. */
      })
  }, [activeAnalysis?.id, activeAnalysis?.state])

  async function askAssistant(event: React.FormEvent) {
    event.preventDefault()
    if (!activeAnalysis) return
    setAsking(true)
    setError('')
    try {
      const res = await api<AssistantReport>(`/analyses/${activeAnalysis.id}/ask`, 'POST', {
        language: lang,
        question: question.trim() || null,
        compare_candidates: true,
      })
      setAssistantReport(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAsking(false)
    }
  }

  async function runMlEval() {
    if (!activeAnalysis) return
    setRunningMl(true)
    setError('')
    try {
      const res = await api<MlEvalReport>(`/analyses/${activeAnalysis.id}/ml-eval`, 'POST')
      setMlReport(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRunningMl(false)
    }
  }

  if (!activeAnalysis || (activeAnalysis.state !== 'ready' && activeAnalysis.state !== 'partial')) {
    return null
  }

  return (
    <section className="panel ai-section" aria-labelledby="ai-heading">
      <div className="sat-header">
        <div>
          <p className="eyebrow">PHASE 6 · EVALUATED AI & GROUNDED EXPLANATIONS</p>
          <h2 id="ai-heading">Ask AI and model evaluation</h2>
          <p className="sat-subtitle">
            Summaries use verified measurements from {farm.name} with automatic template fallback when no GPU model is running.
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className="ai-grid">
        <div className="ai-card">
          <div className="ai-card-head">
            <h3><MessageSquare size={17} /> Ask AI (M02)</h3>
            <div className="sat-mode-group" role="group" aria-label="Explanation language">
              {(['en', 'mr', 'hi'] as Lang[]).map(code => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  onClick={() => setLang(code)}
                >
                  {LANG_LABELS[code]}
                </button>
              ))}
            </div>
          </div>

          <form className="ai-ask-form" onSubmit={e => void askAssistant(e)}>
            <label>
              Question
              <input
                value={question}
                onChange={e => setQuestion(e.target.value)}
                maxLength={300}
                placeholder="Where should I walk first?"
              />
            </label>
            <button type="submit" disabled={asking}>
              <Bot size={16} />
              {asking ? 'Checking models…' : 'Explain measurements'}
            </button>
          </form>

          {assistantReport && (
            <div className="ai-answer-box">
              <div className="ai-answer-meta">
                <strong>Verified answer</strong>
                <span className="sat-status-pill">
                  Source: {assistantReport.source_used === 'template_fallback' ? 'Template fallback (no GPU)' : assistantReport.source_used}
                </span>
              </div>
              <p className="ai-answer-text">{assistantReport.answer}</p>

              <div className="ai-cand-list" aria-label="Assistant candidate comparison">
                {assistantReport.candidates.map(c => (
                  <div key={c.candidate} className="ai-cand-row">
                    <div>
                      <strong>{c.candidate}</strong> <small>({c.model})</small>
                    </div>
                    <span className={`sat-status-pill sat-status-${c.decision === 'adopted' || c.decision === 'available_verified' ? 'ready' : 'blocked'}`}>
                      {c.decision} · {c.runtime_ms} ms
                    </span>
                    <small className="ai-cand-reason">{c.reason}</small>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="ai-card">
          <div className="ai-card-head">
            <h3><Cpu size={17} /> ML vs. Rules & XGBoost Gate (M01 / M03)</h3>
            <button type="button" className="secondary" onClick={() => void runMlEval()} disabled={runningMl}>
              {runningMl ? 'Evaluating…' : 'Run ML comparison'}
            </button>
          </div>
          <p className="hint">
            Benchmarks K-Means and Isolation Forest against Phase 5 rules and checks whether independent field labels allow XGBoost training.
          </p>

          {mlReport && (
            <div className="ai-ml-results">
              <div className="ai-rule-badge">
                <ShieldCheck size={16} />
                <span>
                  <strong>{mlReport.rule_baseline.name || 'Phase 5 rules'}:</strong>{' '}
                  {mlReport.rule_baseline.decision} ({mlReport.rule_baseline.flagged_pixels} flagged / {mlReport.valid_pixels} valid pixels)
                </span>
              </div>

              {!!mlReport.candidates.length && (
                <div className="ai-cand-list">
                  {mlReport.candidates.map(cand => (
                    <div key={cand.name} className="ai-cand-row">
                      <div>
                        <strong>{cand.name}</strong>
                      </div>
                      <span className="sat-status-pill sat-status-blocked">
                        {cand.decision} · {cand.runtime_ms} ms · {cand.peak_memory_kb} KB
                      </span>
                      <small className="ai-cand-reason">
                        Agreement {(cand.agreement_rate * 100).toFixed(1)}% · False alarms vs rules: {cand.false_alarms_vs_rules} · Misses vs rules: {cand.misses_vs_rules}. {cand.reason}
                      </small>
                    </div>
                  ))}
                </div>
              )}

              <div className="ai-xgb-box">
                <div className="visit-head">
                  <strong>XGBoost supervised gate (M03)</strong>
                  <span className={`sat-status-pill sat-status-${mlReport.xgboost_gate.ready ? 'ready' : 'blocked'}`}>
                    {mlReport.xgboost_gate.decision}
                  </span>
                </div>
                <p>{mlReport.xgboost_gate.reason}</p>
                <small>
                  Labeled visits: {mlReport.xgboost_gate.counts.labeled_visits}/{mlReport.xgboost_gate.thresholds.min_visits} ·
                  Farms: {mlReport.xgboost_gate.counts.labeled_farms}/{mlReport.xgboost_gate.thresholds.min_farms} ·
                  Seasons: {mlReport.xgboost_gate.counts.labeled_seasons}/{mlReport.xgboost_gate.thresholds.min_seasons}
                </small>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
