# Product specification — EMS Inventory & Operations Management

Source: the owner's original requirements (Dec 2026). This is the complete
requirement list; PROGRESS.md tracks what is built.

## 1. Objectives
- Functional website first; modern, professional, extremely easy to use.
- Functional prototype within two days.
- Eventually: multiple independent fire/EMS departments; native iPhone and Android apps.
- One centralized backend and database for all platforms.
- Source in the owner's private GitHub repo. Owner can test throughout development.
- No public deployment or purchases without the owner's authorization. Keep it simple.

## 2. Technical architecture
React, TypeScript, Tailwind CSS, Supabase/PostgreSQL, GitHub, Vercel (eventual
hosting), React Native + Expo (future mobile). API-first so mobile apps share the
database, authentication, permissions and business logic. Responsive for desktop,
tablet and phone. Alternatives allowed only with a compelling reason.

## 3. Inventory locations
Main Closet, Station 1, Station 2 (supply closets); M101, M102, M103 (ambulances).
Each has its own inventory, physical organization and stocking requirements.
Admins can add, rename and archive locations. Transfers between any authorized locations.

## 4. Dashboard & navigation
Dashboard with all locations as clickable cards. Navigation: Dashboard, Inventory,
Transfers, Receiving, Daily Checkoffs, Expirations, Purchasing, Narcotics, Reports,
Administration. Show low inventory, upcoming expirations, expired medications,
outstanding replenishment requests, incomplete daily checkoffs. Light and dark modes.
Large intuitive buttons; minimal clicks.

## 5. Drag-and-drop inventory organization (critical)
- One universal storage section component (cabinet/drawer/shelf/bag are just names).
- Admins: add unlimited sections; name/rename; delete empty sections; drag to reorder
  sections; drag supplies within and between sections; save; copy an entire layout
  to another location (then edit independently); undo.
- Add Section = press button + type a name. Mouse and touch drag. Dedicated editing mode.
- Daily checklists follow section order and supply order automatically.
- Rearranging never changes quantities, expirations, lot numbers or unique ids.

## 6. Initial test supplies (Main Closet, fictional)
16g IV catheter ×100; 18g IV catheter ×100; Adult nasal cannula ×50;
Zofran 4 mg/2 mL ×30 vials; Epinephrine 1 mg/10 mL ×20 syringes. Fictional lots and
varied expirations for medications. Products editable; real barcodes assignable by iPhone camera.

## 7. Master supply catalog
Per product: name, category, manufacturer, manufacturer part #, vendor, vendor item #,
barcode, barcode aliases, photo, unit cost, package qty, case qty, tracking method,
expiration tracking, lot tracking. Created once, assignable to any location.
Min/max configurable per location.

## 8. Tracking methods
**Bulk:** bins have barcodes; scan bin → show product, available qty, qty to transfer,
destination; big +/− buttons, manual entry, quick 1/5/10/25. Optional lot/expiration.
**Individual (all medications):** each vial/syringe has its own record (name, unique id,
expiration, lot, current location, history). Every unit scanned; bulk entry can't
bypass it; lot/expiration follow the unit; duplicate scans prevented.

## 9. Barcodes & scanning
Assign Barcode button opens the phone camera. Support UPC, EAN, Code 128, QR,
Data Matrix, GS1 DataMatrix, external scanners. Auto-extract GTIN, expiration, lot,
serial from GS1. Manual entry when not encoded. Generate a unique internal QR when the
manufacturer barcode isn't unit-unique. Print custom barcode/QR labels. Once received,
scanning a unit retrieves its saved lot/expiration. Simulated scanning for testing,
clearly distinguished from real camera scanning.

## 10. Receiving
Default location Main Closet (changeable). Scan products, quantities for bulk, register
medications individually, capture lot/expiration, generate QR codes, print labels,
choose storage section, receive against POs, partial shipments, reuse lot/expiration
across many units while keeping individual records.

## 11. Transfers
Origin → destination → scan → bulk quantities → scan meds individually → review →
complete. Multiple products per session. Deduct/add automatically. Record employee,
date/time, products, quantities, origin, destination. Preserve unit identity/lot/exp.
Prevent negative inventory, duplicate transactions, duplicate medication scans.
Atomic database transactions for concurrent users.

