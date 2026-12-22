import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ExternalLink, LogOut, RotateCcw, Type } from 'lucide-react'
import ProfileView from '../../ProfileView'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'
import { OFFICIAL_PORTALS } from '../landRecords'

const COPY: Record<
  Lang,
  {
    title: string
    lead: string
    signInTab: string
    registerTab: string
    username: string
    displayName: string
    password: string
    passwordHint: string
    submitSignIn: string
    submitRegister: string
    localPrefsHeading: string
    largeTextLabel: string
    largeTextHelp: string
    statusLink: string
  }
> = {
  en: {
    title: 'Profile & Settings',
    lead: 'Sign in for live PostGIS farms, Sentinel satellite scenes, Open-Meteo weather, validation reports (V01/V02), and the local GeoTIFF Hyperspectral Lab.',
    signInTab: 'Sign in',
    registerTab: 'Create account',
    username: 'Username',
    displayName: 'Full name',
    password: 'Password',
    passwordHint: 'Minimum 12 characters for local accounts.',
    submitSignIn: 'Sign in to live workspace',
    submitRegister: 'Create account',
    localPrefsHeading: 'Display & accessibility',
    largeTextLabel: 'Larger text size',
    largeTextHelp: 'Increases base reading size across all pages for easier outdoor phone use.',
    statusLink: 'Open system status diagnostics',
  },
  mr: {
    title: 'खाते व सेटिंग्ज',
    lead: 'थेट PostGIS शेते, उपग्रह प्रतिमा, हवामान व संशोधन लॅबसाठी लॉगिन करा.',
    signInTab: 'लॉगिन',
    registerTab: 'नवीन खाते तयार करा',
    username: 'युजरनेम',
    displayName: 'पूर्ण नाव',
    password: 'पासवर्ड',
    passwordHint: 'किमान १२ अक्षरांचा पासवर्ड वापरा.',
    submitSignIn: 'लॉगिन करा',
    submitRegister: 'खाते तयार करा',
    localPrefsHeading: 'वाचन व सुलभता',
    largeTextLabel: 'मोठा मजकूर',
    largeTextHelp: 'उन्हात फोनवर सहज वाचण्यासाठी अक्षरांचा आकार वाढवतो.',
    statusLink: 'सिस्टम स्थिती पहा',
  },
  hi: {
    title: 'प्रोफ़ाइल और सेटिंग्स',
    lead: 'लाइव PostGIS खेतों, सैटेलाइट दृश्यों, मौसम और हाइपरस्पेक्ट्रल लैब के लिए साइन इन करें।',
    signInTab: 'साइन इन',
    registerTab: 'नया खाता बनाएँ',
    username: 'यूज़रनेम',
    displayName: 'पूरा नाम',
    password: 'पासवर्ड',
    passwordHint: 'कम से कम 12 अक्षरों का पासवर्ड चुनें।',
    submitSignIn: 'साइन इन करें',
    submitRegister: 'खाता बनाएँ',
    localPrefsHeading: 'पठन और सुलभता',
    largeTextLabel: 'बड़ा टेक्स्ट',
    largeTextHelp: 'धूप में फ़ोन पर आसानी से पढ़ने के लिए अक्षरों का आकार बढ़ाता है।',
    statusLink: 'सिस्टम स्थिति जाँचें',
  },
}

