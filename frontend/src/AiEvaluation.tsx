import { useEffect, useRef, useState } from 'react'
import { Bot, Cpu, MessageSquare, Mic, ShieldCheck, Volume2, VolumeX } from 'lucide-react'
import {
  api,
  type Analysis,
  type AssistantReport,
  type Farm,
  type Lang,
  type MlEvalReport,
} from './api'
import { LANG_LABELS, UI_COPY } from './i18n'
import { speakText, startListening, stopSpeaking } from './speech'

export default function AiEvaluation({
  farm,
  activeAnalysis,
  lang: initialLang = 'en',
  readAloudEnabled = true,
  onGoToMyFarm,
}: {
  farm: Farm
  activeAnalysis: Analysis | null
  lang?: Lang
  readAloudEnabled?: boolean
  onGoToMyFarm?: () => void
}) {
  const [lang, setLang] = useState<Lang>(initialLang)
  const copy = UI_COPY[lang].askAiTab
  const [question, setQuestion] = useState(UI_COPY[initialLang].askAiTab.examples[0])
  const [asking, setAsking] = useState(false)
  const [assistantReport, setAssistantReport] = useState<AssistantReport | null>(null)

  const [speaking, setSpeaking] = useState(false)
  const [speechNote, setSpeechNote] = useState('')
  const [listening, setListening] = useState(false)
  const [voiceNote, setVoiceNote] = useState('')
  const stopVoiceRef = useRef<(() => void) | null>(null)

  const [runningMl, setRunningMl] = useState(false)
  const [mlReport, setMlReport] = useState<MlEvalReport | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setLang(initialLang)
    setQuestion(UI_COPY[initialLang].askAiTab.examples[0])
  }, [initialLang])

  useEffect(() => {
    return () => {
      stopSpeaking()
      stopVoiceRef.current?.()
    }
  }, [activeAnalysis?.id])

  useEffect(() => {
    setAssistantReport(null)
    setMlReport(null)
    setError('')
    setSpeechNote('')
    setVoiceNote('')
    if (!activeAnalysis || (activeAnalysis.state !== 'ready' && activeAnalysis.state !== 'partial')) return
    api<MlEvalReport | null>(`/analyses/${activeAnalysis.id}/ml-eval`)
      .then(r => {
        if (r) setMlReport(r)
      })
      .catch(() => {
        /* Evaluation is optional until requested. */
      })
  }, [activeAnalysis?.id, activeAnalysis?.state])

  async function askQuestion(customQuestion?: string) {
    if (!activeAnalysis) return
    const q = customQuestion ?? question
    setAsking(true)
    setError('')
    setSpeechNote('')
    try {
      const res = await api<AssistantReport>(`/analyses/${activeAnalysis.id}/ask`, 'POST', {
        language: lang,
        question: q.trim() || null,
        compare_candidates: false,
      })
      setAssistantReport(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAsking(false)
    }
  }

  function handleSpeakAnswer() {
    if (!assistantReport?.answer) return
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    const ok = speakText(assistantReport.answer, assistantReport.language, {
      onStart: () => {
        setSpeaking(true)
        setSpeechNote('')
      },
      onEnd: () => setSpeaking(false),
      onUnsupported: () => {
        setSpeaking(false)
        setSpeechNote(UI_COPY[lang].home.speechUnsupportedNote)
      },
    })
    if (!ok) {
      setSpeaking(false)
      setSpeechNote(UI_COPY[lang].home.speechUnsupportedNote)
    }
  }

  function handleVoiceInput() {
    if (listening) {
      stopVoiceRef.current?.()
      setListening(false)
      return
    }
    setVoiceNote('')
    setListening(true)
    stopVoiceRef.current = startListening(lang, {
      onTranscript: spoken => {
        setQuestion(spoken)
        void askQuestion(spoken)
      },
      onUnsupported: () => {
        setVoiceNote(copy.voiceUnsupported)
        setListening(false)
      },
      onEnd: () => setListening(false),
    })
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

  const hasUsableAnalysis =
    activeAnalysis && (activeAnalysis.state === 'ready' || activeAnalysis.state === 'partial')

  const simpleHeading =
    lang === 'mr' ? 'तुमच्या शेताबद्दल विचारा' : lang === 'hi' ? 'अपने खेत के बारे में पूछें' : 'Ask about your field'
  const simpleSub =
    lang === 'mr'
      ? 'एक साधा प्रश्न विचारा आणि तुमच्या शेतातील खऱ्या उपग्रह माहितीवर आधारित थेट उत्तर मिळवा.'
      : lang === 'hi'
        ? 'एक आसान सवाल पूछें और अपने खेत के असली सैटेलाइट डेटा पर आधारित सीधा उत्तर पाएँ।'
        : 'Ask one simple question and get a plain answer based only on your field’s real satellite readings.'
  const simpleAskLabel =
    lang === 'mr' ? 'उत्तर मिळवा' : lang === 'hi' ? 'उत्तर पाएँ' : 'Get answer'
  const simpleBusyLabel =
    lang === 'mr' ? 'उत्तर शोधत आहे…' : lang === 'hi' ? 'उत्तर खोज रहे हैं…' : 'Getting answer…'
  const techToggleLabel =
    lang === 'mr'
      ? 'तांत्रिक तपशील (अभियंते / मूल्यांकनासाठी)'
      : lang === 'hi'
        ? 'तकनीकी विवरण (वैकल्पिक)'
        : 'Technical details (model checks & ML gate)'

  return (
    <section className="panel ai-section" aria-labelledby="ai-heading">
      <div className="sat-header">
        <div>
          <h2 id="ai-heading">{simpleHeading}</h2>
          <p className="sat-subtitle">
            {simpleSub} ({farm.name})
          </p>
        </div>
      </div>

      {!hasUsableAnalysis ? (
        <div className="sat-empty" role="status">
          <strong>{copy.noAnalysisTitle}</strong>
          <p>{copy.noAnalysisBody}</p>
          {onGoToMyFarm && (
            <button type="button" className="secondary" style={{ marginTop: 12 }} onClick={onGoToMyFarm}>
              {copy.goToMyFarm}
            </button>
          )}
        </div>
      ) : (
        <>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}

          <div className="ai-card" style={{ maxWidth: 820 }}>
            <div className="ai-card-head">
              <h3><MessageSquare size={17} /> {farm.name}</h3>
              <div className="sat-mode-group" role="group" aria-label="Explanation language">
                {(['en', 'mr', 'hi'] as Lang[]).map(code => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={lang === code}
                    onClick={() => {
                      setLang(code)
                      setQuestion(UI_COPY[code].askAiTab.examples[0])
                    }}
                  >
                    {LANG_LABELS[code]}
                  </button>
                ))}
              </div>
            </div>

            <div className="ai-examples" role="group" aria-label={copy.exampleQuestionsLabel}>
              {copy.examples.map(ex => (
                <button
                  key={ex}
                  type="button"
                  className="secondary ai-example-chip"
                  onClick={() => {
                    setQuestion(ex)
                    void askQuestion(ex)
                  }}
                >
                  {ex}
                </button>
              ))}
            </div>

            <form
              className="ai-ask-form"
              onSubmit={e => {
                e.preventDefault()
                void askQuestion()
              }}
            >
              <label>
                {copy.questionLabel}
                <input
                  value={question}
                  onChange={e => setQuestion(e.target.value)}
                  maxLength={300}
                  placeholder={copy.questionPlaceholder}
                />
              </label>
              <div className="ai-ask-actions">
                {readAloudEnabled && (
                  <button
                    type="button"
                    className={`secondary ${listening ? 'is-listening' : ''}`.trim()}
                    onClick={handleVoiceInput}
                    aria-pressed={listening}
                  >
                    <Mic size={16} />
                    {listening ? copy.voiceListening : copy.voiceAsk}
                  </button>
                )}
                <button type="submit" disabled={asking}>
                  <Bot size={16} />
                  {asking ? simpleBusyLabel : simpleAskLabel}
                </button>
              </div>
            </form>

            {voiceNote && (
              <p className="map-note" role="status">
                {voiceNote}
              </p>
            )}

            {assistantReport && (
              <div className="ai-answer-box" aria-live="polite">
                <p className="ai-answer-text" style={{ fontSize: 17, lineHeight: 1.6, margin: 0 }}>
                  {assistantReport.answer}
                </p>
                <div
                  className="ai-answer-meta"
                  style={{
                    marginTop: 14,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px 16px',
                  }}
                >
                  <small style={{ color: 'var(--ink-soft)', minWidth: 0, lineHeight: 1.4 }}>
                    {assistantReport.facts?.latest_date
                      ? lang === 'mr'
                        ? `शेवटची प्रतिमा: ${assistantReport.facts.latest_date} · फक्त पाहणीसाठी सूचना`
                        : lang === 'hi'
                          ? `नवीनतम दृश्य: ${assistantReport.facts.latest_date} · केवल जाँच संकेत`
                          : `Based on ${assistantReport.facts.latest_date} satellite pass · Inspection lead, not a diagnosis`
                      : copy.verifiedAnswer}
                  </small>
                  {readAloudEnabled && (
                    <button
                      type="button"
                      className="secondary"
                      style={{ flexShrink: 0 }}
                      onClick={handleSpeakAnswer}
                      aria-pressed={speaking}
                    >
                      {speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}
                      {speaking ? copy.stopAnswer : copy.listenAnswer}
                    </button>
                  )}
                </div>
                {speechNote && <small className="hint">{speechNote}</small>}
              </div>
            )}
          </div>

          <details style={{ marginTop: 24, maxWidth: 820 }}>
            <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--ink-muted)', padding: '8px 0' }}>
              {techToggleLabel}
            </summary>
            <div style={{ display: 'grid', gap: 16, marginTop: 12 }}>
              {assistantReport && (
                <div className="ai-card">
                  <h3 style={{ margin: 0, fontSize: 15 }}>Model grounding check</h3>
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

              <div className="ai-card">
                <div className="ai-card-head">
                  <h3><Cpu size={17} /> {copy.techEvalTitle}</h3>
                  <button type="button" className="secondary" onClick={() => void runMlEval()} disabled={runningMl}>
                    {runningMl ? 'Evaluating…' : copy.runMl}
                  </button>
                </div>
                <p className="hint">{copy.techEvalSubtitle}</p>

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
          </details>
        </>
      )}
    </section>
  )
}
