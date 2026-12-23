import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Mic, Send, Square, Volume2 } from 'lucide-react'
import AiEvaluation from '../../AiEvaluation'
import { api, type Analysis } from '../../api'
import { startListening, stopSpeaking, speakText } from '../../speech'
import { answerDemoQuestion, SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

type QaTurn = {
  id: string
  farmId: string
  lang: Lang
  question: string
  answer: string
  groundedDate: string
  clearPct: number
}

const STORAGE_QA = 'chm_atlas_qa_turns_v1'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    selectField: string
    activeLang: string
    quickPrompts: string
    readAloud: string
    stopSpeech: string
    voiceInput: string
    listening: string
    speechUnsupported: string
    micUnsupported: string
    grounded: (date: string, pct: number) => string
    clearThread: string
    disclaimer: string
  }
> = {
  en: {
    title: 'Grounded Field Q&A',
    lead: 'Ask plain questions by text or voice in English, Marathi, or Hindi. When signed in, compare grounded AI candidates and inspect the ML anomaly & XGBoost readiness gate.',
    selectField: 'Active field',
    activeLang: 'Reply language',
    quickPrompts: 'Suggested questions',
    readAloud: 'Read aloud',
    stopSpeech: 'Stop',
    voiceInput: 'Speak question',
    listening: 'Listening…',
    speechUnsupported: 'Read aloud is not supported in this browser.',
    micUnsupported: 'Voice input is not supported in this browser. Type your question instead.',
    grounded: (date, pct) => `Grounded in ${date} Copernicus pass (${pct}% clear sky) & Open-Meteo weather`,
    clearThread: 'Reset thread',
    disclaimer: 'Preview Q&A uses real Maharashtra coordinates, Sentinel overpass dates/cloud %, and Open-Meteo weather (greenness curves remain illustrative until signed in).',
  },
  mr: {
    title: 'माहितीवर आधारित प्रश्नोत्तरे',
    lead: 'मराठी, इंग्रजी किंवा हिंदीत लिहून किंवा बोलून प्रश्न विचारा.',
    selectField: 'निवडलेले शेत',
    activeLang: 'उत्तराची भाषा',
    quickPrompts: 'सुचवलेले प्रश्न',
    readAloud: 'मोठ्याने वाचा',
    stopSpeech: 'थांबा',
    voiceInput: 'बोलून विचारा',
    listening: 'ऐकत आहे…',
    speechUnsupported: 'या ब्राउझरमध्ये मोठ्याने वाचण्याची सुविधा उपलब्ध नाही.',
    micUnsupported: 'या ब्राउझरमध्ये माईक सुविधा उपलब्ध नाही. कृपया टाइप करा.',
    grounded: (date, pct) => `${date} Copernicus पास (${pct}% स्वच्छ) व Open-Meteo हवामानावर आधारित`,
    clearThread: 'इतिहास साफ करा',
    disclaimer: 'पूर्वावलोकन उत्तरे खरे निर्देशांक, Sentinel तारखा व Open-Meteo हवामानावर आधारित आहेत (लॉगिनपूर्वी हिरवळ आलेख संदर्भासाठी).',
  },
  hi: {
    title: 'तथ्यों पर आधारित प्रश्नोत्तर',
    lead: 'हिन्दी, मराठी या अंग्रेज़ी में लिखकर या बोलकर सवाल पूछें।',
    selectField: 'चुना गया खेत',
    activeLang: 'उत्तर की भाषा',
    quickPrompts: 'सुझाए गए सवाल',
    readAloud: 'बोलकर सुनाएँ',
    stopSpeech: 'रोकें',
    voiceInput: 'बोलकर पूछें',
    listening: 'सुन रहे हैं…',
    speechUnsupported: 'इस ब्राउज़र में बोलकर सुनाने की सुविधा उपलब्ध नहीं है।',
    micUnsupported: 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। कृपया टाइप करें।',
    grounded: (date, pct) => `${date} Copernicus पास (${pct}% साफ़) व Open-Meteo मौसम पर आधारित`,
    clearThread: 'चैट रीसेट करें',
    disclaimer: 'पूर्वावलोकन उत्तर वास्तविक निर्देशांक, Sentinel पास तारीखों और Open-Meteo मौसम पर आधारित हैं (साइन इन तक हरियाली ग्राफ़ संदर्भ प्रोफ़ाइल)।',
  },
}

