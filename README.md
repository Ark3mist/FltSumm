# FltSumm — EFB Post-Flight OOOI & Fuel Logger

**FltSumm** is a 100% client-side, offline-first Progressive Web Application (HTML5, Vanilla CSS, Vanilla JS) purpose-built for airline pilots on iPads / Electronic Flight Bags (EFBs) to parse Operational Flight Plans (OFPs), record and validate UTC OOOI times, log IATA delay codes, reconcile fuel burn, and export formal single-page Flight Log PDFs.

---

## Key Capabilities

- **Allowances (ROST 0H):** per roster month, Productivity Allowance = actual duty hours of every operating/positioning flight duty × the grade rate (C2-P Captain RM240/h, C1-P First Officer RM130/h, D2-P RM130/h, D1-P RM105/h; OBS-only duties unpaid), plus layover meals from duty end to the next report at the station's regional rates (Daily Allowance effective 26 Feb 2024; breakfast 0701–0900, lunch 1201–1400, dinner 1901–2100 station local time). Grade and whole-window / any-overlap meal rule are in Settings → Roster Rules; unmapped countries ask for a region once per station. Block hours above 80 in the month earn an additional PA by the minute (Table 3.1(2): C2-P RM95/h, C1-P/D2-P/D1-P RM75/h) on the month's total actual block. Rates live in `allowances.js`.

