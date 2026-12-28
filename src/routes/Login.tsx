import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordInput'
import { loadAccounts } from '../lib/accounts'
import { authenticate, loginError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { connectJellyseerr } from '../lib/jellyseerrConnect'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { takeSessionExpiredNotice } from '../lib/sessionExpiry'
import { useSiteLinks } from '../lib/useSiteLinks'

import './login.css'

function resolveServer(): string {
  const configured = (import.meta.env.VITE_JELLYFIN_SERVER ?? '').trim()
  if (import.meta.env.DEV && configured) return configured
  return `${window.location.origin}/jf`
}

/** This page follows the device, not the app's palette, so its browser bars do too. */
const BAR_COLORS = { dark: '#000000', light: '#e6e7e9' }

function useGuestColors() {
  // Browsers use the first tag that matches, so these win over index.html's.
  useEffect(() => {
    const tags = Object.entries(BAR_COLORS).map(([scheme, color]) => {
      const tag = document.createElement('meta')
      tag.name = 'theme-color'
      tag.media = `(prefers-color-scheme: ${scheme})`
      tag.content = color
      return tag
    })
    document.head.prepend(...tags)
    return () => tags.forEach((tag) => tag.remove())
  }, [])
}

export function Invitation() {
  const { code } = useParams()
  const { inviteUrl, isPending } = useSiteLinks()
  useDocumentTitle('Invitation')
  useGuestColors()

  // Only Wizarr's join endpoint accepts a code. Other configured links stay intact.
  const destination = inviteUrl ? new URL(inviteUrl) : null
  const canPrefill = destination && /^\/join\/?$/.test(destination.pathname) &&
    code && /^[a-zA-Z0-9_-]{1,128}$/.test(code)
  if (canPrefill) destination.searchParams.set('code', code)

  return (
    <div className="lf-login">
      <main>
        <div className="lf-mark" aria-hidden="true" />
        <section className="text-center">
          <h1>Your invitation</h1>
          {isPending ? <p role="status">Loading invitation…</p> : destination ? (
            <>
              <p>We’ll check your invitation before you create an account. Then sign in here to watch.</p>
              <a className="lf-primary" href={destination.href} referrerPolicy="no-referrer">
                {canPrefill ? 'Accept invitation' : 'Enter invite code'}
              </a>
            </>
          ) : <p role="alert">Invitations are unavailable. Ask the person who invited you for help.</p>}
          <Link to="/login" replace>Sign in</Link>
        </section>
      </main>
    </div>
  )
}

export function Login({ onSuccess }: { onSuccess: (origin: DOMRect | undefined, firstVisit: boolean) => void }) {
  const mark = useRef<HTMLDivElement>(null)
  const [recover, setRecover] = useState(false)
  const [copied, setCopied] = useState(false)
  const { signIn } = useAuth()
  const queryClient = useQueryClient()
  const { inviteUrl } = useSiteLinks()
  useDocumentTitle('Sign in')
  useGuestColors()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionEnded] = useState(() => takeSessionExpiredNotice())

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!username.trim() || !password) {
      setError('Invalid credentials')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const server = resolveServer()
      const session = await authenticate(server, username.trim(), password)
      void connectJellyseerr(username.trim(), password, queryClient)
      const origin = mark.current?.getBoundingClientRect()
      const known = loadAccounts().some(a => a.server === session.server && a.userId === session.userId)
      signIn(session, null)
      onSuccess(origin, !known)
    } catch (err) {
      setError(loginError(err))
    } finally {
      setBusy(false)
    }
  }

  const message = 'Hi, I’m having trouble signing in. Could you help me reset my password?'

  return (
    <div className="lf-login">
      <main>
        <div ref={mark} className="lf-mark" aria-hidden="true" />
        {recover ? (
          <section>
            <h1>Forgot password?</h1>
            <p>Reply privately to the person who invited you. Never share a password or sign-in code.</p>
            <blockquote>{message}</blockquote>
            {navigator.clipboard && (
              <button className="lf-primary" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message)
                  setCopied(true)
                } catch {
                  setError('Select the message above and copy it manually.')
                }
              }}>
                {copied ? 'Copied' : 'Copy message'}
              </button>
            )}
            <button autoFocus onClick={() => { setRecover(false); setError(null) }}>Back to sign in</button>
          </section>
        ) : (
          <form onSubmit={submit} autoComplete="on" noValidate>
            <h1 className="sr-only">Sign in</h1>
            <label htmlFor="lf-user">Username</label>
            <input id="lf-user" name="username" autoComplete="username" autoFocus required
              value={username} onChange={e => setUsername(e.target.value)} />
            <PasswordInput label="Password" name="password" autoComplete="current-password"
              value={password} onChange={setPassword} />
            <button className="lf-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <button type="button" disabled={busy} onClick={() => {
              setError(null)
              setCopied(false)
              setRecover(true)
            }}>Forgot password?</button>
            {inviteUrl && <Link to="/invite">I have an invite code</Link>}
          </form>
        )}
        <div role="alert">{error ?? (!recover && sessionEnded ? 'Session expired. Please sign in again.' : '')}</div>
      </main>
    </div>
  )
}

// The session is already active. The destination loads behind the reveal.
export function LoginReveal({ origin }: { origin: DOMRect }) {
  const logo = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    const image = logo.current
    if (!image?.animate) return
    const target = image.getBoundingClientRect()
    // Anchor the transform to the first letter in the 1028 × 356 SVG.
    const scale = target.width / 1028
    const x = origin.left - target.left - 45.5 * scale
    const y = origin.top - target.top - 46 * scale
    const start = 'translate(' + x + 'px,' + y + 'px) scale(' + origin.width / (114 * scale) + ')'
    const zoom = image.animate([{ transform: start }, { transform: 'none' }],
      { duration: 850, easing: 'cubic-bezier(.35,0,.18,1)' })
    return () => zoom.cancel()
  }, [origin])

  return (
    <div className="lf-reveal" aria-hidden="true">
      <img ref={logo} src="/liteflix-logo.svg?v=royal" alt="" width="1028" height="356" />
    </div>
  )
}
