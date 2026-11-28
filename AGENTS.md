# AGENTS.md

Project-specific guidance for AI coding agents.

<!-- ASTRYX:START -->
Astryx v0.7.17 · 174 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then tokens (var(--color-*|--spacing-*|--radius-*)). No raw hex/px. No StyleX/Tailwind compiler here — don't use xstyle/utility classes directly. Some templates use StyleX and need a compiler plugin; see `astryx docs styling-overview`.
- THEMES: palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app (`editor set <name> spacing tight`), never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page: `editor how "<ask>"` names the `set … --on <part>` line. No app yet: `astryx experimental theme preview app <dir>` makes a starter app that shows the theme. To make or change a theme (colors, fonts, corners, spacing, a look from a picture), prefer the experimental theme editor over hand-written theme files: `astryx experimental theme editor new <name> --like neutral`, then `editor set <name> <thing> <value>` or `editor how "<what you want>"`; wire it with `astryx theme add <name>`; after each change look at it with `astryx experimental theme editor show <name> --png` (takes pictures of real components) and open the PNGs it writes; a theme change is not done until you have looked at the pictures. In code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or a token.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->

## Context Window & Task-Pivot Auto-Handoff Protocol

Trigger this handoff immediately if **EITHER** condition occurs:
- **Context Threshold:** Conversation length or token usage reaches **60%** of the context window.
- **Task Pivot:** The user introduces a new feature, distinct bugfix, unrelated module, or major shift in scope after completing (or pausing) the current task.

### Execution Steps
1. **Pause** before starting the new task or continuing implementation.
2. **Update Documentation:** Finalize any active architectural specs, READMEs, or task checklists in the workspace for the current workstream.
3. **Write Handoff Artifact:** Create or overwrite `.ai/HANDOFF.md` in the project root using the schema below. Include only high-signal facts, exact file paths, active signatures, and immediate next steps—strip resolved debugging logs and filler.
4. **Automatically Start & Trigger Next Session:**
   - **Antigravity (`ConversationService`):** Use the `conversations` skill (`POST http://$ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService/CreateConversation` with `projectId` set to `$ANTIGRAVITY_PROJECT_ID` when present) and pass `"prompt": [{"text": "Read .ai/HANDOFF.md and execute Step 1."}]` (append the user's new task if triggered by a task pivot), then link the created conversation.
   - **Claude Code / Other Agents:** Spawn a fresh sub-agent or new session with `.ai/HANDOFF.md` (plus the new task on a pivot) as initial context and begin execution immediately. If the environment requires manual reset, output `[HANDOFF TRIGGERED: 60% LIMIT OR NEW TASK — SAVED TO .ai/HANDOFF.md]` and instruct the user to open a new chat with `"Read .ai/HANDOFF.md and execute Step 1."`.

### `.ai/HANDOFF.md` Schema
```markdown
# DEV SESSION HANDOFF PAYLOAD
## 1. Trigger & Scope
- **Handoff Trigger:** [60% Context Threshold / Task Pivot to: <new task>]
- **Current/Previous Goal:** [1-sentence summary of the active or just-paused task]
- **Tech Stack & Runtime:** [Languages, frameworks, versions, environment]
- **Hard Constraints:** [Linting, performance, or API contracts]
## 2. Git & Repository State
- **Branch & Commit:** `[branch]` @ `[hash]` (Clean / Dirty - list uncommitted files)
- **Active File Tree:** [Relevant paths only]
- **Modified/Created Files:** [Path + 1-line change summary]
## 3. Architecture & Decisions
- **Key Architectural Decisions (ADRs):** [Decision + rationale]
- **Schemas, Interfaces & Signatures:** [Exact types, DB schemas, endpoints, signatures]
- **Updated Documentation/Plans:** [Latest checklist or design doc state]
## 4. Active Issues & Edge Cases
- **Failing Tests / Known Bugs:** [Exact errors or failing tests]
- **Environment/Config Gotchas:** [Env vars, build flags, local services]
## 5. Immediate Next Steps
1. `[exact-file-path]` — [First code change, new task entry point, or command]
2. `[exact-file-path]` — [Second action]
3. [Exact verification/test command]
```
