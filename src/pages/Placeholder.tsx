import { Badge, Card, Icon, PageHeader } from '../ui/kit'

const INFO: Record<string, { title: string; phase: string; icon: string; plan: string[] }> = {
  receiving: {
    title: 'Receiving',
    phase: 'Phase 2',
    icon: 'truck',
    plan: ['Scan incoming products; enter quantities for bulk supplies', 'Register each medication unit and print its QR label', 'Auto-read lot, expiration and serial from GS1 barcodes; manual entry otherwise', 'Reuse one lot/expiration for many units', 'Choose receiving location (default Main Closet) and storage section', 'Receive against purchase orders, including partial shipments'],
  },
  checkoffs: {
    title: 'Daily Checkoffs',
    phase: 'Phase 2',
    icon: 'clipboard',
    plan: ['Checklists for M101–M103 that follow the saved layout order automatically', 'Per item: quantity count, individual scan, or simple confirmation', 'Flag missing, expired or damaged items; equipment readiness checks', 'Request replenishment from the checklist', 'Sign and complete with employee name and timestamp'],
  },
  purchasing: {
    title: 'Purchasing',
    phase: 'Phase 3',
    icon: 'cart',
    plan: ['Automatic replenishment requests for ambulances and station closets', 'Proposed purchase orders when the Main Closet runs low', 'Accounts for min/max, pending transfers, open POs, package/case quantities, pricing, backorders', 'Approval workflow and PO export', 'Bound Tree ordering only once real, authorized integration access exists — no simulated integration'],
  },
  narcotics: {
    title: 'Narcotics',
    phase: 'Phase 3 — demonstration only',
    icon: 'lock',
    plan: ['Per-vial controlled substance tracking by location, chain of custody, seal numbers', 'Beginning/end-of-shift counts with two separately authenticated employees', 'Administration, waste and witnessed waste with exact amounts and PCR reference numbers', 'Corrections only as new auditable transactions — never edits or deletes', 'Discrepancy reporting and supervisor notifications', 'Restricted to demonstration/testing until regulatory, security and departmental review'],
  },
}

export function Placeholder({ route }: { route: string }) {
  const i = INFO[route]
  return (
    <div>
      <PageHeader title={<span className="flex items-center gap-2">{i.title} <Badge tone="amber">Not built yet</Badge></span>} subtitle={`Planned for ${i.phase}. Nothing on this page works yet.`} />
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-3"><Icon name={i.icon} className="size-8 text-slate-400" /><h2 className="text-lg font-bold">What this module will do</h2></div>
        <ul className="list-disc space-y-1.5 pl-6 text-slate-700 dark:text-slate-300">{i.plan.map((p) => <li key={p}>{p}</li>)}</ul>
      </Card>
    </div>
  )
}
