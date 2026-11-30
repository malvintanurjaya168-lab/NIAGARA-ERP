# NIAGARA UI / Animation Architecture

**Figma is the visual source of truth. Animation must never alter the approved
layout — dimensions, spacing, colors, typography, or component positions.**
Animations only affect how elements enter, exit, or respond to interaction;
their settled visual state must remain identical to the approved design.

## Technology ownership

| Concern | Owner | Notes |
|---|---|---|
| UI primitives (button, card, dialog, table, …) | shadcn/ui (source in `src/components/ui/`) | Customized to NIAGARA theme via `globals.css` tokens; never import default-styled variants that change appearance |
| React component-state animation (entrance, exit, hover, press, layout-preserving transitions) | Motion (`motion/react`) | Primary engine for anything tied to React state/props |
| Decorative SVG / timeline / ambient effects | Anime.js (`animejs` v4) | Scoped via `createScope()`; never touches the same element Motion or CSS animates |
| Simple hover / transition effects | CSS | Cheap, declarative, GPU-friendly |

## Component inventory

### Motion foundation — `src/components/motion/`

- `page-transition.tsx` — route-level entrance used inside `AppShell`.
- `stagger.tsx` — `StaggerGroup` / `StaggerItem` for card grids (dashboard).
- `animated-number.tsx` — count-up for metric values (dashboard cards).
- `fade-in.tsx` — generic subtle entrance wrapper (`opacity` + `y`, ~220 ms,
  ease `[0.22, 1, 0.36, 1]`).
- `welcome-intro.tsx` — one-time-per-tab-session branded splash (see below).
- `login-ambient.tsx` — decorative ambient layers for the Login page.
- `shell-ambient.tsx` — shared authenticated-app backdrop (see below).

### Theme — `src/components/theme/theme-toggle.tsx`

- Backed by `next-themes` (`ThemeProvider` in `src/components/providers.tsx`,
  `attribute="class"`, `enableSystem={false}`, default `light`). Preference
  persists in `localStorage["theme"]` and is applied to `<html>` by an
  inline script before hydration — no flash of the wrong theme, and the
  choice carries from the login screen into the authenticated app.
- `.dark` token set lives alongside `:root` in `globals.css`; the
  `@custom-variant dark` keeps `dark:` utilities working.
- `ThemeToggle` renders in the login right panel and in the app `Topbar`
  (all roles/pages). It is a keyboard-focusable icon button with a dynamic
  `aria-label`, `title`, and `sr-only` active-theme text; the icon swaps
  Sun/Moon via a mounted-guard (`useSyncExternalStore`) so there is no
  hydration mismatch.
- **Transition:** on toggle, `theme-animating` is added to `<html>` for
  ~320 ms; a scoped CSS rule cross-fades `background-color`, `border-color`,
  `color`, `fill`, `stroke`, and `box-shadow` only — never layout
  properties, so no shifts or flicker. Under `prefers-reduced-motion` the
  class is never added and the swap is instant.

### Authenticated shell ambient — `src/components/motion/shell-ambient.tsx`

A **constellation network** on a single `<canvas>`, mounted once in
`AppShell` (fixed, `-z-10`, `pointer-events-none`, `aria-hidden`) so every
module page and role inherits it — no per-route code. The canvas engine
is the shared **`ConstellationField`** (`constellation-field.tsx`),
parameterized by `variant` (`"app"` here, `"login"` on the login page);
this wrapper only adds the soft radial gradient wash.

**Stacking (critical):** `AppShell`'s root carries `isolate`, creating a
stacking context. Without it, the `-z-10` layer escapes to the root
context and can paint behind the body's opaque `bg-background`, making the
effect invisible. With `isolate`, the layer paints above the body
background but below all shell content.

- ~52–85 nodes (26–42 on mobile), area-scaled; each drifts slowly on its
  own vector plus a sinusoidal wander, wraps at edges.
- Connections: each node links to its nearest ≤3 neighbors within
  `LINK_DIST` (135 px); line alpha fades with distance — constellations
  form and dissolve organically instead of a static mesh.
