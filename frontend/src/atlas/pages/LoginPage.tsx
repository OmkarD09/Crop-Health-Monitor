import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, LogOut, Sprout } from 'lucide-react'
import farmerWalk from '../../assets/farmer-walk.jpg'
import { SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'

const COPY: Record<
  Lang,
  {
    pageTitle: string
    asideTitle: string
    asideBody: string
    asideBullets: string[]
    signInTab: string
    registerTab: string
    signInHeading: string
    registerHeading: string
    username: string
    displayName: string
    password: string
    passwordHint: string
    showPassword: string
    hidePassword: string
    submitSignIn: string
    submitRegister: string
    submitting: string
    alreadySignedIn: (name: string, username: string) => string
    openFields: string
    openProfile: string
    signOut: string
    continuePreview: string
  }
> = {
  en: {
    pageTitle: 'Sign in',
    asideTitle: 'Your real fields, synced to PostGIS.',
    asideBody:
      'Sign in to open versioned boundaries, query Copernicus Sentinel-2 & Sentinel-1 passes, cache Open-Meteo weather, and keep 7/12 land references stored securely.',
    asideBullets: [
      'Geodesic acreage checks and boundary history',
      '10 m optical & radar comparison with pixel inspector',
      'Printable walk sheets, visit logs & grounded Q&A',
    ],
    signInTab: 'Sign in',
    registerTab: 'Create account',
    signInHeading: 'Welcome back',
    registerHeading: 'Create your local account',
    username: 'Username',
    displayName: 'Full name',
    password: 'Password',
    passwordHint: 'Minimum 12 characters for local accounts.',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    submitSignIn: 'Sign in',
    submitRegister: 'Create account',
    submitting: 'Please wait…',
    alreadySignedIn: (name, username) => `Signed in as ${name} (@${username}).`,
    openFields: 'Go to My Fields',
    openProfile: 'Open Profile & Settings',
    signOut: 'Sign out',
    continuePreview: 'Continue without signing in (preview mode)',
  },
  mr: {
    pageTitle: 'लॉगिन',
    asideTitle: 'तुमची खरी शेते PostGIS वर जतन.',
    asideBody:
      'सीमेचा इतिहास, थेट Copernicus Sentinel-2 व Sentinel-1 प्रतिमा, Open-Meteo हवामान आणि ७/१२ संदर्भ जतन करण्यासाठी लॉगिन करा.',
    asideBullets: [
      'अचूक क्षेत्रफळ व सीमा आवृत्त्या',
      '१० मी ऑप्टिकल व रडार तुलना आणि पिक्सेल तपासणी',
      'प्रिंट करण्यायोग्य पाहणी यादी, भेटींच्या नोंदी व प्रश्नोत्तरे',
    ],
    signInTab: 'लॉगिन',
    registerTab: 'नवीन खाते तयार करा',
    signInHeading: 'पुन्हा स्वागत आहे',
    registerHeading: 'स्थानिक खाते तयार करा',
    username: 'युजरनेम',
    displayName: 'पूर्ण नाव',
    password: 'पासवर्ड',
    passwordHint: 'किमान १२ अक्षरांचा पासवर्ड वापरा.',
    showPassword: 'पासवर्ड दाखवा',
    hidePassword: 'पासवर्ड लपवा',
    submitSignIn: 'लॉगिन करा',
    submitRegister: 'खाते तयार करा',
    submitting: 'थांबा…',
    alreadySignedIn: (name, username) => `${name} (@${username}) म्हणून लॉगिन आहात.`,
    openFields: 'माझी शेते पहा',
    openProfile: 'खाते व सेटिंग्ज',
    signOut: 'लॉग आउट',
    continuePreview: 'लॉगिन न करता पूर्वावलोकन पहा',
  },
  hi: {
    pageTitle: 'साइन इन',
    asideTitle: 'आपके वास्तविक खेत, PostGIS से सिंक।',
    asideBody:
      'सहेजी गई सीमाएँ, Copernicus Sentinel-2 व Sentinel-1 पास, Open-Meteo मौसम और 7/12 रिकॉर्ड सुरक्षित रखने के लिए साइन इन करें।',
    asideBullets: [
      'सटीक क्षेत्रफल गणना और सीमा इतिहास',
      '10 मी ऑप्टिकल व रडार तुलना और पिक्सेल जाँच',
      'प्रिंटेबल वॉक शीट, दौरा लॉग और प्रश्नोत्तर',
    ],
    signInTab: 'साइन इन',
    registerTab: 'नया खाता बनाएँ',
    signInHeading: 'वापस स्वागत है',
    registerHeading: 'अपना स्थानीय खाता बनाएँ',
    username: 'यूज़रनेम',
    displayName: 'पूरा नाम',
    password: 'पासवर्ड',
    passwordHint: 'कम से कम 12 अक्षरों का पासवर्ड चुनें।',
    showPassword: 'पासवर्ड दिखाएँ',
    hidePassword: 'पासवर्ड छिपाएँ',
    submitSignIn: 'साइन इन करें',
    submitRegister: 'खाता बनाएँ',
    submitting: 'कृपया प्रतीक्षा करें…',
    alreadySignedIn: (name, username) => `${name} (@${username}) के रूप में साइन इन हैं।`,
    openFields: 'मेरे खेत खोलें',
    openProfile: 'प्रोफ़ाइल और सेटिंग्स',
    signOut: 'साइन आउट',
    continuePreview: 'बिना साइन इन के पूर्वावलोकन देखें',
  },
}

export default function LoginPage() {
  const { lang, user, isLive, liveTotal, login, register, logout } = useAtlas()
  const navigate = useNavigate()
  const location = useLocation()
  const t = COPY[lang]
  const site = SITE_COPY[lang]

  const fromPath = (location.state as { from?: string } | null)?.from
  const redirectTarget =
    fromPath && fromPath !== '/login' && fromPath !== '/signin' ? fromPath : '/farms'

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    document.title = `${t.pageTitle} — ${site.brand}`
  }, [t.pageTitle, site.brand])

  async function handleSubmit(e: React.FormEvent) {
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
      navigate(redirectTarget, { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSignOut() {
    setBusy(true)
    setError('')
    try {
      await logout()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="atlas-band login-band">
      <div className="atlas-container">
        <div className="login-split">
          <aside className="login-aside">
            <img
              src={farmerWalk}
              alt="Farmer walking between green crop rows in Maharashtra morning light"
              className="login-aside-img"
              width={1280}
              height={720}
            />
            <div className="login-aside-scrim" aria-hidden="true" />
            <div className="login-aside-content">
              <span className="login-aside-brand">
                <Sprout size={18} aria-hidden="true" />
                {site.brand}
              </span>
              <h1>{t.asideTitle}</h1>
              <p>{t.asideBody}</p>
              <ul>
                {t.asideBullets.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </aside>

          <div className="draw-form-card login-card">
            {isLive && user ? (
              <div className="login-signed-in">
                <span className="mode-strip is-live" role="status">
                  <span>
                    <span className="mode-dot" aria-hidden="true" />
                    {t.alreadySignedIn(user.display_name, user.username)}
                  </span>
                </span>
                <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-muted)' }}>
                  {liveTotal} saved {liveTotal === 1 ? 'field' : 'fields'} synced in PostGIS.
                </p>
                {error && (
                  <p className="draw-error" role="alert">
                    {error}
                  </p>
                )}
                <div style={{ display: 'grid', gap: 12 }}>
                  <Link className="btn-primary" to="/farms">
                    {t.openFields} <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                  <Link className="btn-outline" to="/profile">
                    {t.openProfile}
                  </Link>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={busy}
                    onClick={() => void handleSignOut()}
                  >
                    <LogOut size={16} aria-hidden="true" /> {busy ? t.submitting : t.signOut}
                  </button>
                </div>
              </div>
            ) : (
              <>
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

                <div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 30, margin: 0, letterSpacing: '-0.02em' }}>
                    {mode === 'login' ? t.signInHeading : t.registerHeading}
                  </h2>
                </div>

                <form className="atlas-form" onSubmit={e => void handleSubmit(e)}>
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
                    <div className="password-field">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        minLength={12}
                        maxLength={128}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showPassword ? t.hidePassword : t.showPassword}
                        onClick={() => setShowPassword(v => !v)}
                      >
                        {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                      </button>
                    </div>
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
                    {busy ? t.submitting : mode === 'login' ? t.submitSignIn : t.submitRegister}
                  </button>
                </form>

                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}>
                  <Link className="inline-text-link" to="/farms" style={{ fontSize: 14 }}>
                    {t.continuePreview}
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
