# Testing

## Automated tests (all passing as of 2026-12-04)
| Command | What it checks | Result |
|---|---|---|
| `npm test` | 18 unit tests of the business rules: seed data, layout save/permissions, bin-barcode transfer, negative-inventory and duplicate-request blocking, medication unit identity, all-or-nothing transfers, adjustments need a reason, archiving, barcode uniqueness, GS1 parsing | 19/19 pass |
| `npm run test:e2e` | Phase 1 acceptance tests 1–18 in real headless Chromium, including real mouse drag-and-drop, reload persistence, phone layout and dark mode. Screenshots → `tests/screenshots/` | 17/17 checks pass |
| `npm run test:db` | Supabase schema on a throwaway Postgres 16: atomic transfer, 95/5 result, vial identity kept, idempotency, duplicate vial, negative stock, no bulk qty for meds, auditor blocked, department isolation (RLS), no direct quantity edits, append-only history | 14/14 pass |

## Manual test script (your acceptance tests)
1. Open the preview → Dashboard shows six location cards.
2. Inventory → five products listed.
3. Dashboard → Main Closet → **Edit layout**.
4. **Add Section** → "Cabinet A" → Add. 5. Again → "Drawer B".
6. Drag supplies (use the ⠿ handle) into Cabinet A / Drawer B.
7. Drag one supply above another inside the same section.
8. **Save layout**; leave and come back → order is kept.
9. Tap **16g IV catheter** → **Assign Barcode** → *Photo* (iPhone camera) or *Simulate*.
(Steps 10–17 need an Administrator or Supply manager — only they can pull from the Main Closet.)
10–12. **Transfer from here** → To **M101** → Start scanning → **Scan item** → choose the
    bin (or photograph it) → press **5** → Add to transfer.
14–15. Still scanning: choose a **Zofran unit** (Simulate tab, or photograph its QR label
    from Main Closet → Zofran → Label) → Done scanning → Review → Complete transfer.
13/16. The completion screen shows "now 95 at Main Closet, 5 at M101" and the vial's lot/expiration.
17. **Another Main Closet → M101** → scan the same vial → refused ("is at M101").
18. Close the preview, reopen → data is still there.
Reset anytime: Administration → Reset fictional test data (Administrator only).

## Known issues / limitations
- **Live camera scanning is blocked inside the Claude preview** (the preview runs in a
  sandbox that refuses camera access). Use **Photo** — it opens the iPhone camera, you
  take a picture, and the barcode is read from it. Live camera works when the app runs in
  a normal browser tab (local dev or future Vercel hosting).
- **Printing labels** may be blocked inside the preview; works in a normal browser tab.
- **No real login yet** — the "Demo user" picker switches between fictional employees so
  you can test role permissions. Real authentication is Phase 2 (Supabase Auth).
- Permissions are enforced in the app's operation layer (and in the Postgres functions,
  which are tested but not deployed). In the browser-only prototype a technically
  skilled user could bypass them — real enforcement arrives with the Supabase backend.
- Preview storage: two devices editing at the same instant → last save wins. Prototype
  storage limit ≈ 250 KB of data (thousands of transactions); Supabase removes this.
- Bulk-supply lot/expiration tracking is stored as a setting but not yet captured
  (arrives with Receiving in Phase 2).
- Receiving, Daily Checkoffs, Purchasing, Narcotics show "Not built yet" pages.
- Transferring an **expired** medication is allowed with a red warning — by design (owner decision).
- Only Supply managers / Administrators can transfer out of the Main Closet. To test as a
  paramedic, pick "Riley Medic" in the Demo user menu: Main Closet shows a lock.
