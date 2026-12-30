# Class Memory Design System

> Status: Active design specification  
> Version: 1.1  
> Last reviewed: 2026-12-31  
> Project: Class Memory  
> Stack: React, TypeScript, Vite  
> Repository: https://github.com/2407734521m-lgtm/qznb

This document defines the shared visual and interaction language for Class Memory. It is an implementation reference for developers and AI coding agents. It describes how the product should look and behave; it does not authorize unrelated functional changes.

## 1. Product design direction

Class Memory is a multi-area web ecosystem. Its surfaces have different jobs and may use different visual treatments. The system is **cohesive, not monochromatic**.

The public-facing site uses a white-first, minimal foundation. Messaging, administration, music playback and the Dock may use their own carefully defined surface treatments. Each area should feel purpose-built while retaining shared rules for typography, spacing, interaction quality, accessibility and motion.

### Design principles

1. **Function before ornament.** Every visual effect must support hierarchy, feedback, orientation or comprehension.
2. **Minimal, not empty.** Remove repetition and clutter without hiding useful information or weakening navigation.
3. **Multiple themes, one system.** White is the default public-site canvas, not a requirement that every surface be white.
4. **Consistent behavior.** Buttons, inputs, menus, dialogs, loading states and feedback should behave predictably.
5. **Mobile is a first-class target.** Layouts must work on narrow Android and iOS viewports, including safe areas and touch input.
6. **Preserve the product.** A visual refactor must not silently remove features, change permissions, alter data contracts or change navigation behavior.
7. **No generic AI styling.** Avoid gratuitous gradients, arbitrary pastel cards, decorative blobs, excessive pill controls and repeated icon-card grids.

## 2. Reference basis and evidence

### Project references

- Live site inspected: https://qianzhi.pw
- Repository overview: https://github.com/2407734521m-lgtm/qznb
- Design-reference collection: https://github.com/VoltAgent/awesome-design-md
- Apple reference: https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/apple/DESIGN.md
- Intercom reference: https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/intercom/DESIGN.md
- Linear reference: https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/linear.app/DESIGN.md
- Notion reference: https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/notion/DESIGN.md

The reference projects are pattern sources, not visual identities to copy. Borrow Apple’s whitespace and typographic restraint, Intercom’s conversational information hierarchy, Linear’s precise component states and density, and Notion’s content organization. Do not import their brand colors, proprietary fonts or complete page compositions.

### Live-site inspection notes

The public homepage was fetched on 2026-11-15 and returned HTTP 200. The inspected page structure included a site header, primary navigation, introductory hero, shortcut links, latest-post feed, announcements area, sign-in call-to-action and footer. The repository README identifies React, TypeScript and Vite as the frontend stack, with Supabase services for application data and authentication.

The live extraction surfaced legacy brand labels and a brown accent in the current guest-page markup. Treat those as observations of the captured page, **not approved product positioning or required design tokens**. Do not use legacy archive/classroom wording as a design premise.

The page’s HTML/DOM and automated branding extraction were inspected. A screenshot was requested, but its image pixels could not be independently reviewed in this capture. Exact current CSS values, spacing measurements, hover states and all responsive breakpoints have therefore not been certified. Token values in §3.1 and §3.3 are no longer proposals: they were decided as final values on 2026-12-31 (see §12) and match `src/styles-ios26-tokens.css`. Other numerical values in this document remain proposed until verified against the actual source styles and browser rendering.

## 3. Shared foundations

### 3.1 Color roles

Use semantic tokens rather than hard-coded colors inside components. These values are final (decided 2026-12-31, see §12) and match the definitions in `src/styles-ios26-tokens.css`. Area-specific themes may override surface and accent tokens.

| Token | Final value | Role |
|---|---|---|
| `--qz-bg` | `#FFFFFF` | Default public-site canvas |
| `--qz-surface` | `#FFFFFF` | Standard content surface |
| `--qz-surface-soft` | `#F6F7F9` | Quiet secondary surface |
| `--qz-surface-raised` | `#F0F2F5` | Hover / selected neutral |
| `--qz-ink` | `#202733` | Primary text |
| `--qz-ink-secondary` | `#555D68` | Secondary text |
| `--qz-muted` | `#737D8B` | Supporting text |
| `--qz-faint` | `#9AA2AD` | Faint text |
| `--qz-line` | `#E7EAEE` | Standard divider and border |
| `--qz-line-strong` | `#D9DEE5` | Emphasized border |
| `--qz-accent` | `#526B8C` | Slate-blue accent / primary action |
| `--qz-accent-soft` | `#EEF2F7` | Accent tint surface |
| `--qz-accent-red` | `#B0404F` | Brand accent (seal red) |
| `--qz-focus` | `#4776B8` | Focus indicator |
| `--qz-success` | `#23845B` | Success state |
| `--qz-warning` | `#A96F19` | Warning state |
| `--qz-danger` | `#BD5D68` | Error / destructive state |