function readStoredTurns(): QaTurn[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_QA)
    return raw ? (JSON.parse(raw) as QaTurn[]) : []
  } catch {
    return []
  }
}

export default function AskPage() {
  const { lang, isLive, user, liveFarms, farms } = useAtlas()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const requestedId = params.get('farm')
  const farm = farms.find(f => f.id === requestedId) || farms[0]
  const activeLiveFarm = liveFarms.find(f => f.id === requestedId) || liveFarms[0]

  const [liveAnalysis, setLiveAnalysis] = useState<Analysis | null>(null)
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<QaTurn[]>(readStoredTurns)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [speechMsg, setSpeechMsg] = useState('')
  const stopVoiceRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  useEffect(() => {
    if (!isLive || !activeLiveFarm) return
    api<Analysis[]>(`/farms/${activeLiveFarm.id}/analyses`)
      .then(list => setLiveAnalysis(list.find(a => a.state === 'ready' || a.state === 'partial') || list[0] || null))
      .catch(() => setLiveAnalysis(null))
  }, [isLive, activeLiveFarm])

  useEffect(() => {
    return () => {
      stopSpeaking()
      stopVoiceRef.current?.()
    }
  }, [])

  function persistTurns(next: QaTurn[]) {
    setTurns(next)
    try {
      window.localStorage.setItem(STORAGE_QA, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  function submitQuestion(rawQ: string) {
    const q = rawQ.trim()
    if (!q || !farm) return
    const nextTurn: QaTurn = {
      id: `qa-${Date.now()}`,
      farmId: farm.id,
      lang,
      question: q,
      answer: answerDemoQuestion(farm, lang, q),
      groundedDate: farm.lastClearDate,
      clearPct: farm.clearPct,
    }
    persistTurns([...turns, nextTurn])
    setQuestion('')
  }

  function handleSpeak(turn: QaTurn) {
    setSpeechMsg('')
    if (speakingId === turn.id) {
      stopSpeaking()
      setSpeakingId(null)
      return
    }
    speakText(turn.answer, turn.lang, {
      onStart: () => setSpeakingId(turn.id),
      onEnd: () => setSpeakingId(null),
      onUnsupported: () => {
        setSpeakingId(null)
        setSpeechMsg(t.speechUnsupported)
      },
    })
  }

  function handleMic() {
    setSpeechMsg('')
    if (listening) {
      stopVoiceRef.current?.()
      setListening(false)
      return
    }
    setListening(true)
    stopVoiceRef.current = startListening(lang, {
      onTranscript: text => {
        setQuestion(text)
      },
      onUnsupported: () => {
        setSpeechMsg(t.micUnsupported)
      },
      onEnd: () => {
        setListening(false)
      },
    })
  }

  const langName = lang === 'en' ? 'English' : lang === 'mr' ? 'मराठी (Marathi)' : 'हिन्दी (Hindi)'

  return (
    <>
      <section className="page-mast">
        <div className="atlas-container">
          <h1>{t.title}</h1>
          <p>{t.lead}</p>
        </div>
      </section>

      <section className="atlas-band">
        <div className="atlas-container">
          {isLive ? (
            activeLiveFarm ? (
              <div style={{ display: 'grid', gap: 24 }}>
                <div className="farm-selector" role="group" aria-label={t.selectField}>
                  {liveFarms.map(f => (
                    <button
                      key={f.id}
                      type="button"
                      className="farm-pill"
                      aria-pressed={activeLiveFarm.id === f.id}
                      onClick={() => setParams({ farm: f.id }, { replace: true })}
                    >
                      {f.name}
                    </button>
                  ))}
                </div>

                <div className="atlas-legacy">
                  <AiEvaluation
                    farm={activeLiveFarm}
                    activeAnalysis={liveAnalysis}
                    lang={lang}
                    readAloudEnabled={user?.read_aloud ?? true}
                    onGoToMyFarm={() => navigate(`/compare?farm=${activeLiveFarm.id}`)}
                  />
                </div>
              </div>
            ) : (
              <div className="empty-dossier">
                <h2>No saved fields yet</h2>
                <p>Draw your first boundary and run a satellite analysis to unlock grounded Q&A and ML evaluation.</p>
                <Link className="btn-primary" to="/draw">Draw new field</Link>
              </div>
            )
          ) : (
            farm && (
              <>
                <p className="demo-note" role="note">
                  {t.disclaimer}
                </p>

                <div className="ask-layout">
                  <aside className="ask-sidebar">
                    <div>
                      <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-soft)', margin: '0 0 8px' }}>
                        {t.selectField}
                      </h2>
                      <div className="ask-prompt-list" role="group" aria-label={t.selectField}>
                        {farms.map(f => (
                          <button
                            key={f.id}
                            type="button"
                            className="farm-pill"
                            style={{ textAlign: 'left' }}
                            aria-pressed={farm.id === f.id}
                            onClick={() => setParams({ farm: f.id }, { replace: true })}
                          >
                            {f.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                      <span style={{ fontSize: 12, color: 'var(--ink-soft)', display: 'block' }}>
                        {t.activeLang}
                      </span>
                      <strong style={{ fontSize: 15 }}>{langName}</strong>
                    </div>

                    <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                      <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-soft)', margin: '0 0 8px' }}>
                        {t.quickPrompts}
                      </h2>
                      <div className="ask-prompt-list">
                        {site.askSamples.map(sample => (
                          <button
                            key={sample}
                            type="button"
                            className="ask-prompt-btn"
                            onClick={() => submitQuestion(sample)}
                          >
                            {sample}
                          </button>
                        ))}
                      </div>
                    </div>

                    {turns.some(item => item.farmId === farm.id) && (
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => persistTurns(turns.filter(item => item.farmId !== farm.id))}
                      >
                        {t.clearThread}
                      </button>
                    )}
                  </aside>

                  <div className="ask-thread">
                    {speechMsg && (
                      <p className="ask-status-msg" role="status">
                        {speechMsg}
                      </p>
                    )}

                    {(turns.filter(item => item.farmId === farm.id).length > 0
                      ? turns.filter(item => item.farmId === farm.id)
                      : [
                          {
                            id: `seed-${farm.id}-${lang}`,
                            farmId: farm.id,
                            lang,
                            question: site.askSamples[0],
                            answer: answerDemoQuestion(farm, lang, site.askSamples[0]),
                            groundedDate: farm.lastClearDate,
                            clearPct: farm.clearPct,
                          },
                        ]
                    ).map(turn => (
                      <article key={turn.id} className="qa-turn">
                        <div className="qa-turn-q">{turn.question}</div>
                        <div className="qa-turn-a">
                          <p style={{ margin: 0 }}>{turn.answer}</p>
                          <div className="qa-turn-meta">
                            <span>
                              {turn.clearPct > 0
                                ? t.grounded(turn.groundedDate, turn.clearPct)
                                : 'Custom boundary — sign in for live Copernicus Sentinel-2/1 passes'}
                            </span>
                            <button
                              type="button"
                              className="speak-btn"
                              aria-label={speakingId === turn.id ? t.stopSpeech : t.readAloud}
                              onClick={() => handleSpeak(turn)}
                            >
                              {speakingId === turn.id ? (
                                <>
                                  <Square size={13} aria-hidden="true" /> {t.stopSpeech}
                                </>
                              ) : (
                                <>
                                  <Volume2 size={14} aria-hidden="true" /> {t.readAloud}
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}

                    <form
                      className="ask-composer"
                      onSubmit={e => {
                        e.preventDefault()
                        submitQuestion(question)
                      }}
                    >
                      <label htmlFor="ask-input" className="sr-only">
                        {site.askPlaceholder}
                      </label>
                      <input
                        id="ask-input"
                        type="text"
                        placeholder={site.askPlaceholder}
                        value={question}
                        onChange={e => setQuestion(e.target.value)}
                      />
                      <button
                        type="button"
                        className={`mic-btn ${listening ? 'is-listening' : ''}`}
                        aria-label={listening ? t.listening : t.voiceInput}
                        aria-pressed={listening}
                        onClick={handleMic}
                      >
                        <Mic size={16} aria-hidden="true" />
                        <span>{listening ? t.listening : t.voiceInput}</span>
                      </button>
                      <button type="submit" className="btn-primary">
                        <Send size={16} aria-hidden="true" /> {site.askSend}
                      </button>
                    </form>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      </section>
    </>
  )
}
