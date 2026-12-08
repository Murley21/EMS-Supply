import { api, useDb, useMe } from '../api/store'
import { activeLocations } from '../domain/queries'
import { Button, Icon, Modal } from '../ui/kit'
import { Badge, Chevrons, NightScene } from '../ui/Brand'

/**
 * OWNER 2026-12-08: Firefighter / Paramedics "log into a unit during the log in screen". Which MICU are you on today?
 * Checkoffs and supplies sent to a MICU are limited to that unit (ops.ts `onAssignedUnit`); drug audits of another unit ask first.
 */
function UnitButtons({ onDone }: { onDone?: () => void }) {
  const db = useDb()
  const units = activeLocations(db).filter((l) => l.kind === 'ambulance')
  const pick = (id: string | null) => { const err = api.setMyUnit(id); if (!err) onDone?.() }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {units.map((u) => (
          <Button key={u.id} variant="primary" size="lg" className="min-h-20 text-2xl" onClick={() => pick(u.id)}><Icon name="ambulance" className="size-7" /> {u.name}</Button>
        ))}
      </div>
      <Button className="w-full" onClick={() => pick(null)}>Not on a MICU today</Button>
    </div>
  )
}

/** Full screen right after signing in (and for anyone signed in before this existed). */
export function UnitPickerScreen() {
  const me = useMe()
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#0b0d14] p-4">
      <NightScene className="absolute inset-0 h-full w-full" />
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-black/20 dark:bg-slate-900">
        <Chevrons className="h-2" />
        <div className="space-y-4 p-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <Badge className="size-14" />
            <h1 className="text-2xl font-bold">Which unit are you on today?</h1>
            <p className="text-sm text-slate-500">{me.name} — your checkoffs and supply transfers are for this unit only.</p>
          </div>
          <UnitButtons />
          <button className="w-full text-center text-sm font-semibold text-red-700 underline dark:text-red-400" onClick={() => api.signOut()}>Not you? Sign out</button>
        </div>
      </div>
    </div>
  )
}

/** "Change unit" from the menu. */
export function ChangeUnitModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal center open onClose={onClose} title="Which unit are you on?" footer={<Button onClick={onClose}>Cancel</Button>}>
      <UnitButtons onDone={onClose} />
    </Modal>
  )
}
