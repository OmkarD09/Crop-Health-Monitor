import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  api,
  ApiError,
  session,
  type Farm,
  type FarmTimeline,
  type Lang,
  type User,
} from '../api'
import {
  DEMO_FARMS,
  type DemoFarm,
  type DemoVisit,
} from '../data/demoFarms'
import type { LandRecordMeta } from './landRecords'

export type DemoAlert = {
  id: string
  farmId: string
  farmName: string
  severity: 'high' | 'watch'
  date: string
  title: Record<Lang, string>
  message: Record<Lang, string>
  areaAc: number
  acknowledged: boolean
}

const STORAGE_FARMS = 'chm_atlas_custom_farms_v1'
const STORAGE_VISITS = 'chm_atlas_demo_visits_v1'
const STORAGE_ACKED = 'chm_atlas_acked_alerts_v1'
const STORAGE_LANG = 'chm_atlas_lang_v1'
const STORAGE_LARGE_TEXT = 'chm_atlas_large_text_v1'
const STORAGE_LAND_RECORDS = 'chm_atlas_land_records_v1'

const SEED_ALERTS: Omit<DemoAlert, 'acknowledged'>[] = [
  {
    id: 'al-gc-1',
    farmId: 'godavari-cotton',
    farmName: 'Godavari Cotton Plot',
    severity: 'high',
    date: '2026-12-14',
    title: {
      en: 'Upper-east greenness drop',
      mr: 'ईशान्य भागात हिरवळ घटली',
      hi: 'उत्तर-पूर्वी हिस्से में हरियाली घटी',
    },
    message: {
      en: '0.89 ac shifted -0.24 vs Nov 26. Walk drip line #4 and compare lower leaves with nearby rows.',
      mr: '०.८९ एकरमध्ये -०.२४ बदल. ठिबक ओळ #४ जवळ तपासा.',
      hi: '0.89 एकड़ में -0.24 बदलाव। ड्रिप लाइन #4 पर जांच करें।',
    },
    areaAc: 0.89,
  },
  {
    id: 'al-gc-2',
    farmId: 'godavari-cotton',
    farmName: 'Godavari Cotton Plot',
    severity: 'watch',
    date: '2026-12-14',
    title: {
      en: 'Southern bund thinning',
      mr: 'दक्षिण बांधाजवळ हलकी घट',
      hi: 'दक्षिणी मेड़ के पास हल्की कमी',
    },
    message: {
      en: '0.54 ac shows mild change near turning lane. Check water spread after next irrigation.',
      mr: '०.५४ एकरमध्ये हलका बदल. पुढील सिंचनानंतर पाणी समान पोहोचते का ते पहा.',
      hi: '0.54 एकड़ में हल्का बदलाव। अगली सिंचाई के बाद पानी का फैलाव देखें।',
    },
    areaAc: 0.54,
  },
  {
    id: 'al-kg-1',
    farmId: 'krishna-grape',
    farmName: 'Krishna Grape Block',
    severity: 'watch',
    date: '2026-12-06',
    title: {
      en: 'Partial-cloud pass — check manually',
      mr: 'आंशिक ढगाळ प्रतिमा — प्रत्यक्ष पहा',
      hi: 'आंशिक बादल — प्रत्यक्ष जांच करें',
    },
    message: {
      en: '39% of the field was masked by haze. Inspect trellis rows beside the north water tank.',
      mr: '३९% क्षेत्र ढगांमुळे अस्पष्ट. उत्तरेकडील टाकीजवळील ओळी पहा.',
      hi: '39% क्षेत्र बादलों से ढका था। उत्तरी टैंक के पास कतारें देखें।',
    },
    areaAc: 0.41,
  },
]

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

type PreferencesPatch = {
  preferred_language?: Lang
  large_text?: boolean
  read_aloud?: boolean
  alerts_enabled?: boolean
}