Notes:

- `--qz-accent-red` (seal red, `#B0404F`) is the brand accent: delete/destructive emphasis, selected states and labels. It is a different role from `--qz-danger` (status), even though the hues are close. Do not merge them.
- The 2026-11-15 proposal names `--qz-canvas`, `--qz-surface-subtle`, `--qz-surface-hover`, `--qz-ink-muted`, `--qz-border`, `--qz-border-strong`, `--qz-action` and `--qz-action-hover` were never implemented (zero references in code) and are retired; do not reintroduce them. Primary actions use `--qz-accent`; main-site dialog primary buttons keep the user-confirmed warm-orange gradient exception in the gradient decision below.

Color rules:

- The public site defaults to white with restrained neutral supporting surfaces.
- Color is allowed where it conveys brand, feature identity, status, media atmosphere or interaction state.
- Do not force every page, panel or component onto a white surface.
- Do not introduce a site-wide saturated blue/green palette or a global decorative gradient.
- Do not use success, warning or danger colors as decoration.
- Check text and icon contrast against every area theme.

### Gradient decision (2026-12-20 consistency remediation, P2-3)

- Decorative multi-stop gradients are out. Controls, bubbles and buttons use
  flat solid colors from the token table above.
- Private messaging: sent bubbles use a flat restrained blue tint
  (`#1f7ef2` on white text); the send button is flat `#2b7de9`. Received
  bubbles stay quiet gray. No gradient on bubbles or the send button.
- Exceptions, each with a named reason (do not copy them elsewhere):
  - Main-site dialog primary buttons keep the user-confirmed warm-orange
    gradient `linear-gradient(135deg,#de8f3e,#bf671f)` (user confirmed
    2026-12-08: 「就这样，不用改了」).
  - Photo legibility scrims (e.g. hero overlay `linear-gradient(90deg,#10182873,transparent 70%)`)
    are functional, not decorative.
  - Near-white surface shading (`#fff` → `#edf3fc` range) on cards and
    sheets is the retained quiet-surface treatment, not a color gradient.
  - Theme-preview dots show the two user-chosen theme colors; they are a
    preview swatch, not decoration.
- Glass (`backdrop-filter: blur`) belongs only to floating layers (dock,
  dialogs, composer overlays). A parent and its child must never both
  blur: the chat context overlay/sheet already force `backdrop-filter: none`.
  Audit new blur usage against this rule; do not add blur to message content.

### 3.2 Typography

Use the existing system stack unless repository inspection confirms an already licensed and consistently loaded typeface:

```css
font-family:
  -apple-system,
  BlinkMacSystemFont,
  "Segoe UI",
  "Noto Sans SC",
  "PingFang SC",
  "Microsoft YaHei",
  sans-serif;
```

| Role | Desktop target | Weight | Use |
|---|---:|---:|---|
| Display | 36–44px | 600 | Major page introduction |
| H1 | 30–34px | 600 | Main page title |
| H2 | 23–26px | 600 | Section title |
| H3 | 19–21px | 600 | Card / panel title |
| Body | 14–16px | 400 | Main reading |
| Supporting | 13–14px | 400 | Metadata and descriptions |
| Caption | 12px minimum where practical | 400 | Secondary metadata |

Use comfortable line-height: approximately 1.15–1.25 for headings and 1.45–1.65 for body text. Scale display and heading sizes down on narrow screens. Do not use tiny text to force more content into a component.

### 3.3 Spacing, geometry and elevation

Use a 4px base rhythm:

- 4px: icon/text micro-gap
- 8px: compact control spacing
- 12px: related inline content
- 16px: standard component padding
- 24px: card groups and section spacing
- 32px: major content grouping
- 48px: large section separation

Radius scale (final, decided 2026-12-31; tokens `--qz-radius-sm/md/lg` in `src/styles-ios26-tokens.css`):

- 9px (`--qz-radius-sm`): compact inputs and utility controls
- 14px (`--qz-radius-md`): standard cards and menus
- 18px (`--qz-radius-lg`): larger panels and media cards
- Full pill: only for chips, compact status markers or controls whose shape benefits from it