- ~14% of nodes are larger "anchors" with a soft outer glow and slight
  twinkle.
- Colors come from a light/dark palette swapped by a `MutationObserver`
  on `<html class>` (teal family on light, mint on dark).
- A faint static two-stop radial (`--primary` at 5–7%) sits behind the
  canvas for depth — no continuous gradient animation.
- DPR capped at 1.5; rendering pauses while `document.hidden`; under
  `prefers-reduced-motion` a single static frame is drawn and no rAF loop
  runs. All observers/RAF are cleaned up on unmount.

### Login page — `src/app/login/page.tsx`

Split-screen layout is unchanged. The ambient system is **unified at the
`<main>` root** — not per-panel:

- **`LoginWaveField`** (`login-ambient.tsx`): ONE `fixed inset-0` SVG with a
  single `viewBox 0 0 1600 900` (`xMidYMid slice`), so wave paths cross the
  left/right panel boundary with no seam, restart, or clip. **11 layers** —
  3 filled silhouettes, 7 stroked crests, 1 translucent ribbon — painted
  with a horizontal `linearGradient` whose stops are the `--wave-c0..c3`
  CSS vars (mint over the dark brand panel → deep teal in light mode /
  bright mint in dark mode over the right panel). Each path runs its own
  Anime.js timeline (drift ±45–90 units X, ±5–14 Y; 5.8–15 s; alternating
  directions) inside one managed `createScope`, reverted on unmount.
- **`BubbleField`** (`bubble-field.tsx`): a full-viewport `<canvas>` with
  ~40–56 area-scaled bubbles (14–30 on mobile). Bubbles rise/sink slowly,
  sway sinusoidally, pulse ±7%, wrap smoothly at edges, and carry a
  translucent body + luminous edge + highlight on larger ones. Colors
  adapt to light/dark via a `MutationObserver` on `<html class>`.
- **`LoginConstellation`** (`login-ambient.tsx` → `ConstellationField`
  `variant="login"`): a second full-viewport constellation canvas at
  `z-[3]` — above panel surfaces/ambient light, below waves (z-5),
  bubbles (z-6) and content (z-10). ~35–55 nodes desktop / ~18–30 mobile,
  `LINK_DIST` 150 px, same drift/twinkle/theme-palette engine as the app
  shell.
- **Panel decorations retained:** left `aurora` + `surface-grid` +
  `AmbientGlow` + `AmbientPanelLight` (two broad radial light sources
  drifting on 16s/21s CSS loops with `mix-blend-mode: screen` and
  opacity breathing, clipped to the panel, static under reduced-motion);
  right `AmbientGlow` + masked `surface-grid`. All decorative layers are
  `pointer-events-none`, `aria-hidden`, and sit below the `z-10`
  foreground wrappers (constellation z-3, waves z-5, bubbles z-6).
- **Readability mask:** the wave SVG wraps all paths in a vertical
  `linearGradient` mask (full strength at top/bottom, ~0.3–0.38 through
  the headline/card band) plus ~25% base-opacity reduction — waves stay
  continuous and animated but recede behind text.
- **Theme toggle:** `ThemeToggle` sits at the top-right of the right panel
  (`absolute right-4 top-4 z-20`), visible on all breakpoints.

### First-paint intro gate — `src/app/layout.tsx` + `welcome-intro.tsx`

The intro must be visible from the **first painted frame** — no flash of
the destination page. Architecture:

- A **raw inline `<script>`** (NOT `next/script` — its `beforeInteractive`
  serializes inline code into the RSC payload and only runs at hydration,
  which was the actual cause of the flash) sits at the top of `<body>` and
  synchronously reads `sessionStorage["niagara:intro-seen"]`, setting
  `data-intro="pending"|"done"` on `<html>` before body content paints.
- CSS gate in `globals.css`: `pending` → `#niagara-splash` (static SSR
  brand splash, z-150) visible and `#niagara-page` `visibility:hidden`;
  `done`/unset → page visible, splash hidden (fail-open if JS is off).
