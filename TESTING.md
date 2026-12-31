# Testing

## Automated tests (all passing as of 2026-12-06)
| Command | What it checks | Result |
|---|---|---|
| `npm test` | Unit tests of the business rules: seed data, layout save/permissions, bin-barcode transfer, negative-inventory and duplicate-request blocking, medication unit identity, all-or-nothing transfers, adjustments need a reason, archiving, barcode uniqueness, GS1 parsing, manual count (all supply closets, not MICUs, meds only go down, expired removed first), medication expirations within 3 months | 78/78 pass (incl. FDA matching over the whole FDA list) (unit tests use the 5-supply test data in `domain/fixture.ts`; real lists: compartments, pars, requests, layout editor; incl. narcotics: PINs, medic→medic, safe→safe + witness, Admin-only add, append-only history; NDC-from-barcode + FDA matching, pull expired drugs,. restock schedule rules, live requests, training data) |
| `npm run test:e2e` | Phase 1 acceptance tests 1–18 in real headless Chromium, including real mouse drag-and-drop, reload persistence, phone layout and dark mode. Screenshots → `tests/screenshots/` | 33/33 checks pass (layout editor: shelves as pages, Move, drag supplies and shelves) (incl. name + PIN login, wrong PIN refused) |
| `node tests/phase2.e2e.mjs` | Receiving (lot reuse, GS1 auto-fill, unknown barcode, 7 QR labels, quantities, paramedic blocked) and Daily Checkoff (layout order, duplicate scan ignored, expired epi flagged, 5 supplies listed, no equipment section, signature, replenishment filled, phone width, medic manual count of Station 1, Manual count on Main Inventory for medics) | 101/101 checks pass (incl. narcotics: other medic's vial refused, wrong receiver PIN changes nothing, medic→medic, Station 2 Safe → M101 Safe with witness, History shows signers; REAL Apotex ondansetron vial recognized as Zofran via FDA list, barcode read from a saved photo, expiring-drugs notice on MICU card, removing lowers checkoff count, Expiring Drugs pick-and-remove, Set all to All present, Expiring Drugs at Main Closet, every drug vial scanned on transfers, scanned date saved) |
| `node tests/reallists.e2e.mjs` | The department's REAL lists: old demo supplies gone, only M102 + Station 2 stocked, M102 checkoff in compartment order, 18G caths in 3 compartments, short compartment requests only what's missing, expired Zofran, Station 2 shelves | 47/47 checks pass (incl. linked barcode kept through the training reset, transfer supply picker search (floats on top), Edit menu (3 choices), par page per compartment + Station 2 shelves, Edit MICU / room layout: 4 areas, Move between cabinets (taken ones greyed), drag order, save → checkoff follows, Station 2 + its Manual count: one page per shelf, Next, search across shelves, 4 areas Inside/Outside/Red Bag/Monitor, one page per compartment, Set all only inside a compartment, Expiring Drugs only where expiring drugs are, issue badge on the list) |
| `npm run test:db` | Supabase schema on a throwaway Postgres 16: atomic transfer, 95/5 result, vial identity kept, idempotency, duplicate vial, negative stock, no bulk qty for meds, auditor blocked, department isolation (RLS), no direct quantity edits, append-only history, receiving (bulk + unique unit IDs, permission), checkoff signed only as yourself | 19/19 pass |

## Manual test script (your acceptance tests)
0. Open the preview → login screen → pick your name → type your PIN (tap "Demo PINs" to see them: Admin 1111, FTO 2222, Riley 3333, Morgan 4444, Drew 5555) → Sign in. **Training mode: every sign-in resets all numbers** to fresh training data with open supply requests.
1. Dashboard is blank (by design). Inventory → Main Inventory / Station 1 / Station 2.
2. Inventory → Product catalog → five products listed.
3. Inventory → Main Inventory → **Shelf layout** → **Edit layout**.
4. **Add Section** → "Cabinet A" → Add. 5. Again → "Drawer B".
6. Drag supplies (use the ⠿ handle) into Cabinet A / Drawer B.
7. Drag one supply above another inside the same section.
8. **Save layout**; leave and come back → order is kept.
9. Tap **16g IV catheter** → **Assign Barcode** → *Photo* (iPhone camera) or *Simulate*.
(Steps 10–17 need an Administrator or Supply manager — only they can pull from the Main Closet.)
10–12. **Transfer from here** → To **M101** → Start scanning → **Scan item** → choose the
    bin (or photograph it) → press **5** → Add to transfer.
14–15. Still scanning: scan the **Zofran vial barcode** (Simulate tab → "Vial barcode: Zofran").
    Confirm the lot (earliest expiration is pre-selected), choose how many → Add → Review → Complete.
13/16. The completion screen shows "now 95 at Main Closet, 5 at M101" and the vial's lot/expiration.
17. You can't add more vials of a lot than are on hand. (With an optional unit QR label, scanning a
    vial already at M101 is refused.)
