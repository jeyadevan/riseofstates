# Resume on Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a page refresh, the player is back in the match, campaign map, or campaign battle they were in.

**Architecture:**
- A per-tab resume record lives in `sessionStorage`, holding the full save text: a match save, or a campaign save, with its battle if one is being fought.
- `src/ui/resume.ts` owns the record and decides what the app opens at start-up.
- `GameView` writes the record every 30 s and when the page is hidden.
- `CampaignScreen` writes it at each stop on the map.
- Quitting, or a game that is over, clears it.

**Tech Stack:** React, TypeScript strict, Vitest (node environment; tests stub storage with a Map, as `tests/campaign-storage.test.ts` does).

**Spec:** `docs/superpowers/specs/2026-12-11-resume-on-refresh-design.md`

## Global Constraints

- The resume record lives in `sessionStorage`, under the key `rise-of-states/resume`. It never touches the `localStorage` save slots.
- The autosave runs every 30 s, and on `pagehide` and on `visibilitychange` to hidden.
- Quit to the menu, a decided match, and a campaign that is over each clear the record.
- `?demo`, `?battle` and `?campaign` links ignore the record and never write one.
- Storage failures are swallowed. Nothing is shown to the player.
- `src` and `tests` use LF line endings. Never run Prettier with defaults.
- Gates: tsc for both projects, lint, the full vitest suite, and the build.

## Review Focus

1. **A broken or old record** (bad JSON, a save from a newer version, a damaged campaign save): the app opens the start screen, clears the record, and nothing crashes. Pinned in Task 1.
2. **A refresh on the victory screen:** the record was cleared when the game was decided, so the start screen opens. Pinned in Task 1 (`keepResume`).
3. **A campaign refreshed in mid-battle:** the battle and the campaign both come back, and finishing the battle returns to the campaign. Checked in the browser in Task 3.
4. **Dev links with a stale record:** the dev link wins. Pinned in Task 1.
5. **Storage that throws** (private mode, full): there is no error, and the game plays on. Pinned in Task 1.

---

### Task 1: The resume record and the start-up choice

**Files:**
- Create: `src/ui/resume.ts`
- Test: `tests/resume.test.ts`

**Interfaces:**
- Produces:
  - `type ResumeRecord = { kind: 'match'; save: string } | { kind: 'campaign'; save: string }`
  - `writeResume(r: ResumeRecord): void`, `readResume(): ResumeRecord | null`, `clearResume(): void`. All three use `sessionStorage` and swallow errors.
  - `type Opening = { kind: 'match'; session: Session } | { kind: 'campaign'; c: Campaign; battle: Session | null }`
  - `resumeOpening(search: string): Opening | null`. This returns null when `search` has `demo`, `battle` or `campaign`, when there is no record, or when the record fails to load. A failed load also clears the record. It uses `loadGame` and `loadCampaignFile`.
  - `keepResume(winner: number): boolean`, which is `winner < 0` (the match is still being played).

- [ ] **Step 1: Write the tests** in `tests/resume.test.ts`, with a Map-backed `sessionStorage` stub installed in `beforeEach` and deleted in `afterEach`:
  - `a match comes back from its record`: use `new Session(matchSetup-like setup)`, run a few ticks, and `writeResume({ kind: 'match', save: saveGame(s) })`. `resumeOpening('')` has `kind: 'match'`, and `hashWorld` of its session equals that of `s`.
  - `a campaign comes back, with its battle if one was being fought`: write a campaign save from `newCampaign(...)`, and expect `{ kind: 'campaign', battle: null }`, with the same `round`. Do the same with a pending battle from the setup in `tests/campaign-save.test.ts` (`pendingCampaign` pattern) and `saveCampaign(c, saveGame(battle))`, and expect `battle` to be non-null.
  - `dev links ignore the record`: with a record written, `resumeOpening('?demo=air')`, `('?battle=3')` and `('?campaign=2')` are all null, and the record is still there.
  - `a broken record opens the start screen and is cleared`: write `{ kind: 'match', save: 'nonsense' }`, then expect `resumeOpening('')` to be null and `readResume()` to be null. Do the same for unparsable JSON in the key.
  - `quitting clears the record`: after `clearResume()`, `readResume()` is null.
  - `storage that throws is no error`: use a stub whose `setItem` and `getItem` throw. `writeResume`, `readResume` and `clearResume` do not throw, and `resumeOpening('')` is null.
  - `a decided match keeps no record`: `keepResume(-1)` is true, and `keepResume(0)` and `keepResume(1)` are false.