Use borders before shadows. Shadows should be soft, shallow and reserved for floating layers that need separation. Avoid stacking several shadows or wrapping every item in a card.

## 4. Area-specific visual systems

These are coordinated sub-systems, not unrelated themes. They share typography, spacing, focus behavior, accessibility and component state conventions.

### 4.1 Main site: home, feed, daily, confession wall and announcements

- Default canvas: white.
- Secondary panels: very light neutral surfaces.
- Primary text: charcoal; metadata uses muted neutral text.
- Keep page hierarchy clear: page title, concise description, content and relevant actions.
- Feed items should prioritize author, timestamp, visibility, content and interaction counts.
- Avoid turning every shortcut into a large decorative card. Use compact, purposeful navigation patterns.
- Guest restrictions and login prompts must be understandable and visually secondary to the content.
- Empty states should explain what is absent and offer a relevant next action without inventing engagement metrics.
- Preserve the existing navigation destinations and guest/member permissions.

### 4.2 Member profiles and social interactions

- Prioritize identity, profile information, posts and relationships.
- Separate primary profile actions from secondary settings.
- Use consistent metadata, privacy labels and status markers.
- Anonymous content must remain visually distinguishable without exposing private identity.
- Use restrained accents for interaction states; never rely on color alone to communicate privacy or account status.

### 4.3 Private messaging

Messaging is a specialized conversational interface.

- Conversation canvas may use a subtle cool neutral rather than pure white.
- Received bubbles use a quiet gray surface; sent bubbles may use a restrained blue-tinted surface.
- Keep message text readable and bubbles compact, with consistent max-width and spacing.
- Distinguish delivery, read, typing, online, voice-call and attachment states clearly.
- Long-press menus, dialogs, input controls and media previews must use the site’s custom interaction components.
- Wallpaper selection must visibly apply to the conversation surface and preserve sufficient text contrast.
- Avoid excessive blur on message content. Glass treatment belongs to floating controls or explicitly designed overlays, not every bubble.
- Preserve conversation, read-state and realtime behavior.

### 4.4 Administration

The admin interface is a professional management workspace, not a marketing landing page.

- Use a neutral canvas and a clear distinction between navigation, workspace, panels and detail views.
- Support denser tables and forms without reducing text below comfortable sizes.
- Use consistent status badges, filter controls, empty states, confirmation dialogs and destructive-action styling.
- Keep high-priority account/security states visually explicit and accessible.
- Prefer custom in-app dialogs, menus and selectors over browser-native prompts.
- Do not let admin-only visual changes leak into ordinary member pages.

### 4.5 Music space

Music may use a distinct dark, immersive visual system.

- Proposed base surfaces: near-black charcoal and layered dark gray, not pure black everywhere.
- Use high-contrast text and clearly differentiated playback controls.
- Album art may influence local artwork presentation, but must not redefine global site colors.
- Playback progress, volume, queue, active track and unavailable metadata need clear states.
- Motion should support playback state and beat/level visualization without distracting from controls.
- Keep the music space’s theme scoped to its own route and components.

### 4.7 Dock

The Dock is a dedicated navigation surface and may use a floating translucent/glass treatment.

- The Dock stays light: the active implementation is the light liquid-glass `FloatingDock` (`qz-floating-dock`). Its material and color change only with explicit user approval.
- The dark mobile Dock is retired, not paused: the legacy `.tabbar` dark capsule had no render site (nothing in the app renders a `tabbar` element) and its rules in `src/styles.css` were deleted on 2026-12-31. Do not reintroduce a dark Dock.
- Keep its icon, label, active and pressed states coherent with the overall system.
- Distinguish it from a browser-native bottom bar.
- Ensure it remains usable on narrow screens and does not obscure page content.
- Apply area-specific surface and blur tokens rather than globally changing page backgrounds.
- The Dock may be iterated as a component; changes should be deliberate and reviewed in context rather than inherited accidentally from unrelated page styling.

## 5. Component standards

### Buttons

Define primary, secondary, tertiary and destructive variants. Each must have default, hover, pressed, disabled and focus states. Keep labels action-oriented. Avoid duplicate buttons that trigger the same action in the same visual group.

### Cards and panels

Use cards only when grouping improves comprehension. Prefer a clean surface, a subtle border and consistent padding. Do not place cards inside cards without a clear hierarchy. Interactive cards need an unmistakable hover and focus treatment.

### Inputs and selectors

