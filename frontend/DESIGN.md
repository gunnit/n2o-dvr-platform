# N2O DVR Design System

The contract for colour, type, spacing, surfaces and radius in the frontend. Read §0 first: it says which rules apply where.

## 0. Brand and scope (READ FIRST)

There are two surfaces and they do not look the same on purpose.

| Surface | Routes | Look |
|---|---|---|
| **The signed-in app** | everything under `src/app/(dashboard)/` | Geist, six text sizes, titles at weight 600, outlined panels with no shadow. Sections 1 to 8 describe it. |
| **The public pages** | landing, `/prezzi`, sign-in and registration | Plus Jakarta Sans and Inter, layered blue-tinted shadows, larger display type. See §9. |

How the split is made: `(dashboard)/layout.tsx` puts `data-app-shell` on its root and loads Geist there. `globals.css` hangs the app's overrides off `body:has([data-app-shell])`, not off the shell, because dialogs, menus, tooltips and toasts are portalled to `<body>`.

Shared by both surfaces, and never changed for decoration:

| Concern | Value |
|---|---|
| Primary / call to action | `#003d74` (N2O navy), hover `#1b5594` |
| Heading and strong text | `#061b31` (deep navy, never pure black) |
| Label text | `#273951` |
| Border | `#e5edf5` |
| Sidebar and dark sections | `#18244e` |
| Radius | 4px small, 6px default, 8px large. Nothing pill-shaped except status badges |
| Tabular numerals | `tnum` on figures, counts, dates in tables |

Two rules that hold everywhere:

- **Tailwind's default palette is not this project's palette.** No `amber-100`, `red-500`, `slate-400`. Colours come from the theme tokens in `globals.css` or from `src/lib/ui/tones.ts` and `src/lib/ui/risk.ts`.
- **Colour carries meaning, never decoration.** N2O works in safety: no pink, ruby or magenta accents, no random accent per client, no gradient or glow on figures. Violet is reserved for "a model produced this, check it".

