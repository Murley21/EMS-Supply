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
    <div role="tablist" className="mb-4 flex gap-1.5 rounded-2xl bg-slate-200/70 p-1.5 ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-700">
      {tabs.map((t) => {
        const on = t.id === value
        return (
          <button key={t.id} role="tab" aria-selected={on} onClick={() => onChange(t.id)}
            className={`flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-center font-extrabold leading-tight transition sm:text-lg ${tabs.length > 2 ? 'text-[15px]' : 'whitespace-nowrap text-base'} ${on ? 'bg-red-700 text-white shadow-md' : 'text-slate-700 hover:bg-white/60 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-700/60 dark:hover:text-white'}`}>
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className={`num rounded-full px-2 py-0.5 text-xs ${on ? 'bg-white text-red-700' : 'bg-slate-300 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`}>{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
