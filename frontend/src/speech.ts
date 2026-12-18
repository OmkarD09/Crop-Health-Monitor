import type { Lang } from './api'
import { SPEECH_LOCALES } from './i18n'

type SpeechRecLike = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecCtor = new () => SpeechRecLike

function getRecognitionCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecCtor
    webkitSpeechRecognition?: SpeechRecCtor
  }
  return win.SpeechRecognition || win.webkitSpeechRecognition || null
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function stopSpeaking(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  } catch {
    /* Headless browsers or sandboxed environments may throw on speechSynthesis access. */
  }
}

export function speakText(
  text: string,
  lang: Lang,
  handlers: {
    onStart?: () => void
    onEnd?: () => void
    onUnsupported?: () => void
  } = {}
): boolean {
  if (!text.trim() || !canSpeak()) {
    handlers.onUnsupported?.()
    return false
  }
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = SPEECH_LOCALES[lang]
    utter.rate = 0.95
    utter.onstart = () => handlers.onStart?.()
    utter.onend = () => handlers.onEnd?.()
    utter.onerror = () => {
      handlers.onEnd?.()
      handlers.onUnsupported?.()
    }
    const voices = synth.getVoices?.() || []
    const targetPrefix = lang === 'en' ? 'en' : lang
    const match = voices.find(v => v.lang?.toLowerCase().startsWith(targetPrefix))
    if (match) utter.voice = match
    synth.speak(utter)
    return true
  } catch {
    handlers.onUnsupported?.()
    return false
  }
}

export function canListen(): boolean {
  return getRecognitionCtor() !== null
}

export function startListening(
  lang: Lang,
  handlers: {
    onTranscript: (text: string) => void
    onUnsupported: () => void
    onEnd: () => void
  }
): () => void {
  const Ctor = getRecognitionCtor()
  if (!Ctor) {
    handlers.onUnsupported()
    return () => {}
  }
  try {
    const rec = new Ctor()
    rec.lang = SPEECH_LOCALES[lang]
    rec.interimResults = false
    rec.maxAlternatives = 1
    rec.onresult = ev => {
      const spoken = ev.results?.[0]?.[0]?.transcript?.trim()
      if (spoken) handlers.onTranscript(spoken)
    }
    rec.onerror = () => {
      handlers.onUnsupported()
      handlers.onEnd()
    }
    rec.onend = () => handlers.onEnd()
    rec.start()
    return () => {
      try {
        rec.stop()
      } catch {
        /* Ignore stop after end. */
      }
    }
  } catch {
    handlers.onUnsupported()
    return () => {}
  }
}
