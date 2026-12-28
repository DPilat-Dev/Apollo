import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../lib/api'
import { useApi } from '../lib/auth'

/**
 * Signs in a TV or app from here (Jellyfin's Quick Connect): the device shows
 * a six-digit code, and typing it here lets the device into this account.
 *
 * Nothing is approved from a link. The code has to be typed, so nobody can be
 * tricked into signing in a stranger's device with one tap.
 */
export function ApproveDevice() {
  const api = useApi()
  const id = useId()
  const enabled = useQuery({ queryKey: ['quickConnectEnabled'], queryFn: () => api.quickConnectEnabled() })
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setDone(false)
    if (code.length !== 6) return setError('Enter all six digits.')
    setBusy(true)
    setError('')
    try {
      if (!(await api.approveQuickConnect(code))) throw new Error('not approved')
      setCode('')
      setDone(true)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? 'That code didn’t work. Codes expire, so get a new one on your TV or app and try again.'
          : 'Liteflix couldn’t be reached. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (enabled.isPending) return <p className="px-4 py-4 text-sm text-white/60">Loading…</p>
  if (!enabled.data) {
    return (
      <p className="px-4 py-4 text-sm text-white/60">
        Signing in with a code isn’t available right now. Use your email or username and password on the device.
      </p>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="px-4 py-4">
      <label htmlFor={id} className="text-sm font-medium">Code on your TV or app</label>
      <p id={`${id}-hint`} className="mt-0.5 text-xs text-white/60">
        Choose Quick Connect on the device to see it. Only enter a code from your own device.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <input
          id={id}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
            setError('')
            setDone(false)
          }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="000000"
          aria-describedby={`${id}-hint ${id}-error`}
          aria-invalid={Boolean(error)}
          className="w-40 rounded-lg border border-white/40 bg-ink-soft px-3 py-2 text-center font-mono text-xl tracking-[0.25em] outline-none placeholder:text-white/25 focus-visible:border-white"
        />
        <button
          disabled={busy}
          className="min-h-11 rounded bg-accent px-5 text-sm font-semibold transition hover:bg-accent-hot disabled:opacity-50"
        >
          {busy ? 'Signing in…' : 'Sign in device'}
        </button>
      </div>
      <p id={`${id}-error`} role="alert" className="mt-3 text-sm text-red-300 empty:hidden">{error}</p>
      <p role="status" className="mt-3 text-sm empty:hidden">
        {done && 'Done. Your device signs in by itself in a few seconds.'}
      </p>
    </form>
  )
}