The generated documents (and the document editor's sheet, `components/documents/editor/`) are a third thing with their own kit, set in Arial: see `docs/context/DESIGN_KIT.md`. Nothing in this file applies inside a sheet.

---

## 1. Visual theme

A working tool for safety consultants: they open it between site visits, often on a tablet, to review data the system has prefilled. The page is a white canvas with a dark navy sidebar. Content sits in outlined panels separated by hairlines. Hierarchy comes from size, weight and spacing, not from colour blocks or elevation.

Key characteristics:

- One typeface, Geist, with Geist Mono for codes (ATECO, P.IVA, formula values).
- Six text sizes and no others (§3). Titles are weight 600. Labels are sentence case.
- Panels are a 1px `#e5edf5` border on white. No shadow, no coloured top border, no gradient.
- Shadows mean "this floats above the page": menus, dialogs, tooltips, the sticky save bar.
- Colour is spent on state: the risk scale, success, warning, danger, and the navy primary action.
- Dense data, generous chrome: tables and forms are compact, the space around them is not.

## 2. Colour

All colours are theme tokens (`@theme` in `src/app/globals.css`). A hand-typed hex in a class (`text-[#64748d]`) is a lint **error** (`no-restricted-syntax` in `eslint.config.mjs`): use the token. When a shade sits between two tokens, take the nearest token or an opacity step of it (`border-info/25`, `bg-muted/50`, `text-muted-foreground/75`), not a new hex. A new token is added only for a new meaning, with a comment in `globals.css` that says what it is for.

### Text

| Token (class) | Value | Use |
|---|---|---|
| `foreground` / `heading` | `#061b31` | Titles, values, primary text |
| `label` | `#273951` | Form labels, strong secondary text |
| `muted-foreground` / `body` | `#5b6b82` in the app (`#64748d` on public pages) | Secondary text, descriptions, captions |

`#5b6b82` is 5.4:1 on white and 4.6:1 on the darkest tint it sits on. The public value `#64748d` drops to 4.0:1 on tints, which is why the app overrides it. Never use a lighter grey for text. Decorative icons, separators and the dash in an empty cell use an opacity step of `muted-foreground` (`/40`, `/30`).

### Surfaces and borders

| Token | Value | Use |
|---|---|---|
| `background`, `card`, `popover` | `#ffffff` | Page and panels |
| `muted` / `surface-low` | `#f6f9fc` | Quiet fills: table header, hover row, read-only field |
| `surface-high` | `#eef2f7` | Selected row, pressed state |
| `surface-highest` | `#e5edf5` | Track of a progress bar |
| `border`, `input` | `#e5edf5` | Every hairline. A bare `border` class resolves to this |
| `sidebar` | `#18244e` | Sidebar only |

### Brand and state

| Token | Value | Use |
|---|---|---|
| `primary` | `#003d74` | The one primary action on a screen, links, focus ring, selected tab |
| `primary-hover` | `#1b5594` | Hover of the above |
| `info` | `#1b5594` | Informational tone |
| `success` | `#0c6b2f` in the app (`#108c3d` on public pages) | Success text and icons. On its tint: 5.5:1 |
| `warning` | `#9b6829` | Warning tone (text on a warning tint uses the darker value in `tones.ts`) |
| `destructive` / `danger` | `#ba1a1a` | Destructive actions, errors |
| `success-ink`, `warning-ink`, `danger-ink` | `#0c6b2f`, `#8a5c23`, `#b01e2e` | Text on the matching tint, where the base tone is too light for 12 to 13px text |
| `ai`, `ai-ink` | `#7c3aed`, `#5b21b6` | Anything an AI wrote or will write: the "Suggerisci con AI" buttons, AI drafts. Never for a plain action |
| `category-sky`, `category-emerald`, `category-amber` | `#0ea5e9`, `#059669`, `#d97706` | The coloured rail and icon that tell document families and client-page panels apart. Decoration only, never text: none of them reaches 4.5:1 on white |

Tinted boxes and chips do not pick colours by hand. `src/lib/ui/tones.ts` defines them once:

- `TONE_SURFACE`: callouts and tinted panels, about a 5% wash under a hairline.
- `TONE_CHIP`: badges, 10 to 14% tint with a darker label so 12px text clears AA.
- `TONE_SOLID`: dots, bars and progress fills.

### The risk scale

The risk index is `I = 2*D + P` (3 to 12). Its four bands have fixed colours that match the printed documents, defined in `src/lib/ui/risk.ts`:

| Band | Index | Chip |
|---|---|---|
| Accettabile | 3-4 | green |
| Modesto | 5-6 | amber |
| Grave | 7-8 | red `#ef4444` |
| Gravissimo | 9-12 | dark red `#b91c1c` |

The tokens behind them are `risk-green`, `risk-yellow`, `risk-red`, `risk-darkred`, with `risk-darkred-ink` for text on the dark-red tint. `risk-orange` and `risk-orange-ink` are not a risk band: they are the third step of the four-step ramp in `tones.ts` (`SCALE_CHIP`, `SCALE_BAR`) used for priorities and confidence.

Use `RISK_CHIP`, `RISK_BAR` and `RISK_LABEL`. The label is always written out: colour is never the only signal.

## 3. Typography

### Families

- **Geist** for everything in the app: `font-heading` and `font-body` both resolve to it under the app shell.
- **Geist Mono** (`font-mono`) for codes and values that are compared character by character: ATECO, partita IVA, document codes, formula terms.
- OpenType: `tnum` (class `tnum` or `tabular-nums`) on numbers in tables and figures. No stylistic sets.

### The scale: six sizes, no others

| Size | Class | Weight | Use |
|---|---|---|---|
| 28px | `text-figure` or `.type-numeral` | 600 | Figures (KPI numerals) |
| 24px | `text-2xl` or `.type-h1` | 600 | Page title, one per screen |
| 16px | `text-base` or `.type-h2` | 600 | Section and panel titles |
| 14px | `text-sm` or `.type-body` | 400 (500 for emphasis, 600 for sub-titles `.type-h3`) | Body, form fields, buttons, table cells |
| 13px | `text-13` or `.type-caption` | 400 or 500 | Secondary text: descriptions, hints, metadata |
| 12px | `text-xs` | 500 or 600 | Badges, counters and table column headers only |

Rules:

- Nothing under 12px. No `text-[11px]`, no `text-[13.5px]`: pick a step.
- 12px is not for sentences. If it is a sentence, it is 13px or 14px.
- Titles are 600. No 700 or 800, no light (300) headings.
- **Labels are sentence case.** Uppercase with letter-spacing is for table column headers only. The class `.type-eyebrow` survives for the small label above a value: 13px, weight 500, sentence case.
- Negative letter-spacing only on 24px and 28px (`-0.015em`, `-0.02em`).
- Line height: 1.25 for titles, 1.5 for body, 1.4 for 13px.

`text-13` and `text-figure` are custom names. `src/lib/utils.ts` declares them to tailwind-merge; without that, `cn("text-13", "text-foreground")` would drop one of the two. Add any new `--text-*` size there too (`tests/class-merge.test.mjs` covers it).

### Prose

The user guide (`/guida`) is a reading surface and has its own steps in `guida/prose.css`: 15px body at 1.65, headings 24 / 20 / 16px at weight 600. Do not use those sizes in the app's chrome.

## 4. Components

Use the primitives in `src/components/ui/` before writing markup by hand.

### Buttons (`ui/button.tsx`)

- Height 36px (`h-9`) by default, 40px (`lg`) for the main action of a form or wizard, 28px (`sm`) only in dense toolbars and table rows of list screens.
- On the assessment screens (`/assessments/<tipo>/<azienda>`) nothing the operator presses is under 36px: buttons are the default size, answer toggles (SI / NO / N/A), preset chips and pill tabs have `min-h-9`. Two exceptions: a control inside a table row may be 32px, and an action written as a text link ("Azzera bozza") follows the 24px rule. `tests/e2e/layout-walkthrough.mjs` checks this on every assessment screen (`<screen>.controls`).
- One primary (navy fill, white text) per screen or panel. Other actions are `outline` or `ghost`. Destructive actions use the `destructive` variant and sit in a "…" menu or a confirm dialog, not next to the primary action.
- Text 14px weight 500. Radius 6px. No shadow.

### Panels and cards (`ui/card.tsx`, `aziende/tabs/_shared.tsx` `Panel`)

- White, `1px solid` border token, radius 6px, no shadow.
- Title 16px/600 with an optional 13px description under it. Padding 16 to 20px.
- A clickable card shows it on hover with a darker hairline (`hover:border-primary/40`) and a faint fill, not by lifting.
- Do not nest an outlined box inside an outlined box. Inside a panel, separate groups with a hairline divider (`border-t`) or spacing.
- A dark outline is reserved for the selected option in a choice group.

### Figures (`ui/figure-strip.tsx`)

- A row of numbers under a page header: no box, no icon, a hairline above and below, a hairline between figures from `lg`. Label 13px `muted-foreground`, value `text-figure` weight 600 with `tnum`, an optional 13px hint under it.
- The value is `foreground`. `text-destructive` only on a figure the operator has to act on (critical risks, overdue visits), and only when it is not zero.
- One strip per page. Do not repeat the same counts in a panel lower down.

### Badges (`ui/badge.tsx`, `StatusBadge`)

- 12px weight 500, tinted fill with a matching hairline, radius 4px (status pills may be fully rounded). Colours from `TONE_CHIP` or `RISK_CHIP`.
- Never a solid saturated fill, never a shadow.

### Callouts (`ui/callout.tsx`)

- Hairline and a ~5% wash from `TONE_SURFACE`, icon on the left, 13 or 14px text. A callout must not out-shout the content it annotates: no solid fill, no heavy left bar.
- A list that could not be loaded is not an empty list. When the request fails, show `ui/load-error.tsx` `LoadError` (danger callout, "Riprova") in place of the empty state: "Nessuna azienda registrata" over a failed request tells a consultant their portfolio is gone. `lib/list-phase.ts` `listPhase` decides between loading, error, empty and ready, and rows already on screen win over a failed refresh.

### Inputs and forms

- Fields are 40px (`h-10`) by default, which is what the survey wizard uses on a tablet on site. 36px (`size="sm"`) in dense assessment forms, and never under 32px, which is allowed only inside a table row.
- `border-input` hairline, radius 6px, text 14px `foreground`, placeholder `muted-foreground`.
- Label above the field: 14px weight 500 `label`. Hint under it: 13px `muted-foreground`.
- Focus: 2px navy outline, offset 2px. Never remove it.
- Native checkboxes and radios are 16px in navy; the wrapping label is the target and is at least 24px tall.
- Prefill, do not ask: the operator reviews, they do not type (see the repo's guiding principle).

### Tables (`ui/table.tsx`)

- Column header: 12px weight 600, uppercase with wide tracking, `muted-foreground`. This is the only uppercase text in the app.
- Cells 13px (the primitive's default) or 14px for the main column, header row 44px, hairline between rows, no zebra.
- Numbers right-aligned with `tnum`.
- On phones a wide table becomes two-line rows; it does not scroll sideways unless it is a true matrix.

### Rows that fold (`rischi/rischi-editor.tsx`, `survey/pericoli-panel.tsx`)

- A table whose rows hold controls is built from `div`s with the table roles (`table`, `rowgroup`, `row`, `columnheader`, `rowheader`, `cell`), not from `<table>`: one grid template, shared by the header row and every row, lays it out as columns from a breakpoint up, and below it the same cells form a block. Nothing is rendered twice, so a panel with its own state inside a row is never remounted by a resize.
- Valutazione rischi: six columns from `xl`. Below it a category is two lines: name and switch, then P, D and the result. Under 640px P and D fill the second line and the result moves up beside the switch.
- Dettaglio pericoli: seven columns from `md`. Below it a pericolo is its name with the remove button, then P, D and the result on one line.
- P and D of a category are a 1-to-4 radio group like the score group above; the "Applicabile" switch is `role="switch"` with the category in its name. Controls are 36px high below the table breakpoint and 32px inside the table.
- A row that does not apply mutes its name only. Its switch or checkbox keeps full contrast: it is what turns the row back on.
- Levels are written in sentence case from `RISK_LABEL` ("Modesto"), never the stored constant ("MODESTO").

### The clients table (`aziende/clients-table.tsx`)

- **One table for every list of clients**: Aziende, Sopralluoghi, the dashboard and the client pickers of Valutazioni and Documenti. Do not build a card grid or a dropdown of clients beside it.
- Search, the status chips with their counts (always in the order of the work: all, drafts, in progress, in revision, completed) and sortable column headers (`aria-sort`). Below `md` it becomes a two-line list with an "Ordina per" select.
- The name is the control and fills its cell; the rest of the row is a click convenience. A page passes `hrefFor` (the row is a link) or `onSelect` (the row picks the client), an optional `actionLabel`, and `limit` plus `moreHref` for a short version.
- Search, chips and sorting are pure functions in `lib/clients-table.ts`, with tests. Statuses go through `lib/ui/status-map.ts`: a survey saved up to a step (`step_N`) is "in progress".

### The to-do list (`dashboard/todo-list.tsx`)

- The first thing on the dashboard: overdue visits, visits coming due, open surveys, drafts, in that order (`lib/dashboard-todos.ts`). One row per item with a tone chip, the subject, the date and a chevron. No second list of the same things in a side column.
- Folded at five rows. Unfolded it shows every visit and open survey but only ten drafts, with one line for the rest.

### The folding list (`assessments/incendio/incendio-area.tsx`)

- For a form that repeats per item (the areas of the Rischio incendio). Each item is a row in one outlined panel: chevron, "Area N", the name, a warning chip that says what is missing, the level chip, and a green check when nothing is missing. One item is open at a time; a single item opens by itself, several open folded.
- The form under a row stays mounted while folded, so values and errors are kept, and a folded row with a problem keeps its warning chip. The line beside the save button names the rows that block the save (`incendio-areas.ts` `saveHint`).
- Inside the open item: plain sections separated by hairlines, title and description on the left and controls on the right from `lg`. No box inside the box.
- The open row is sticky under the app header from `lg` (`lg:top-14`), so the level chip stays in view while the scores below change. Nothing else on the page is sticky.
- One results panel per page. Do not repeat the level in a pinned summary, a list of saved rows and an "azione consigliata" card.
- The green check means the assessor has filled the item in, so a value nobody chose must not earn it. A new area starts with INF, SI and PI unset (`incendio-areas.ts` `newArea`): its row says "Punteggi incompleti", the results panel says "Incompleto" and the save stays closed until the three scores are picked. "Duplica area" copies the scores of its source. This is the one place where the form does not prefill: a default of 1-1-1 is not survey data, it is a level of "Basso" that no one assessed.

### Score group (`incendio-area.tsx` `ScoreGroup`)

- A 1-2-3 choice is a real radio group: `role="radiogroup"` with a label, `role="radio"` and `aria-checked` on each option, one tab stop, arrows and Home/End move the choice. Options are 40px high, three across from `sm` and stacked below it.

### The step list (`survey/survey-step-nav.tsx`)

- A multi-step flow has one progress element. From `xl` it is a list of the steps to the left of the form (14rem column, sticky at `top-20`): a 24px marker with the number, a navy fill on the current step, a green check on a done one, "Facoltativo" under an optional one, and "Passo N di 7" above. Below `xl` it is one line ("Passo 2 di 7" and the step's name) over a 4px bar, and the same list opens under it on request.
- No row of numbered circles, no percentage ring, no second list in a side panel, and no step count in the bottom bar. The rows and their rules are in `lib/survey-steps.ts`.
- The bottom bar is fixed, white, with a hairline on top: saved state on the left, then `outline` Indietro and the primary action, both `lg`. On a phone the reason that holds Avanti gets a line of its own above the buttons.

### Tabs (`ui/tabs.tsx`)

- `line` variant for page-level tabs (navy underline on the active one). The default pill variant is for switching a view inside a panel; it scrolls horizontally when it does not fit.
- The list has a minimum height, never a fixed one (`min-h-10` pill, `min-h-8` line). A list may wrap onto several lines (`flex-wrap`, the mansioni on the stress screen), and a caller's plain `h-auto` cannot undo a `group-data-[…]:h-*` on the primitive: the wrapped lines were cut off by `overflow-y-hidden` and could not be reached. `tests/e2e/layout-walkthrough.mjs` checks on every screen that no control is cut off by its container (`<screen>.reachable`).

### Navigation

- Sidebar `#18244e`, items 13px weight 500, the active item on a lighter fill. Breadcrumb in the header, 13px.

## 5. Layout

- Spacing on a 4px grid; the common steps are 4, 8, 12, 16, 20, 24, 32.
- Page padding 32px desktop, 16px phone. Gap between panels 20 to 24px.
- Forms use a centred column of at most 768px (`mx-auto max-w-3xl`): Nuova azienda, Modifica azienda, Impostazioni. Tables and dashboards use the full width.
- A grid of equal cards never leaves one card alone on its last row beside empty columns. The plan grids on Abbonamento turn that card into a full-width band from `xl` (`isBandPlan` and `BAND` in `components/billing/plan-grid.ts`).
- One page title (24px), then content. A screen's main action sits at the top right of the title row.
- Long screens fold: repeated sections (areas, phases) collapse to a row with a name and a status, one open at a time.

### Radius

| Token | Value | Use |
|---|---|---|
| `rounded-sm` | 4px | Badges, small controls |
| `rounded-md` (default) | 6px | Buttons, inputs, panels |
| `rounded-lg` | 8px | Dialogs |

No 12px+ radius on cards or buttons.

## 6. Depth and elevation

| Level | Treatment | Use |
|---|---|---|
| Flat | No shadow, hairline border | Everything in the page flow: panels, cards, tables, buttons |
| Raised | `shadow-sm` | The sticky save bar, the active pill of a pill-tab |
| Floating | `shadow-stripe-elevated` / `shadow-stripe-deep` | Dropdown menus, popovers, tooltips, dialogs, sheets |

A shadow says "this is above the page". If it scrolls with the page, it has no shadow. No hover-lift, no coloured top rail on panels, no glass or blur on in-flow cards.

## 7. Do and don't

### Do

- Use the six sizes and the tokens. Use `cn()` to combine classes.
- Give every screen one page title and one primary action.
- Write labels in sentence case, in Italian.
- Keep the risk colours and their labels exactly as `risk.ts` defines them.
- Use `tnum` for numbers that are compared.
- Check a new screen at 390px wide: no sideways scroll, targets at least 24px.

### Don't

- Don't type a hex colour into a class. Don't use Tailwind's default colour names.
- Don't add a text size outside the scale, or a title weight other than 600.
- Don't use uppercase eyebrow labels outside table headers.
- Don't add a shadow, gradient, glow or coloured top border to an in-flow panel.
- Don't use pill shapes or 12px+ radius on buttons and cards.
- Don't use violet for anything a model did not produce, or any accent "for variety".
- Don't make a callout or badge louder than the data next to it (no solid saturated fills).
- Don't remove the focus outline.

## 8. Responsive behaviour

| Name | Width | What changes |
|---|---|---|
| Phone | under 640px | One column, sidebar becomes a drawer, tables become two-line rows |
| Tablet | 640 to 1024px | Two columns where they fit |
| Desktop | 1024px and up | Full layout with the sidebar |

- **Targets:** at least 24 by 24px for every control (WCAG 2.2 SC 2.5.8), 36px for buttons and fields, 40px in the survey wizard. An icon-only button is at least 28px.
- **No sideways scroll** at 390px, except inside a tab strip or a true matrix.
- **Text never shrinks on phones.** The scale is the same at every width.
- Sticky bars (wizard navigation, save bar) stay reachable and never cover the last field.
- Public pages: section spacing steps down from 64px or more to about 40px on phones (the `clamp` rhythm classes in `globals.css`).

`tests/e2e/layout-walkthrough.mjs` walks every screen at 1440 and 390px and reports sideways overflow, targets under 24px, text under 12px and console errors. Run it after a layout change.

## 9. Public pages

The landing page, `/prezzi`, sign-in and registration keep the earlier look and are out of scope for sections 1 to 8:

- Plus Jakarta Sans for headings, Inter for body, `IBM Plex Mono` (`font-plex`) for formulas and norm references.
- Larger display sizes, light or regular heading weights, negative tracking at display sizes.
- Blue-tinted layered shadows (`shadow-stripe-ambient`, `-standard`, `-elevated`, `-deep`) on cards and screenshots.
- Secondary text `#64748d`, success `#108c3d`.

They share the navy, the border colour, the 4 to 8px radius and the two rules in §0. If you restyle them, do it as its own change with its own design decision; do not import app rules there by accident, and do not import theirs here.

## 10. Quick reference

- Page title: `<h1 className="type-h1">`. Section title: `type-h2`. Body: `text-sm`. Secondary: `text-13 text-muted-foreground`. Badge and table header: `text-xs`.
- Panel: `rounded-md border border-border bg-white p-5`. No shadow.
- Primary button: `<Button>`. Secondary: `<Button variant="outline">`.
- Status colours: `TONE_CHIP[tone]`, `TONE_SURFACE[tone]`. Risk: `RISK_CHIP[level]` with `RISK_LABEL[level]`.
- Text colours: `text-foreground`, `text-label`, `text-muted-foreground`, `text-primary`, `text-destructive`.
- Floating things only: `shadow-stripe-elevated` (menus), `shadow-stripe-deep` (dialogs).
