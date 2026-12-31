# Progress — EMS-Supply

_Last updated: 2026-12-06_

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
- **Login (2026-12-05):** simple role drop-down login screen; real accounts/privileges later.
  Supabase/auth comes later, only when the owner says so.

## Owner revisions round 1 (2026-12-04, after first test on iPhone)
- [x] Dashboard cleared — kept in the menu but blank; widgets get added back as the owner decides.
  (The old overview code is in git history: commit a3e95e6 `src/pages/Dashboard.tsx`.)
- [x] Inventory page = three sections: **Main Inventory** (Main Closet), **Station 1**, **Station 2**,
  (ambulance links removed at owner request). Tapping one lists every supply there: on hand,
  min/max, "need N" to reach max, low/expired flags, next expiration; supplies not stocked
  there show 0 with a "Stock here" button. Tap a supply for details/adjust/barcode.
- [x] "Transfers" removed from the menu and bottom tabs; it's the **Transfer supplies** button on
  Inventory (plus "Transfer from here" on each location). Phone tabs: Dashboard, Inventory,
  Receiving, Checkoffs, More.
- [x] Daily checkoffs: equipment readiness removed entirely (owner request). The checklist always
  lists the 5 catalog supplies; ones not stocked on that unit appear under "Not stocked on this
  unit yet" with 0 expected.
- [x] Overstocking medic units is allowed (owner decision): e.g. par 5 but load extra before a busy
  shift — as many as the closet sends. Never blocked, never flagged as a problem, no restock
  suggestion; shown as a neutral blue "Over par +N" tag (transfer screen, location list, checkoff).
- [x] Checkoff lines show only **Par** (no "System" or "Min"); the Damaged checkbox was removed.
- [x] Demo par levels: every supply on M101, M102 and M103 has **par 5** (applied once to existing
  preview data too). Below par = short → suggested restock up to 5.