export default function ProfilePage() {
  const {
    user,
    isLive,
    lang,
    largeText,
    setLargeText,
    liveTotal,
    savingPrefs,
    prefsMessage,
    updatePreferences,
    login,
    register,
    logout,
    resetPreviewData,
    customFarmIds,
  } = useAtlas()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resetDone, setResetDone] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    document.title = `${t.title} — ${site.brand}`
  }, [t.title, site.brand])

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (mode === 'login') {
        await login(username.trim(), password)
      } else {
        await register(username.trim(), displayName.trim(), password)
      }
      setPassword('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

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
          {isLive && user ? (
            <div style={{ display: 'grid', gap: 20 }}>
              <div className="mode-strip is-live" role="status">
                <span>
                  <span className="mode-dot" aria-hidden="true" />
                  Signed in as <strong>{user.display_name}</strong> (@{user.username})
                </span>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await logout()
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  <LogOut size={15} aria-hidden="true" />{' '}
                  {lang === 'mr' ? 'लॉग आउट' : lang === 'hi' ? 'साइन आउट' : 'Sign out'}
                </button>
              </div>
              <div className="atlas-legacy">
                <ProfileView
                  user={user}
                  lang={lang}
                  farmsCount={liveTotal}
                  savingPrefs={savingPrefs}
                  prefsMessage={prefsMessage}
                  busy={busy}
                  onUpdatePreferences={updatePreferences}
                  onLogout={async () => {
                    setBusy(true)
                    try {
                      await logout()
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="auth-split">
              <div className="draw-form-card">
                <div className="auth-mode-tabs" role="group" aria-label="Account mode">
                  <button
                    type="button"
                    aria-pressed={mode === 'login'}
                    onClick={() => {
                      setMode('login')
                      setError('')
                    }}
                  >
                    {t.signInTab}
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'register'}
                    onClick={() => {
                      setMode('register')
                      setError('')
                    }}
                  >
                    {t.registerTab}
                  </button>
                </div>

                <form className="atlas-form" onSubmit={e => void handleAuthSubmit(e)}>
                  <label>
                    <span>{t.username}</span>
                    <input
                      type="text"
                      autoComplete="username"
                      minLength={3}
                      maxLength={32}
                      pattern="^[a-zA-Z0-9_]+$"
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      required
                    />
                  </label>

                  {mode === 'register' && (
                    <label>
                      <span>{t.displayName}</span>
                      <input
                        type="text"
                        autoComplete="name"
                        maxLength={80}
                        value={displayName}
                        onChange={e => setDisplayName(e.target.value)}
                        required
                      />
                    </label>
                  )}

                  <label>
                    <span>{t.password}</span>
                    <input
                      type="password"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      minLength={12}
                      maxLength={128}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                    />
                    <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--ink-soft)' }}>
                      {t.passwordHint}
                    </span>
                  </label>

                  {error && (
                    <p className="draw-error" role="alert">
                      {error}
                    </p>
                  )}

                  <button type="submit" className="btn-primary" disabled={busy}>
                    {busy ? 'Please wait…' : mode === 'login' ? t.submitSignIn : t.submitRegister}
                  </button>
                  <Link className="inline-text-link" to="/login" style={{ fontSize: 13 }}>
                    {lang === 'mr' ? 'स्वतंत्र लॉगिन पृष्ठ उघडा' : lang === 'hi' ? 'अलग लॉगिन पेज खोलें' : 'Open dedicated login page'}
                  </Link>
                </form>
              </div>

              <div className="draw-form-card">
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 22, margin: 0 }}>
                  {t.localPrefsHeading}
                </h2>
                <label
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 16,
                    padding: '12px 0',
                    borderTop: '1px solid var(--line)',
                    borderBottom: '1px solid var(--line)',
                    cursor: 'pointer',
                  }}
                >
                  <span>
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Type size={16} aria-hidden="true" /> {t.largeTextLabel}
                    </strong>
                    <span style={{ display: 'block', fontSize: 13, color: 'var(--ink-muted)', marginTop: 4 }}>
                      {t.largeTextHelp}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={largeText}
                    onChange={e => setLargeText(e.target.checked)}
                    style={{ width: 20, height: 20, accentColor: 'var(--moss)' }}
                  />
                </label>

                <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: 0 }}>
                  Signing in unlocks live PostGIS storage, Sentinel-2/Sentinel-1 scene search, Open-Meteo weather, ML anomaly evaluation, the V01/V02 field validation report, and the local GeoTIFF hyperspectral analyzer.
                </p>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <Link className="btn-outline" to="/status">
                    {t.statusLink} <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                  {!confirmReset ? (
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => setConfirmReset(true)}
                    >
                      <RotateCcw size={15} aria-hidden="true" />{' '}
                      {lang === 'mr' ? 'नमुना माहिती रीसेट करा' : lang === 'hi' ? 'नमूना डेटा रीसेट करें' : 'Reset preview data'}
                      {customFarmIds.length > 0 ? ` (${customFarmIds.length})` : ''}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        resetPreviewData()
                        setConfirmReset(false)
                        setResetDone(true)
                        window.setTimeout(() => setResetDone(false), 3000)
                      }}
                    >
                      {lang === 'mr' ? 'रीसेटची खात्री करा' : lang === 'hi' ? 'रीसेट की पुष्टि करें' : 'Confirm reset'}
                    </button>
                  )}
                </div>
                {resetDone && (
                  <p role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600, margin: 0 }}>
                    {lang === 'mr'
                      ? 'नमुना माहिती पूर्ववत केली.'
                      : lang === 'hi'
                        ? 'नमूना डेटा रीसेट हो गया।'
                        : 'Preview sample data reset to defaults.'}
                  </p>
                )}

                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14, display: 'grid', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>
                    {lang === 'mr'
                      ? '७/१२, ८अ, फेरफार आणि AgriStack सूचना'
                      : lang === 'hi'
                        ? '7/12, 8A, फेरफार और AgriStack नोट'
                        : '7/12, 8A, Ferfar & AgriStack note'}
                  </strong>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                    {lang === 'mr'
                      ? 'महाभूलेख व महाभू-नकाशावर CAPTCHA असल्यामुळे खुला API नाही. GeoJSON/KML फाइल आयात करा किंवा कोणत्याही शेतात गट क्रमांक व ७/१२ क्षेत्र नोंदवा.'
                      : lang === 'hi'
                        ? 'महाभूलेख और महाभू-नक्शा पर CAPTCHA होने से खुला API नहीं है। GeoJSON/KML फ़ाइल आयात करें या किसी भी खेत में गट नंबर व 7/12 क्षेत्र दर्ज करें।'
                        : 'Mahabhulekh & Maha Bhunaksha do not offer an open public API (CAPTCHA-protected). To verify a plot without scraping, import a GeoJSON/KML file on Draw Field or enter your Gat No. and 7/12 area inside any field dossier.'}
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {OFFICIAL_PORTALS.map(portal => (
                      <a
                        key={portal.url}
                        href={portal.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-text-link"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}
                      >
                        {portal.label} <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
