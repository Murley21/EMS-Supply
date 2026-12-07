import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Badge, Button, Icon, Modal, inputCls } from './kit'
import { readBarcode } from './wasmReader'
import { backLenses, chooseLens, lensName, saveLens, type Lens } from './cameraLens'

export type ScanSource = 'camera' | 'photo' | 'keyboard' | 'simulated'
export interface SimSample {
  label: string
  code: string
  hint?: string
}

const SOURCE_LABEL: Record<ScanSource, string> = {
  camera: 'Camera scan',
  photo: 'Photo scan',
  keyboard: 'Typed / external scanner',
  simulated: 'SIMULATED scan',
}
export const sourceLabel = (s: ScanSource) => SOURCE_LABEL[s]

async function loadReader() {
  const [{ BrowserMultiFormatReader }, lib] = await Promise.all([import('@zxing/browser'), import('@zxing/library')])
  const F = lib.BarcodeFormat
  const hints = new Map()
  hints.set(lib.DecodeHintType.POSSIBLE_FORMATS, [F.QR_CODE, F.DATA_MATRIX, F.CODE_128, F.CODE_39, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF])
  hints.set(lib.DecodeHintType.TRY_HARDER, true)
  return new BrowserMultiFormatReader(hints)
}

type Mode = 'camera' | 'photo' | 'type' | 'sim'
// Remember the last way of scanning (camera / photo / …) so reopening doesn't reset it.
// Start on the live camera where it can work: a normal web page (not inside the Claude app's frame,
// which blocks the camera) with camera support (owner request 2026-12-06).
const inFrame = (() => { try { return window.self !== window.top } catch { return true } })()
// (automated browser tests — navigator.webdriver — use the typed / simulated tabs instead)
const camFirst = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !inFrame && !navigator.webdriver
let lastMode: Mode = camFirst ? 'camera' : 'type'

/**
 * One scanner for the whole app. Live camera where the browser allows it,
 * photo-of-barcode as a fallback (works inside sandboxed previews on iPhone),
 * keyboard-wedge external scanners / manual typing, and a clearly labelled
 * simulated mode for testing.
 */
