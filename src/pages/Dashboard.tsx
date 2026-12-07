import { useDb, useMe } from '../api/store'
import { Badge, Chevrons, NightScene, Wordmark } from '../ui/Brand'

/** Intentionally blank for now (owner decision 2026-12-04): we'll add widgets as we decide what matters. Banner art only (owner 2026-12-07: "make the app just look cooler"). */
export default function Dashboard() {
  const db = useDb()
  const me = useMe()
  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0b0d14] text-white shadow-lg">
        <NightScene className="absolute inset-0 h-full w-full" />
        <div className="relative flex min-h-56 flex-col justify-start gap-2 p-5 sm:min-h-72 sm:p-7">
          <div className="flex items-center gap-3">
            <Badge className="size-14 sm:size-16" />
            <div>
              <h1 className="text-4xl leading-none sm:text-5xl"><Wordmark className="text-white" /></h1>
              <p className="mt-1 text-sm text-slate-300">{db.department.name}{me ? ` · ${me.name}` : ''}</p>
            </div>
          </div>
        </div>
        <Chevrons className="relative h-2" />
      </section>
      <div className="rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-400 dark:border-slate-700">
        <h2 className="mb-1 text-lg font-bold text-slate-500">Dashboard</h2>
        Blank for now — we'll add what's important here.
      </div>
    </div>
  )
}
