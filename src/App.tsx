import { useEffect, useState } from 'react'
import { api, useDb, useMe, useSignedIn } from './api/store'
import { ROLE_LABELS } from './domain/types'
import { go, useRoute } from './router'
import { Icon, Toaster } from './ui/kit'
import { LookupScanner } from './pages/Lookup'
import Dashboard from './pages/Dashboard'
import LocationPage from './pages/LocationPage'
import InventoryPage from './pages/Inventory'
import InventoryHome, { LocationInventory } from './pages/InventoryLocations'
import TransfersPage from './pages/Transfers'
import ExpirationsPage from './pages/Expirations'
import ParEditor from './pages/ParEditor'
import AdminPage from './pages/Admin'
import ReportsPage from './pages/Reports'
import { Placeholder } from './pages/Placeholder'
import ReceivingPage from './pages/Receiving'
import CheckoffsPage from './pages/Checkoffs'
import { DrugAudit } from './pages/DrugAudit'
import ManualCount from './pages/ManualCount'
import UnitsPage from './pages/Units'
import { Badge, Chevrons, Wordmark } from './ui/Brand'
import LoginScreen from './pages/Login'
import NarcoticsPage from './pages/Narcotics'
import { UnitPickerScreen } from './pages/UnitPicker'
import { assignedUnit, unitBound } from './domain/ops'
import { RecordView } from './pages/Records'
import { unseenAlerts } from './domain/records'

export const NAV: { route: string; label: string; icon: string; soon?: boolean; sub?: boolean }[] = [
  { route: 'dashboard', label: 'Dashboard', icon: 'home' },
  { route: 'inventory', label: 'Inventory', icon: 'box' },
  { route: 'receiving', label: 'Receiving', icon: 'truck' },
  { route: 'checkoffs', label: 'Daily Checkoffs', icon: 'clipboard' },
  { route: 'expirations', label: 'Expirations', icon: 'clock' },
  { route: 'purchasing', label: 'Purchasing', icon: 'cart', soon: true },
  { route: 'narcotics', label: 'Narcotics', icon: 'lock' },
  { route: 'reports', label: 'Reports', icon: 'chart' },
  { route: 'admin', label: 'Administration', icon: 'gear' },
]
const MOBILE_TABS = ['dashboard', 'inventory', 'receiving', 'checkoffs']