export function Scanner({
  open,
  onClose,
  onScan,
  title = 'Scan barcode',
  samples = [],
  allowGenerate,
  keepOpen,
  status,
}: {
  open: boolean
  onClose: () => void
  onScan: (code: string, source: ScanSource) => void
  title?: string
  samples?: SimSample[]
  allowGenerate?: boolean // assign mode: offer "generate a test barcode"
  keepOpen?: boolean // stay open for repeated scans (transfers)
  status?: ReactNode // live progress shown inside the scanner (e.g. vials left)
}) {
  const camOk = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  const [mode, setModeState] = useState<Mode>(camFirst ? 'camera' : lastMode)
  const setMode = (m: Mode) => { lastMode = m; setModeState(m) }
  const [typed, setTyped] = useState('')
  const [camErr, setCamErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  // which back lens (owner 2026-12-07: the camera focused on the background instead of the vial) — see cameraLens.ts
  const [lenses, setLenses] = useState<Lens[]>([])
  const [lensChoice, setLensChoice] = useState('') // deviceId asked for ('' = let the phone pick, then switch to the best)
  const [activeLens, setActiveLens] = useState('')
  const [zoom, setZoom] = useState<{ min: number; max: number; value: number } | null>(null)
  const trackRef = useRef<MediaStreamTrack | null>(null)
  const typedRef = useRef<HTMLInputElement>(null)
  const lastHit = useRef({ code: '', at: 0 })

  const emit = (code: string, source: ScanSource) => {
    const c = code.trim()
    if (!c) return
    // ignore the camera reading the same code repeatedly within 2.5 s
    const now = Date.now()
    if (source === 'camera' && lastHit.current.code === c && now - lastHit.current.at < 2500) return
    lastHit.current = { code: c, at: now }
    setLast(c)
    onScan(c, source)
    if (!keepOpen) onClose()
  }
  const emitRef = useRef(emit)
  emitRef.current = emit

  useEffect(() => {
    if (open) {
      setTyped('')
      setLast('')
      setCamErr('')
      // On a normal web page always start on the live camera; inside the Claude app, the last tab used.
      setModeState(camFirst ? 'camera' : lastMode)
    }
  }, [open])

  useEffect(() => {
    if (open && mode === 'type') setTimeout(() => typedRef.current?.focus(), 50)
  }, [open, mode])

  // live camera
  useEffect(() => {
    if (!open || mode !== 'camera' || !video.current) return
    let stop: (() => void) | null = null
    let cancelled = false
    ;(async () => {
      try {
        // Live camera with the strong reader (zxing-wasm): it reads pharmacy DataBar and curved-vial
        // Data Matrix codes the old reader could not. Tries a frame several times a second until one reads.
        const size = { width: { ideal: 1920 }, height: { ideal: 1080 } }
        const stream = await navigator.mediaDevices.getUserMedia({ video: lensChoice ? { deviceId: { exact: lensChoice }, ...size } : { facingMode: 'environment', ...size }, audio: false })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        const track = stream.getVideoTracks()[0]
        trackRef.current = track
        const nowId = track?.getSettings().deviceId ?? ''
        setActiveLens(nowId)
        // Lens names are only known once the camera is allowed: list the back lenses, and switch to the best one
        // for close-ups (or the one picked before) if the phone started on another.
        const found = backLenses(await navigator.mediaDevices.enumerateDevices().catch(() => []))
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        setLenses(found)
        if (!lensChoice) {
          const best = chooseLens(found)
          if (best && nowId && best.id !== nowId) { stream.getTracks().forEach((t) => t.stop()); setLensChoice(best.id); return }
        }
        // keep refocusing (where the browser allows it); zoom buttons where the lens supports zoom
        const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { focusMode?: string[]; zoom?: { min: number; max: number } }
        if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
        const z = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom
        setZoom(caps.zoom && caps.zoom.max > caps.zoom.min ? { min: caps.zoom.min, max: caps.zoom.max, value: z ?? caps.zoom.min } : null)
        const v = video.current!
        v.srcObject = stream
        await v.play().catch(() => {})
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        let timer = 0
        const tick = async () => {
          if (cancelled) return
          if (v.videoWidth) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0)
            const code = await readBarcode(ctx.getImageData(0, 0, canvas.width, canvas.height)).catch(() => null)
            if (code && !cancelled) emitRef.current(code, 'camera')
          }
          if (!cancelled) timer = window.setTimeout(tick, 120)
        }
        void tick()
        stop = () => { window.clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); v.srcObject = null; trackRef.current = null }
      } catch (e) {
        // the lens picked before isn't there any more: start again with the phone's choice
        if (lensChoice && !cancelled) { saveLens(''); setLensChoice(''); return }
        setCamErr(
          (e as Error)?.name === 'NotAllowedError' || (e as Error)?.name === 'SecurityError'
            ? 'Camera access is blocked here. Inside the Claude app, use "Photo" instead: take the picture with your phone’s Camera app, then choose it there.'
            : 'Could not start the camera. Try "Photo" instead.',
        )
      }
    })()
    return () => {
      cancelled = true
      stop?.()
    }
  }, [open, mode, lensChoice])

  const pickLens = (l: Lens) => { saveLens(l.label); setLensChoice(l.id) }
  const setZoomTo = (value: number) => {
    const t = trackRef.current
    if (!t || !zoom) return
    t.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }).then(() => setZoom({ ...zoom, value })).catch(() => {})
  }

  const onPhoto = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    const url = URL.createObjectURL(file)
    try {
      // Strong reader first (reads pharmacy GS1 DataBar vials); the older reader as a backup.
      const code = await readBarcode(file).catch(() => null)
      if (code) emit(code, 'photo')
      else {
        const reader = await loadReader()
        const res = await reader.decodeFromImageUrl(url)
        emit(res.getText(), 'photo')
      }
    } catch {
      setCamErr('No barcode found in that photo. Fill the frame with the barcode, hold steady, and try again.')
    } finally {
      URL.revokeObjectURL(url)
      setBusy(false)
    }
  }

  const tabs: [Mode, string, string][] = [
    ['type', 'keyboard', 'Type / scanner'],
    ['camera', 'camera', 'Camera'],
    ['photo', 'image', 'Photo'],
    ['sim', 'flask', 'Simulate'],
  ]

  return (
    <Modal open={open} onClose={onClose} title={title}>
      {status && <div className="mb-3">{status}</div>}
      <div className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {tabs.map(([m, icon, label]) => (
          <button
            key={m}
            onClick={() => { setCamErr(''); setMode(m) }}
            className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold ${mode === m ? (m === 'sim' ? 'bg-amber-300 text-amber-950' : 'bg-white shadow dark:bg-slate-950') : 'text-slate-600 dark:text-slate-400'}`}
          >
            <Icon name={icon} className="size-5" />
            {label}
          </button>
        ))}
      </div>

      {mode === 'type' && (
        <form onSubmit={(e) => { e.preventDefault(); emit(typed, 'keyboard'); setTyped('') }} className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">Use a Bluetooth/USB barcode scanner (it types into this box) or type the code and press Enter.</p>
          <input ref={typedRef} className={`${inputCls} font-mono`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Scan or type a barcode…" autoComplete="off" autoCapitalize="characters" />
          <Button type="submit" variant="primary" className="w-full" disabled={!typed.trim()}>Use this code</Button>
        </form>
      )}

      {mode === 'camera' && (
        <div className="space-y-3">
          {!camOk || camErr ? (
            <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{camErr || 'This browser does not allow live camera access here. Use "Photo" instead.'}</div>
          ) : (
            <div className="relative overflow-hidden rounded-2xl bg-black">
              <video ref={video} className="aspect-[4/3] w-full object-cover" muted playsInline />
              <div className="pointer-events-none absolute inset-8 rounded-xl border-4 border-white/70" />
            </div>
          )}
          {!camErr && lenses.length > 1 && (
            <div>
              <div className="mb-1 text-sm font-semibold">Lens <span className="font-normal text-slate-500">— background in focus instead of the vial? Try another lens.</span></div>
              <div className="flex flex-wrap gap-1.5">
                {lenses.map((l) => (
                  <button key={l.id} type="button" aria-pressed={l.id === activeLens} onClick={() => pickLens(l)}
                    className={`min-h-10 rounded-lg px-3 text-sm font-semibold ${l.id === activeLens ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{lensName(l.label)}</button>
                ))}
              </div>
            </div>
          )}
          {!camErr && zoom && (
            <div>
              <div className="mb-1 text-sm font-semibold">Zoom <span className="font-normal text-slate-500">— hold the phone farther back and zoom in</span></div>
              <div className="flex flex-wrap gap-1.5">
                {[...new Set([zoom.min, 1, 1.5, 2, 3, 4].map((x) => Math.min(zoom.max, Math.max(zoom.min, x))))].map((x) => (
                  <button key={x} type="button" aria-pressed={Math.abs(zoom.value - x) < 0.05} onClick={() => setZoomTo(x)}
                    className={`min-h-10 min-w-12 rounded-lg px-3 text-sm font-semibold ${Math.abs(zoom.value - x) < 0.05 ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{+x.toFixed(1)}×</button>
                ))}
              </div>
            </div>
          )}
          <p className="text-sm text-slate-500">Point the camera at the barcode and hold steady. On a round vial, turn it so the code faces the camera. Reads drug barcodes (DataBar, Data Matrix), UPC, EAN, Code 128 and QR.</p>
        </div>
      )}

      {mode === 'photo' && (
        <div className="space-y-3">
          {/* Two inputs: inside the Claude iPhone app the direct camera can show a black screen, so a
              saved photo (taken with the normal Camera app) is offered too (owner 2026-12-06). */}
          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-5 text-center font-semibold dark:border-slate-600">
            <Icon name="image" className="size-10 text-red-700" />
            {busy ? 'Reading barcode…' : 'Choose a saved photo'}
            <span className="text-sm font-normal text-slate-500">Take the picture with your phone's Camera app first, then pick it here. Get close so the barcode fills most of the picture.</span>
            <input type="file" accept="image/*" aria-label="Choose a saved photo" className="hidden" onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl p-3 text-center font-semibold ring-1 ring-slate-300 dark:ring-slate-600">
            <Icon name="camera" className="size-6 text-red-700" />
            Take a photo now
            <input type="file" accept="image/*" capture="environment" aria-label="Take a photo now" className="hidden" onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {camErr && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{camErr}</div>}
        </div>
      )}
      {mode === 'sim' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-950 dark:bg-amber-900 dark:text-amber-100">
            <Icon name="flask" /> SIMULATED SCANNING — for testing only. No camera is used.
          </div>
          {allowGenerate && (
            <Button className="w-full" variant="primary" icon="plus" onClick={() => emit(`SIM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, 'simulated')}>
              Simulate scanning a new barcode
            </Button>
          )}
          {samples.length === 0 && !allowGenerate && <p className="text-sm text-slate-500">No barcodes to simulate yet. Assign a barcode first.</p>}
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {samples.map((s) => (
              <button key={s.code + s.label} onClick={() => emit(s.code, 'simulated')} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-slate-200 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.label}</span>
                  {s.hint && <span className="block truncate text-xs text-slate-500">{s.hint}</span>}
                </span>
                <code className="shrink-0 text-xs text-slate-500">{s.code}</code>
              </button>
            ))}
          </div>
        </div>
      )}

      {keepOpen && last && (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Badge tone="green">Last scan</Badge> <code className="truncate">{last}</code>
        </div>
      )}
      {keepOpen && (
        <Button className="mt-4 w-full" onClick={onClose}>Done scanning</Button>
      )}
    </Modal>
  )
}