- **Five-Tab EFB Workflow:** `1 OFP` (parse) → `2 Flight` (**Flight Time PA card** with airport names, block time and est. landing; **Crew & POB** — PIC name / S/N / licence, FO name / S/N, ICC name, crew + pax with automatic POB; then Flight Identification) → `3 OOOI & Fuel` → `4 Summary` (readiness check, Close Flight, Export) → `5 Settings` (standard taxi-out/in time and taxi fuel, saved on-device). PIC name is read from the OFP; **New Sector** asks whether to keep the PIC, FO and ICC.
- **Planned OOOI & Fuel (grey PLAN boxes):** after an OFP parse, OUT = STD, OFF = OUT + taxi-out, ON = OFF + flight time, IN = ON + taxi-in; Off-Chocks fuel = OFP block, Takeoff = block − taxi-out fuel, Landing = takeoff − OFP trip, On-Chocks = landing − taxi-in fuel. Planned values ripple forward as actuals are typed; tap **PLAN ✓** to confirm one as flown.
- **Delay Highlighting:** a late OUT (vs STD) or IN (vs STA) turns the box pink; tap it to pick the IATA delay reason. On-time or early actuals turn green.
- **Settings Recalculate the Plan:** changing taxi time or fuel recalculates every grey PLAN box; boxes holding entered/confirmed values are kept and the Settings status says so. **↺ Reset times / fuel to plan** returns a section to PLAN mode; unlocking a closed sector restores values that were still planned at close.
- **Airport Names for the PA:** departure / arrival ICAO codes resolve to full airport names (e.g. WMKK → Kuala Lumpur International Airport) on the Flight tab, from a bundled offline table of ~5,800 airports built from [OurAirports](https://ourairports.com/data/) public-domain data. Regenerate with `tools/build_airports.py`.
- **Clear Cache (Settings):** shows the cached app version and clears the offline copy of the app, then reloads the latest version from the web. Sector data, history and settings are kept; warns when offline.
- **Bottom Tab Bar & Jump-to-Item:** tabs sit at the bottom of the screen for thumb reach; every outstanding item on the Summary tab (and in the Close Flight error banner) is a tappable row that jumps to and flashes the field.
- **ASR / FTL Commander's Discretion:** tick boxes (with optional reference) on the Summary tab; printed on the PDF log only when raised.

- **Device Sync (SETT 5F, `sync.js`, optional):** keeps closed flights, rosters and preferences the same across devices through the user's own private GitHub repository. One file, encrypted on the device (PBKDF2-SHA256, AES-256-GCM); three-way merge per item; crew names off by default; the open flight is not synced. The access key and encryption key stay in this browser's IndexedDB.
- **Monthly Roster (ROST tab, `roster.js`):** upload the roster PDF (ROST 0A or the OFP intake). All times are converted from station local time to UTC offline (IANA zones, DST-aware). Duties are cross-checked against the roster footer. `738…` / `B738…` items and duties with no airport pair count as ground duty (rules in SETT 5E).
  - Closed History sectors replace the roster times as you fly (your log > company actual > plan). A difference from the company actual above 5 min is flagged, never overwritten.
  - The ROST 0D timeline marks Early starts (report 0500–0659), Night duties (any part 0200–0459) and Late finishes (end 0100–0159) on the report station's local time. A standalone copy for other apps is in [`extras/roster-timeline`](./extras/roster-timeline/README.md).
  - ROST 0E shows rolling 7/14/28-day duty and 28-day flying against OM-A limits. SETT 5A can fill cumulative hours from Roster + History.
  - **Load duty from the roster:** ROST 0A shows the next duty. One tap loads the whole pairing (every day until back at base) into the Duty Day strip, with STD/STA in UTC and LT and the report time. Any future duty in ROST 0B has its own Load button. The strip shows "ROSTER • unconfirmed" until the Crew Trip Report is uploaded. That report confirms the duty: crew is added, report and STD/STA changes are listed, and entered times, fuel and OFPs are kept.
  - **Month summary (ROST 0G):** roster vs final duty, block, sectors and duties for the month, plus rolling peaks, tightest FDP margin, shortest rest, a per-duty table and crew flown with. It updates as flights close. Copy text or export PDF (crew names in the PDF only when SETT 5E allows them).
  - Crew Trip Reports attach deck and cabin crew names to rostered sectors. ROST 0F lists who you have flown with (sectors and duties, by staff number). Only parsed names are kept. Colleagues' names are left out of History Share unless SETT 5E allows them.
- **Zero Backend / Privacy-First:** Runs entirely on-device in the browser. All active inputs and archived flight logs remain in `localStorage` on your EFB.
- **Offline-First PWA (`manifest.json` + `sw.js`):** Precaches the core application shell and opportunistically caches `pdf.js` and `jsPDF` so the app runs seamlessly in flight Deck Airplane Mode.
- **Instant Keystroke Persistence:** Every keystroke, unit toggle, and delay selection auto-saves to `localStorage` so accidental page refreshes never lose cockpit data.
- **Flight package analysis (OFP 1A–1F, `briefing.js` + `briefing_ui.js`):** upload the full LIDO package PDF (OFP, weather, NOTAM). Every text page is read and checked on the device by fixed rules, with no server and no AI call.
  - 1A ranked threats, 1B departure / destination / alternate weather at your own times, 1C SIGMETs against the route with a map, 1D NOTAM and INTAM sorted by effect on this flight, 1E fuel build-up with a suggested floor, 1F diversion options and minimum-fuel gates.
  - Actual OUT / OFF times move every weather and NOTAM window. Thresholds are screening values, not operating minima.
  - Chart pages (pictures) are not read and are listed by page number. Anything that fails to parse is stated in 1A. Lines with a device passcode or password are masked. The newest 6 packages stay in this browser's IndexedDB; they are not synced or shared.
- **Flexible OFP Parser (`parser.js`):**
  - Supports **Paste Raw Text** and **Client-Side PDF Upload** (LIDO, Jeppesen, Sabre, ICAO ATS `(FPL-...` strips, and LIDO-style company OFPs with a `MH 180/27Nov26/1340/KUL-MAA` page header and `WMKK/KUL 1340 UTC` DEP/DEST block).
  - Extracts Date (UTC), Flight Number, Departure/Arrival ICAO, Aircraft Registration, STD, STA, and Planned Block/Trip Fuel.
  - Visually distinguishes `OFP Auto` vs `Manual Req` fields while keeping every field unlocked for pilot edits.
- **Strict 24h UTC OOOI & Midnight (`00:00Z`) Rollover:**
  - `NOW (UTC)` one-tap capture buttons + rapid 4-digit entry (`1425` &rarr; `14:25`).
  - Automatic Block Time (`IN - OUT`) and Flight Time (`ON - OFF`) calculations across `00:00Z` midnight boundaries, paired with chronological sequence warnings.
  - Dynamic Departure (`OUT > STD`) and Arrival (`IN > STA`) delay detection with grouped **IATA AHM 730 Delay Codes** and remarks.
- **Fuel Burn Reconciliation (`KG` / `LBS`):**
  - Calculates Taxi Fuel, Flight Burn (Trip), Total Block Fuel Used, and OFP Trip variance, flagging invalid fuel progressions (`Takeoff > Off-Chocks` or `On-Chocks > Takeoff`).
- **Close Flight, History Drawer & Formal PDF Export:**
  - Validates required fields and triggered delay reasons, locks the sector with an **Unlock to Edit** override, archives to **Flight History** (with JSON Export/Import backup), and generates `YYYY-MM-DD_[FLIGHT_NO]_[DEP]-[ARR].pdf` via `jsPDF` (with an automatic `@media print` single-page stylesheet fallback when completely offline).

---

## Repository Structure

```text
FltSumm/
├── index.html      # Semantic EFB UI layout & @media print fallback sheet
├── styles.css      # High-contrast Cockpit Dark Mode (default) + Day Mode CSS
├── app.js          # Core state, tabs, settings, auto-save, OOOI/delay/fuel validation, History & PDF export
├── airports.js     # Offline ICAO → airport name table (OurAirports, public domain)
├── briefing.js     # Flight package engine: weather, SIGMET, NOTAM, fuel rules (no DOM)
├── briefing_ui.js  # OFP 1A–1F panels for the package
├── parser.js       # Isolated OFP regex rules (LIDO, Jeppesen, Sabre, ICAO FPL) + PDF reader
├── roster.js       # Monthly roster parser, LT→UTC, roster/History merge, rolling limits, crew log (ROST tab)
├── extras/roster-timeline/  # Standalone month timeline (Early / Night / Late highlights) for reuse in other apps
├── manifest.json   # Web App Manifest for iPad/EFB Home Screen installation
├── sw.js           # Offline-first Service Worker cache
├── icon.svg        # Scalable EFB app icon
└── README.md       # Deployment & customization guide
```

---

## Deploying to GitHub Pages

Because FltSumm uses relative asset paths (`./`) and zero build steps, it deploys directly from your repository branch:

1. Push all files to the `main` branch of your GitHub repository:
   ```bash
   git add .
   git commit -m "Initial release of FltSumm EFB web app"
   git push -u origin main
   ```
2. Open your repository on GitHub and navigate to **Settings &rarr; Pages**.
3. Under **Build and deployment**:
   - **Source:** Select **Deploy from a branch**.
   - **Branch:** Select `main` and `/ (root)`, then click **Save**.
4. Wait ~60 seconds for GitHub Actions to publish your site at:
   `https://<your-username>.github.io/<repository-name>/`

---

## Installing on an iPad / EFB for Offline Cockpit Use

1. While connected to Wi-Fi/cellular, open your deployed GitHub Pages URL in **Safari** on your iPad.
2. Wait 2–3 seconds for the header badge to show `Online / Cached` (this caches both the app shell and CDN PDF libraries in the Service Worker).
3. Tap the **Share** icon in Safari and choose **Add to Home Screen**.
4. Launch **FltSumm** from your iPad Home Screen — it opens full-screen (`standalone` mode) without browser toolbars and works 100% offline in Airplane Mode.

---

## Customizing OFP Regex Patterns (`parser.js`)

Airline flight plan layouts vary across operators. All extraction expressions are isolated inside `OFP_PATTERNS` in [`parser.js`](./parser.js):

- Add an operator-specific regex to the top of any array (`flightNumber`, `date`, `routePair`, `registration`, `std`, `sta`, `plannedBlockFuel`, `plannedTripFuel`) — patterns are evaluated in priority order.
- Test changes locally by pasting a raw company OFP into **Section A: Parse OFP** and clicking **Parse & Auto-Fill Fields**.

---

## Running Locally

Serve the directory with any static HTTP server (required for Service Worker registration):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.
