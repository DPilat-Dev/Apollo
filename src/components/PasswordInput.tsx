import { useId, useState, type KeyboardEvent } from 'react'

interface Props {
  label: string
  autoComplete: 'current-password' | 'new-password'
  value: string
  onChange: (value: string) => void
  name?: string
}

/** Keep the same input mounted so revealing it preserves autofill and selection. */
export function PasswordInput({ label, autoComplete, value, onChange, name }: Props) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const [caps, setCaps] = useState(false)
  const checkCaps = (event: KeyboardEvent<HTMLInputElement>) => setCaps(event.getModifierState('CapsLock'))
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-white/60">{label}</label>
      <div className="lf-password relative">
        <input
          id={id} name={name} type={visible ? 'text' : 'password'} required
          className="min-h-11 w-full rounded border border-white/15 bg-black/40 py-2 pl-3 pr-12 text-sm focus:border-white/50"
          autoComplete={autoComplete} value={value} onChange={e => onChange(e.target.value)}
          aria-describedby={caps ? id + '-caps' : undefined}
          onKeyDown={checkCaps} onKeyUp={checkCaps} onBlur={() => setCaps(false)}
          spellCheck={false} autoCapitalize="none"
        />
        <button type="button" className="absolute inset-y-0 right-0 grid w-11 place-items-center"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(v => !v)}>
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
      {caps && <div id={id + '-caps'} role="status" className="mt-2 text-sm font-medium">⇪ Caps Lock is on</div>}
    </div>
  )
}
