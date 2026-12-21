import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, CheckCircle2, CloudSun, Satellite, ShieldCheck } from 'lucide-react'
import { api, session, type User } from '../../api'
import OrbitalFieldVisual from '../../components/visual/OrbitalFieldVisual'

export default function AccountForm({ onUser }: { onUser: (u: User) => void }) {
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const data = {
        username: form.get('username'),
        password: form.get('password'),
        ...(register ? { display_name: form.get('display_name') } : {}),
      }
      const u = await api<User>('/auth/' + (register ? 'register' : 'login'), 'POST', data)
      session(u)
      onUser(u)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.main
      className="account-layout"
      id="main-content"
      initial={{ opacity: 0.9, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: [0.23, 1, 0.32, 1] }}
    >
      <section className="account-story">
        <div className="account-story-content">
          <h1>
            Orbital insight for every corner of your field.
          </h1>
          <p>
            Save your farm boundary once, compare dated Sentinel-2 and Sentinel-1 passes, and walk
            straight to changed patches — in English, मराठी, or हिन्दी.
          </p>
          <ul className="auth-highlights" aria-label="Key capabilities">
            <li>
              <Satellite size={16} aria-hidden="true" /> Sentinel-2 optical & Sentinel-1 radar checks
            </li>
            <li>
              <CloudSun size={16} aria-hidden="true" /> Local weather forecasts & printable walk sheets
            </li>
            <li>
              <CheckCircle2 size={16} aria-hidden="true" /> Honest leads to inspect — never guesswork
            </li>
          </ul>
        </div>
        <OrbitalFieldVisual />
        <span className="story-caption">
          <ShieldCheck size={14} aria-hidden="true" />
          <span translate="no">Local-first · Private boundaries</span>
        </span>
      </section>

      <section className="account-panel">
        <div className="account-switch" role="group" aria-label="Account action">
          <button
            type="button"
            className={!register ? 'selected' : ''}
            aria-pressed={!register}
            onClick={() => {
              setRegister(false)
              setError('')
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={register ? 'selected' : ''}
            aria-pressed={register}
            onClick={() => {
              setRegister(true)
              setError('')
            }}
          >
            Create account
          </button>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={register ? 'register' : 'signin'}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          >
            <h2>{register ? 'Let’s get you growing' : 'Welcome back'}</h2>
            <p>
              {register
                ? 'Create your account to start saving your farms.'
                : 'Sign in to see your farms and crop seasons.'}
            </p>

            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                {register && (
                  <label>
                    Your name
                    <input name="display_name" autoComplete="name" required maxLength={80} />
                  </label>
                )}
                <label>
                  Username
                  <input
                    name="username"
                    autoComplete="username"
                    required
                    minLength={3}
                    maxLength={32}
                    pattern="[a-zA-Z0-9_]+"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </label>
                {register && <small>3–32 letters, numbers or underscores.</small>}
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete={register ? 'new-password' : 'current-password'}
                    required
                    minLength={12}
                    maxLength={128}
                  />
                </label>
                {register && <small>Use a memorable phrase of at least 12 characters.</small>}
                <button className="wide" type="submit">
                  <span>{busy ? 'Please wait…' : register ? 'Create my account' : 'Sign in to my farms'}</span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </button>
              </fieldset>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </form>
          </motion.div>
        </AnimatePresence>

        <p className="account-footnote">
          Stored locally on this installation. Keep your password safe — password recovery is not available yet.
        </p>
      </section>
    </motion.main>
  )
}