- [x] Finishing a MICU checkoff makes **one supply request** for the whole checkoff, and the medic
  chooses which closet it goes to: **Main Inventory, Station 1 or Station 2** (each shows "has
  everything" / "short on N"). Supply managers see "M101 requests from Station 1" with a
  "Transfer from Station 1" button, Mark filled, or Cancel.
- [x] Checkoff "All present" sets the count to **par** (counted supplies). Counts can go **negative**
  to request extra: par 5, count −2 → request 7 (shown as "Requests 7 (2 extra above par)").
  Medications (counted by lot) can't go negative — raise the amount in the supply request instead.
- [x] "Review & sign" is now **Submit request**: no notes, no typed signature (the checkoff is saved
  under the demo user's name and time). Tapping Submit opens a popup confirming
  **FROM <closet> → TO <MICU>** with the item list → "Yes, submit" or "Go back".
- [x] Confirmation popup shows only FROM → TO and the number of items (no item list — real MICU
  checkoffs are too long).
- [x] Demo par for medications (Zofran, Epi) on MICUs = **2**; other supplies stay 5.
- [x] **No scanning on checkoffs** — scanning is only for transfers (and receiving). Medications are
  counted like everything else (All present = par, negatives request extra); the lots on the
  truck are shown and expired ones are flagged "EXPIRED, replace" and included in the request.
- [x] Supply-request confirmation popup now appears in the middle of the screen (not a bottom sheet).
- [x] **Rooms / Units** added to the main menu: tap Administration → drop-down shows Settings and Rooms / Units (step 1 — to be built out step by step with the
  owner): lists Supply rooms and Units (MICUs); add, rename, change type, mark a room restricted,
  open a room's supplies or a unit's shelf layout. Moved here from Administration
  (Administration links to it).
- [x] "Copy layout from…" removed for supply closets (no two station closets are the same); kept
  for MICUs, and a MICU can only copy from another MICU.
- [x] **Login screen (prototype)**: a drop-down with 3 roles — Administrator, FTO, Firefighter /
  Paramedic — then Sign in. No passwords yet. Sidebar shows "Signed in as …" with Sign out (the old
  demo-user picker is gone). Role → permissions for now: Administrator = everything; FTO = the
  former Supervisor permissions (transfer, checkoff, adjust, edit layout); Firefighter / Paramedic =
  checkoff only — **no transfers**; medics request supplies through the daily checkoff (2026-12-05). Later: real accounts, and an administrator grants privileges.
- [x] **Manual count** (2026-12-05): the "Shelf layout" button on a supply room's list is now
  **Manual count**. Anyone signed in can correct the count of every supply closet — Main
  Inventory, Station 1, Station 2 (owner: manual counts prevent human error). MICUs are counted on
  the daily checkoff instead. Enter what's really on the shelf → Save count →
  confirm. Supplies: quantity is set. Medications: count can only go down (expired units removed
  first); adding meds still goes through Receiving or a Transfer so lot/expiration are recorded.
  Every change is recorded as "Manual count" under the person's name. Shelf layout is still
  reachable from Administration → Rooms / Units.
- [x] **Archive buttons removed** from Rooms / Units (owner decision 2026-12-05). Anything that
  had been archived (e.g. Station 1 / Station 2) was brought back automatically. Rooms / Units now
  only has Add, Edit and Supplies / Shelf layout. (If removing a room is ever needed, we'll design
  a proper delete with the owner.)
- [x] **Rooms / Units removed from the menu** (owner, 2026-12-05). Administration is a plain menu
  item again (no drop-down); Rooms / Units opens from a button inside Administration.
- [x] **Medication expirations within 3 months** (owner, 2026-12-05): wherever a drug is listed
  (supply closet lists, daily checkoff, manual count) every expiration date within the next 3
  months is shown with how many vials expire that day, e.g. "Exp Oct 27 × 1 · Exp Nov 27 × 1 ·
  Exp Dec 27 × 2". Red = expired or 2 days or less left (e.g. a 02/28/2028 date turns red 02/26/2028), yellow = within 1 month, no colour = 1–3 months.
  Dates further out are not listed. On a daily checkoff, a vial is asked to be replaced 1 day
  before its expiration date (expires tomorrow, today, or already expired; `REPLACE_DAYS_BEFORE`). Each vial's lot/expiration is still stored behind the scenes.
- [x] **Transfers built around picking, not scanning** (owner, 2026-12-05): "Start scanning" is now
  **Continue**; on the next screen the big button is **Add supplies** (pick from list + quantity),
  with **Scan drugs** beside it — only drugs normally get scanned.
- [x] **Par for Station 1 / Station 2** (owner, 2026-12-05): every supply is stocked at both
  station closets with demo pars — supplies 20, drugs 6 (quantities start at 0). Station closets
  have **no reorder number** (owner): every restock brings them back up to par; the list shows
  "Par N", "Below par" and "need N". Main Inventory keeps Reorder / Par (needed for purchasing).
- [x] **Scheduled restock** (owner idea, 2026-12-05) — Administration → Scheduled restock:
  - Restock request every X days from a start date: the station asks Main Inventory for everything
    needed to get back to par. Shows up under Inventory → Station restock requests (and on
    Daily Checkoffs → Open supply requests) with Transfer from Main Inventory / Mark filled.
  - Optional count reminder every Y days with its own start date (e.g. refill every 14 days,
    count every 14 days starting a week later; weekly; or off). When due, the station shows
    "Count due" until a manual count is saved (saving with everything matching counts too).
  - Checkbox "One schedule for all station closets"; unchecked = separate schedule per station.
  - **Transfer from Main Inventory** on a request opens the transfer with the list already filled in
    (supplies at the requested amount; drugs = soonest-expiring vials that aren't expired / due for
    replacement; shortages listed). Edit if needed → Review → Complete; the request is then marked
    filled automatically (stays open if not everything was sent). Works for checkoff requests too.
  - **Mark filled is locked** until a transfer has been recorded for that request (the transfer
    is linked to the request; enforced in the business rules, not just the button). After a
    partial transfer the request stays open and Mark filled unlocks.
  - **Open restock requests stay live** (owner, 2026-12-05): they always ask for par − what the
    station has now, so a manual count (e.g. counted 12 of par 20 → asks for 8) or a transfer in
    updates them right away. When the station is back at par the request closes itself: filled if
    a transfer was made for it, otherwise cancelled as "not needed" (`syncOpenRestocks`).
  - "Request now" button per station. Only Administrators change schedules.
  - **Prototype limitation:** due requests are made when the app is open (checked every minute).
    Real on-time scheduling needs the Supabase server (not built yet; schema not updated for it).
- [x] **Page tabs to cut clutter** (owner, 2026-12-05) — a reusable tab switch (`ui/Tabs.tsx`):
  Inventory page = **Inventory** | **Supply requests (N)**; Daily Checkoffs = **Units** |
  **Supply requests (N)** | **History**. Supply requests shows all open requests (checkoffs and
  scheduled restocks). The chosen tab is remembered while the app is open. Use this pattern for
  other busy pages.
- [x] **Back buttons go to the screen you came from** (owner, 2026-12-05): the app remembers the
  screens you visit (`goBack` in router.ts). Transfer complete now has a back arrow and a Back
  button (e.g. back to Supply requests); Transfers, station lists, manual count, Supply list,
  Rooms / Units and checkoffs all use the same back. Finished forms are skipped when going back.
  The back button is always a red "‹ Back" alone in the top-left corner of the page (owner).
- [x] **TRAINING MODE — reset at every sign-in** (owner, 2026-12-05; **remove when real
  individual logins are added**): each time someone signs in, all data is replaced with fresh
  training data (`domain/training.ts`): Station 1 / 2 partly stocked, open restock requests for
  both stations, one M101 checkoff request from Station 1, a count due at both stations, and a
  14-day restock schedule. Switching roles = sign out + sign in, so it also resets.
- [x] "Product catalog" button removed from Inventory (owner, 2026-12-05). The master list is now
  called **Supply list** and lives in Administration → Open Supply list (needed to add a
  new supply type or fix a barcode).

## Owner decision (2026-12-04): medications use the MANUFACTURER barcode
- No internal QR label per vial. Scan the barcode/2D code that comes on the vial.
- Plain barcode (same on every vial) → earliest-expiring lot pre-selected, user confirms/changes
  the lot and enters how many. 2D (GS1) code → its lot is selected automatically.
- Owner: fine as long as all vials of one lot share an expiration (they do).
- Each unit is still stored with lot + expiration behind the scenes (needed for narcotics later).
- **Narcotics will need individual vial tracking — discuss with the owner before building.**
- Our own QR labels remain optional (Receiving → "Optional: our own QR labels"; Stock → Label).
- Daily checkoff for medications = simple count (no scanning on checkoffs, owner decision 2026-12-05).

## Phase 2 — Receiving & Daily Checkoffs (login deferred)
- [x] Receiving: pick location + packing-slip reference; scan or add without scanning; bulk
      quantities with package/case buttons; medications registered unit-by-unit with lot +
      expiration (remembered for the next batch); GS1 DataMatrix auto-fills lot/exp/serial;
      unknown barcode → assign to a product; choose shelf section; QR labels for every new
      unit with a Print button. Supply managers/admins only.
- [x] Daily ambulance checkoffs: checklist follows the saved layout order; per-item mode
      (count / scan each unit / confirm present / skip) set in Configure; expired units flagged;
      damaged + notes; ~~equipment readiness~~ (removed 2026-12-04); typed
      signature + certification; saved history with detail view.
- [x] Replenishment requests created from checkoff shortages (editable quantities); supply
      manager can open a pre-filled transfer from Main Closet, mark filled, or cancel.
- [x] Dashboard: "Checkoffs not done today", "Open replenishment requests", "Checkoff due" badges.
- [x] Supabase schema: checkoffs (append-only), replenishment_requests, receive_inventory()
      function, check_mode + equipment_checks columns — tested locally, **not deployed**.
- [ ] Purchase orders / partial receipts against a PO (Phase 3, with Purchasing)
- [ ] Bulk-supply lot/expiration capture
- [ ] Printable full-page label sheets (current: on-screen QR grid + browser print)
- [ ] (Deferred by owner) Supabase project + real login
## Drug vial scan on transfers (2026-12-05) ✅
- Transfers with drugs: **Continue: scan N drug vials** → step 4 scans every vial (`pages/VerifyDrugs.tsx`).
- 2D (GS1) code → lot + expiration read from the vial; plain barcode → user types the date.
- Review is locked until every vial is scanned. The scanned lot/expiration is saved on the vial (`vialChecks` in `ops.transfer`, audit `item.verified`), so the 3-month list and red/yellow rules use the real date.
- Scanner opens by itself and stays open for the next vial, showing what's left per drug; closes when every vial is done. After typing a date for a plain barcode it reopens. The scanner remembers Camera / Photo between uses.
- Simulate tab on the vial step offers only each drug's plain vial barcode (you confirm/type the date); real 2D codes still fill lot + date when actually scanned.
- Unfinished: real camera reads depend on the vial's printed code; tested here with simulated scans.

## Medics fill MICU requests (2026-12-06) ✅
- Firefighter / Paramedics can transfer from Station 1 / Station 2 to a MICU (not from Main Inventory, not between closets or units).
- On Daily Checkoffs, each MICU card shows its request with **Transfer from Station N** and **Mark filled** after the transfer; Cancel stays with supply managers / admins.
- Medics don't see transfers or requests between supply closets (request lists, Recent transfers, Reports, item history) — `ui/visibility.ts`.
- To do in the Supabase phase: add `inventory.fill_unit` to the database rules (`supabase/migrations`), which are not deployed yet.

## Cleanup (2026-12-06) ✅
- Transfer complete: removed "Another …", "New transfer" and "View …" buttons — use Back.
- Tabs (Inventory | Supply requests, Units | Supply requests | History) are bigger, active tab solid red; "Transfer supplies" is now a small button.
- Daily Checkoffs: removed the Supply requests and History tabs and the "Show supply closets too" toggle — just the MICUs. Supply requests are under Inventory → Supply requests; each MICU's latest checkoff opens from its "By … at …" link.
- Review transfer and Transfer complete are centered on the screen. Tapping the green check mark closes the summary, leaving only Back.
- Fixed duplicate supply requests: "Check again" on a MICU used to add a second request. Now each MICU has one open request, updated by the newest checkoff (closed if nothing is needed).
- MICU supply requests now show only on that unit's Daily Checkoffs card (Transfer from Station / Mark filled there). Inventory → Supply requests shows only station ↔ Main Inventory restocks — no more duplicate. Medics don't get the tabs on Inventory.
- Daily Checkoffs: tap "Done · N issues" to see a pop-up listing each issue (item, what was wrong, count vs par, notes, equipment problems).
- Training data: every sign-in now also clears all checkoffs — every MICU starts "Not done today" (no pre-made M101 request).
- Checkoff request ON HOLD: Submit request holds the supplies at the chosen closet (drug vials scanned first) — nothing moves in inventory. Mark filled moves everything. Not marked filled within 2 hours → back to the closet, request closed, request again. (Prototype: the 2-hour check runs while the app is open.) Mark filled also sets the unit's supply counts to what the checkoff found + what was delivered (back at par), and the card shows "Done · restocked" instead of the issue count. Held supplies are locked — no one else can transfer or request them; the closet list shows "N on hold for a MICU". (Medics requesting from Main Inventory: still request-only — a supply manager transfers.)
- Back button is now a solid red button (bigger, easier to hit) on every screen.

## Phase 3
- [ ] Proposed POs from replenishment requests, approvals, export (Bound Tree integration only with real access)
- [ ] Narcotics module (demo only), dual authentication
- [ ] Full report set with filters
## Future
Native iOS/Android (Expo), Face ID, push notifications, offline sync, RFID, multi-department subscriptions.

## Open questions for the owner
1. (none right now)

## GitHub status
Pushed to private repo https://github.com/Murley21/ems-supply (branch `main`).

## Pull expired drugs step (2026-12-06) ✅
- Any place with expired drug vials (or vials due for replacement tomorrow) shows a red
  "N expired drug vials at X — Pull expired" banner: each MICU card on Daily Checkoffs, the
  closet / MICU supply list, and the shelf layout page.
- Tap → list of drug, lot, expiration, count → "Pull N vials" removes them from inventory and
  records who and when ("Expired — pulled" in history). Vials on hold for a MICU request and
  narcotics are left alone.
- Training data: Main Closet starts with 5 expired Epinephrine (lot EP-DEMO-1093), and M101 carries
  1 expired Zofran (lot ZF-DEMO-0311, expired 4 days ago) to practice pulling drugs off a MICU.

## "Set all to All present" on checkoffs (2026-12-06) ✅
- Checkoff lines start unchecked (as before). A "Set all to All present" button at the top fills
  every line in one tap; the medic then changes only what's short or missing and submits.
  (Briefly every line started as All present; changed so the medic makes a deliberate tap.)
- Expired vials still count as needing replacement. Back asks "Leave this checkoff?" only after a change.

## Expiring Drugs on the checkoff screen (2026-12-06) ✅
- "Pull expired" renamed **Expiring Drugs** and moved off the Daily Checkoffs cards onto the
  checkoff screen, right of "Set all to All present" (still a banner on closet / MICU supply lists).
- It lists each expiring vial on its own line with checkboxes and **Select all**, then
  **Pull expiring drugs (N)** pulls only the checked ones.
- Each drug line with an expiring vial also has a small **Pull** button beside its EXPIRED tag
  (same list, just that drug).
- A vial pulled mid-checkoff stops counting as on the truck, so the request comes out right.
- Fix: pop-ups now open above everything (they were trapped inside the sticky checkoff header).

## Wording: "Remove" instead of "Pull" (2026-12-06) ✅
- Every on-screen use of "Pull" for expiring drugs now says "Remove" (buttons, pop-up, history reason "Expired — removed").
- Removing an expiring vial during a checkoff lowers the count already entered for that drug by the number removed (it just came off the truck), so the replacement is requested.
- Daily Checkoffs MICU cards show a plain red "N expiring drugs" notice under the status badge (information only, not a button).

## Photo scanning from saved pictures (2026-12-06) ✅
- Inside the Claude iPhone app the live camera is blocked and "take a photo" can show a black screen.
  The Photo tab now has **Choose a saved photo** (take the picture with the iPhone Camera app first) plus
  **Take a photo now**. Live camera scanning needs the app on a normal web address (GitHub Pages idea parked).

## Stronger barcode reader: real vial read (2026-12-06) ✅
- Owner's first real vial photo (GS1 DataBar Limited, "(01)10360505613004") could NOT be read by the old
  reader (@zxing/library) in any form. Added **zxing-wasm** (MIT, free; installed with owner's OK). It read
  the vial on the first try. Photo scans now use it first, old reader as backup.
- The reader file is packed inside the app (no internet download) and decoded by hand, because the
  Claude preview sandbox blocks loading it the normal way. Checked inside a copy of the Claude viewer: works.
- That vial's barcode holds only the drug code (GTIN), NOT lot or expiration; those are printed as text,
  so they're typed in (or read from a 2D square barcode when the vial/box has one).
- Live camera now uses zxing-wasm too (frame every ~120 ms); tested with a fake camera showing the real vial → Zofran.
- Test fixture: `tests/fixtures/real-vial-databar.jpg` (product label only, no patient info).

## Real drugs recognized by NDC, FDA drug list (2026-12-06) ✅
- Drug barcodes carry the NDC (e.g. (01)10360505613004 → NDC 60505-6130-0). The app now carries the
  EMS drugs from the FDA's public NDC directory (public domain; ~10,300 package codes, ~2 MB, works offline;
  `src/data/ems-ndc.json`, rebuilt with `scripts/build-ems-ndc.py`, FDA data dated 2026-12-04).
- A scanned drug is recognized as a product when its ingredient + concentration + container size EXACTLY
  match the product's `fdaKey`, from any manufacturer (19 ondansetron 2 mg/mL 2 mL vials from 11 makers = Zofran).
  Never by ingredient alone, so epinephrine 1 mg/mL can't be mistaken for 0.1 mg/mL.
- Unknown drug barcodes show what the FDA list says plus a "Suggested" product; linking the first real vial
  sets that product's `fdaKey`. Demo Zofran / Epi have keys built in (`DEMO_FDA_KEYS`), so they survive sign-in resets.
- The owner's real Apotex ondansetron vial photo is recognized as Zofran (unit + e2e tests; checked in the Claude viewer).
- FDA says its data are unvalidated: the app shows it as information to check against the label.
- Needed network access to download.open.fda.gov / api.fda.gov (new personal "EMS-Supply" cloud environment, owner-approved).
- Unfinished: refreshing the FDA list is manual (run the script); new drugs not in the EMS list aren't recognized.

## Test web page with live camera (2026-12-06) ✅
- Owner made EMS-Supply public TEMPORARILY for testing and turned on GitHub Pages from the `gh-pages`
  branch (built app only): https://murley21.github.io/EMS-Supply/ . Switching the repo back to private turns it off.
- `gh-pages` is updated by hand after each build (copy dist/index.html, force-push the branch).
- On a normal web page the scanner ALWAYS opens on the live camera (`camFirst`; not remembered), inside the Claude app it remembers the last tab; automated tests (navigator.webdriver) keep the typed/simulated tabs.

## Narcotics — custody + transfers, DEMO / TESTING ONLY (2026-12-06) ✅
- **Individual logins:** pick your name + 4-digit PIN (fictional people; demo PINs on the sign-in screen). Not real security.
- Safes: Main, Station 1, Station 2, M101, M102. Fictional vials with app-printed numbered labels (N-00001, QR) — print from a safe or after adding vials.
- Vials in a MICU safe are signed out to one person; station / Main safe vials to no one.
- **Medic → medic:** scan your vials, pick the receiver, both type their PIN on the same phone. Vials stay in the safe, now signed out to the receiver.
- **Safe → safe:** scan vials, a witness signs with their PIN. Into a MICU safe the person moving holds them. Only the holder (or Admin/FTO) can move someone's vials.
- **Add vials to Main Safe:** Administrator + witness.
- **History:** every change with both signers; never edited or deleted.
- ⚠️ Not built yet: two-phone sign-off and Face ID (need the online database, Supabase — owner's OK first), administering / wasting, shift counts, discrepancy reports.
- Restricted to demonstration and testing until regulatory, security and departmental reviews are done.

## Real supply lists: M102 + Station 2 (2026-12-06) ✅
- The 5 demo supplies are deleted from every location. The app now uses the department's real supplies: 245 items, 31 of them drugs.
- **M102:** 31 compartments in the order of the owner's list, with the list's par and on-hand numbers. A supply kept in several compartments (for example, 18G caths in Cabinet B, the IV tray and the Red Bag) is checked once per compartment, each with its own par. The request adds them up.
- **Station 2:** 6 shelves from the cycle-count sheet, with its on-hand numbers. The sheet's AF#### labels work as barcodes.
- M101, M103, Station 1 and Main Inventory are empty: nothing was copied.
- ⚠️ Guesses for the owner to fix: Station 2 par (set to the sheet's on-hand), which items count as drugs (31), and all drug lots and dates (made up).
- Automated tests keep using the old 5-supply test data (`domain/fixture.ts`); `tests/reallists.e2e.mjs` checks the real lists.

## Checkoff: one page per compartment (2026-12-06) ✅
- Daily Checkoffs → M102 opens on the list of compartments (Cabinet A, Cabinet B … Red Bag pockets), each with "N/M checked" and an issues badge.
- Tap a compartment to check only its supplies. "Set all to All present" there fills that compartment; "Next: …" goes to the next one. Back returns to the list.
- Removed the "also in N other places" text.
- **Shelf pages (2026-12-06):** Station 2 (and its Manual count) opens on the list of shelves; tap a shelf to see only its supplies, "Next: …" goes to the next shelf. Search still looks through every shelf. Manual count shows which shelves you changed or looked at.
- **Station 2 by shelf (2026-12-06):** the Station 2 page and its Manual count now follow the cycle-count sheet: Closet 1 · Shelf 1, Shelf 2 … with each supply's spot (Location A, B …). Other closets use their own shelves the same way.
- **Areas (2026-12-06):** M102 now opens on 4 areas — Inside, Outside, Red Bag, Monitor — each with "N/M checked · K compartments" and an issues badge. Tap an area → its compartments → a compartment's supplies. Monitor has one compartment, so it opens straight to its supplies. "Next" carries on into the next area (the button names it). Compartment names are now short ("A) Left Pocket" under Red Bag).
- No "Set all to All present" on the compartment list — only inside a compartment. Inside a compartment, "Expiring Drugs" shows only when that compartment has an expiring drug (M102: Drug Box, for the expired Zofran).

## Administration uncluttered (2026-12-06) ✅
- Administration is now just a list of buttons: Rooms / Units, Scheduled restock, Supply list, Employees & roles, Audit log, Data storage. Each opens its own page; Back returns to Administration. Nothing was removed.

## Edit layout: drag and drop + Move (2026-12-06) ✅
- Rooms / Units has "Edit room layout" / "Edit MICU layout" buttons (also Edit layout on a location page).
- The editor is organized like the checkoffs: M102 → Inside / Outside / Red Bag / Monitor → cabinet → supplies; Station rooms → shelves → supplies.
- Drag ⠿ to put supplies in order inside a cabinet/shelf, or to put the cabinets/shelves themselves in order.
- "Move" sends a supply to a different cabinet/shelf (cabinets that already hold it are greyed out). A supply kept in several compartments (18G in Cabinet B, IV tray, Red Bag) can have each compartment moved on its own.
- Nothing changes until Save layout; Undo and Cancel work as before. Checkoffs follow the saved order.

## Rooms / Units → Edit menu + par quantities page (2026-12-06) ✅
- Each room / MICU has "Supplies" and "Edit". Edit opens 3 choices: Edit room (MICU) layout, Edit par quantities, Edit room (unit) name and type.
- Edit par quantities: same pages as the checkoff (M102 areas → cabinets; Station shelves). − / + or type a number; changed cabinets are marked; Save par saves all at once.
- A supply kept in several M102 compartments has its own par in each; its total par is the sum.

## Supply details only through Administration (2026-12-06) ✅
- Under Inventory, tapping a supply no longer opens its details (par, bin barcode, daily-checkoff mode, adjust quantity) — those pages are view only.
- The details open only from Administration → Rooms / Units → Supplies (and the Supply list's location buttons).

## Search in the transfer supply picker (2026-12-06) ✅
- Transfers → Add supplies ("Supplies at …") has a search box that stays at the top while you scroll the list.

## Linked barcodes survive the training reset (2026-12-06) ✅
- Training mode still puts the demo stock back on every sign-in, but barcodes you linked (Receiving → scan a real vial → "Unknown barcode" → pick the drug) are kept, including the drug's FDA identity, so other lots of the same drug keep scanning.
- Still to do (owner's option 1, not built yet): link an unknown vial right from a transfer scan.

## Real vials scan for all drugs (2026-12-06) ✅
- Owner: different concentrations should just show up under the same name. Any real vial's 2D / barcode is looked up in the FDA list and counts as the department's supply of that drug (e.g. any Adenosine injection = "Adenosine"), whatever the strength or vial size.
- Kept apart where the list has separate supplies: Epi 1:10,000 / Epi 1:1,000 / Epi 1 mL vials, Zofran injection / Zofran ODT; Dextrose 10% only matches 10% (never D50). Auto-injectors and combination drugs (e.g. lidocaine with epi) don't match.
- Not possible yet: Oral Glucose and Tetracaine (not in the FDA drug list) — link one by scanning it in Receiving.
- A check runs over the whole FDA list (10,000+ entries) to make sure no real vial could count as two different supplies.

## Vial 2D codes: real lot + expiration used (2026-12-06) ✅
- Owner report: scanning a vial in a transfer showed the practice ("DEMO") lots with the wrong expiration.
- Fixed: the photo reader returns the separator inside some 2D codes as the text "<GS>" — the app now understands it, so lot + expiration are read.
- A vial with a plain barcode AND a 2D code: the photo reader now prefers the 2D code (it has the lot + date).
- Transfer lot picker shows "Scan read: Lot … · Exp …". If no vial in the records has that lot (practice lots are made up), it says so; the step-4 vial scan saves the real lot + date.
- "Read the date on the vial" box (plain barcode, no date) now starts BLANK and shows the record's date as a hint, so a wrong record date can't be saved by just tapping Save.
- DEMO lots (e.g. MAGN-DEMO-1069) are made-up practice vials; real lots/dates replace them as vials are scanned.
- Owner photo (Amiodarone vial): its barcode is a GS1 DataBar with ONLY the product number (01) — lot and expiration are printed text only, so no scan can read them from that vial. Wording in the lot picker and the "Read the date" box now says so. Options for later (owner to decide): read the printed text from the photo (OCR — new package), or scan the carton's 2D code at receiving.

## No practice vials + expiration pop-up (2026-12-07) ✅
- Owner: "Remove all practice vials. Not every vial has a 2D code. If we're scanning a barcode make a pop up window that asks for expiration date. Lot number is really not that important."
- All made-up drug vials are gone (M102 and Station 2 start with 0 of every drug). Real vials are added in **Receiving** (pick Station 2, scan or "Add without scanning", type the expiration).
- Signing in again no longer wipes received vials (the training reset keeps them).
- Expiration is entered as month / year (like "Exp: 2027/04" → end of April 2027); "The label shows a day too" for a full date. Lot is optional.
- Transfer → Scan drugs: every scan adds one vial. Plain barcode → pop-up asks the expiration on the label ("Same as last vial" button for a box of the same date). 2D code with a date → added straight away. These vials don't need scanning again in step 4.

## Station 2 drugs back to the real counts (2026-12-07) ✅
- Owner: "Station 2 should start with the list I sent you. That's our actual supply."
- Station 2 drugs = the cycle-count sheet's counts again, as real vials with **expiration "not entered yet"** (the sheet has no dates) — no made-up lots or dates.
- When a vial is scanned in a transfer and its label date typed, that date is saved on one of these vials. Vials without a date never show as expired / expiring.
- Signing in again keeps the vials as they are (with the dates entered). M102 drugs still start at 0 (question for the owner: use the M102 PDF's on-hand too?).

## Receiving = Bound Tree → Main Closet only (2026-12-07) ✅
- Owner: "Receiving should ONLY be from the supplier (Bound Tree Medical) to the main closet. Everything else is done by a transfer."
- Receiving page shows "Bound Tree Medical → Main Closet"; the choice of other places is gone, and the app refuses receiving anywhere else.
- Each receipt is recorded as "From Bound Tree Medical" (+ packing slip #). This is only a name — there is NO connection to Bound Tree's systems.

## M102 drugs = M102 PDF counts (2026-12-07) ✅
- Owner: "Yes, use the M102 counts too." M102 drug vials = the on-hand from the M102 inventory, expiration "not entered yet" (filled in when scanned), same as Station 2.

## Faster expiration entry (2026-12-07) ✅
- Owner: the iPhone date wheel "takes too long to scroll". Now: tap the month (12 big buttons), tap the year (last year → 5 years ahead), tap Add vial — 3 taps.
- Labels with only month/year → end of that month. A small number box takes the day only when the label shows one. "Same as last vial" still fills the previous date in one tap.
- Same buttons in Receiving.
- Changed again (owner: "Manually type in a day"): the expiration is TYPED in three boxes Month / Day / Year on the number pad; the cursor jumps to the next box by itself (e.g. type 4 → 15 → 27). Day can be skipped when the label has none (= end of the month). The date it will save shows underneath.
- Changed again (owner: "reduce this one to just month/year" + bring back "the label has a day"): typed Month / Year boxes; the "The label shows a day too" link adds a Day box.
- Tests: the browser tests now load the app from a small local web server instead of a file — the random "lost save on reload" failures are gone.

## Monthly drug expiration audit for MICUs (2026-12-07) ✅
- Owner: monthly drug expiration audit for the MICUs, first one the last day of this week; on/off in admin; drugs scanned with a barcode scanner; "set all" of one drug to the first vial's date.
- Administration → **Drug expiration audit**: ON/OFF. Due the last day of every month. Can be done up to 7 days early.
- Daily Checkoffs: each MICU card shows "Monthly drug audit due … / OVERDUE / done" and a **Start drug audit** button (from 7 days before).
- Audit page: Scan vials → type the label date (month/year) → **Set all N <drug>** in the pop-up, or Save vial and later "Set all N other <drug> to <date>" on the drug's row. Expired ones show red. **Finish audit** saves the dates; vials not scanned keep their old date (you're asked first). Finish screen offers Remove expiring drugs.
- OWNER CHANGE (same day): "I meant last day of the month" → due the LAST DAY OF EVERY MONTH (first Dec 31, 2026). Administration is just ON/OFF now. Start button shows 7 days before; missed = OVERDUE.
- Owner: "add a button so I can test it now" → MICU card shows a small **Try drug audit now (early — doesn't count for <due date>)** button before the last 7 days. It saves the vial dates; it doesn't mark the month done.

## Camera picks the right lens for close-up vials (2026-12-07) ✅
- Owner: "write something so my camera knows which lens to use. If there are things in the background it's focusing on that instead of the vials".
- Live camera now switches by itself to the lens that can focus closest (iPhone Pro: "Triple" — switches to macro by itself; other iPhones: "Dual Wide"). Lens buttons and Zoom buttons under the picture; the lens you pick is remembered.
- Not yet tried on a real iPhone (tested with a pretend iPhone camera). Live camera works on the GitHub test page, not inside the Claude app.

## Drug audit round 2 (2026-12-07) ✅
- Owner: organize by location (only locations with medications); scanning a drug pops up all of that drug in its compartment; "Set all" then edit single vials.
- Audit page now goes Inside → Cabinet A → its drugs, etc. (only compartments with drugs). Scanning a vial pops up every vial of that drug in that compartment: type the date → "Set all N to <date>" → Edit the odd one (e.g. 4 × 3/27 + 1 × 5/27) → Save. "Edit dates" on a drug reopens it.

## Drug audit round 3: compartment by compartment (2026-12-07) ✅
- Owner: "The audit should go by compartment. So compartment A, audit the medications in compartment A, etc. but only include locations with medications".
- Audit opens on a list of only the compartments with drugs (M102: Cabinet A, Drug Box, M102 Fridge, New Cab E, Red Bag medicine cell…). Tap one → only its drugs → Scan vials → Next: <compartment>.
- A drug kept in two compartments (e.g. Calcium Chloride: 2 in Cabinet A, 1 elsewhere) shows in each with that compartment's count from the M102 list.

## Drug audit round 4 (2026-12-07) ✅
- Unknown barcode on the audit → "Which drug is this?" → saved as an alias barcode. Firefighter / Paramedics can do this (only this — Administration stays locked).
- Extra vials not in the app (e.g. a 6 mg Adenosine besides the 12 mg): "Add a vial that's here but not in the app" in the pop-up. Added to the unit when the audit is finished; par never changes.
- Scanning a drug that isn't listed in the open compartment → "Go to <compartment>" (switches there and opens the drug) or "It's here — add it".
- Keyboard: opens when Scan vials is tapped and goes straight to the Month box on each scan (iPhone only allows the keyboard after a tap — not yet tried on a real iPhone).
- Camera lens buttons removed (the best lens is still picked by itself).

## New look: MurleyTrac (2026-12-07) ✅
- Owner: "Can we make the app just look cooler. Call it MurleyTrac for right now. Put some cool fire/EMS graphics on it."
- New name and badge (Maltese cross with a heartbeat), red/yellow chevron striping, dark sidebar, night-scene sign-in screen and a Dashboard banner with a medic unit (light bar flashes). Nothing else changed.

## Fix: the audit never adds a drug to a unit (2026-12-07) ✅
- Owner (after an Epi vial came up as "Epi 1:1 Vial (25 pack) isn't on the list — add it"): "You can't just go adding drugs to the locations. We can add barcodes to drugs that already exist."
- Removed "It's here — add it". A scan read as a drug the MICU doesn't carry now asks which of the MICU's drugs it is and saves the barcode to it as a second barcode.
- Epi 1:1 Vial = Epi 1:1000 (owner): every 1 mg/mL Epi vial now scans as Epi 1:1000. Any Epi 1:1 vials that got added to a MICU are turned into Epi 1:1000 automatically.

## Drug audit: confirm before saving a barcode + take back a wrong one (2026-12-07) ✅
- Owner: "We also need a confirmation pop up for this. I accidentally gave glucose an Afrin barcode."
- Picking a drug for a barcode now asks "Save this barcode to <drug>?" first.
- Scanning a barcode saved to the wrong drug: the drug's pop-up has "Not <drug>? This barcode was saved to the wrong drug" → Remove barcode → pick the right drug.

## Drug audit: keyboard, speed, spacing, "Scan medication" (2026-12-07) ✅
- Keyboard: tapping buttons while scanning no longer takes the keyboard away; it comes back after any tap.
- Speed: the camera stops reading barcodes while a pop-up is open (that work was slowing the phone).
- A tap just outside a pop-up no longer closes it; Edit / Done buttons are bigger and further apart.
- "Scan vials" → "Scan medication"; counts say "meds".

## Transfers: fix a wrong closet count on the spot (2026-12-07) ✅
- Owner: "we need a droperidol… there are 5 physical ones in the closet but somehow the count got messed up."
- When the closet shows 0 / too few, a pop-up asks "Is it in the Station 2 supply room? How many are really on the shelf?" → the closet count goes up, recorded with the person's name, and the transfer carries on.
- Only raises counts (lowering is still a Manual count). Not for narcotics.

## Drug audit speed-ups (2026-12-08) ✅
- Owner: 32 minutes for the M102 drug audit. Changes he asked for:
- "Enter dates" on every drug row — open a drug without scanning it.
- "The label shows a day too" puts the cursor back in Month.
- Typing a date moves straight to the next one of the same drug (no Edit / Done taps).
- Year is 2 digits (YY).
- Going back to a typed date (Edit, or tapping its boxes) clears it — no backspacing.

## Parked: AI reads expiration dates from the live camera (2026-12-08)
- Owner's idea: point the live camera at all the boxes of one drug, the AI reads every date and fills them in (extras of that drug added).
- Parked by the owner ("side table this idea for now — ask me about it periodically"). Needs his OK on cost (~1–2¢ per photo, with a monthly spending limit), an Anthropic API account and a small key-holding server (or the city's server later).

## Sign in on a unit (2026-12-08) ✅
- Owner: Firefighter / Paramedics "log into a unit during the log in screen… on M102 they can't be doing inventory transfers to M101. Same with Daily Check Offs. Allow Expiration audits but give a pop up… Continue/Cancel".
- After name + PIN, medics tap their MICU (or "Not on a MICU today"). Checkoffs and supply transfers to other MICUs are blocked; auditing another unit asks first. The menu shows "Unit: M102"; to change units, sign out and back in (owner removed the change link). FTO / supply managers / admins aren't limited.

## Records under Administration (2026-12-08) ✅
- Owner: "generate reports for daily unit checks, expiration date audits, inventory transfers and have them saved in a records location under admin."
- Every finished daily unit check, expiration audit and transfer saves a report automatically: Administration → Records (Administrator, supply manager, FTO only — owner: "all 3").
- Reports can't be changed or deleted. Filter by unit / room and dates; Print / Save as PDF; Copy for Excel.
- Unit check: every line, problems, what was requested, time taken. Audit: every med's date, expired / expiring, ones not checked, time taken. Transfer: what moved (with dates) and any count fixed during it.
- Station supply room restocked from Main → red badge on Administration + "NEW" on Records until opened (for the "bean counter"; the person who did it doesn't get it).
- Not yet: narcotics records (owner: "eventually"); automatic e-mails and real phone notifications (need the shared online database and a sending service — owner's OK first).

## Transfers: pick many supplies at once (2026-12-08) ✅
- Owner: "it needs to stay on the screen with the search bar to continue selecting multiple supplies and then have a button to add them all."
- Add supplies → tap each supply (it turns green, set how many with − / +), search again, keep tapping; the list stays open. "Add 3 supplies (7)" at the bottom adds them all.

## M101 loaded from its own sheet (2026-12-12) ✅
- Owner: "Use the M101 inventory sheet but try to make the organization as similar as possible to M102 while keeping the supplies/inventories on the M101 sheet."
- M101 has the same 4 areas and compartments as M102 (its sheet matched M102's layout); "M102 Fridge" on the sheet is "M101 Fridge" (owner).
- Supplies, pars and on-hand counts come from the M101 sheet only (pars match M102; 17 on-hand counts differ). Its Butterfly IQ is on the Work Table; Nonrebreather Adult/Pedi are also in the Red Bag.
- Expiration dates already entered on M102 / Station 2 are kept.
- Still empty until their sheets arrive: Main Closet, Station 1, M103.

## MICUs start full (2026-12-12) ✅
- Owner: "On hand counts aren't really important for the medics. Since we are only doing checkoffs and transferring drugs" → MICUs start at par.
- M101 and M102 start with every supply at par and a par's worth of each drug (dates not entered yet). The daily checkoff corrects what's short.
- Drug dates already entered on M102 were kept; only missing vials were added.
- MICU screens show only Par and "Transfer N" (from the open checkoff request), never on hand (owner: "We only care about the par count and how many to transfer to them"). Supply rooms unchanged.

## Station 1 from its own report (2026-12-13) ✅
- 171 supplies from the Station 1 "Supply Room Inventory" report (all already in the supply list), A–Z, on hand from the report.
- Par = on hand (at least 1) as a placeholder until the owner sets pars; the 13 supplies at 0 show Below par.
- Still waiting for the Main closet report (the file named "Main" was the Station 1 report).

## Drug audit report shortcuts (2026-12-31) ✅
- "View report" on the drug audit's finish screen, "View audit report" on each MICU card, and an "Audit reports" list under Administration → Drug expiration audit (admin, supply manager, FTO).