Use persistent labels, clear validation, sensible input heights and visible focus states. Use in-app selectors and dialogs; do not introduce browser-native prompt, confirm, alert or native-select UI as a shortcut.

### Dialogs, menus and toasts

Use a consistent overlay layer, focus management, escape behavior where appropriate, and clear close/cancel actions. Destructive actions require an explicit, understandable confirmation. Toasts should be brief and must not be the only place an important error is explained.

### Icons and assets

Use one coherent icon family and consistent stroke weight. Avoid mixing emoji, unrelated icon packs and hand-drawn symbols within the same navigation group. Use supplied project assets where appropriate and verify licensing before adding third-party assets.

## 6. Motion and feedback

Motion communicates a state transition; it is not decoration.

Suggested starting ranges (tune through device testing):

| Interaction | Duration |
|---|---:|
| Button press / hover | 120–180ms |
| Small menu | 160–220ms |
| Dialog | 180–260ms |
| Page / panel transition | 200–320ms |

Use easing that starts promptly and settles smoothly. Avoid overshoot that makes controls feel unstable, long sequences that delay use, continuous animation without informational value, and layout shifts that move content unexpectedly.

Support `prefers-reduced-motion`. Reduced-motion mode should retain state clarity while minimizing translation, scaling and looping effects.

## 7. Responsive behavior

- Build mobile-first and verify narrow Android and iOS widths.
- Respect `env(safe-area-inset-*)` where fixed or floating UI approaches screen edges.
- Prevent horizontal overflow and clipped controls.
- Reflow desktop columns into readable mobile sections; do not merely shrink them.
- Keep touch targets comfortably usable (aim for approximately 44px where practical).
- Ensure dialogs fit within the visible viewport and remain scrollable when necessary.
- Validate both portrait and landscape for media-related interfaces.
- Desktop layouts should use deliberate content widths instead of stretching every text region across the full screen.

Responsive breakpoints should follow actual content constraints and the existing project conventions; do not introduce arbitrary competing breakpoint systems.

## 8. Accessibility and resilience

- Maintain adequate contrast in every theme and state.
- Provide keyboard-visible focus and semantic control labels.
- Give icon-only controls accessible names.
- Do not communicate status through color alone.
- Preserve text zoom and avoid fixed heights that clip translated or enlarged content.
- Handle loading, empty, error, offline and permission-denied states.
- Ensure important actions remain discoverable without hover or gesture-only interaction.

## 9. Design guardrails for AI and contributors

Before changing a page or component:

1. Read this document and identify the relevant area-specific system.
2. Inspect the existing component, styles and behavior before adding new ones.
3. Reuse existing tokens and components where they genuinely fit.
4. Search for duplicate or conflicting CSS before introducing overrides.
5. Keep changes scoped; do not alter unrelated pages or themes.
6. Preserve routes, permissions, data contracts and existing functionality unless the task explicitly requests a functional change.
7. Check mobile and desktop states, including loading, empty, error and pressed/focus states.
8. Run the project’s available checks.

This document is a **design constraint, not a ban on new ideas**. A new visual pattern or feature may be proposed when it solves a real product need. If it introduces a new visual language, document its tokens, states and relationship to the shared system before spreading it to other areas.

Do not infer permission to redesign or remove a feature from this document alone. Functional scope comes from the specific task.

## 10. Implementation and validation

The repository README documents these checks:

```bash
npm run typecheck
npm run build
npm run check:styles
```

Run relevant checks after implementation. A successful build does not replace visual inspection. Verify production behavior separately from local or preview behavior.

## 11. Open items for future visual QA

The following require direct source inspection and browser validation before implementation values are treated as final:

- Confirm computed styles and current CSS token locations.
- Capture and inspect desktop and mobile screenshots of key authenticated and guest states.
- Verify the final public-site accent colors and status palette.
- Verify chat wallpaper, bubble and call states on real mobile viewports.
- Verify admin tables, forms and security-status states.
- Verify the music player in portrait and landscape.
- Verify Dock interactions, safe-area behavior and reduced-motion mode.

Until those checks are performed, the remaining numerical values in this document are proposed standards and may be adjusted through reviewed design work. §3.1 and §3.3 are exempt: their values are final per §12.

## 12. Design decision record (2026-12-31)

The six open decisions from the 2026-11-15 design-system audit (`docs/audits/design-system-audit-2026-11-15.md`, §8), decided directly under the "go with the better option" instruction. Each decision lists what was done and what was deliberately not done.

### 1. Seal red (`#b0404f`): keep

