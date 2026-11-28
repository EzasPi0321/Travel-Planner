# Travel Planner — Unreasonable Craft Design Log (2026-11-29)

## Checklist
- [x] Explore: 3+ directions rendered side by side (`directions.html`); one picked, with reasons
- [x] System: found, inferred, or invented, and written down as tokens
- [x] Assets: art-directed SVG map/timetable markers & route halos (no stock placeholders)
- [x] Polish: every value on purpose, concise user-voice copy, every screen size (`360`–`1920`)
- [x] Verify: captured, measured (`edges.mjs` / Playwright), and inspected frame by frame
- [x] Critique: one round by a fresh critic, fixes verified
- [x] Final pass: zero mistakes

## 1. Breadth-First Exploration
- **Concept & Narrative:** A Japan travel companion where every planned stop is a station on a live rail diagram paired with its geographic route.
- **3 Rendered Directions (`directions.html`):**
  1. **A — JR Ekiben (Warm Washi & Vermilion):** Warm cream paper `#F7F5F0`, serif display + vermilion `#C83226` seal accent. Risk: loses clinical timetable crispness in bright outdoor sun; vermilion collides with Day 2 red & error states.
  2. **B — Shinkansen Telemetry (Selected):** High-craft porcelain `#F8F9FB` / `#FFFFFF`, cobalt `#1D4ED8` primary, `2px` station-node timetable rail (anchored dots per stop + diamond hotel/flight nodes), haloed smooth route paths on the map, interactive **Day Focus** pills on the map HUD, and bidirectional **stop ↔ map pin spotlight** (hovering/focusing a stop pulses & elevates its pin and dims unrelated days). Beats A & C for outdoor legibility, daylight street-map clarity, and faithful evolution of the existing token system.
  3. **C — Night Express (Dark Cartography):** Deep `#0F172A` panel + dark tiles + luminous `#38BDF8` lines. Risk: dark map tiles obscure Tokyo street & station kanji in daylight transit use.

## 2. System Tokens (Direction B)
- **Surfaces:** `--bg: #F3F4F6`, `--panel: #F8F9FB`, `--paper: #FFFFFF`, `--soft: #ECEEF2`
- **Ink & Borders:** `--ink: #111827`, `--mute: #4B5563`, `--subtle: #5B6270` (`Lc 77.0`), `--line: rgba(17, 24, 39, 0.09)`, `--border-ctrl: rgba(17, 24, 39, 0.26)` (`Lc 31.4–32.4`)
- **Accent & Status:** `--accent: #1D4ED8`, `--ok: #007534` (`Lc 75.0`), `--err: #B91C1E`
- **Day Route Palette (Deuteranopia-safe lightness separation):**
  - Day 1 Cobalt `#1D4ED8` (`L 0.49`), Day 2 Crimson `#9F1239` (`L 0.41`), Day 3 Teal `#0D9488` (`L 0.60`), Day 4 Violet `#6D28D9` (`L 0.45`), Day 5 Amber `#B45309` (`L 0.56`)
- **Motion Principles (Disney 12):**
  - *Staging:* Focusing a day dims non-selected routes (`opacity 0.18`) and elevates the active route with a crisp white casing.
  - *Secondary Action / Follow-through:* Selecting or hovering a stop animates its timetable station node ring (`scale 1 -> 1.25`) and active map pin halo (`220ms var(--ease-out)`).
  - *Slow In / Slow Out & Interruptibility:* CSS transitions on `--ease-out: cubic-bezier(0.32, 0.72, 0, 1)` and `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`, zero transitions under `prefers-reduced-motion: reduce`.

## 3. Critique Round 1 (Fresh Critic) & Fixes Verified
- **Critic Scores:** Interaction `5.5 / 10`, Visuals & Graphics `5.0 / 10`, Average `5.25 / 10`.
- **Fixes Applied & Re-verified across `360`, `390`, `768`, `1280`, `1440`:**
  1. Replaced straight-line Euclidean segments with white-haloed quadratic Bézier arcs (`arcPoints` in `src/ui/MapView.tsx`) so outbound and return paths separate cleanly, and softened OSM tile contrast (`grayscale(0.92) contrast(0.9) brightness(1.06) opacity(0.86)`).
  2. Collapsed native `Start`/`End` date boxes behind a compact `Mon, 7 Dec – Wed, 9 Dec` toggle on `<= 820px` portrait (`src/App.tsx`, `src/styles.css`), surfacing 2 stops on `390px` phone and all 4 Day 1 stops on `768px` tablet above the fold.
  3. Distinguished unbooked fallback anchor (`S` — `Start area: Tokyo Station area`) from confirmed hotel stays (`H`).
  4. Removed badge borders from static metadata (`Ticket ...`, `Open today`, `Wait ...`), keeping pill borders strictly for interactive actions (`Lunch nearby`, `Dinner nearby`) and warnings, and formatted first leg as `10:10 -> 10:30` tabular telemetry.
  5. Added portrait safe-area padding (`paddingTopLeft: [24, 54]`, `paddingBottomRight: [24, 58]`) in `Fit` so mobile/tablet pins stay clear of `.map-hud` and the bottom sheet.
  6. Replaced the 4-way move icon (`IMove`) with a clean vertical three-dot menu glyph.