type AtlasContextValue = {
  // Mode & Auth
  user: User | null
  authChecked: boolean
  isLive: boolean
  authNotice: string
  clearAuthNotice: () => void
  login: (username: string, password: string) => Promise<User>
  register: (username: string, displayName: string, password: string) => Promise<User>
  logout: () => Promise<void>
  updatePreferences: (patch: PreferencesPatch) => Promise<void>
  savingPrefs: boolean
  prefsMessage: string

  // Display preferences
  lang: Lang
  setLang: (next: Lang) => void
  largeText: boolean
  setLargeText: (next: boolean) => void

  // Live backend farms (when signed in)
  liveFarms: Farm[]
  liveTotal: number
  liveLoading: boolean
  refreshLiveFarms: () => Promise<void>
  loadMoreLiveFarms: () => Promise<void>
  upsertLiveFarm: (farm: Farm) => void
  liveUnreadAlerts: number
  setLiveUnreadAlerts: (count: number) => void

  // Preview demo farms (when signed out)
  farms: DemoFarm[]
  customFarmIds: string[]
  addCustomFarm: (farm: DemoFarm) => void
  removeCustomFarm: (farmId: string) => void
  resetPreviewData: () => void
  visitsForFarm: (farmId: string) => DemoVisit[]
  addVisit: (farmId: string, visit: DemoVisit) => void
  alerts: DemoAlert[]
  unreadAlertCount: number
  toggleAlertAck: (alertId: string) => void

  // Local Maharashtra land record references (7/12, 8A, Ferfar)
  getLandRecord: (farmKey: string) => LandRecordMeta | null
  saveLandRecord: (farmKey: string, record: LandRecordMeta) => void
}

const AtlasContext = createContext<AtlasContextValue | null>(null)

