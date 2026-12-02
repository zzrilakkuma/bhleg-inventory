# Micro Animations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add framer-motion micro animations to shared UI (Sheet, Chip, Amount), the fund-v2 ledger list and the home page, respecting reduced-motion.

**Architecture:** Central motion constants live in a pure `lib/motion.ts` (unit-testable with the project's `node --test` runner). A client `MotionProvider` wraps the app in `MotionConfig reducedMotion="user"`. Components in `app/fund-v2/ui.tsx` get animation internally so every page using them benefits without call-site changes.

**Tech Stack:** Next.js 16 App Router, React 19, framer-motion ^12 (already installed), Tailwind v4, `node --experimental-strip-types --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-micro-animations-design.md`

## Global Constraints

- Work on branch `micro-animations` (from `main`). Do not touch or commit `scripts/import/write.ts`, `scripts/import/write.test.ts`, `next.config.ts`, `supabase/.temp/*`, `.obsidian/*` — they hold unrelated uncommitted changes.
- UI animation durations 150–250ms; the `Amount` number tween is the one exception at ~400ms.
- Honour `prefers-reduced-motion`: transforms via `MotionConfig reducedMotion="user"`; imperative tweens must check `useReducedMotion()` themselves.
- No visual restyling: colours, borders, layout stay as they are.
- Animations never block input (no `pointer-events: none` waits, no awaiting animations before navigation/close).
- `lib/motion.ts` must not import `framer-motion` at runtime (only `import type`), so `npm test` can load it.

## Review Focus

1. **Reduced motion on Amount** — `MotionConfig` does not affect imperative `animate()` calls; with reduced motion on, Amount must jump straight to the new value. (Task 3 checks `useReducedMotion()`.)
2. **Amount changes mid-tween** — a second change while tweening must continue from the currently displayed number, not jump back to the old value, and must end exactly on the final integer. (Task 3: stop previous control; round each frame; final frame sets exact value.)
3. **Amount colour crossing zero** — colour (red for negative) follows the *target* value, not intermediate frames, so it doesn't flicker. (Task 3.)
4. **List replay** — filtering by Chip, searching, "載入更早…" and data refresh after edits must not re-run the staggered entrance; only the first render of the list animates. (Task 4.)
5. **Sheet exit while reopening / Escape during exit** — Escape listener only active while `open`; reopening during exit shows the sheet normally. (Task 2.)

---

### Task 1: Motion constants + global reduced-motion provider

**Files:**
- Create: `lib/motion.ts`
- Create: `lib/motion.test.ts`
- Create: `app/motion-provider.tsx`
- Modify: `app/layout.tsx` (wrap `{children}` with `<MotionProvider>`)

**Interfaces:**
- Produces (in `lib/motion.ts`):
  - `export const DURATION = { fast: 0.15, base: 0.2, slow: 0.25, number: 0.4 } as const`
  - `export const EASE_OUT = [0.22, 1, 0.36, 1] as const`
  - `export const SPRING_PRESS = { type: 'spring', stiffness: 500, damping: 30 } as const` (tune by feel)
  - `export const TAP_SCALE = 0.97`
  - `export const STAGGER_STEP = 0.03`, `export const STAGGER_MAX_ITEMS = 12`
  - `export function staggerDelay(index: number): number` — `min(index, STAGGER_MAX_ITEMS) * STAGGER_STEP`, negative index → 0
- Produces: `app/motion-provider.tsx` default export `MotionProvider({ children })` (`"use client"`, renders `<MotionConfig reducedMotion="user">`).

- [ ] **Step 1: Write failing tests** in `lib/motion.test.ts` (use `node:test` + `node:assert/strict`, matching `lib/fund.test.ts` style):

```ts
test('staggerDelay grows by STAGGER_STEP', () => {
  assert.equal(staggerDelay(0), 0);
  assert.equal(staggerDelay(1), 0.03);
});
test('staggerDelay caps at STAGGER_MAX_ITEMS', () => {
  assert.equal(staggerDelay(50), staggerDelay(STAGGER_MAX_ITEMS));
});
test('staggerDelay clamps negatives to 0', () => {
  assert.equal(staggerDelay(-3), 0);
});
```

- [ ] **Step 2:** Run `npm test` → new tests FAIL (module not found).
- [ ] **Step 3:** Implement `lib/motion.ts` per Interfaces. Round `staggerDelay` result to avoid float noise (e.g. `Math.round(x * 1000) / 1000`) so `0.03` compares exactly.
- [ ] **Step 4:** Run `npm test` → all pass (existing 194 + new).
- [ ] **Step 5:** Create `app/motion-provider.tsx`; in `app/layout.tsx` wrap `{children}` (keep `<Toaster>` outside or inside — either is fine).
- [ ] **Step 6:** Run `npx tsc --noEmit` → exit 0.
- [ ] **Step 7: Commit** — `feat(motion): shared motion constants and reduced-motion provider`

---

### Task 2: Animated `Sheet`

**Files:**
- Modify: `app/fund-v2/ui.tsx` (`Sheet`)

**Interfaces:**
- Consumes: `DURATION`, `EASE_OUT` from `@/lib/motion`.
- Produces: `Sheet` with unchanged props `{ open, onClose, title?, 'aria-label'?, children }` — call sites in `app/fund-v2/record/ExpenseSheets.tsx` untouched.

- [ ] **Step 1:** Replace `if (!open) return null` with `<AnimatePresence>{open && (...)}</AnimatePresence>`.
  - Backdrop `motion.div`: opacity 0 → 1, exit 0, `DURATION.base`.
  - Dialog `motion.div` (keeps `role="dialog"`, `aria-modal`, classes): mobile `y: '100%' → 0`; desktop (`min-width: 768px`) `opacity 0, scale 0.96 → 1`. Detect desktop with a small `useIsDesktop()` hook in the same file using `matchMedia('(min-width: 768px)')` + change listener; default `false` on first render. Duration `DURATION.slow`, `EASE_OUT`; exit reverses with `DURATION.base`.
  - Escape `useEffect` stays keyed on `open` (inactive during exit).
- [ ] **Step 2:** `npx tsc --noEmit` → exit 0.
- [ ] **Step 3: Manual check** (dev server, as accountant, `/fund-v2/record` → open 放棄請款 / 小組彙整 sheet): slides up on mobile width, fades/scales on desktop; backdrop click, 關閉, Escape all close with exit animation; quickly reopening during exit shows the sheet.
- [ ] **Step 4: Commit** — `feat(fund-v2): animate Sheet open/close`

---

### Task 3: `Chip` press/selection and `Amount` number tween

**Files:**
- Modify: `app/fund-v2/ui.tsx` (`Chip`, `Amount`)

**Interfaces:**
- Consumes: `SPRING_PRESS`, `TAP_SCALE`, `DURATION`, `EASE_OUT` from `@/lib/motion`.
- Produces: `Chip` and `Amount` with unchanged props.

- [ ] **Step 1: Chip** → `motion.button` with `whileTap={{ scale: TAP_SCALE }}` and `transition={SPRING_PRESS}`. When `on` flips from false to true, play a brief confirm pulse (`animate={{ scale: [1, 1.06, 1] }}` over `DURATION.base`, triggered only on the false→true transition — e.g. key the animation off a ref of the previous `on`; no pulse on first mount).
- [ ] **Step 2: Amount** → keep `<span>` markup and classes; display value held in state:
  - First mount: display `value` directly, no tween.
  - On `value` change: if `useReducedMotion()` is true, set display to `value` immediately. Otherwise stop any running control, then `animate(currentDisplayed, value, { duration: DURATION.number, ease: EASE_OUT, onUpdate: v => setDisplay(Math.round(v)), onComplete: () => setDisplay(value) })` (imperative `animate` from `framer-motion`); stop on unmount.
  - Colour class uses `value` (target), text uses `fmtAmount(display)`.
- [ ] **Step 3:** `npx tsc --noEmit` and `npm test` → pass.
- [ ] **Step 4: Manual check:** `/fund-v2` ledger — tap category Chips (spring press, pulse on select, none on initial load); BalanceCard shows final numbers immediately on load (no count-up from 0). To see a tween, change data (e.g. record an expense and return, or toggle a value in React devtools) — number rolls to new value; with macOS "Reduce motion" on, it jumps.
- [ ] **Step 5: Commit** — `feat(fund-v2): spring press on Chip and rolling Amount`

---

### Task 4: Staggered ledger rows (first render only)

**Files:**
- Modify: `app/fund-v2/ledger/LedgerList.tsx`

**Interfaces:**
- Consumes: `staggerDelay`, `DURATION`, `EASE_OUT` from `@/lib/motion`.

- [ ] **Step 1:** Keep a ref `introDone` (false on mount, set true in an effect after first render with rows). Number rows by a running index across groups. Each row wrapper `<div key={r.id}>` becomes `motion.div` with `initial={introDone.current ? false : { opacity: 0, y: 4 }}`, `animate={{ opacity: 1, y: 0 }}`, `transition={{ duration: DURATION.base, ease: EASE_OUT, delay: staggerDelay(index) }}`. Group date headers animate the same way using the index of their first row. Do not wrap `sticky` header in a transform that breaks stickiness — animate opacity only on the header.
  - Note: if `rows` is empty on first render (loading), the intro should play on the first render that has rows; set `introDone` only once `rows.length > 0`.
- [ ] **Step 2:** `npx tsc --noEmit` → exit 0.
- [ ] **Step 3: Manual check:** load `/fund-v2` → rows cascade in (≤ ~0.4s total); switch Chip filter, type in search, press 載入更早…, expand a row → nothing replays; sticky date headers still stick.
- [ ] **Step 4: Commit** — `feat(fund-v2): staggered ledger entrance`

---

### Task 5: Home page press + entrance

**Files:**
- Modify: `app/page.tsx`

**Interfaces:**
- Consumes: `SPRING_PRESS`, `TAP_SCALE`, `staggerDelay`, `DURATION`, `EASE_OUT` from `@/lib/motion`.

- [ ] **Step 1:** `const MotionLink = motion.create(Link)`. Replace the six `Link` cards (RECORD_IN, RECORD_OUT, 查看庫存, 最近記錄, 公基金 流水帳, 公基金 V2) and the 管理員後台 link with `MotionLink`, adding `whileTap={{ scale: TAP_SCALE }}` + `transition={SPRING_PRESS}`; remove `active:scale-[0.98]` from their classes (keep everything else). Keep `transition-all` only if it doesn't fight the transform — swap to `transition-colors` to avoid CSS/JS transform conflict.
- [ ] **Step 2:** Make the main blocks (title, user bar, record buttons, grid, fund links, admin) `motion.div`s that fade + rise in with `staggerDelay(i)` on mount. The loading/not-logged-in states stay as they are.
- [ ] **Step 3:** `npx tsc --noEmit` → exit 0.
- [ ] **Step 4: Manual check:** `/` cascades in once; tapping cards gives a springy press and still navigates immediately; glow/hover styles unchanged.
- [ ] **Step 5: Commit** — `feat(home): spring press and entrance cascade`

---

### Task 6: Full verification

- [ ] **Step 1:** `npm test` → all pass.
- [ ] **Step 2:** `npx tsc --noEmit` → exit 0.
- [ ] **Step 3:** `npm run build` → exit 0.
- [ ] **Step 4:** `npm run lint` on changed files → no new errors.
- [ ] **Step 5:** Browser pass with macOS "Reduce motion" ON: home, ledger, Sheet, Amount all appear instantly with no movement.

## Notes for the implementer

- Shared `Card` is never clickable in the codebase today, so it gets no tap animation (spec said "可點時").
- Legacy `/fund` `app/fund/ui.tsx` has no Sheet/Chip/Amount equivalents; per spec it is skipped.