- `WelcomeIntro` plays its Anime.js sequence over the splash, then flips
  `data-intro="done"` at the start of the exit fade — the page reveals
  underneath the fading overlay (crossfade, no remount).
- Policy unchanged: once per tab session via `sessionStorage`; storage
  failure → `pending` (intro shows, never blocks).

### Welcome intro — `src/components/motion/welcome-intro.tsx`

Mounted once in the root layout (`src/app/layout.tsx`) inside `Providers`,
so it renders on top of whatever the router resolved — the destination page
is already mounted underneath and is never remounted or gated.

- **Session policy:** `sessionStorage["niagara:intro-seen"]` is read/written
  only inside `useEffect` (no SSR access, no hydration mismatch). The intro
  plays once per browser tab session — internal navigation and refreshes in
  the same tab skip it; a new tab plays it again. If storage is unavailable
  the intro still plays once.
- **Sequence (~2.1 s):** Stage 1 logo-mark reveal (opacity/scale) → Stage 2
  `NIAGARA` wordmark + `ENTERPRISE RESOURCE PLANNING` subtitle → Stage 3
  `Menyiapkan ruang kerja…` message with an indeterminate teal sweep bar →
  Stage 4 whole-overlay fade-out (480 ms). No fake progress percentages.
- **Anime.js ownership:** all intro motion (logo, wordmark, subtitle, wave
  drift, sweep, exit fade) runs inside managed Anime.js animations whose
  `revert()` handlers run on unmount/cleanup.
- **Reduced motion:** a static brand is shown for ~350 ms then a 220 ms fade.
  Users are never trapped behind the animation.
- **No interference:** does not touch Auth.js cookies/session, does not gate
  rendering, and exits purely visually.

## Animation conventions

- Durations: entrances 160–260 ms, dialogs 160–220 ms, ambient loops ≥ 8 s.
- Easing: smooth expo/quart curves (e.g. `[0.22, 1, 0.36, 1]`); never bouncy
  for ERP content.
- Animate only `opacity` and `transform` (and `filter` sparingly). Never
  animate layout properties (width/height/margin/padding) continuously.
- Press feedback: `scale: 0.98` max, ≤ 120 ms.
- Stagger delays stay small and are capped — large tables/lists get at most
  a single container-level entrance, never per-cell animation.
- One owner per element: Motion XOR Anime.js XOR CSS. Scoping Anime.js with
  `createScope({ root })` + `scope.revert()` guarantees cleanup on unmount.
- All decorative layers: `pointer-events-none`, `aria-hidden`, behind
  content, `z-index` below interactive elements.

## Reduced-motion policy

- Motion: `useReducedMotion()` → render static (`initial={false}`).
- Anime.js: guard with `matchMedia("(prefers-reduced-motion: reduce)")` and
  skip looped/ambient timelines; one-shot fades allowed.
- CSS: the global `prefers-reduced-motion` block in `globals.css` already
  kills transitions/animations; ambient keyframes are additionally disabled
  explicitly.
- The welcome intro collapses to a brief static splash under reduced motion.

## Performance guidelines

- Prefer transform/opacity; avoid animating `box-shadow`, `filter: blur`,
  or large `background` gradients continuously.
- Ambient animations run on dedicated `pointer-events-none` layers and use
  `will-change` only where needed.
- No WebGL/canvas. No animation loops on hidden tabs beyond browser-native
  rAF throttling.
- No `Math.random()` in render paths — use deterministic values to avoid
  hydration mismatches.
- Anime.js effects are decorative-only; business values (totals, hashes,
  quantities) are never animated continuously.

## Adding animations in the future

1. Confirm the change does not alter any rendered geometry or style.
2. Prefer Motion for state-driven UI; reach for Anime.js only for SVG or
   timeline-based decoration inside a dedicated scoped container.
3. Wrap entrances in `FadeIn`/`StaggerItem` rather than hand-rolling values.
4. Always gate loops and decorative motion behind reduced-motion checks.
5. Verify at desktop (1616×928, 1440×900), laptop (1366×768), tablet (768px),
   and mobile (390×844) that settled layout is pixel-identical to baseline.