function useTheme() {
  const [dark, setDark] = useState(() => {
    try {
      const v = localStorage.getItem('ems-inventory:theme')
      if (v) return v === 'dark'
    } catch {
      /* ignore */
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try {
      localStorage.setItem('ems-inventory:theme', dark ? 'dark' : 'light')
    } catch {
      /* ignore */
    }
  }, [dark])
  return [dark, setDark] as const
}

function Page({ route }: { route: string }) {
  if (route.startsWith('loc-') || route.startsWith('layout-') || route.startsWith('manage-')) return <LocationPage route={route} />
  if (route.startsWith('count-')) return <ManualCount locationId={route.slice(6)} />
  if (route.startsWith('inv-')) return <LocationInventory locationId={route.slice(4)} />
  if (route === 'narcotics' || route.startsWith('narc-')) return <NarcoticsPage route={route} />
  if (route.startsWith('admin-')) return <AdminPage route={route} />
  if (route.startsWith('record-')) return <RecordView id={route.slice('record-'.length)} />
  if (route.startsWith('par-')) return <ParEditor locationId={route.slice(4)} />
  if (route.startsWith('drugaudit-')) return <DrugAudit locationId={route.slice('drugaudit-'.length)} />
  if (route === 'checkoffs' || route.startsWith('checkoff-')) return <CheckoffsPage route={route} />
  switch (route) {
    case 'inventory':
      return <InventoryHome />
    case 'catalog':
      return <InventoryPage />
    case 'transfers':
      return <TransfersPage />
    case 'expirations':
      return <ExpirationsPage />
    case 'reports':
      return <ReportsPage />
    case 'units':
      return <UnitsPage />
    case 'admin':
      return <AdminPage />
    case 'receiving':
      return <ReceivingPage />
    case 'purchasing':
      return <Placeholder route={route} />
    default:
      return <Dashboard />
  }
}

export default function App() {
  const route = useRoute()
  const [dark, setDark] = useTheme()
  const [menu, setMenu] = useState(false)
  const [lookup, setLookup] = useState(false)
  const me = useMe()
  const signedIn = useSignedIn()
  const db = useDb()
  const section = route.startsWith('loc-') || route.startsWith('layout-') || route.startsWith('inv-') || route.startsWith('count-') || route === 'transfers' ? 'inventory' : route.startsWith('checkoff-') || route.startsWith('drugaudit-') ? 'checkoffs' : route === 'catalog' || route === 'units' || route.startsWith('admin-') || route.startsWith('record-') || route.startsWith('par-') || route.startsWith('manage-') ? 'admin' : route.startsWith('narc-') ? 'narcotics' : route

  const alerts = signedIn ? unseenAlerts(db, me.id).length : 0 // station supply room restocked, not opened yet
  const navList = (onClick?: () => void) => (
    <>
      {NAV.map((n) => navLink(n, onClick))}
    </>
  )
  const navLink = (n: (typeof NAV)[number], onClick?: () => void) => (
    <a
      key={n.route}
      href={`#${n.route}`}
      onClick={onClick}
      className={`flex min-h-11 items-center gap-3 rounded-xl px-3 font-semibold ${n.sub ? 'ml-6 text-sm' : ''} ${
        section === n.route ? 'bg-red-700 text-white shadow-[inset_3px_0_0_#f2b705]' : 'text-slate-300 hover:bg-white/10'
      }`}
    >
      <Icon name={n.icon} className={n.sub ? 'size-4' : 'size-5'} />
      <span className="flex-1">{n.label}</span>
      {n.route === 'admin' && alerts > 0 && <span aria-label={`${alerts} new`} className="num rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white ring-2 ring-white/20">{alerts}</span>}
      {n.soon && <span className={`text-[10px] font-bold uppercase ${section === n.route ? 'text-red-100' : 'text-slate-500'}`}>Soon</span>}
    </a>
  )

  const userBox = (
    <div className="rounded-xl bg-white/5 p-2.5 ring-1 ring-white/10">
      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-400"><Icon name="user" className="size-3.5" /> Signed in as</span>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="min-w-0"><span className="block truncate font-semibold text-white">{me.name}</span><span className="block text-xs text-slate-400">{ROLE_LABELS[me.role]}</span>
          {unitBound(db, me.id) && <span className="mt-0.5 block text-xs font-semibold text-amber-300">Unit: {db.locations.find((l) => l.id === assignedUnit(db, me.id))?.name ?? 'none today'}</span>}</span>
        <button onClick={() => { setMenu(false); api.signOut() }} className="rounded-lg px-2 py-1 text-sm font-semibold text-red-400 hover:bg-white/10">Sign out</button>
      </div>
    </div>
  )

  if (!signedIn) return <LoginScreen />
  if (unitBound(db, me.id) && assignedUnit(db, me.id) === undefined) return <UnitPickerScreen />

  return (
    <div className="min-h-dvh lg:pl-64">
      <Toaster />
      {/* Sidebar (desktop) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col gap-1 bg-[#14161b] p-3 text-slate-200 lg:flex">
        <Brand dept={db.department.name} onDark />
        <Chevrons className="my-2 h-1.5 rounded-full" />
        <nav className="mt-2 flex flex-1 flex-col gap-1 overflow-y-auto">{navList()}</nav>
        {userBox}
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-2 bg-white/90 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur dark:bg-slate-900/90">
        <Chevrons className="absolute inset-x-0 bottom-0 h-1" />
        <button className="relative rounded-lg p-2 lg:hidden" onClick={() => setMenu(true)} aria-label="Menu"><Icon name="menu" className="size-6" />{alerts > 0 && <span className="absolute top-1 right-1 size-2.5 rounded-full bg-red-600" />}</button>
        <div className="lg:hidden"><Brand dept={db.department.name} compact /></div>
        <div className="flex-1" />
        {/* No scanning during a checkoff (owner decision): scanning is for transfers/receiving. */}
        {!route.startsWith('checkoff-') && (
          <button onClick={() => setLookup(true)} aria-label="Scan to look up" className="flex min-h-11 items-center gap-2 rounded-xl bg-red-700 px-4 font-semibold text-white shadow-sm active:bg-red-900">
            <Icon name="scan" /> <span className="hidden sm:inline">Scan</span>
          </button>
        )}
        <button onClick={() => setDark(!dark)} className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Toggle dark mode">
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
        <span className="hidden max-w-44 truncate text-sm text-slate-500 sm:block lg:hidden">{me.name}</span>
      </header>

      {/* Mobile drawer */}
      {menu && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden" onClick={() => setMenu(false)}>
          <div className="flex h-full w-72 flex-col gap-1 bg-[#14161b] p-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-slate-200" onClick={(e) => e.stopPropagation()}>
            <Brand dept={db.department.name} onDark />
            <Chevrons className="my-2 h-1.5 rounded-full" />
            <nav className="mt-2 flex flex-1 flex-col gap-1 overflow-y-auto">{navList(() => setMenu(false))}</nav>
            {userBox}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 pt-5 pb-28 lg:px-8 lg:pb-10">
        <Page route={route} />
      </main>

      {/* Bottom tabs (phone) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden dark:border-slate-800 dark:bg-slate-900">
        {MOBILE_TABS.map((r) => {
          const n = NAV.find((x) => x.route === r)!
          return (
            <button key={r} onClick={() => go(r)} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${section === r ? 'text-red-700 dark:text-red-400' : 'text-slate-500'}`}>
              <Icon name={n.icon} className="size-6" />
              {n.route === 'checkoffs' ? 'Checkoffs' : n.label}
            </button>
          )
        })}
        <button onClick={() => setMenu(true)} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500">
          <span className="relative"><Icon name="menu" className="size-6" />{alerts > 0 && <span className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-red-600" />}</span> More
        </button>
      </nav>

      <LookupScanner open={lookup} onClose={() => setLookup(false)} />
    </div>
  )
}

function Brand({ dept, compact, onDark }: { dept: string; compact?: boolean; onDark?: boolean }) {
  return (
    <a href="#dashboard" className="flex items-center gap-2.5 px-1 py-1">
      <Badge className={compact ? 'size-9' : 'size-11'} />
      <span className="leading-tight">
        <Wordmark className={`block ${compact ? 'text-lg' : 'text-xl'} ${onDark ? 'text-white' : ''}`} />
        {!compact && <span className={`block text-xs ${onDark ? 'text-slate-400' : 'text-slate-500'}`}>{dept}</span>}
      </span>
    </a>
  )
}