export function AtlasProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [authNotice, setAuthNotice] = useState('')
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsMessage, setPrefsMessage] = useState('')

  const [liveFarms, setLiveFarms] = useState<Farm[]>([])
  const [liveTotal, setLiveTotal] = useState(0)
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveUnreadAlerts, setLiveUnreadAlerts] = useState(0)

  const [lang, setLangState] = useState<Lang>(() => readJson<Lang>(STORAGE_LANG, 'en'))
  const [largeText, setLargeTextState] = useState<boolean>(() =>
    readJson<boolean>(STORAGE_LARGE_TEXT, false)
  )
  const [customFarms, setCustomFarms] = useState<DemoFarm[]>(() =>
    readJson<DemoFarm[]>(STORAGE_FARMS, [])
  )
  const [storedVisits, setStoredVisits] = useState<Record<string, DemoVisit[]>>(() =>
    readJson<Record<string, DemoVisit[]>>(STORAGE_VISITS, {})
  )
  const [ackedIds, setAckedIds] = useState<string[]>(() =>
    readJson<string[]>(STORAGE_ACKED, [])
  )
  const [landRecords, setLandRecords] = useState<Record<string, LandRecordMeta>>(() =>
    readJson<Record<string, LandRecordMeta>>(STORAGE_LAND_RECORDS, {})
  )

  // Check active backend session silently on boot (401 simply keeps Preview mode)
  useEffect(() => {
    let active = true
    api<User>('/auth/me')
      .then(u => {
        if (!active) return
        session(u)
        setUser(u)
        setLangState(u.preferred_language)
        setLargeTextState(Boolean(u.large_text))
      })
      .catch(err => {
        if (!active) return
        if (err instanceof ApiError && err.status !== 401 && err.status !== 0) {
          setAuthNotice(err.message)
        }
      })
      .finally(() => {
        if (active) setAuthChecked(true)
      })
    return () => {
      active = false
    }
  }, [])

  // Listen for 401 expiration from any live API mutation
  useEffect(() => {
    function onExpired() {
      session(null)
      setUser(null)
      setLiveFarms([])
      setLiveTotal(0)
      setLiveUnreadAlerts(0)
      setAuthNotice('Your session ended. Sign in on Profile to resume live PostGIS sync.')
    }
    window.addEventListener('session-expired', onExpired)
    return () => window.removeEventListener('session-expired', onExpired)
  }, [])

  const refreshLiveFarms = useCallback(async () => {
    setLiveLoading(true)
    try {
      const res = await api<{ items: Farm[]; total: number }>('/farms?offset=0')
      setLiveFarms(res.items)
      setLiveTotal(res.total)
      if (res.items.length > 0) {
        api<FarmTimeline>(`/farms/${res.items[0].id}/timeline?lang=en`)
          .then(tl => {
            setLiveUnreadAlerts((tl.alerts || []).filter(a => !a.acknowledged).length)
          })
          .catch(() => {
            /* optional unread badge fetch */
          })
      } else {
        setLiveUnreadAlerts(0)
      }
    } catch {
      /* errors surface on the consuming pages */
    } finally {
      setLiveLoading(false)
    }
  }, [])

  const loadMoreLiveFarms = useCallback(async () => {
    setLiveLoading(true)
    try {
      const res = await api<{ items: Farm[]; total: number }>(`/farms?offset=${liveFarms.length}`)
      setLiveFarms(prev => [...prev, ...res.items])
      setLiveTotal(res.total)
    } finally {
      setLiveLoading(false)
    }
  }, [liveFarms.length])

  const upsertLiveFarm = useCallback((farm: Farm) => {
    setLiveFarms(prev => {
      const exists = prev.some(f => f.id === farm.id)
      if (exists) return prev.map(f => (f.id === farm.id ? farm : f))
      setLiveTotal(t => t + 1)
      return [farm, ...prev]
    })
  }, [])

  useEffect(() => {
    if (user) {
      void refreshLiveFarms()
    } else {
      setLiveFarms([])
      setLiveTotal(0)
      setLiveUnreadAlerts(0)
    }
  }, [user, refreshLiveFarms])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    document.documentElement.classList.toggle('large-text', largeText)
  }, [largeText])

  const updatePreferences = useCallback(
    async (patch: PreferencesPatch) => {
      if (patch.preferred_language) {
        setLangState(patch.preferred_language)
        try {
          window.localStorage.setItem(STORAGE_LANG, JSON.stringify(patch.preferred_language))
        } catch {
          /* ignore */
        }
      }
      if (typeof patch.large_text === 'boolean') {
        setLargeTextState(patch.large_text)
        try {
          window.localStorage.setItem(STORAGE_LARGE_TEXT, JSON.stringify(patch.large_text))
        } catch {
          /* ignore */
        }
      }
      if (!user) return
      setSavingPrefs(true)
      setPrefsMessage('')
      try {
        const updated = await api<User>('/auth/preferences', 'PATCH', patch)
        session(updated)
        setUser(updated)
        setPrefsMessage('Preferences saved to your account.')
      } catch (e) {
        setPrefsMessage((e as Error).message)
      } finally {
        setSavingPrefs(false)
      }
    },
    [user]
  )

  const setLang = useCallback(
    (next: Lang) => {
      setLangState(next)
      try {
        window.localStorage.setItem(STORAGE_LANG, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      if (user) {
        void updatePreferences({ preferred_language: next })
      }
    },
    [user, updatePreferences]
  )

  const setLargeText = useCallback(
    (next: boolean) => {
      setLargeTextState(next)
      try {
        window.localStorage.setItem(STORAGE_LARGE_TEXT, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      if (user) {
        void updatePreferences({ large_text: next })
      }
    },
    [user, updatePreferences]
  )

  const login = useCallback(async (username: string, password: string) => {
    const u = await api<User>('/auth/login', 'POST', { username, password })
    session(u)
    setUser(u)
    setLangState(u.preferred_language)
    setLargeTextState(Boolean(u.large_text))
    setAuthNotice('')
    return u
  }, [])

  const register = useCallback(async (username: string, displayName: string, password: string) => {
    const u = await api<User>('/auth/register', 'POST', {
      username,
      display_name: displayName,
      password,
    })
    session(u)
    setUser(u)
    setLangState(u.preferred_language)
    setLargeTextState(Boolean(u.large_text))
    setAuthNotice('')
    return u
  }, [])

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', 'POST')
    } finally {
      session(null)
      setUser(null)
      setLiveFarms([])
      setLiveTotal(0)
      setLiveUnreadAlerts(0)
      setAuthNotice('')
      setPrefsMessage('')
    }
  }, [])

  const farms = useMemo(() => [...DEMO_FARMS, ...customFarms], [customFarms])
  const customFarmIds = useMemo(() => customFarms.map(f => f.id), [customFarms])

  const addCustomFarm = useCallback((farm: DemoFarm) => {
    setCustomFarms(prev => {
      const next = [...prev, farm]
      try {
        window.localStorage.setItem(STORAGE_FARMS, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const removeCustomFarm = useCallback((farmId: string) => {
    setCustomFarms(prev => {
      const next = prev.filter(f => f.id !== farmId)
      try {
        window.localStorage.setItem(STORAGE_FARMS, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const resetPreviewData = useCallback(() => {
    setCustomFarms([])
    setStoredVisits({})
    setAckedIds([])
    setLandRecords({})
    try {
      window.localStorage.removeItem(STORAGE_FARMS)
      window.localStorage.removeItem(STORAGE_VISITS)
      window.localStorage.removeItem(STORAGE_ACKED)
      window.localStorage.removeItem(STORAGE_LAND_RECORDS)
    } catch {
      /* ignore */
    }
  }, [])

  const getLandRecord = useCallback(
    (farmKey: string) => landRecords[farmKey] || null,
    [landRecords]
  )

  const saveLandRecord = useCallback((farmKey: string, record: LandRecordMeta) => {
    setLandRecords(prev => {
      const next = { ...prev, [farmKey]: record }
      try {
        window.localStorage.setItem(STORAGE_LAND_RECORDS, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const visitsForFarm = useCallback(
    (farmId: string) => {
      const base = farms.find(f => f.id === farmId)?.initialVisits || []
      return [...(storedVisits[farmId] || []), ...base]
    },
    [farms, storedVisits]
  )

  const addVisit = useCallback((farmId: string, visit: DemoVisit) => {
    setStoredVisits(prev => {
      const next = { ...prev, [farmId]: [visit, ...(prev[farmId] || [])] }
      try {
        window.localStorage.setItem(STORAGE_VISITS, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const alerts = useMemo<DemoAlert[]>(
    () => SEED_ALERTS.map(a => ({ ...a, acknowledged: ackedIds.includes(a.id) })),
    [ackedIds]
  )

  const demoUnreadCount = useMemo(
    () => alerts.filter(a => !a.acknowledged).length,
    [alerts]
  )

  const isLive = Boolean(user)
  const unreadAlertCount = isLive ? liveUnreadAlerts : demoUnreadCount

  const toggleAlertAck = useCallback((alertId: string) => {
    setAckedIds(prev => {
      const next = prev.includes(alertId) ? prev.filter(id => id !== alertId) : [...prev, alertId]
      try {
        window.localStorage.setItem(STORAGE_ACKED, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const clearAuthNotice = useCallback(() => setAuthNotice(''), [])

  const value = useMemo<AtlasContextValue>(
    () => ({
      user,
      authChecked,
      isLive,
      authNotice,
      clearAuthNotice,
      login,
      register,
      logout,
      updatePreferences,
      savingPrefs,
      prefsMessage,
      lang,
      setLang,
      largeText,
      setLargeText,
      liveFarms,
      liveTotal,
      liveLoading,
      refreshLiveFarms,
      loadMoreLiveFarms,
      upsertLiveFarm,
      liveUnreadAlerts,
      setLiveUnreadAlerts,
      farms,
      customFarmIds,
      addCustomFarm,
      removeCustomFarm,
      resetPreviewData,
      visitsForFarm,
      addVisit,
      alerts,
      unreadAlertCount,
      toggleAlertAck,
      getLandRecord,
      saveLandRecord,
    }),
    [
      user,
      authChecked,
      isLive,
      authNotice,
      clearAuthNotice,
      login,
      register,
      logout,
      updatePreferences,
      savingPrefs,
      prefsMessage,
      lang,
      setLang,
      largeText,
      setLargeText,
      liveFarms,
      liveTotal,
      liveLoading,
      refreshLiveFarms,
      loadMoreLiveFarms,
      upsertLiveFarm,
      liveUnreadAlerts,
      farms,
      customFarmIds,
      addCustomFarm,
      removeCustomFarm,
      resetPreviewData,
      visitsForFarm,
      addVisit,
      alerts,
      unreadAlertCount,
      toggleAlertAck,
      getLandRecord,
      saveLandRecord,
    ]
  )

  return <AtlasContext.Provider value={value}>{children}</AtlasContext.Provider>
}

export function useAtlas() {
  const ctx = useContext(AtlasContext)
  if (!ctx) throw new Error('useAtlas must be used inside AtlasProvider')
  return ctx
}
