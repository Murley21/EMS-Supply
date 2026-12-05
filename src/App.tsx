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
import AdminPage from './pages/Admin'
import ReportsPage from './pages/Reports'
import { Placeholder } from './pages/Placeholder'
import ReceivingPage from './pages/Receiving'
import CheckoffsPage from './pages/Checkoffs'
import UnitsPage from './pages/Units'
import ManualCount from './pages/ManualCount'
import LoginScreen, { LOGIN_OPTIONS } from './pages/Login'

export const NAV: { route: string; label: string; icon: string; soon?: boolean; sub?: boolean }[] = [
  { route: 'dashboard', label: 'Dashboard', icon: 'home' },
  { route: 'inventory', label: 'Inventory', icon: 'box' },
  { route: 'receiving', label: 'Receiving', icon: 'truck' },
  { route: 'checkoffs', label: 'Daily Checkoffs', icon: 'clipboard' },
  { route: 'expirations', label: 'Expirations', icon: 'clock' },
  { route: 'purchasing', label: 'Purchasing', icon: 'cart', soon: true },
  { route: 'narcotics', label: 'Narcotics', icon: 'lock', soon: true },
  { route: 'reports', label: 'Reports', icon: 'chart' },
  // Administration is a drop-down group: tap it to show its pages.
  { route: 'admin', label: 'Settings', icon: 'gear', sub: true },
  { route: 'units', label: 'Rooms / Units', icon: 'closet', sub: true },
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
  if (route.startsWith('loc-') || route.startsWith('layout-')) return <LocationPage route={route} />
  if (route.startsWith('count-')) return <ManualCount locationId={route.slice(6)} />
  if (route.startsWith('inv-')) return <LocationInventory locationId={route.slice(4)} />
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
    case 'narcotics':
      return <Placeholder route={route} />
    default:
      return <Dashboard />
  }
}

export default function App() {
  const route = useRoute()
  const [dark, setDark] = useTheme()
  const [menu, setMenu] = useState(false)
  const inAdmin = route === 'admin' || route === 'units' || route === 'catalog'
  const [adminOpen, setAdminOpen] = useState(inAdmin)
  useEffect(() => { if (inAdmin) setAdminOpen(true) }, [inAdmin])
  const [lookup, setLookup] = useState(false)
  const me = useMe()
  const signedIn = useSignedIn()
  const db = useDb()
  const section = route.startsWith('loc-') || route.startsWith('layout-') || route.startsWith('inv-') || route.startsWith('count-') || route === 'transfers' ? 'inventory' : route.startsWith('checkoff-') ? 'checkoffs' : route === 'catalog' ? 'admin' : route

  const navList = (onClick?: () => void) => (
    <>
      {NAV.filter((n) => !n.sub).map((n) => navLink(n, onClick))}
      <button
        onClick={() => setAdminOpen(!adminOpen)}
        aria-expanded={adminOpen}
        className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-left font-semibold ${inAdmin && !adminOpen ? 'bg-red-700 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
      >
        <Icon name="gear" />
        <span className="flex-1">Administration</span>
        <Icon name="chevron" className={`size-4 transition-transform ${adminOpen ? 'rotate-90' : ''}`} />
      </button>
      {adminOpen && NAV.filter((n) => n.sub).map((n) => navLink(n, onClick))}
    </>
  )
  const navLink = (n: (typeof NAV)[number], onClick?: () => void) => (
    <a
      key={n.route}
      href={`#${n.route}`}
      onClick={onClick}
      className={`flex min-h-11 items-center gap-3 rounded-xl px-3 font-semibold ${n.sub ? 'ml-6 text-sm' : ''} ${
        section === n.route ? 'bg-red-700 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
      }`}
    >
      <Icon name={n.icon} className={n.sub ? 'size-4' : 'size-5'} />
      <span className="flex-1">{n.label}</span>
      {n.soon && <span className={`text-[10px] font-bold uppercase ${section === n.route ? 'text-red-100' : 'text-slate-400'}`}>Soon</span>}
    </a>
  )

  const userBox = (
    <div className="rounded-xl bg-slate-100 p-2.5 dark:bg-slate-800">
      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><Icon name="user" className="size-3.5" /> Signed in as</span>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="font-semibold">{LOGIN_OPTIONS.find((o) => o.employeeId === me.id)?.label ?? ROLE_LABELS[me.role]}</span>
        <button onClick={() => { setMenu(false); api.signOut() }} className="rounded-lg px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950">Sign out</button>
      </div>
    </div>
  )

  if (!signedIn) return <LoginScreen />

  return (
    <div className="min-h-dvh lg:pl-64">
      <Toaster />
      {/* Sidebar (desktop) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col gap-1 border-r border-slate-200 bg-white p-3 lg:flex dark:border-slate-800 dark:bg-slate-900">
        <Brand dept={db.department.name} />
        <nav className="mt-2 flex flex-1 flex-col gap-1 overflow-y-auto">{navList()}</nav>
        {userBox}
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <button className="rounded-lg p-2 lg:hidden" onClick={() => setMenu(true)} aria-label="Menu"><Icon name="menu" className="size-6" /></button>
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
          <div className="flex h-full w-72 flex-col gap-1 bg-white p-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <Brand dept={db.department.name} />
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
          <Icon name="menu" className="size-6" /> More
        </button>
      </nav>

      <LookupScanner open={lookup} onClose={() => setLookup(false)} />
    </div>
  )
}

function Brand({ dept, compact }: { dept: string; compact?: boolean }) {
  return (
    <a href="#dashboard" className="flex items-center gap-2.5 px-1 py-1">
      <span className="grid size-9 place-items-center rounded-xl bg-red-700 text-white">
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z" /></svg>
      </span>
      <span className="leading-tight">
        <span className="block font-extrabold">EMS-Supply</span>
        {!compact && <span className="block text-xs text-slate-500">{dept}</span>}
      </span>
    </a>
  )
}