- **Decision: keep as the brand accent.** It is the de facto accent across the site (delete surfaces, selected states, labels — dozens of uses), and dropping it for slate blue or dark gray would erase brand recognition for zero visual gain.
- **Landed:** new token `--qz-accent-red: #b0404f` in §3.1 and in `src/styles-ios26-tokens.css`.
- **Not done:** the 30+ hard-coded `#b0404f` uses across components were not bulk-rewritten to `var(--qz-accent-red)` in this change, to avoid colliding with the ongoing de-AI-look main-site work on the same files. That convergence is a follow-up (see below).

### 2. Token final values: follow the live code, not the 2026-11-15 proposal

- **Decision: the spec follows the shipped values.** The proposal values (`--qz-ink #20242A`, `--qz-danger #C44747`, `--qz-surface-subtle #F6F7F8`, `--qz-action`, etc.) were never implemented — zero references in code — while the live values (`--qz-ink #202733`, `--qz-danger #bd5d68`, `--qz-surface-soft #f6f7f9`, `--qz-radius-*`) are referenced across the site. Rewriting the site to match an unshipped proposal would be pure churn with regression risk.
- **Landed:** §3.1 rewritten to the live token names and values; the proposal-only names are listed as retired above. `src/styles-ios26-tokens.css` gained the five missing definitions from the audit's stage-0 list (`--qz-accent-red`, `--qz-ink-secondary #555d68`, `--qz-focus #4776b8`, `--qz-success #23845b`, `--qz-warning #a96f19`) — all previously undefined, none previously rendered, so no pixel changes. No existing token value was changed.

### 3. Radius scale: keep the live 9 / 14 / 18

- **Decision: keep `--qz-radius-sm 9px / --qz-radius-md 14px / --qz-radius-lg 18px`.** The proposal scale (8/12/16/20) was never implemented; the live scale is already wired through `styles-ui-foundation.css` and other sheets. Changing it would move every card and input for no visible benefit.
- **Landed:** §3.3 rewritten to 9/14/18. Pill (`999px`) stays restricted to chips, compact status markers and controls whose shape benefits from it.

### 4. Dark Dock: retired, not restored

- **Decision: the dark mobile Dock stays dead.** It has no render site (no component renders a `tabbar` element; the active Dock is the light `FloatingDock`), the user has ruled the Dock stays light, and the audit already found the dark rules overridden into invisibility. Restoring it would contradict the user's explicit call.
- **Landed:** §4.7 records the retirement; all `.tabbar` rules were deleted from `src/styles.css` (dark capsule, collapsible-dock block and light override alike — all dead).

### 5. Island opacity: moot — the web island is gone

- **Decision: no opacity call to make.** The website Dynamic Island was removed by user decision on 2026-12-31 (PR #1223); there is no island code left on the website to restyle, and §4.6 was already deleted from this document by that PR. The audit's recommendation (accept the opaque black capsule) is adopted as a frozen fallback only: if the user ever orders the island back, it returns as the already-verified opaque capsule, and nobody re-litigates translucency or rewrites it to glass.
- **Landed:** this record only. No island code was touched here.

### 6. Open-source pilot: none of the three

- **Decision: do not pilot Open Props, Ariakit or TanStack Table.** Each gap already has a stable in-house answer: tokens are now final (§3.1, no second source needed), dialogs/menus/toasts are the site's own custom system (a user requirement — no native dialogs — and already working), and the admin tables live in the separate `qznb-admin` repo (Art Design Pro), not in this repo, so there is nothing here to pilot TanStack Table on. Adding a dependency to re-solve a solved problem is the worse option. Chat UI Kit stays reference-only, never installed (per the audit).
- **Landed:** this record only. No dependency was added. The standing rule is unchanged: when a genuinely new gap appears, check GitHub for an existing project first before building one.

### Follow-ups (not done here, listed singly)

- Delete the remaining dead `.tabbar` rules in six other sheets (`styles-ios26-liquid-glass.css`, `styles-motion-polish.css`, `styles-motion-premium.css`, `styles-visual-rules.css`, `styles-wallpaper-material.css`, `mobile-polish.css`) — same dead component, left out of this change to keep the diff to one file.
- Converge hard-coded `#b0404f` uses to `var(--qz-accent-red)` file by file, coordinated with the de-AI-look main-site line.
- Re-check the audit's pill overuse claim (75 `999px` uses, 2026-11-15) against current code before any cleanup.
- Real-device check: light Dock rendering and the new token definitions on the user's phone (390px).