- [ ] **Step 2: Run them.** `node scripts/vitest.mjs run tests/resume.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement `src/ui/resume.ts`.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: "Resume on refresh: the per-tab resume record".

---

### Task 2: Wiring into the app

**Files:**
- Modify: `src/ui/App.tsx`
  - Initial state: when `resumeOpening(window.location.search)` is non-null, open it. A match opens as `{ kind: 'game', start: session, demo: null, id: 0 }`. A campaign opens through `beginCampaign(c, battle !== null)`, as `campaign()` does.
  - Both `onQuit` handlers and `onNew` call `clearResume()`.
- Modify: `src/ui/GameView.tsx`
  - An effect on `game`, skipped when `demo` is set, does an `autosave()` every 30 s and on `pagehide` and on `visibilitychange` to hidden.
  - `autosave()` reads the game's victory winner (`game.world.victory.winner`).
  - When `!keepResume(winner)`: with campaign hooks it does nothing (the campaign decides when the battle returns), and otherwise it calls `clearResume()`.
  - Otherwise, with campaign hooks it calls `campaign.resume(game.saveText())`. Without them it calls `writeResume({ kind: 'match', save: game.saveText() })`.
  - The effect removes its listeners and interval on cleanup.
- Modify: `src/ui/GameView.tsx` `CampaignBattleHooks`: add `resume: (battle: string) => void`.
- Modify: `src/ui/CampaignScreen.tsx`
  - It passes `resume: (b) => writeResume({ kind: 'campaign', save: saveCampaign(c, b) })`.
  - At each stop on the map (wherever `autosaveCampaign(c)` runs, and when a fight ends back to the map), it writes `{ kind: 'campaign', save: saveCampaign(c) }` while `c.outcome === 'playing'`, and calls `clearResume()` once the campaign is over.
  - Its menu's quit goes through `onQuit`, which App clears.
- Test: there is no React DOM test environment. The wiring is covered by Task 1's functions and checked in a real browser in Task 3. Add one unit test only if a helper is extracted. Ledger this as a ruling if no test is added.

- [ ] **Step 1: Implement the wiring.**
- [ ] **Step 2: Run the gates** (tsc ×2, lint, `node scripts/vitest.mjs run`, build). Expected: all clean.
- [ ] **Step 3: Commit.** Message: "Resume on refresh: the app reopens the game the tab was in".

---

### Task 3: Check it in the browser

**Files:** none. This task is verification only, using the headless CDP script `C:/Users/subha/AppData/Local/Temp/claude/s/607980423380/scratchpad/cdp/shots.mjs`, or an equivalent CDP script, against the user's dev server at `http://localhost:5173`.

- [ ] **Step 1: A match.** Start a match from the start screen and let it run more than 30 s (or trigger `visibilitychange`). Reload. Expected: the game view is open (a canvas and the HUD, with no start menu), and the match clock is near where it was.
- [ ] **Step 2: Quit, then reload.** Expected: the start screen.
- [ ] **Step 3: The campaign map.** Open `/`, start a new World Campaign from its tab, end a turn, and reload. Expected: the campaign map, on the same turn.
- [ ] **Step 4: A campaign battle,** if one can be reached quickly. Otherwise ledger it as checked by Task 1's tests only. Reload during the battle. Expected: the battle opens, and the campaign follows when it ends.
- [ ] **Step 5: Record the results in the ledger.**
