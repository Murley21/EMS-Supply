import { createPortal } from 'react-dom'
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

// ---------------------------------------------------------------- icons
const PATHS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  swap: 'M7 7h13l-4-4M17 17H4l4 4',
  truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  clipboard: 'M9 4h6v3H9zM9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 13l2 2 4-4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  cart: 'M3 4h2l2.5 11h11L21 7H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  scan: 'M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 8v8M10 8v8M13 8v8M17 8v8',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  check: 'M5 13l4 4L19 7',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  menu: 'M4 6h16M4 12h16M4 18h16',
  camera: 'M3 8h3l2-3h8l2 3h3v12H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  image: 'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M15.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  flask: 'M9 3h6M10 3v6L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-10V3',
  ambulance: 'M2 7h12v10H2zM14 10h4l4 4v3h-8M6 10v4M4 12h4M6.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  closet: 'M5 3h14v18H5zM12 3v18M10 11v2M14 11v2',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM6 6h1v1H6zM17 6h1v1h-1zM6 17h1v1H6z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
}

export function Icon({ name, className = 'size-5' }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name] ?? ''} />
    </svg>
  )
}

// ---------------------------------------------------------------- buttons
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-red-700 text-white hover:bg-red-800 active:bg-red-900 shadow-sm',
  secondary: 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-600 dark:hover:bg-slate-700',
  ghost: 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
  danger: 'bg-white text-red-700 ring-1 ring-red-300 hover:bg-red-50 dark:bg-slate-800 dark:text-red-300 dark:ring-red-800 dark:hover:bg-red-950',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: string }) {
  const sz = size === 'lg' ? 'min-h-14 px-5 text-lg' : size === 'sm' ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-4'
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${sz} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} className={size === 'lg' ? 'size-6' : 'size-5'} />}
      {children}
    </button>
  )
}

// ---------------------------------------------------------------- layout bits
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800 ${className}`}>{children}</div>
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: () => void }) {
  return (
    <div className="mb-5">
      {/* Back always sits alone in the top-left corner (owner request 2026-12-05). */}
      {back && (
        <button onClick={back} aria-label="Back" className="mb-3 inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-red-700 pr-5 pl-3 text-lg font-bold text-white shadow-sm hover:bg-red-800 active:bg-red-900">
          <Icon name="back" className="size-6" /> Back
        </button>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {subtitle && <div className="mt-0.5 text-slate-500 dark:text-slate-400">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  )
}

const TONES = {
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  violet: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
}
export type Tone = keyof typeof TONES

export function Badge({ tone = 'slate', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]} ${className}`}>{children}</span>
}

export function Empty({ icon = 'box', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-slate-500 dark:text-slate-400">
      <Icon name={icon} className="size-10 opacity-50" />
      <div className="font-semibold text-slate-700 dark:text-slate-300">{title}</div>
      {children && <div className="max-w-md text-sm">{children}</div>}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export const inputCls =
  'w-full min-h-11 rounded-xl border-0 bg-white px-3 text-base ring-1 ring-slate-300 focus:ring-2 focus:ring-red-600 outline-none dark:bg-slate-800 dark:ring-slate-600'

// ---------------------------------------------------------------- modal
/** `stay`: a tap outside does NOT close it (pop-ups where a stray tap would lose what was typed — owner 2026-12-07 drug audit). */
export function Modal({ open, onClose, title, children, footer, wide, center, stay }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean; center?: boolean; stay?: boolean }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  // Portal to <body>: a parent with a blur / transform (e.g. a sticky header) would otherwise trap the overlay.
  return createPortal(
    <div className={`fixed inset-0 z-50 flex justify-center bg-slate-950/50 ${center ? 'items-center p-4' : 'items-end sm:items-center sm:p-4'}`} onMouseDown={(e) => !stay && e.target === e.currentTarget && onClose()}>
      <div className={`flex max-h-[92dvh] w-full flex-col ${center ? 'rounded-2xl' : 'rounded-t-3xl'} bg-white shadow-2xl sm:rounded-2xl dark:bg-slate-900 ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`} role="dialog" aria-modal>
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({ open, title, body, confirmLabel = 'Confirm', danger, onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'primary' : 'success'} onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</Button></>}>
      <div className="text-slate-700 dark:text-slate-300">{body}</div>
    </Modal>
  )
}

// ---------------------------------------------------------------- toasts
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'warn' }
let toastId = 0
const toastListeners = new Set<(t: Toast[]) => void>()
let toasts: Toast[] = []
export function toast(text: string, tone: Toast['tone'] = 'ok') {
  const t = { id: ++toastId, text, tone }
  toasts = [...toasts, t]
  toastListeners.forEach((l) => l(toasts))
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id)
    toastListeners.forEach((l) => l(toasts))
  }, tone === 'ok' ? 3000 : 5500)
}

export function Toaster() {
  const [list, setList] = useState<Toast[]>([])
  useEffect(() => {
    toastListeners.add(setList)
    return () => void toastListeners.delete(setList)
  }, [])
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite">
      {list.slice(-3).map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${
            t.tone === 'ok' ? 'bg-emerald-600 text-white' : t.tone === 'warn' ? 'bg-amber-400 text-amber-950' : 'bg-red-700 text-white'
          }`}
        >
          <Icon name={t.tone === 'ok' ? 'check' : 'alert'} className="mt-0.5 size-4 shrink-0" />
          {t.text}
        </div>
      ))}
    </div>
  )
}

/** Shows an operation's error as a toast; returns true on success. */
export function done(err: string | null, okText?: string): boolean {
  if (err) {
    toast(err, 'err')
    return false
  }
  if (okText) toast(okText)
  return true
}

// ---------------------------------------------------------------- quantity stepper
export function QtyStepper({ value, onChange, max, quick = [1, 5, 10, 25] }: { value: number; onChange: (n: number) => void; max?: number; quick?: number[] }) {
  const clamp = (n: number) => Math.max(0, Math.min(max ?? Infinity, Math.floor(n || 0)))
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button className="grid size-16 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-800 active:bg-slate-200 dark:bg-slate-800 dark:text-slate-100" onClick={() => onChange(clamp(value - 1))} aria-label="Decrease">
          <Icon name="minus" className="size-8" />
        </button>
        <input
          inputMode="numeric"
          className="h-16 w-full min-w-0 rounded-2xl bg-white text-center text-3xl font-bold ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-red-600 dark:bg-slate-800 dark:ring-slate-600"
          value={String(value)}
          onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, ''))))}
          aria-label="Quantity"
        />
        <button className="grid size-16 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-800 active:bg-slate-200 dark:bg-slate-800 dark:text-slate-100" onClick={() => onChange(clamp(value + 1))} aria-label="Increase">
          <Icon name="plus" className="size-8" />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {quick.map((q) => (
          <button key={q} disabled={max !== undefined && q > max} onClick={() => onChange(clamp(q))} className={`h-12 rounded-xl text-lg font-bold ring-1 disabled:opacity-30 ${value === q ? 'bg-red-700 text-white ring-red-700' : 'ring-slate-300 dark:ring-slate-600'}`}>
            {q}
          </button>
        ))}
      </div>
    </div>
  )
}
