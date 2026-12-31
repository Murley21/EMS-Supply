# CLAUDE.md — project instructions

**MurleyTrac** (display name since 2026-12-07, owner: "Call it MurleyTrac for right now"; repo/storage keys still EMS-Supply / ems-inventory) — EMS inventory & operations platform (long-term goal: compete with Operative IQ).
Owner: a firefighter/paramedic with deep EMS knowledge and limited programming
experience, working mostly from an iPhone (Claude Code + GitHub) and a Chromebook.

## How to work here
- Act as the developer. Make reasonable, reversible technical decisions yourself;
  ask the owner only about decisions that materially affect EMS operations.
- Explain things simply (non-programmer audience). Clearly label unfinished features.
- Build real, working features — no placeholder buttons that pretend to work.
- Keep it simple. Don't over-engineer.
- Never discard working features. Run tests before committing.
- Update PROGRESS.md and TESTING.md with every milestone; commit + push regularly.
- Never deploy publicly, buy services, or invent integrations (e.g. Bound Tree API)
  without the owner's explicit authorization / verified documentation.
- Owner decisions: medications are scanned with the MANUFACTURER barcode (no internal
  label required; user confirms lot, `lotsAt`/`matchLot` in queries.ts) — narcotics are separate (see Narcotics below); expired meds may be transferred (red warning only); Main Closet is a
  restricted stockroom (only supply managers/admins transfer out); login = pick your NAME + 4-digit PIN
  (fictional people, demo PINs shown on the sign-in screen: `pages/Login.tsx`, `domain/pin.ts` DEMO_PINS — Alex Admin 1111, Pat Supervisor/FTO 2222,
  Riley Medic 3333, Morgan Medic 4444, Drew Medic 5555), real accounts later;
  UNIT SIGN-IN (owner 2026-12-08): Firefighter / Paramedics (fill_unit roles, `unitBound` in ops.ts) pick "Which unit are you on today?" right
  after signing in (`pages/UnitPicker.tsx`, App gate while `assignedUnit` is undefined; "Not on a MICU today" = null; "Unit: X" shown in the sidebar user box — NO change link (owner 2026-12-08 "Remove it": the unit changes only by signing in again);
  stored in `s.unitAssignments` (`setUnitAssignment`, audit 'session.unit'; the training reset clears it, so every sign-in asks). Checkoffs and
  transfers/holds/Mark filled TO a MICU only for that unit (`onAssignedUnit` in `canTransferFrom`, `canCloseRequest`, `completeCheckoff`, `transfer`
  with `notYourUnitMsg`); other cards show "You're signed in on X — checkoff only for your unit"; drug audit of another unit → pop-up "You are
  auditing M101, a unit you are not assigned to" Continue / Cancel. Supervisors / supply managers / admins are not bound. Test fixture sets `noUnitSignIn`.
  Firefighter / Paramedics request through daily checkoffs and may transfer ONLY station closet → MICU
  to fill those requests (`inventory.fill_unit`, `canTransferFrom(s, emp, from, to)`; they can Mark filled a MICU
  request after its transfer, never Cancel, never touch station→Main restocks); medics don't even SEE closet↔closet requests/transfers
  (`ui/visibility.ts`: request lists, tab counts, Restock badge, Recent transfers, Reports, item history), and
  they may do a Manual count of ANY supply closet incl. Main Inventory (`manualCount`, `pages/ManualCount.tsx`; meds only go down);
  Dashboard is intentionally blank until the owner says what goes there; overstock above
  par on medic units is allowed and must never be blocked or flagged as a problem; on a
  checkoff, "All present" = par and a negative count means "request extra" (par − count); checkoff lines start unchecked; a "Set all to All present" button fills every line in one tap (`allPresent` in pages/Checkoffs.tsx) — medic then changes only what is short;
  NO scanning on checkoffs; on transfers most supplies are picked from a list
  ("Add supplies", with a search box pinned on top; MULTI-PICK (owner 2026-12-08 "it needs to stay on the screen with the search bar to continue
  selecting multiple supplies and then have a button to add them all"): tap a supply = picked (green, qty 1, − / + / typed, max = available − already
  on the transfer), the list stays open, search again and keep picking, footer "Add N supplies (total)" adds all at once (`picks` in Transfers.tsx;
  drugs picked here = earliest-expiring vials, still scanned before review); a supply at 0 → Fix count pop-up, then it's picked), only drugs are scanned ("Scan drugs"); MICU par comes from the real M102 list; stock.min = "Reorder", stock.max = "Par" in the UI;
  station closets have NO reorder (par only; demo supplies 20, drugs 6); scheduled restock
  (station → Main every X days, optional count reminder every Y days, one-for-all checkbox) lives in
  `domain/schedule.ts` + `pages/RestockSchedule.tsx` — runs while the app is open in the prototype;
  open station restock requests are kept = par − on hand on every save (`syncOpenRestocks` in commit);
  SUBMITTING a checkoff request puts the supplies ON HOLD (nothing moves in inventory; drug vials are scanned first —
  `setTransferPreset(..., auto)` → `holdForPickup`, stored as `replenishment.pending`); "Mark filled" moves everything
  (`setReplenishmentStatus` runs the transfer); not marked filled within 2 hours (`HOLD_HOURS`) → hold drops, request
  cancelled, must be requested again (`expireHolds`, run every minute). At Mark filled the unit's BULK supply counts
  become checkoff-found + delivered (`restockToCheckoffCount`, adjust tx) and the card shows "Done · restocked". Held supplies are LOCKED: no other
  transfer/request can take them (`heldAt`/`heldItemIds`/`availableAt` in queries.ts; transfer checks them; manual count removes held vials last). Requests from Main Inventory by medics stay request-only;
  ONE open request per MICU: a newer checkoff updates it (or cancels it if nothing is needed) — `completeCheckoff`;
  a supply request can only be marked filled after a linked transfer (`replenishmentId` on transfer); drugs list each expiration date within 3 months + qty
  (red expired or ≤2 days left, yellow ≤1 month, plain 1–3 months; `expiringSoon` in queries.ts, `ui/ExpiringSoon.tsx`); checkoffs request replacement
  1 day before expiration (`needsReplacing`/`REPLACE_DAYS_BEFORE` in checkoff.ts);
  on transfers EVERY drug vial must be scanned before review (`pages/VerifyDrugs.tsx`); the scanned lot/expiration replaces the record (`vialChecks`); 2D codes: zxing-wasm writes ASCII-29 separators as the text "<GS>" — parseGs1/ndcFromBarcode turn it back; the photo reader reads up to 4 codes and prefers the GS1 one with lot/date; VIAL EXPIRATION POP-UP (owner 2026-12-06: "If we're scanning a barcode make a pop up window that asks for expiration date"): `ui/VialDate.tsx` (`VialDateModal`, `ExpiryInput` (owner 2026-12-07: no date wheel, no tap buttons; "reduce this one to just month/year") = TYPED number boxes Month / Year (number pad, cursor jumps to the next box; = last day of that month, labels like "Exp: 2027/04"); link "The label shows a day too" adds a Day box between them ("The label shows only month / year" removes it); year YY only (owner 2026-12-08); "The label shows a day too" puts the cursor in MONTH; tapping a box of a fully typed date clears the whole date (`tapped` + onFocus); `onComplete` when fully typed; live "Expires …" line; starts EMPTY; "Same as last vial" one tap; lot optional; record date only as a hint `data-was`). Transfers "Scan drugs": ONE scan = ONE vial — plain barcode → pop-up → `addVial` (vial with that expiration, else earliest; typed date saved via `checks`); 2D code with a date → added at once; such vials skip step 4 (`drugCount` = vials without a date). Drugs picked from the list (lot picker) still get scanned in step 4 (VerifyDrugs uses the same pop-up). Receiving uses `ExpiryInput` too;
  CAMERA LENS (owner 2026-12-07: camera focused on the background, not the vial): `ui/cameraLens.ts` — live camera switches to the best back lens for close-ups (iPhone 'Back Triple Camera' > 'Back Dual Wide Camera' — virtual lenses that switch to macro/ultra wide by themselves — > main; front never); NO lens buttons (owner 2026-12-07: removed); Zoom buttons (when the lens supports zoom) in the Camera tab; a lens picked by hand earlier is still remembered by name (localStorage `ems-camera-lens`); continuous focus where allowed; `tests/camera.e2e.mjs` fakes an iPhone Pro camera.
  Photo scans use zxing-wasm first (`ui/wasmReader.ts`; reads GS1 DataBar vials; wasm inlined and base64-decoded by hand because the artifact CSP blocks fetch of data: URLs), old @zxing reader as backup; scanner opens on the live Camera tab on a normal web page (not framed), Type tab inside the Claude app; Scanner Photo tab = "Choose a saved photo" (no capture attr; works in the Claude iPhone app) + "Take a photo now"; live camera is blocked in the artifact; the vial scanner opens by itself, stays open showing vials left per drug, and closes when all are scanned; Scanner remembers the last tab;
  FIX COUNT DURING A TRANSFER (owner 2026-12-07: "there are 5 physical ones in the closet but somehow the count got messed up"): the closet shows
  too few → pop-up `FixCount` in Transfers.tsx ("<supply> — is it in the <closet> supply room?", "How many are really on the shelf?") →
  `fixCountForTransfer` in ops.ts: ONLY raises the count (lowering = Manual count), anyone who may transfer out of that closet (medics too),
  drugs get vials with lot/expiration "not entered yet" (the transfer scan records each date) — OWNER OVERRIDE of "meds only go down" for this path only;
  no narcotics; adjust tx 'Count fixed during a transfer' + audit 'inventory.fix_count'. Opens from: scanning a drug/supply with none left, the
  "Add supplies" list (now lists everything the closet carries, 0 shown amber), "More on the shelf than the app shows? Fix the count" link in the
  how-many sheets, "More on the shelf? Fix count" on a request's Short lines.
  Transfer complete screen has only Back (no Another / New transfer / View buttons); tapping its check mark closes the summary;
  "Expiring Drugs" (`pages/PullExpired.tsx`, `pullExpired(itemIds?)`/`expiredToPull` in ops.ts) (owner: always say "Remove", never "Pull", in the UI) for expired / due-for-replacement drug vials
  (not held, not narcotics): Daily Checkoffs cards show only a plain red "N expiring drugs" notice under the status (not a button); on the checkoff screen it's a button right of "Set all to All present" plus a
  small "Remove" beside each drug's EXPIRED tag; also a banner on `#inv-`/`#loc-` pages. Modal lists vials line by line with Select all →
  "Remove expiring drugs (N)" → vials disposed (and on a checkoff the entered count drops by the number removed, `onRemoved`), one adjust tx 'Expired — removed'. `Modal` renders in a portal (sticky blur header traps fixed overlays);
  real drugs are recognized by the NDC in their barcode (`domain/ndc.ts`, bundled FDA list `src/data/ems-ndc.json` from `scripts/build-ems-ndc.py`,
  loaded in the background → `setNdcLookup`): exact `drugKey` = `Product.fdaKey` first; then (OWNER CHANGE 2026-12-06: "different concentrations just show
  up under the same name") `Product.fdaMatch` (`FDA_MATCH` in seed.ts, `fdaMatchOk` in ndc.ts): ANY strength / vial size of the drug's ingredient counts
  as that supply; form / strength / container rules only where two supplies share an ingredient (Epi 1:10000 = 0.1 mg/mL, Epi 1:1000 = 1 mg/mL incl. 1 mL vials, not
  auto-injectors (owner 2026-12-07: Epi 1:1 vial is the same drug), Zofran inj vs ODT, Dextrose 10% only 100 mg/mL); single-ingredient only; no vial may
  match two supplies (`fdaMatch.test.ts` checks the whole FDA list). Oral Glucose and Tetracaine are not in the FDA list; FDA data shown as "check against the label";
  MONTHLY DRUG EXPIRATION AUDIT (owner 2026-12-07; `domain/drugAudit.ts`, `pages/DrugAudit.tsx` `#drugaudit-<id>`, admin page `#admin-drug-audit`):
  OWNER CHANGE 2026-12-07 "I meant last day of the month": due the LAST DAY OF EVERY MONTH (`endOfMonthOf`); admin = on/off only (`start` =
  first due month-end, set when turned on; earlier months never count); may be done up to 7 days early (`EARLY_DAYS`); missed → OVERDUE until the 7 days before the next; only the current month counts (no pile-up); MICU card on Daily Checkoffs shows due / OVERDUE / done + "Start drug audit"
  (within 7 days or overdue); before that a small ghost "Try drug audit now (early — doesn't count for <due>)" button (owner: "add a button so I can test it now"; saves vial dates, doesn't count). Audit (owner 2026-12-07 round 3: "go by compartment … only include locations with medications") = LIST of the compartments
  holding drugs (layout order, area label, N drugs · vials, done badge) → tap one → only that compartment's drugs, Scan vials there (a drug
  not kept in it is refused), "Next: <compartment>". A drug kept in several compartments counts its vials in each (`vialsBySpot` in queries.ts:
  vials have no compartment, so each compartment gets its par's worth in order, extras in the first). Scan a vial → pop-up `GroupDates` lists EVERY vial of that drug in this compartment
  (scanned one first, 2D date pre-filled): type the scanned vial's date → "Set all N <drug> to <date>" → "Edit" any vial with another date
  (owner: "4 3/27's and 1 5/27 — set all and then edit one") → Save; vials left blank stay unchecked; row "Edit dates" reopens it; nothing saved until
  ROUND 4 (owner 2026-12-07): unknown barcode → "Which drug is this?" (`WhichDrug`, compartment's drugs first) → `linkDrugBarcode` in drugAudit.ts
  = ONLY adds an alias barcode, allowed for anyone with checkoff.perform (medics; owner: "they shouldn't be able to change anything in admin… only that");
  CONFIRM (owner 2026-12-07 "I accidentally gave glucose an Afrin barcode"): tapping a drug in `WhichDrug` asks "Save this barcode to <drug>?" ("Yes — it's <drug>") first;
  scanning a barcode that was linked from the audit shows "Not <drug>? This barcode was saved to the wrong drug" in `GroupDates` → confirm → `unlinkDrugBarcode`
  (only audit-linked codes, `auditLinked`; others an admin removes in Inventory) → "Which drug is this?" again;
  extra vials the app doesn't have (other strength, e.g. 6 mg Adenosine) — "Add a vial that's here but not in the app" in the pop-up (ONLY for a drug the unit already carries);
  OWNER RULE 2026-12-07: "You can't just go adding drugs to the locations. We can add barcodes to drugs that already exist." — NO "add it here" for a drug
  the unit doesn't carry: a scan read as such a drug opens `WhichDrug` ("The app read this barcode as X, which M102 doesn't carry") listing ONLY the unit's
  drugs → alias barcode; a drug carried in another compartment → "Go to <compartment>" or "Not X? Save this barcode to the right drug";
  `completeDrugAudit` refuses extras of drugs the unit doesn't carry; `fixAuditEpi` (run on load + sign-in) turns wrongly added "Epi 1:1 Vial" vials on a MICU into Epi 1:1000.
  EPI (owner 2026-12-07): "Epi 1:1 Vial (25 pack)" = "Epi 1:1000" — every 1 mg/mL vial (not auto-injectors) scans as Epi 1:1000; the Epi 1:1 line stays only on Station 2's sheet (AF label). On Finish they become real vials at the unit pinned to that compartment (`Item.sectionId`, `vialsBySpot` honors it), adjust tx
  'Found on drug expiration audit', record `added`; PAR NEVER CHANGES. Drug not in this compartment → pop-up "Go to <compartment>" (switches + opens the drug).
  Keyboard: a hidden numeric input (`proxy`) is focused on the "Scan vials" tap so iPhones keep the keyboard; the scanner stays open under the pop-up and
  focus moves to the Month box; the same code isn't re-read for 4 s after a pop-up closes. OWNER 2026-12-07 (keyboard still dropping, screen slow, buttons close): while the scanner is open, a document
  mousedown on anything but a typing box keeps the focus where it is, and a click with no typing box focused refocuses `proxy`; the proxy blurs when the scanner closes.
  Scanner `paused` (any audit pop-up open) = camera keeps running but stops reading frames (reading was slowing the phone); audit pop-ups + scanner use `Modal stay`
  (a tap outside doesn't close them); bigger, spaced Edit/Done buttons. Wording: "Scan medication" (owner: many meds aren't in vials), "meds checked", "#1, #2" not "Vial 1". Camera lens BUTTONS removed (auto best lens kept; zoom kept).
  OWNER 2026-12-08: every drug row has "Enter dates" (no scan needed, e.g. a sealed Afrin out of its box) / "Edit dates"; in `GroupDates` a fully
  typed date moves the cursor to the NEXT one of the SAME drug with no date (`moveOn`; none left → box closes, keyboard kept); "Edit" on a dated one clears its date.
  "Finish audit" (`completeDrugAudit`: dates replace the records, unscanned vials keep their date, record in `s.drugAudits`); finish screen
  offers Remove expiring drugs. Setting + finished audits survive the training reset (`keepDrugAudit`).
  RECEIVING (owner 2026-12-07) = ONLY from the supplier (Bound Tree Medical, `SUPPLIER` in queries.ts — just a name, NO Bound Tree integration) into the Main Closet (`receivingLocation`: the restricted closet); no location picker; `receive` in ops refuses any other location; everything else moves by transfer;
  NO Archive buttons; Rooms / Units is NOT in the menu — it opens from a button inside Administration.
  Administration (owner 2026-12-06) = ONLY a list of buttons, each option its own page with Back: Rooms / Units (`#units`), Scheduled restock
  (`#admin-restock`), Drug expiration audit (`#admin-drug-audit`), Supply list (`#catalog`), Employees & roles (`#admin-people`), Audit log (`#admin-audit`), Data storage (`#admin-data`) — `pages/Admin.tsx` OPTIONS.
  SUPPLY DETAILS popup (`StockDetail`: par, bin barcode, check mode, adjust quantity) opens ONLY through Administration → Rooms / Units →
  Supplies (`#manage-<id>`, LocationPage in manage mode; Supply list location chips go there too). Inventory pages (`#inv-`, `#loc-`) are VIEW ONLY (owner 2026-12-06).
  ROOMS / UNITS (owner 2026-12-06): each row = "Supplies" + "Edit"; Edit opens a menu of 3: Edit room layout / Edit MICU layout (`#layout-`),
  Edit par quantities (`#par-<id>`, `pages/ParEditor.tsx`, `setPars` in ops — catalog.edit; same areas → cabinets / shelves pages; per-compartment
  par for supplies in several compartments, total = sum; MICU reorder follows par; draft until Save par), Edit room/unit name and type (old modal).
  StockDetail par box for a multi-compartment supply points to Edit par quantities instead of editing the total.
  EDIT LAYOUT (owner 2026-12-06; `pages/LayoutEditor.tsx`, `#layout-<id>`; also "Edit room layout" / "Edit MICU layout" buttons in Rooms / Units):
  organized like the checkoff — MICU with areas: areas → cabinets → supplies; room: shelves → supplies. Drag ⠿ to order supplies within a
  cabinet/shelf and to order cabinets/shelves (within an area); "Move" sends a supply to another cabinet/shelf (grouped by area, ones already
  holding it greyed); Add cabinet/shelf adds to the open area; rename / delete (when empty) on the cabinet page; draft until Save layout.
- LOOK (owner 2026-12-07 "make the app just look cooler … fire/EMS graphics"): `ui/Brand.tsx` — Maltese-cross badge with heartbeat (`Badge`), `Wordmark` (Murley + red Trac), red/yellow apparatus `Chevrons` (sidebar, under the top bar), `NightScene` (skyline + medic unit with flashing light bar; login background + Dashboard banner). Dark charcoal sidebar/drawer. No Star of Life (protected mark), no images/web fonts.
- UI theme (owner): keep pages uncluttered — split busy pages into tabs with `ui/Tabs.tsx`
  (`Tabs` + `useTab`), e.g. Inventory | Supply requests. Daily Checkoffs = MICU cards only (no tabs,
  no supply-closet toggle, no history list); each MICU's open request shows ON ITS CARD (`UnitRequest`);
  tapping "Done · N issues" pops up the issues (`IssuesBubble`).
  Inventory → Supply requests lists ONLY closet requests (station ↔ Main); medics get no tabs there. Never list a request in both places. Tabs are the prominent control (big, active = solid red);
  secondary actions like "Transfer supplies" are small ghost buttons under them.
- TRAINING MODE (temporary): `api.signInAs` replaces all data with `createTrainingData()` on every
  sign-in with name + PIN (no checkoffs done — every MICU "Not done today"; NO made-up vials (owner 2026-12-06/07): Station 2 starts with the sheet's REAL drug vial counts ("that's our actual supply") with lot '' and expiration '' = "not entered yet" (filled in when a vial is scanned + its label date typed; `lotExp()` in util shows it; `needsReplacing`/`expTone`/`expiringSoon` ignore blank dates; `itemsAt` lists blank dates last; scans fill blank-date vials first); M102 drugs = the M102 PDF's on-hand, same way (owner 2026-12-07); the reset KEEPS the vials as they are when the saved data is the same `TRAINING_DATA_VERSION` (`keepVials`; test fixture used as is); bump `TRAINING_DATA_VERSION` when training data changes so saved old training data is replaced on next open; the reset KEEPS linked barcodes (barcode, extra barcodes, FDA identity — `keepLinkedBarcodes` in training.ts, owner 2026-12-06); stations partly stocked; station restock requests open) — remove when real logins arrive. E2E tests switch roles via localStorage + reload instead.
- NARCOTICS (owner 2026-12-06) — DEMO / TESTING ONLY until regulatory, security and departmental reviews (amber banner on every screen).
  `domain/narcotics.ts` (own data `s.narcotics`, own error `NarcError`), `pages/Narcotics.tsx` (`#narcotics`, `#narc-give`, `#narc-move`, `#narc-add`, `#narc-safe-<id>`).
  Safes: Main, Station 1, Station 2, M101, M102 (M103 has none). Every vial has an app-printed numbered label (N-00001, QR; `LabelSheet` prints).
  Vials in a MICU safe are signed out to one person (`custodianId`); station / Main safe vials to no one. Vials are SCANNED, never picked from a list.
  Every change needs two people, each typing their own PIN on the same phone (owner dropped Face ID for now): medic→medic = giving + receiving
  (custody only, same safe); safe→safe = mover + witness (into a MICU safe the mover holds them; only the holder or Admin/FTO moves someone's vials);
  add vials to Main Safe = Administrator + witness. History (`events`) is append-only. Phase 1 = custody + transfers only (no administer/waste yet).
  Two-phone sign-off (each on their own phone) and real Face ID need the online database (Supabase) — later, with the owner's OK.
- REAL SUPPLY LISTS (owner 2026-12-06): the 5 demo supplies are GONE from the app. Supplies = the department's real lists,
  M102 (owner's M102 inventory PDF: compartments, par, on hand) and Station 2 (cycle-count sheet: shelves, on hand, AF#### labels
  as barcodes) — owner: "Don't copy a thing" between units; M103/Main stay empty until their own sheets come.
  STATION 1 (owner 2026-12-13 "Do it for now"): from its own "Supply Room Inventory" report (.xls = HTML table: Part Description, Part Number,
  Quantity On Hand, Part Price; no shelves, no par) — build script 4th arg st1.json, `L.station1`; 171 supplies, all already in the catalog (matched by
  name), A–Z (no sections), on hand from the report, drug vials blank-date, PAR = on hand but at least 1 (placeholder; the 13 at 0 show Below par).
  The file the owner sent as "Main_Supply_Room_Inventory.xls" was ALSO the Station 1 report (same data) — Main's report is still to come.
  TRAINING_DATA_VERSION 'training-2026-12-13-st1' (KEEP_VIALS_FROM: Station 1 = new unit for every older version); training opens a restock
  request for Station 1 too.
  M101 (owner 2026-12-12, "Use the M101 inventory sheet but try to make the organization as similar as possible to M102 while keeping the
  supplies/inventories on the M101 sheet"): from the M101 supply PDF (columns: area, compartment, item, part #, PAR, ON HAND — owner: "the 4th
  column are the par counts"), parsed with pdfplumber word positions, names matched to the catalog (`L.m101`, build script 3rd arg); same 4 areas and
  compartment names/order as M102; "M102 Fridge" on its sheet = "M101 Fridge" (owner); no Slide Out Drawer (its Butterfly IQ is on the Work Table);
  Nonrebreather Adult/Pedi also in Red Bag H; pars = M102's.
  MICUs START FULL (owner 2026-12-12: "On hand counts aren't really important for the medics. Since we are only doing checkoffs and transferring
  drugs" → option 1): seed on hand = PAR for every MICU supply and a par's worth of drug vials (dates not entered); the sheets' on-hand is ignored for
  MICUs (stations still use their sheet's on-hand); the daily checkoff ("Set all to All present" + change what's short) corrects it.
  TRAINING_DATA_VERSION 'training-2026-12-12-micu-par': on a version change `keepVials` tops MICU drugs up to par with blank-date vials (never removes,
  dates kept); same version = no top-up (removed vials stay removed).
  NO ON-HAND ON MICU SCREENS (owner 2026-12-12: "We don't care about the number on hand in the MICUs. We only care about the par count and how
  many to transfer to them"): `isMicu`/`toTransfer` in queries.ts — MICU supply pages (`#loc-`/`#manage-`) and StockDetail show PAR (big number) +
  "Transfer N" (open checkoff request lines), no units count, no Adjust quantity; Supply list chips "M102: par N", total = supply rooms only; Lookup
  "par N"; Reports quantities = supply rooms only; Par editor no on-hand for MICUs. On-hand still exists inside (checkoff/requests use par − found).
  Seed `loadUnit(locationId, groups)` builds both MICUs. TRAINING_DATA_VERSION 'training-2026-12-12-m101': `keepVials` keeps vials (dates entered) from
  the previous version except at newly loaded units (`KEEP_VIALS_FROM`), and the version-change reload in store.ts now keeps vials too. Data: `src/data/supplyLists.ts`,
  generated by `scripts/build-supply-lists.py` (never commit the owner's original files). 31 drugs = individual tracking (Station 2 sheet + M102 PDF on-hand as vials, dates not entered yet), fictional in-house vial barcodes (`fakeUpc`, prefix 2); lot is OPTIONAL for drugs (`trackLot: false`, owner: "lot number is really not that important"); Station 2 par = sheet's on-hand (or M102 par when 0) — a guess
  for the owner to adjust. A supply kept in several M102 compartments = `Stock.spots` (one checkoff line per compartment with its own
  par, `CheckoffLine.spot`; request adds compartments up; expired vials/Remove only on the drug's first compartment `holdsExpired`;
  layout editor shows EVERY compartment entry of a supply and can move/reorder each (`LayoutDraft.spots`; a supply can't be in one compartment twice). Checklists list ONLY what the unit carries.
  Supply closet page (`#inv-`) and Manual count go BY SHELF in layout order (`shelfOrder` in queries.ts; A–Z only when the closet has no shelves):
  each shelf is its OWN PAGE like the MICU compartments (owner 2026-12-06) — shelf list (`ShelfButton`: N supplies, below-par/expired badges;
  on Manual count "N changed"/"Looked at") → tap → that shelf only, "Next: <shelf>", Back → list; Manual count keeps counts across shelves;
  search / "only below par" on the closet page shows matches from all shelves on one page under shelf headings; "Not stocked here" is its own
  page for layout editors; Station 2 = "Closet N · Shelf N" + "Location A…" from the sheet (`Stock.bin`, display only).
  M102 checkoff (owner 2026-12-06) = 4 AREAS first: Inside / Outside / Red Bag / Monitor (`Section.area`, from `AREAS` in the build script;
  Lifepak Monitor = Monitor area; area with one compartment opens straight to its supplies; Back: compartment → area → areas). Then
  checkoff of a unit with several compartments = list of compartments (N/M checked, issues badge), tap one → a page
  with only that compartment's supplies (`open` state in CheckoffRun, Back returns to the list; "Set all to All present" ONLY inside a compartment
  (never on the list / whole truck — owner); "Expiring Drugs" inside a compartment only when that compartment holds an expiring drug
  (`PullExpired productIds`; a drug's vials belong to its first compartment); bottom button "Next: <compartment>"). No "also in N other places" text (owner: nobody cares).
  Browser tests load the app over a local http server (`tests/serve.mjs`), NOT file:// (file pages lost localStorage saves on reload → flaky tests).
  AUTOMATED TESTS run on the old 5-supply set: `domain/fixture.ts` (unit tests import it; browser tests set localStorage
  `ems-inventory:fixture`=1). `tests/reallists.e2e.mjs` checks the real lists. Old saved data without `REAL_SUPPLY_LISTS` is replaced.
- RECORDS (owner 2026-12-08: "generate reports for daily unit checks, expiration date audits, inventory transfers and have them saved in a records
  location under admin"): `domain/records.ts` + `pages/Records.tsx` — Administration → Records (`#admin-records`, one record `#record-<id>`), ONLY admin,
  supply manager, FTO (`records.view`; owner: "all 3"). A record is a SNAPSHOT (`ReportRecord` in types.ts: title, summary, facts, tables of rows,
  never edited/deleted) made by `addNewRecords(prev, next)` in store.ts `run()` for every new checkoff, drug audit (`DrugAuditRecord.itemIds`/`startedAt`
  added for it) and transfer (counts fixed by the same person in the sending closet just before = "Counts fixed …" table). Tabs Daily unit checks |
  Expiration audits | Transfers, filter unit/room + From/To dates, "Print / Save as PDF" (window.print + `.print-area`), "Copy for Excel". Records
  survive the training reset (`keepRecords`). BEAN-COUNTER ALERT: a transfer from the restricted Main closet to a station closet = "Station 2 supply
  room restocked", `alert` → red count on Administration (sidebar), dot on the phone Menu/More, "N NEW" on Records, banner on the Records page, until
  each viewer opens it (`seenBy`, `markRecordSeen`; the person who did it never gets it).
  DRUG AUDIT REPORT SHORTCUTS (owner 2026-12-31: "Give me a way to view the drug date audit report"; Records viewers only, `drugAuditReports` in
  records.ts): "View report" on the audit's finish screen, "View audit report" / "View last audit report (date)" on the MICU card's drug audit line,
  and an "Audit reports" list (newest first) under Administration → Drug expiration audit. NOT YET: narcotics records (owner: "not yet but eventually");
  auto e-mail and real phone push notifications — need the shared online database + a sending service (owner's OK before any paid service).
- PARKED IDEAS — owner 2026-12-08: "side table this idea for now. Just ask me about it periodically" → bring it up now and then (e.g. after a
  feature is done, or when talking about the city database): AI PHOTO DATES on the drug audit — point the LIVE camera at a row of boxes of one drug,
  "Read dates", AI reads every expiration date, fills #1, #2…, adds extras of that drug only; dates highlighted until checked, never saves by itself.
  Needs (owner's OK + his accounts): Anthropic API account with a monthly spending limit (~1–2¢/photo), a small key-holding server (e.g. Cloudflare
  free tier, later the city's server), only signed-in users. NOT the Claude-artifact `sample` route — owner wants live camera, which the artifact blocks.
- Fictional demo data only. Never store patient-identifying information.
- Never commit secrets (.env is git-ignored). Never claim regulatory compliance.

## Stack
React 19 + TypeScript + Tailwind v4 (Vite). Drag-and-drop: @dnd-kit. Barcodes:
@zxing (camera/photo decoding), qrcode (labels). Target backend: Supabase/Postgres.
Future mobile: React Native + Expo sharing the same backend.

## Architecture (read before changing things)
- `src/domain/` — framework-free business logic. **All data changes go through
  `ops.ts`** (permission check → validate everything → return new state → record
  transaction/audit). Pure functions, unit tested in `domain.test.ts`.
- `src/api/store.ts` — the app's single API surface (`api.*`), React hooks
  (`useDb`, `useMe`, `useCan`). Screens never mutate state directly.
- `src/api/backend.ts` — storage adapters: `LocalStorageBackend` (browser) and
  `ArtifactDbBackend` (private Claude artifact preview, syncs between devices).
  The Supabase backend will implement the same `Backend` idea, with the ops
  moved into Postgres functions (`supabase/migrations/`).
- `src/pages/` — screens. `src/ui/` — shared components (kit, Scanner, QR).
- Routing: plain hash names (`#inventory`, `#inv-<id>` location supply list, `#units` Rooms / Units (via Administration), `#catalog` Supply list (Administration only, no Inventory button), `#loc-<id>` shelf layout, `#count-<id>` manual count, `#layout-<id>`) — must stay
  plain names so they work inside the artifact preview. Back = solid red "‹ Back" button alone at the top-left (PageHeader `back`), using `goBack(fallback)` (returns to
  the previous screen); use `go(route, true)` to leave a finished form so Back skips it.
- Layout = `sections` (one universal storage section type) + `stock.sectionId/sort`.
  Checklists must follow `layoutOf()` order (`domain/checkoff.ts`). Layout changes never touch quantities.
- Two tracking methods: `bulk` (stock.qty) and `individual` (one `Item` per unit
  with uid/lot/expiration/serial/rfidEpc). Bulk entry must never bypass unit scanning.

- `useMe()`/`useSignedIn()` must subscribe to the store (not read a module variable) or screens
  won't re-render when the user signs in/out.

## Commands
- `npm run dev` — dev server · `npm test` — unit tests · `npm run test:e2e` — browser
  acceptance tests · `npm run test:db` — Postgres schema tests · `npm run build:single`
  — single-file build (dist/index.html) used for the private preview artifact.

## Private preview
Published as a private Claude artifact (only the owner can see it) from
`dist/index.html` after `npm run build:single`. Artifact slug is recorded in PROGRESS.md.
The artifact declares the `db` capability so data persists across the owner's devices.