## 12. Inventory management
Per location: current qty, min, max, sections, counts, discrepancies, adjustments,
transaction history. Auto-identify below-minimum items. Adjustments require a reason.
Audit history of changes.

## 13. Daily ambulance checkoffs
Customizable checklists for M101–M103 following the layout order. Verify quantities,
scan meds, flag missing/expired/damaged, equipment readiness, request replenishment,
sign & complete. Per-item mode: quantity count, individual scan, or confirmation.
Saved with employee and timestamps.

## 14. Expiration management
Dashboard: product, expiration, lot, qty, location, section. Configurable notices at
90/60/30/14/7 days and expired. Earliest-expiring first (FEFO). Document removal,
replacement, disposal. Track cost of expired inventory.

## 15. Replenishment & purchasing
Auto-detect below-minimum; replenishment requests for ambulances/stations; proposed
POs when Main Closet is low. Consider current stock, min/max, pending transfers, open
POs, package/case quantities, pricing, backorders, approvals. Primary vendor: Bound Tree
Medical. Design for future authorized vendor integrations; do NOT invent a Bound Tree
API. Initially: PO generation, approval, export.

## 16. Narcotics (demonstration/testing only until reviewed)
Per-vial tracking, inventory by location, shift-start/end counts, dual signatures by two
separately authenticated employees, administration with PCR/incident reference, waste and
witnessed waste, restock, transfer, chain of custody, tamper-evident seal numbers,
discrepancy reports, supervisor notifications, history. Track concentration and exact
amounts administered/wasted/remaining. No silent overwrites or deletes — corrections are
new auditable transactions. Design for future Face ID (not implemented initially).

## 17. Future RFID
Not implemented initially; data model must support it without rebuild. Each unit: mfr
barcode, custom QR, serial, internal id, future RFID EPC. Keep hardware integrations modular.

## 18. Accounts & permissions
Roles: Administrator, Supply manager, Supervisor, Paramedic, EMT, Read-only auditor.
Configurable permissions, enforced on the backend. Audit history of important actions.
Multi-department with strict data isolation.

## 19. Reports
Inventory quantities, valuation, consumption, usage by ambulance/station, expired,
upcoming expirations, purchase history, vendor expenses, discrepancies, checkoff
completion, narcotic transactions. Filterable and exportable.

## 20. Mobile apps (future)
Native iPhone + Android sharing the same database, accounts, auth, permissions,
inventory, layouts, history, purchasing, narcotic records. Camera scanning, Face ID,
push notifications, touch drag-and-drop, offline with safe sync, RFID hardware.

## 21. Security
Secure auth, backend permissions, department isolation, row-level security, input
validation, transaction integrity, audit logging, secure credential management. Never
expose privileged credentials or commit secrets. Fictional data; no patient identifiers.
No claims of compliance/production readiness without independent validation.

## 22. Phases
1. Prototype: dashboard, six locations, five supplies, custom sections, drag-and-drop,
   bulk tracking, individual medication tracking, barcode assignment, transfers,
   persistence, mobile-friendly UI.
2. Operational: camera scanning, QR generation, medication barcode parsing, receiving,
   expiration management, authentication, roles, daily checkoffs.
3. Advanced: automated replenishment, purchasing, narcotics, reports.
Future: Bound Tree integration, native apps, Face ID, RFID, subscriptions.

## 23. Initial acceptance tests
1 dashboard shows six locations · 2 five supplies visible · 3 select Main Closet ·
4 create Cabinet A · 5 create Drawer B · 6 drag supplies between sections · 7 reorder
within a section · 8 save and reopen layout · 9 assign barcode to 16g bin · 10 scan or
simulate it · 11 select five · 12 transfer to M101 · 13 Main Closet 95 / M101 5 ·
14 scan a Zofran vial · 15 transfer it to M101 · 16 expiration/lot/identity unchanged ·
17 same vial can't be transferred twice · 18 data persists after reopening.
Admin-only reset of fictional test data.

## 24–26. Process
Maintain CLAUDE.md, PRODUCT_SPEC.md, PROGRESS.md, SETUP.md, TESTING.md. Commit and push
working milestones. Interactive preview whenever possible. Eventual hosting: GitHub +
Vercel + Supabase (free tiers), authenticated, available without Claude running.
