import { useState } from 'react'

// Page tabs (owner request 2026-12-05): keep busy pages uncluttered by splitting them into
// a few tabs. The chosen tab is remembered while the app is open (e.g. after a transfer).
const remembered: Record<string, string> = {}

export function useTab<T extends string>(page: string, initial: T): [T, (t: T) => void] {
  const [tab, set] = useState<T>(() => (remembered[page] as T) ?? initial)
  return [tab, (t: T) => { remembered[page] = t; set(t) }]
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (t: T) => void; tabs: { id: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800">
      {tabs.map((t) => {
        const on = t.id === value
        return (
          <button key={t.id} role="tab" aria-selected={on} onClick={() => onChange(t.id)}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition sm:text-base ${on ? 'bg-white text-red-700 shadow-sm dark:bg-slate-950 dark:text-red-400' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'}`}>
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className={`num rounded-full px-2 py-0.5 text-xs ${on ? 'bg-red-700 text-white' : 'bg-slate-300 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`}>{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