## 4. Critique Round 2 (Fresh Critic) & Fixes Verified
- **Critic Scores:** Interaction `5.0 / 10`, Visuals & Graphics `6.0 / 10`, Average `5.5 / 10`.
- **Critical Bugs & Fixes Verified (`14` test files / `94` tests passed, `0` console errors across `360`–`1440`):**
  1. **Fixed MapLibre teardown on state change:** Stabilized `onFallback` via `fallbackRef` in `src/ui/MapView.tsx` so scrubbing/hovering never recreates the MapLibre GL instance (`scrubDot` now renders reliably, inactive days stay cleanly dimmed at `0.24` / `0.16`).
  2. **Mobile/tablet safe-area map height:** Adjusted mobile portrait `.mapwrap` to `33dvh` (`src/styles.css`) + `fitBounds` padding `{ top: 48, bottom: 24, left: 28, right: 28 }` so all pins frame cleanly above the bottom sheet on `390×844` and `768×1024`.
  3. **Stronger vector cartography contrast & Chuo rail geometry:** Deepened Tokyo Bay/Sumida water (`#CFE0F5`), Imperial Palace/parks (`#DCEAD9`), and rail corridors (`#64748B`), raised ward label padding (`12`), and added `Kanda`, `Ochanomizu`, and `Yotsuya` corridor stations (`src/data/railGraph.ts`) so routes curve naturally around the Imperial Palace.
  4. **Calmed post-plan CTA dominance:** Demoted `Plan again` to `.ghost` once a trip is planned so the telemetry summary and timetable rail lead.

## 5. Critique Round 3 (Fresh Critic) & Fixes Verified
- **Critic Scores:** Interaction `6.0 / 10`, Visuals & Graphics `5.5 / 10`, Average `5.75 / 10` (pre-fix Round 3).
- **Fixes Applied & Re-verified (`14` test files / `94` tests passed, `0` console errors across `360`–`1440`):**
  1. **Active pin spotlight during timeline scrub:** Computed `activeSpot = hotPlace ?? scrubInfo?.activePlaceId` in `src/App.tsx` and mapped `displayPins` so the scrubbed stop pin glows and elevates in sync with the timetable dot.
  2. **Scrubber bottom clearance in `fitBounds`:** Reserved `{ top: 56, bottom: 96, left: 48, right: 48 }` when `scrub` is active on desktop (`src/ui/MapView.tsx`) so Day 1 pin `1` stays cleanly framed above `.scrub-bar`.
  3. **Mobile attribution & pace affordance:** Moved `.map-attr` to `bottom: 14px` on `<= 820px` portrait (`src/styles.css`) so attribution clears the sheet edge, and surfaced the active pace (`Mon, 7 Dec – Wed, 9 Dec · Balanced`) on the mobile disclosure button (`src/App.tsx`).
  4. **Button repetition & label collisions:** Converted row-level `.dir` buttons to subtle icon buttons and enabled `text-optional: true` / `text-padding: 16` on vector ward labels (`src/ui/mapStyle.ts`).

## 6. Critique Round 4 (Fresh Critic) & Fixes Verified on `main`
- **Critic Scores:** Interaction `5.5 / 10`, Visuals & Graphics `6.0 / 10`, Average `5.75 / 10` (pre-fix Round 4).
- **Fixes Applied & Re-verified (`14` test files / `94` tests passed, `0` console errors across `360`–`1440`):**
  1. **Fixed MapLibre pin transform overwrite (`pin-wrap`):** Wrapped `.pin` inside `.pin-wrap` in `src/ui/MapView.tsx` so MapLibre's `translate(...)` no longer cancels `.pin.hot` (`scale(1.28)` + outer halo) and added `.pin-callout` (`Tsukiji Outer Market`) during scrubbing/hover.
  2. **Segmented day scrubber ticks:** Added numbered stop/time ticks (`1 · 10:30` .. `4 · 15:30`) to `.scrub-bar` in `src/App.tsx` with active stop highlighting.
  3. **Removed endpoint V-spikes & formatted yen totals:** Anchored corridor `laneOffset` endpoints at station hubs (`src/plan/routeGeo.ts`) and formatted day fare totals with `.toLocaleString()` (`¥1,060` in `src/App.tsx`).
