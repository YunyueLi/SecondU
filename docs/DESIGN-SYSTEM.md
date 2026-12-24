# SecondU Visual Design System

SecondU pairs official `@openai/apps-sdk-ui` functional components and accessibility primitives with a unified **Monochrome Optical Liquid Glass & Quiet Editorial** visual specification. Every desktop and mobile screen consumes the shared tokens defined in `src/design-system/tokens.css` and `src/design-system/continuity.css`.

## 1. Design Principles

1. **Quiet Editorial Content, Luminous Floating Chrome**: Reading and thinking surfaces stay calm, borderless, and airy. Interactive navigation, controls, top capsules, and floating docks lift above content as translucent optical glass pills with crisp specular rims.
2. **De-boxified Hierarchy**: Avoid stacking 1px rectangular borders around every card or list section. Establish hierarchy through generous whitespace, tonal surface steps (`--hither-glass-card`), typography scale/weight contrast, and subtle hairline dividers (`--hither-sep`).
3. **True Dual-Theme Parity**: Light mode renders luminous cool-paper glass with crisp white specular top rims; Dark mode renders deep obsidian glass with refined top specular highlights — never simple color inversion and never neon/green dashboard gimmicks.
4. **Fluid Tactile Continuity**: All overlays, popovers, view transitions, and segmented lenses share `--ease-continuity` (`cubic-bezier(0.32, 0.72, 0, 1)`) and `--hither-spring` (`cubic-bezier(0.22, 1.28, 0.36, 1)`), honoring `prefers-reduced-motion` and `[data-motion="reduced"]`.

## 2. Five-Layer Surface Architecture

| Layer | Purpose | Key Tokens |
| --- | --- | --- |
| **0. Ambient Frame** | Desktop shell backdrop behind floating panels | `--hither-desktop`, `--hither-desktop-glow-1`, `--hither-desktop-glow-2` |
| **1. Architectural Panels** | Floating rounded sidebar (`22px`) & main workspace canvas (`22px`) | `--hither-glass-sidebar`, `--hither-canvas-solid`, `--hither-glass-rim`, `--hither-shadow-panel` |
| **2. Editorial Surface** | Borderless recessed cards, active rows, callouts | `--hither-glass-card`, `--hither-glass-rim-soft`, `--hither-tx-active-bg`, `--hither-tx-active-rim` |
| **3. Floating Glass Chrome** | Full-capsule (`9999px`) topbar pills, action clusters, audio player dock, composer | `--hither-glass-pill`, `--hither-glass-player`, `--hither-glass-rim`, `--hither-shadow-pill`, `--hither-shadow-player` |
| **4. Modals & Popovers** | Solid-legible dialogs & high-blur floating menus/popovers | `--hither-canvas-solid` (dialogs), `--hither-glass-pop` (menus/popovers), `--hither-shadow-pop` |

## 3. Core Component Patterns

- **Travelling-Lens Segmented Controls**: Full-capsule track (`border-radius: 9999px`, `--hither-seg-track`) with a GPU-composited sliding glass lens (`--hither-seg-lens`, `--hither-shadow-lens`) animated via `useSlidingIndicator`, unified globally with `@openai/apps-sdk-ui`'s `--segmented-control-*` tokens.
- **Tahoe Floating Split Islands**: On desktop (`>= 861px`), two-pane immersive workspaces (`voice-timeline`, `conversations`) render as independent `22px` floating islands (`--hither-glass-sidebar` + `--hither-canvas-solid`) separated by `12px` of ambient desktop backdrop rather than box-in-box vertical borders.
- **Optical Micro-Interactions**: Floating glass controls carry cursor-tracking Fresnel edge sheen (`.lg-surface` via `liquidGlassSheen.ts`), popovers unfold blur-to-sharp from their trigger origin, and the audio scrubber swells into a `32×18px` refractive glass lens while dragging.
- **SDK Dark-Mode Obsidian Parity**: `tokens.css` captures the full `@openai/apps-sdk-ui` semantic & gray ramp (`--gray-0..1000`, `--color-surface*`, `--color-background-primary-soft*`, `--input-*`, `--switch-*`, `--segmented-control-*`) onto a single cool obsidian (`#0d0d11`) / crystal alabaster (`#fcfcfe`) monochrome palette so native primitives never clash with glass chrome.
- **Concentric Geometry & 4-Weight Typography**: Stick to a 5-step concentric radius scale (`22px` canvas, `20px` dialog, `16px` panel/card, `10px` control/row, `9999px` pill) and 4 font weights (`400`, `500`, `600`, `700`) for clean PingFang SC / SF Pro alignment, `-0.025em` to `-0.032em` heading tracking, `1.75–1.85` prose line height, `font-variant-numeric: tabular-nums`, and flex spacing instead of middot chains.
- **Immersive Multi-Width Contract**: Immersive workspaces (`conversations`, `voice-timeline`, `relationships`, `agents`) fill 100% of `.app-workspace` cleanly across `1720px`, `1440px`, `1024px`, `700px`, and `375px`, collapsing gracefully to edge-to-edge drill-down sheets on narrow screens with a single inline header.

## 4. Dual Surface Modes & Native Apple Platform Adaptation

SecondU ships two complete, switchable surface modes controlled by `surfaceStyle` in **Settings → Appearance** (`document.documentElement.dataset.surface`):

1. **`liquid-glass` (液态玻璃 — Default)**: Web/Electron Optical Liquid Glass craft inspired by macOS 26 Tahoe (ambient light backdrop, `22px` floating twin islands, translucent glass pills/player/composer, cursor-tracking `.lg-surface` sheen, swell-to-lens scrubber, blur-to-sharp popovers).
2. **`classic` (经典简约)**: Preserves SecondU's original flat quiet-studio aesthetic (`src/design-system/classic-surface.css`) — zero backdrop blur, flat neutral frame, `16px` solid canvas with crisp `1px` hairline splits, and clean `10px` inline controls. Ideal on macOS 15 (Sequoia), Windows/Linux, or when preferring maximum crispness without glass translucency.

### Native macOS 26 (Tahoe) Liquid Glass Integration (`data-native-glass`)

SecondU bridges Electron directly to Apple's native macOS 26 `NSGlassEffectView` via `desktop/native/native_glass.mm` and `desktop/native-glass.cjs`:

- On **macOS 26+ (Tahoe)** in `liquid-glass` surface mode, Electron mounts `NSGlassEffectView` (`NSGlassEffectViewStyleRegular` with subtle light/dark adaptive frost tint) beneath the transparent `WebContentsView` for both the main desktop window and the `22px` menu bar tray popover, setting `data-native-glass="ns-glass"`. `src/design-system/native-glass.css` then cedes the outer window frame, `18px` floating sidebar island, and split-pane gaps to live system refraction while keeping editorial reading surfaces crisp and Radix popovers deeply blurred.
- On **macOS 15 (Sequoia)**, Windows, Linux, browsers, or whenever the user selects `classic` surface mode, `data-native-glass` falls back cleanly to `"none"` (restoring an opaque window backing and legacy `vibrancy: 'popover'` for the macOS 15 menu bar tray) without breaking visual coherence or requiring an app restart.
- `native_glass.mm` resolves `NSGlassEffectView` dynamically at runtime via `NSClassFromString`, so packaging compiles cleanly on both macOS 15 and macOS 26 SDKs while keeping `LSMinimumSystemVersion` at `13.0`.
