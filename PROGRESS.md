# Progress

_Last updated: 2026-12-04_

## Private preview
https://claude.ai/artifact/EvU6XBUJEaEhzpGKiV1Sm6 — private Claude artifact (only the
owner can open it). Slug `70bdeb9e-79d9-4600-92a7-a85ebaf3d5e1`, declares the `db`
capability. Republish: `npm run build:single`, then publish `dist/index.html` to that slug.

## Phase 1 — initial prototype: ✅ built and tested
- [x] Dashboard: six location cards, low-inventory / expired / expiring alerts, light & dark mode
- [x] Navigation (all 10 sections; unfinished ones say "Not built yet")
- [x] Six locations seeded; admin add / rename / archive (archive blocked while holding stock)
- [x] Five fictional test supplies with lots, varied expirations (incl. 5 expired epi for demo)
- [x] Master catalog: all requested product fields, photo, barcode + aliases, tracking method
- [x] Per-location min/max, low-stock detection
- [x] Layout editor: universal sections, Add Section, rename, delete-when-empty, drag sections,
      drag supplies within/between sections (mouse, touch, keyboard), undo, copy layout from
      another location, add product to location, dedicated editing mode, save/cancel
- [x] Bulk tracking with bin barcodes; scan bin → product / available / qty / destination,
      big +/−, quick 1/5/10/25, manual entry
- [x] Individual medication tracking: unique unit ID (MED-xxxxxx) + QR label, lot, expiration,
      serial, RFID EPC field reserved; scan-only (bulk entry blocked); duplicate scans blocked
- [x] Assign Barcode: Type/external scanner, live camera (normal browsers), Photo (works in
      the preview on iPhone), clearly labelled SIMULATED mode
- [x] GS1 DataMatrix parsing (GTIN, expiration, lot, serial)
- [x] Transfers: origin → destination → scan → review → complete; multiple products; FEFO hint;
      expired-unit warning; idempotent, all-or-nothing; history with employee & time
- [x] Quantity adjustments with required reason; unit removal/disposal with reason
- [x] Expirations page: 90/60/30/14/7/expired buckets, location filter, cost of expired stock
- [x] Reports: quantities by location + valuation, transaction history, copy as CSV
- [x] Administration: demo user/role switcher, role matrix, audit log, reset test data (admin only)
- [x] Persistence: browser storage locally; preview cloud storage (syncs between devices)
- [x] Supabase schema with RLS, department isolation, atomic transfer/adjust functions,
      append-only history — written and tested on local Postgres, **not deployed**

## Owner decisions (2026-12-04)
- **Expired medications:** transfers are ALLOWED with a red warning (MICUs sometimes carry
  expired meds during shortages). Do not block.
- **Main Closet is a restricted stockroom:** only Supply managers and Administrators can
  transfer OUT of it. Anyone with transfer permission can transfer INTO it. Admins can mark
  any location restricted (Administration → Locations → Edit). ✅ built + tested.
- **Login is ON HOLD.** Keep the demo-user picker; build a working prototype first.
  Supabase/auth comes later, only when the owner says so.

## Phase 2 — next (login deferred)
- [ ] Receiving workflow (GS1 auto-fill, reuse lot/exp, QR label batch printing, POs, partials)
- [ ] Daily ambulance checkoffs (follow layout order; count / scan / confirm per item)
- [ ] Bulk-supply lot/expiration capture
- [ ] Printable label sheets
- [ ] (Deferred by owner) Supabase project + real login
## Phase 3
- [ ] Replenishment requests & proposed POs, approvals, export (Bound Tree integration only with real access)
- [ ] Narcotics module (demo only), dual authentication
- [ ] Full report set with filters
## Future
Native iOS/Android (Expo), Face ID, push notifications, offline sync, RFID, multi-department subscriptions.

## Open questions for the owner
1. GitHub: which private repository should this be pushed to? (Not yet pushed — see below.)

## GitHub status
Code is committed in a local git repo in the Claude session. **Not yet pushed**: this
session had no GitHub access. Once GitHub is connected, push to the owner's private repo.
