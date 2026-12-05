import { useState } from 'react'
import { api } from '../api/store'
import type { ID } from '../domain/types'
import { Button, Field, inputCls } from '../ui/kit'

/**
 * Prototype login (owner request 2026-12-05): pick a role from a drop-down. No passwords yet.
 * Each option signs in as a fictional demo employee with that role's permissions.
 * Later: real accounts, and an administrator grants privileges.
 */
export const LOGIN_OPTIONS: { label: string; employeeId: ID }[] = [
  { label: 'Administrator', employeeId: 'emp-admin' },
  { label: 'FTO', employeeId: 'emp-sup' },
  { label: 'Firefighter / Paramedic', employeeId: 'emp-medic' },
]

export default function LoginScreen() {
  const [choice, setChoice] = useState('')
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="grid size-16 place-items-center rounded-2xl bg-red-700 text-4xl font-black text-white">+</span>
          <h1 className="text-2xl font-bold">EMS-Supply</h1>
          <p className="text-sm text-slate-500">Sign in</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (choice) api.signInAs(choice) }} className="space-y-4">
          <Field label="Role">
            <select aria-label="Role" className={inputCls} value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="" disabled>Choose your role…</option>
              {LOGIN_OPTIONS.map((o) => <option key={o.employeeId} value={o.employeeId}>{o.label}</option>)}
            </select>
          </Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!choice}>Sign in</Button>
        </form>
        <p className="mt-4 text-center text-xs text-slate-400">Prototype — no passwords yet. Fictional demonstration data only.<br />Training mode: signing in resets all numbers to fresh training data.</p>
      </div>
    </div>
  )
}
