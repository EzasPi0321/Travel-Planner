# DEV SESSION HANDOFF PAYLOAD
## 1. Trigger & Scope
- **Handoff Trigger:** 60% Context Threshold / Session Handoff Protocol
- **Current/Previous Goal:** Completed Astryx UI control & Lucide icon integration, mobile touch-target fixes (`>= 44x44px`), and cross-platform browser verification; repository is now on `main` @ `2077cec` with React 19 + `@astryxdesign/core@0.7.17` installed.
- **Tech Stack & Runtime:** Windows (PowerShell), Node.js, TypeScript `5.6.3`, React `19.1.10`, React DOM `19.1.10`, Vite `5.4.11`, Vitest `2.1.8`, `@astryxdesign/core@0.7.17`, `@astryxdesign/theme-neutral@0.7.17`, `@astryxdesign/cli@0.7.17`, `@stylexjs/stylex@0.19.0`, `lucide-react@^1.83.0`, `maplibre-gl@^6.20.0`, `react-leaflet@5.0.0`, `zod@4.6.7`, `tsx@^4.23.15`.
- **Hard Constraints:**
  - Follow `AGENTS.md` Astryx rules (`import "@astryxdesign/core/reset.css"` and `"@astryxdesign/core/astryx.css"` in entry, prefer Astryx components/tokens over raw `<div>`/hex/px, run `npx astryx doctor --built <dir>` before delivering builds).
  - Windows sandbox rules: run `npm install`, `git commit`/`push`, and Playwright/browser-reachable dev servers with `BypassSandbox: true`; run `npm run build`, `npm run typecheck`, and `npm test` in sandbox first.

## 2. Git & Repository State
- **Branch & Commit:** `main` @ `2077cec` (`Make a friend's new place land: their colour on the pin, a toast, the map moves to it`) — Clean working tree prior to writing `.ai/HANDOFF.md`.
- **Active File Tree:**
  - `src/` (app, UI components, planning engine, collaboration, features, search, import)
  - `server/` (shared trip server & tests)
  - `mobile/` (Expo/React Native TypeScript workspace)
  - `desktop/` (`desktop/launcher.mjs`)
  - `docs/`, `mockups/`, `public/`, `verify/`
  - `AGENTS.md`, `GEMINI.md`, `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`
- **Modified/Created Files:**
  - `.ai/HANDOFF.md` — Created session handoff payload for clean continuation.

## 3. Architecture & Decisions
- **Key Architectural Decisions (ADRs):**
  - Repository upgraded to React `19.1.10` + `react-leaflet@5.0.0` + `@astryxdesign/core@0.7.17` + `@astryxdesign/theme-neutral@0.7.17` + `@stylexjs/stylex@0.19.0` (commit `2077cec`).
  - `AGENTS.md` and `GEMINI.md` enforce Astryx v0.7.17 workflow (`npx astryx build`, `npx astryx template`, `npx astryx component`, `npx astryx doctor --built <dir>`).
  - Mobile touch targets (`@media (max-width: 820px) and (orientation: portrait), (pointer: coarse)`) require `>= 44x44px` hit areas and zero horizontal overflow across `1440x900` (Desktop), `390x844` (iOS), and `412x915` (Android).
- **Schemas, Interfaces & Signatures:**
  - Scripts in `package.json`: `dev`, `build` (`tsc -b && vite build`), `preview`, `server`, `friends`, `desktop`, `test` (`vitest run`), `typecheck` (`tsc -b`).
- **Updated Documentation/Plans:**
  - `AGENTS.md` and `GEMINI.md` contain active Astryx v0.7.17 guidance.

## 4. Active Issues & Edge Cases
- **Failing Tests / Known Bugs:** None observed in this handoff check; run `npm run typecheck`, `npm run build`, and `npm test` at the start of the next session if making code changes.
- **Environment/Config Gotchas:**
  - PowerShell 5.1 does not support `&&` in `run_command`; chain commands with `; if ($LASTEXITCODE -eq 0) { ... }`.
  - `rg` is not installed in PATH; use PowerShell `Select-String`.

## 5. Immediate Next Steps
1. `package.json` / `src/` — Review the user's next task request against `main` @ `2077cec` and `AGENTS.md` Astryx v0.7.17 conventions.
2. `npm run typecheck; if ($LASTEXITCODE -eq 0) { npm run build }; if ($LASTEXITCODE -eq 0) { npm test }` — Run baseline verification before/after edits.
3. `npx astryx doctor --built dist` — Validate Astryx build compliance before delivering UI changes.
