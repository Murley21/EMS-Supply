import { useDb, useMe } from '../api/store'
import { checkoffDoneToday } from '../domain/checkoff'
import { activeLocations, expirationRows, locationSummary, lowStock } from '../domain/queries'
import { fmtDate } from '../domain/util'
import { go } from '../router'
import { Badge, Button, Card, Icon } from '../ui/kit'

export default function Dashboard() {
  const db = useDb()
  const me = useMe()
  const locs = activeLocations(db)
  const low = lowStock(db)
  const exp = expirationRows(db, 30)
  const expired = exp.filter((r) => r.days < 0)
  const soon = exp.filter((r) => r.days >= 0)
  const due = locs.filter((l) => l.kind === 'ambulance' && !checkoffDoneToday(db, l.id))
  const openRepl = db.replenishments.filter((r) => r.status === 'open')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Inventory overview</h1>
          <p className="text-slate-500">Signed in as {me.name}. Fictional demonstration data.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" size="lg" icon="swap" onClick={() => go('transfers')}>Transfer</Button>
          <Button size="lg" icon="clock" onClick={() => go('expirations')}>Expirations</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat label="Below minimum" value={low.length} tone={low.length ? 'amber' : 'green'} onClick={() => document.getElementById('low')?.scrollIntoView({ behavior: 'smooth' })} />
        <Stat label="Expired units" value={expired.length} tone={expired.length ? 'red' : 'green'} onClick={() => go('expirations')} />
        <Stat label="Expiring ≤ 30 days" value={soon.length} tone={soon.length ? 'amber' : 'green'} onClick={() => go('expirations')} />
        <Stat label="Checkoffs not done today" value={due.length} tone={due.length ? 'red' : 'green'} sub={due.map((l) => l.name).join(', ') || 'All units checked'} onClick={() => go('checkoffs')} />
        <Stat label="Open replenishment requests" value={openRepl.length} tone={openRepl.length ? 'amber' : 'green'} onClick={() => go('checkoffs')} />
      </div>

      <section>
        <h2 className="mb-3 text-lg font-bold">Locations</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {locs.map((l) => {
            const s = locationSummary(db, l.id)
            return (
              <button key={l.id} onClick={() => go(`loc-${l.id}`)} className="group rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-red-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-red-800">
                <div className="flex items-center gap-3">
                  <span className={`grid size-12 place-items-center rounded-xl ${l.kind === 'ambulance' ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'}`}>
                    <Icon name={l.kind === 'ambulance' ? 'ambulance' : 'closet'} className="size-7" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xl font-bold">{l.name}</div>
                    <div className="text-sm text-slate-500">{l.kind === 'ambulance' ? 'Ambulance' : 'Supply closet'} · {s.sections} sections</div>
                  </div>
                  <Icon name="chevron" className="size-5 text-slate-400 group-hover:text-red-600" />
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <div className="num text-3xl font-bold">{s.units}</div>
                    <div className="text-xs text-slate-500">units · {s.products} products</div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {s.low > 0 && <Badge tone="amber">{s.low} low</Badge>}
                    {s.expired > 0 && <Badge tone="red">{s.expired} expired</Badge>}
                    {s.expiringSoon > 0 && <Badge tone="amber">{s.expiringSoon} exp ≤30d</Badge>}
                    {l.kind === 'ambulance' && !checkoffDoneToday(db, l.id) && <Badge tone="red">Checkoff due</Badge>}
                    {!s.low && !s.expired && !s.expiringSoon && (l.kind !== 'ambulance' || checkoffDoneToday(db, l.id)) && <Badge tone="green">OK</Badge>}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4" >
          <h2 id="low" className="mb-2 flex items-center gap-2 text-lg font-bold"><Icon name="alert" className="size-5 text-amber-600" /> Low inventory</h2>
          {low.length === 0 ? <p className="py-3 text-slate-500">Everything is at or above minimum.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {low.map((r) => (
                <li key={r.location.id + r.product.id}>
                  <button onClick={() => go(`loc-${r.location.id}`)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
                    <span className="min-w-0"><span className="block truncate font-semibold">{r.product.name}</span><span className="text-sm text-slate-500">{r.location.name}</span></span>
                    <span className="num shrink-0 text-right"><span className="font-bold text-amber-700 dark:text-amber-400">{r.qty}</span><span className="text-slate-500"> / min {r.min}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-bold"><Icon name="clock" className="size-5 text-red-600" /> Expired & expiring soon</h2>
          {exp.length === 0 ? <p className="py-3 text-slate-500">Nothing expires in the next 30 days.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {groupExp(exp).slice(0, 8).map((g) => (
                <li key={g.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0"><span className="block truncate font-semibold">{g.product} <span className="font-normal text-slate-500">× {g.count}</span></span><span className="text-sm text-slate-500">{g.location} · Lot {g.lot}</span></span>
                  <span className="shrink-0 text-right">
                    <Badge tone={g.days < 0 ? 'red' : 'amber'}>{g.days < 0 ? 'Expired' : `${g.days} days`}</Badge>
                    <span className="block text-xs text-slate-500">{fmtDate(g.exp)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function groupExp(rows: ReturnType<typeof expirationRows>) {
  const m = new Map<string, { key: string; product: string; location: string; lot: string; exp: string; days: number; count: number }>()
  for (const r of rows) {
    const key = `${r.product.id}|${r.location.id}|${r.item.lot}|${r.item.expiration}`
    const g = m.get(key)
    if (g) g.count++
    else m.set(key, { key, product: r.product.name, location: r.location.name, lot: r.item.lot, exp: r.item.expiration, days: r.days, count: 1 })
  }
  return [...m.values()]
}

function Stat({ label, value, tone, sub, onClick }: { label: string; value: number | string; tone: 'red' | 'amber' | 'green' | 'slate'; sub?: string; onClick?: () => void }) {
  const color = { red: 'text-red-700 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400', green: 'text-emerald-600 dark:text-emerald-400', slate: 'text-slate-400' }[tone]
  return (
    <button onClick={onClick} disabled={!onClick} className="rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 disabled:cursor-default dark:bg-slate-900 dark:ring-slate-800">
      <div className={`num text-3xl font-bold ${color}`}>{value}</div>
      <div className="text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</div>
      {sub && <div className="text-xs text-slate-400">{sub}</div>}
    </button>
  )
}