18. Close the preview, reopen → data is still there.
### Receiving & Checkoffs
R1. Receiving (as Administrator or Sam Supply) → **Add without scanning** → Nasal cannula → **50** → Add.
R2. Add Zofran → lot + expiration → 5 units → **Complete receiving** (no labels needed; optional QR labels available).
C1. Pick **Riley Medic** → Daily Checkoffs → M101 → **Start checkoff**.
C2. Count the 5 supplies (All present = par; tap − below 0 to request extra). No scanning on checkoffs.
C3. **Submit request** → choose **Request from** (Main Inventory / Station 1 / Station 2) → Submit request → popup confirms FROM → TO → **Yes, submit**. One supply request is made.
C4. Switch to Sam Supply → Daily Checkoffs → **Transfer from <closet>** or **Mark filled**.
### Manual count
M1. Sign in as **Firefighter / Paramedic** → Inventory → **Station 1** → **Manual count**.
M2. Change a number (− / + or type it) → **Save count** → **Yes, save**. The list shows the new number.
M3. Main Inventory and Station 2 also have Manual count (MICUs don't — they use the daily checkoff).
### Medication expirations
E1. Inventory → Main Inventory: Zofran shows one yellow date × 15 (its lot 10 months out is hidden); Epinephrine shows red "EXPIRED … × 5" and a plain date × 15 (~2.5 months out).
### Real vials: Receiving + expiration pop-up
1. Receiving (always Bound Tree Medical → Main Closet) → scan a vial (or Add without scanning → pick the drug). Type the expiration month/year from the label, how many, Add, Complete receiving.
2. Transfers → Station 2 → M102 → Scan drugs → scan the vial's barcode. A pop-up asks "Expiration on the label" (empty). Type month and year (the cursor jumps box to box); if the label shows a day, tap "The label shows a day too" and type it. Lot optional, Add vial. The scanner opens again for the next vial; "Same as last vial" fills the previous date.
3. A vial with a 2D code that has a date is added without the pop-up.
4. Review transfer → M102 shows those vials with the dates you entered.
5. Sign out and in: the received vials are still there.

### Monthly drug expiration audit
1. Administration → Drug expiration audit: ON (due the last day of every month). (Uncheck + Save turns it off: the MICU cards no longer show it.)
2. Daily Checkoffs: M102 card says "Monthly drug audit due <last day of month>". In the last 7 days of the month it adds "(in N days)" and a Start drug audit button.
3. The audit opens on a list of compartments (only ones with drugs). Tap Cabinet A → only Cabinet A's drugs. Scanning a drug that isn't in Cabinet A says so. "Next: Drug Box" at the bottom.
4. Scan vials → scan one Adenosine → a pop-up lists every Adenosine in that compartment. Type 03/27 → "Set all N Adenosine to Mar 31, 2027" → Edit on the last vial → type 05/27 → Done → Save. The row shows "N−1 × Exp Mar 31, 2027" and "1 × Exp May 31, 2027".
5. Finish audit → (asked if some weren't scanned) → done screen. The M102 card shows "Drug audit done … next due …".

### Expiring Drugs
1. Inventory → Main Closet: red banner "5 expiring drug vials at Main Closet" → **Expiring Drugs**.
2. Each vial is its own line, all checked. Uncheck **Select all** → Remove is greyed out. Check 2 vials → **Remove expiring drugs (2)**. 3 remain.
3. Daily Checkoffs: the M101 card shows a red "1 expiring drug" notice under "Not done today" (not tappable). Start the M101 checkoff: **Expiring Drugs 1** sits right of "Set all to All present".
4. Scroll to Zofran: a small **Remove** sits beside "EXPIRED". Tap **Set all to All present** first (Zofran 2), then tap it → **Remove expiring drugs (1)**. Zofran count drops to 1 (so 1 gets requested); the expired tag and the Expiring Drugs button disappear.

### Station par & scheduled restock
P1. Administrator → Inventory → Station 1: each supply shows "Par 20" (drugs 6), no reorder number.
P2. Administration → Scheduled restock → tick Restock request → every 14 days, starting today → Save schedule.
P3. Inventory: Station 1 and Station 2 show "Restock requested"; the requests list what's needed to reach par.
P3b. Tap **Transfer from Main Inventory** on a request → the list is already filled in → Review transfer → Complete transfer → request disappears (marked filled).
P3c. With a restock request open, do a Manual count at that station (e.g. 16g = 12) → the request now asks for 8.
P3d. Any transfer with drugs: the button reads **Continue: scan N drug vials** → the scanner opens by itself; scan vial after vial (Simulate tab: "Vial barcode (no date)", then Save vial) — it shows what's left and closes when all are done. Review stays locked until every vial is scanned. A 2D code fills in lot + expiration; a plain barcode asks you to type the date. The scanned date is saved, so the station's expiration colours use the real vial date.
P3f. Medic → M102 checkoff, Epi 0 → Submit request from Station 2 → Yes, submit → the vial scanner opens → scan both Epi → back on Daily Checkoffs: the card says **On hold** (nothing moved yet) → Station 2 shows "2 on hold for a MICU" on Epinephrine (locked — no one else can take them) → **Mark filled** moves it all. Not marked within 2 hours → request closes and the supplies stay in the closet.
P3e. Sign in as **Firefighter / Paramedic** → Daily Checkoffs → do M101's checkoff (nasal cannula 2, Epi 0, request from Station 1) → M101's card (Supply request) → **Transfer from Station 1** → Review → Complete. Back on Daily Checkoffs tap **Mark filled** (Epi was short at Station 1). Medics can't transfer out of Main Inventory or cancel requests, and don't see Station ↔ Main requests or transfers.
P4. Untick "One schedule for all station closets" → each station gets its own settings.
P5. Tick Count reminder starting today → Save → Station 1 shows "Count due" until a Manual count is saved.
R1. **Real supplies.** Sign in as Riley → Daily Checkoffs → M102: opens on 4 areas (Inside, Outside, Red Bag, Monitor); tap an area, then a compartment to check just that compartment. Items kept in several places are counted per compartment. Set all to All present, change one compartment → Submit request asks only for what's missing. Station 1, M101, M103 and Main Inventory are empty on purpose.
N1. **Narcotics (DEMO ONLY).** Sign in as Riley Medic → Narcotics → My narcotics shows the 7 M101 vials. **Transfer to another medic** → Scan vials (type `N-00071`, `N-00072`, or Simulate) → Medic receiving: Drew Medic → Riley types 3333, hand the phone to Drew, he types 5555 → Sign and transfer. Try a wrong PIN first: nothing changes.
N2. **Move between safes**: From Station 2 Safe → To M101 Safe → scan a vial → Witness: Pat Supervisor (2222) → the vial is now in M101 Safe, signed out to you.
N3. **Safes** tab → tap a safe → **Show vial labels to print** (works best on the test web page). **History** tab: every change with both signers; nothing can be edited.
N4. Sign in as Alex Admin → Narcotics → **Add vials to Main Safe** (Admin + witness) → print the new labels.
Reset anytime: Administration → Reset fictional test data (Administrator only).

## Known issues / limitations
- **Live camera scanning is blocked inside the Claude preview** (the preview runs in a
  sandbox that refuses camera access). Use **Photo** — it opens the iPhone camera, you
  take a picture, and the barcode is read from it. Live camera works when the app runs in
  a normal browser tab (local dev or future Vercel hosting).
- **Printing labels** may be blocked inside the preview; works in a normal browser tab.
- **Login is a prototype** — pick Administrator, FTO or Firefighter / Paramedic; no passwords.
  Real accounts (Supabase Auth) and administrator-granted privileges come later.
- Permissions are enforced in the app's operation layer (and in the Postgres functions,
  which are tested but not deployed). In the browser-only prototype a technically
  skilled user could bypass them — real enforcement arrives with the Supabase backend.
- Preview storage: two devices editing at the same instant → last save wins. Prototype
  storage limit ≈ 250 KB of data (thousands of transactions); Supabase removes this.
- Bulk-supply lot/expiration tracking is stored as a setting but not yet captured.
- Receiving has no purchase orders yet (no partial receipts against a PO).
- Checkoffs have no signature for now (owner decision); they're recorded under the demo user's name.
- A plain vial barcode can't tell lots apart: the app pre-selects the earliest-expiring lot and
  the user confirms it. If the wrong lot is tapped, lot counts drift until the next checkoff.
- Purchasing and Narcotics show "Not built yet" pages.
- Transferring an **expired** medication is allowed with a red warning — by design (owner decision).
- Firefighter / Paramedics cannot transfer at all (they request via Daily Checkoffs). Only
  Administrators can transfer out of the Main Closet; FTOs can transfer between other locations: Main Closet shows a lock.

### Camera lens (iPhone, GitHub test page — the Claude app blocks the live camera)
1. Open any scanner → Camera tab. Under the picture: Lens buttons; the highlighted one should be "Triple (auto close-up)" (Pro) or "Dual Wide (auto close-up)".
2. Hold a vial 3–4 inches away: the barcode should be sharp, not the background. If not, tap "Ultra Wide (close-up)" or hold farther back and tap Zoom 2×.
3. Close and reopen the scanner: the lens you picked is still highlighted.

### Drug audit round 4
1. As Riley Medic: start the audit → Cabinet A → Scan vials → scan a barcode the app doesn't know → "Which drug is this?" → tap the drug → its pop-up opens. Scan it again later: recognized at once.
2. In a drug's pop-up: "Add a vial that's here but not in the app" → type its date → Save. Finish: the unit has one more vial; Administration → Rooms / Units par is the same.
3. In Cabinet A scan a drug kept only in the Drug Box → "Go to Drug Box" → the Drug Box opens with that drug's pop-up.
4. iPhone: tapping Scan vials brings the number keyboard up; after each scan you can type the month straight away.
5. Camera tab: no Lens buttons any more.

### Records (Administration → Records)
1. As Riley Medic (M102): do a checkoff and a transfer Station 2 → M102. Administration has no Records button.
2. Sign in as Alex Admin: Administration → Records → the three tabs show the checkoff and the transfer. Open one: Print / Save as PDF and Copy for Excel work.
3. As Alex Admin, transfer something Main Closet → Station 2. Sign in as Pat Supervisor (FTO): red "1" on Administration, "1 NEW" on Records, banner "Station 2 supply room restocked". Open it → the badge goes away.

### Transfers: pick many supplies at once
1. Transfer Station 2 → M102 → Add supplies. Search "iv", tap two catheters, press + on one. Search "syringe", tap one.
2. The list never closes; the bottom button says "Add 3 supplies (N)". Press it: all three are on the transfer list.

### M101
1. Sign in as a medic on M101 → Daily Checkoffs → M101: Inside / Outside / Red Bag / Monitor, compartments like M102, "M101 Fridge".
2. Spot-check a few counts against the M101 sheet (e.g. Cabinet A Syringe 1cc par 10).
3. Administration → Rooms / Units → M102 → Supplies: each supply shows only its **par** (no on hand). Do a checkoff that finds something short and submit the request → that supply shows a blue **Transfer N** tag.

### Station 1
1. Inventory → Station 1: 171 supplies A–Z, on hand from the Station 1 report (e.g. Amiodarone 8, Par 8).
2. Supplies at 0 on hand (e.g. 3 cc Syringe no needle) show **Below par** (par 1).

### Drug audit reports
1. As Alex Admin (or the FTO), finish a drug audit → **View report** opens the saved report (Print / Save as PDF, Copy for Excel).
2. Daily Checkoffs → the MICU card's drug audit line has **View audit report**.
3. Administration → Drug expiration audit → **Audit reports** lists every finished audit, newest first.
4. As a medic none of these buttons show.
