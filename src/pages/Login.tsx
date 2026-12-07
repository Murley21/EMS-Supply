import { useState } from 'react'
import { api, useDb } from '../api/store'
import { DEMO_PINS } from '../domain/pin'
import { ROLE_LABELS } from '../domain/types'
import { Button, Field, inputCls } from '../ui/kit'
import { APP_NAME, Badge, Chevrons, NightScene, Wordmark } from '../ui/Brand'

/**
 * Individual sign-in (owner 2026-12-06): pick your name, enter your 4-digit PIN.
 * DEMO ONLY: fictional people, PINs shown on screen. Real accounts come with the online database.
 */
export const LOGIN_PEOPLE = ['emp-admin', 'emp-sup', 'emp-medic', 'emp-medic2', 'emp-medic3']

export default function LoginScreen() {
  const db = useDb()
  const [choice, setChoice] = useState('')
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const people = LOGIN_PEOPLE.map((id) => db.employees.find((e) => e.id === id)).filter((e) => !!e && e.active)
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#0b0d14] p-4">
      <NightScene className="absolute inset-0 h-full w-full" />
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-black/20 dark:bg-slate-900">
        <Chevrons className="h-2" />
        <div className="p-6">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <Badge className="size-20" />
          <h1 aria-label={APP_NAME} className="text-3xl"><Wordmark /></h1>
          <p className="text-sm text-slate-500">Supply · drugs · checkoffs — sign in</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setErr(api.signIn(choice, pin) ?? '') }} className="space-y-4">
          <Field label="Your name">
            <select aria-label="Your name" className={inputCls} value={choice} onChange={(e) => { setChoice(e.target.value); setErr('') }}>
              <option value="" disabled>Choose your name…</option>
              {people.map((p) => <option key={p!.id} value={p!.id}>{p!.name} — {ROLE_LABELS[p!.role]}</option>)}
            </select>
          </Field>
          <Field label="PIN">
            <input aria-label="PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={8} className={inputCls} value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setErr('') }} />
          </Field>
          {err && <p role="alert" className="font-semibold text-red-700 dark:text-red-400">{err}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!choice || !pin}>Sign in</Button>
        </form>
        <details className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <summary className="cursor-pointer font-semibold">Demo PINs (fictional people)</summary>
          <ul className="mt-2 space-y-0.5">
            {people.map((p) => <li key={p!.id} className="flex justify-between"><span>{p!.name}</span><span className="num font-bold">{DEMO_PINS[p!.id]}</span></li>)}
          </ul>
        </details>
        <p className="mt-4 text-center text-xs text-slate-400">Demo sign-in — not real security. Fictional demonstration data only.<br />Training mode: signing in resets all numbers to fresh training data.</p>
        </div>
      </div>
    </div>
  )
}
