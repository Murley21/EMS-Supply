import { PageHeader } from '../ui/kit'

/** Intentionally blank for now (owner decision 2026-12-04): we'll add widgets as we decide what matters. */
export default function Dashboard() {
  return (
    <div>
      <PageHeader title="Dashboard" />
      <div className="rounded-2xl border-2 border-dashed border-slate-300 p-10 text-center text-slate-400 dark:border-slate-700">
        Blank for now — we'll add what's important here.
      </div>
    </div>
  )
}
