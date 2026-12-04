# Site-wide UX pass: findings and proposed plan (2026-12-04)

Five audits were run against a scratch copy of the live data, at 390 / 768 / 1280 / 1920 px, in dark and light
themes, using the UI/UX Pro Max guidelines:

- shell and navigation
- character creator
- sheet and advancement
- chronicles, sessions and setting
- visual system

Screenshots and measurements are in `/tmp/claude-1000/-opt-M20/a6eee9c3-a6f7-4ede-9163-6fd30b654ab8/scratchpad/ux/<area>/`.
The proposed token file is `.../ux/visual/tokens-proposal.css`.

## What works

- **Look and feel.** The black, gold-foil and serif look matches the M20 trade dress well, and the parchment theme suits the book interiors.
- **Character sheet.** The upper half of the desktop sheet reads like a printed WoD sheet.
- **Server PDF.** The exported PDF is good.
- **Phones.** No page scrolls sideways on a phone, except the dashboard by 1px and the sheet at 768px.

## The big problems

1. **No real URLs.**
   - Every page lives at `/`. Refreshing the page always drops you on the dashboard, nothing can be bookmarked or shared, and back/forward loses chronicles and account settings.
   - In the creator, a refresh also throws away the unsaved character.
2. **Players have no chronicle home.**
   - `GET /api/chronicles` only returns chronicles the user runs.
   - A player sees "No chronicles yet" even while their session is live.
   - Joining a chronicle is only possible from a field inside the character form.
3. **Desktop width is wasted.**
   - Everything is capped at 1280px; the chronicle, session and setting pages at 900px; advancement at 650px; account settings at 600px.
   - At 1920px, half the screen is empty. Nothing in the CSS changes above 1100px.
4. **Text contrast fails WCAG AA in both themes.**
   - `--text-faint` is used for text in 206 rules and measures 2.7–2.8:1.
   - In the light theme the gold scale is inverted: `--gold-dim` is the lightest at 2.4:1, and it is used as muted text.
   - Dark `--crimson` text is 3.45:1.
   - Empty trait dots are barely visible against the card.
5. **Phone tap targets.**
   - The sizes are well under the 44px minimum: dots 24px, willpower boxes 14px, Quintessence ± 18px, member ⋮ 23px, chips 25px, checkboxes 13px.
   - Labels and buttons are 10.8–11.7px Cinzel uppercase.
6. **Creator safety.**
   - Next never validates.
   - The reasons a step is incomplete are only in hover tooltips.
   - Finalizing an incomplete character fails with "Failed to save character."
   - Leaving or refreshing loses work with no warning, and there is no autosave.
7. **Accessibility basics.**
   - Modals have no Escape key, no dialog role and no focus handling.
   - Toasts are not announced to screen readers.
   - Dots, health and willpower boxes, and step items can't be used with the keyboard.
   - There are 30 `outline:none` rules and no shared focus style.
8. **No real design system.**
   - The CSS has about 510 raw colours next to 77 tokens, 57 font sizes, 30 border radii, 108 spacing values and 19 z-index values.
   - It also has 17 breakpoints, about 7 tab styles, about 8 chip styles, 50 badge classes and 57 one-off button classes.

## Decisions (2026-12-04)
- **Order:** all five phases, one PR each.
- **Typography:** Crimson Text small caps for labels, trait names, chips and badges. Cinzel stays for headings and main buttons.
- **Game-line colours:** adjusted as proposed.
- **Sheet editing stays on the sheet.** Phase 4 only hides empty inputs until Add or ✎ is clicked; it does not make the sheet read-only.

## Proposed phases (each phase is one PR)

### Phase 1: Foundations
Site-wide and low risk; it improves every page at once.

**Colour and contrast**
- Fix the contrast tokens:
  - dark `--text-faint` → about `#908372`, light → about `#755a3c`;
  - darken the light gold scale and add `--gold-text-muted`;
  - text crimson → `#e05a5a`;
  - add `--border-input` and a stronger `--dot-border`.
- Assign each colour one job:
  - gold = primary action, filled dots and selection;
  - purple = magick (Spheres, Arete, Quintessence) and the focus ring;
  - crimson = damage, Paradox and destructive actions only;
  - creator step markers stop being red.
- Add semantic tokens (success, warning, danger, info) and theme-aware overlay tokens, replacing about 170 raw white/black rgba values.
- Fix the muddy `.sheet-header` in the light theme and the left-edge smear from the hidden Darrell filter.
- Game-line colours as `--line-*` tokens with light-theme values:
  - Hunter → grey/white (it currently clashes with the gold accent);
  - Changeling → verdant teal (currently a second lilac next to Mage purple);
  - add Demon (ember), Mummy (turquoise) and Technocracy (steel blue).

**Type and shared styles**
- Typography:
  - keep Cinzel for headings, section titles and the main buttons;
  - labels, chips, badges and trait names move to Crimson Text 600, using small caps or sentence case;
  - a 7-step type scale with a 12–14px floor on phones;
  - Cyrillic-capable fallback fonts.
- Breakpoints become 600 / 900 / 1200 / 1600, using mobile-first `min-width` rules for the wide tiers.
- Shared focus and disabled styles:
  - one shared `:focus-visible` ring;
  - one shared `[disabled]` style.

**Phones and polish**
- On touch screens, controls get a hit area of at least 44px (dots via a `::before` hit area, so they keep their size):
  - dots;
  - health and willpower boxes;
  - ± buttons;
  - chips;
  - the member ⋮ menu;
  - checkboxes;
  - small buttons.
- Swap colour emoji (⚙️ ✉️ ☀️ and the orange ▶ accordion markers) for monochrome glyphs or inline SVG.
- Accessibility of shared components:
  - modals: dialog role, Escape to close, focus trap, return focus to the opener, and a 44px close button;
  - toasts are announced to screen readers;
  - aria-labels on the icon buttons;
  - a skip link.

### Phase 2: Navigation and structure
- **Real routes**, handled at start-up and on back/forward, with an SPA fallback on the server: `/characters`, `/c/:id`, `/c/:id/advance`, `/c/:id/edit`, `/chronicles/:id`, `/chronicles/:id/session`, `/settings/:id`, `/account`, `/admin`, `/about`, `/grimoire`.
- **Dashboard:**
  - "Chronicles I run" and a new **"Chronicles I play in"** section, with a live-session badge and "Join session" / "The Setting" buttons;
  - a **"Join with a code"** button that opens a dialog with a code field and a character picker;
  - hide the empty Pinned section, and show 6–8 recent characters on desktop;
  - move "+ New Setting" into the My Settings header;
  - setting cards show "Draft: continue the wizard" when a wizard draft exists;
  - chronicle cards show when a session is live.
- **Rename** the account page from "Settings" to "Account" so it doesn't clash with living Settings, and add an Appearance card there (Dark / Parchment / System).
- **Header:** collapse into the hamburger below 900px (the 768px tablet header currently wraps onto two rows), and replace the doubled "ADMIN [ADMIN]" with a single badge.
- **Characters page** ("The Awakened" becomes "My Characters"): search, sort, filters (chronicle, line), and "+ New".
- **Logged-out page:**
  - at ≥1024px, a two-column landing: what Chantry does, next to the sign-in card;
  - on phones, a one-line pitch above the sign-in card.
- A breadcrumb or back link on the chronicle page.
- One page-header pattern on every page: title left-aligned, flavour line and actions.

### Phase 3: Desktop width
- Widen the chronicle, session, setting, creator, sheet, advancement and account pages, using the same `:has()` approach as the wizard:
  - containers sized up to about 1440px, and 1600px at the widest tier;
  - prose capped at about 72 characters per line.
- **Session:** three columns at ≥1200px (characters | roller | log), with the log sticky and scrolling on its own. Roll results become compact one-line rows, and Void is hidden on ended sessions.
- **Setting workspace:** tabs in a grouped sidebar like the wizard's:
  - City: factions, goals, cast, places, relations;
  - Time: calendar, turns;
  - Table: players, tables, reference.
  
  On phones the tabs become one scrolling row or a dropdown. The two sets of time controls merge into one.
- **Chronicle page:** a three-column grid at ≥1200px, with custom content collapsed into counted `<details>`.
- **Creator:**
  - a live summary column at ≥1600px;
  - two-column Backgrounds and abilities at tablet width;
  - fix attribute names breaking mid-word ("Manipulati-on").
- **Sheet:** use the empty right-hand column and widen at ≥1600px. **Advancement** uses the sheet's three-column layout, and Backgrounds with 0 dots hide behind "+ Learn a new Background".
- **Account page** in two columns; **admin** stat cards in a 2–3 column grid on phones.

### Phase 4: Character flow
- **Creator:**
  - Next shows what is missing at the top of the step, with "Continue anyway";
  - Finalize lists everything missing and is disabled while required items are missing, and it shows the server's error text;
  - an unsaved-changes guard and a local autosave, and drafts can be saved without a name;
  - a phone progress counter ("3 / 7");
  - search on archetypes, instruments and backgrounds (reusing the merits search);
  - the Mortal and Sorcerer Finishing step brought up to the Mage version;
  - consistent step titles and step counts.
- **Sheet toolbar:**
  - order: Back | **Advancement (XP n)** as the main button | Edit | Share | ⋯ (Export PDF, Obsidian, and Delete set apart in red);
  - a compact sticky bar on phones;
  - no sideways scrolling at 768px.
- **The sheet reads like a sheet:**
  - empty optional sections collapse to a single line;
  - Resonance, gear and description are read-only;
  - tracks stay live;
  - everything else is edited through Edit.
- **Print:** a real `@media print` sheet (white, black dots, no buttons or empty inputs, `break-inside: avoid`). The PDF button is labelled "Download PDF sheet", and the "animalKinship" label in the PDF is fixed.
- **Advancement on phones:** fix the dots overlapping the trait names.
- **Free Edit:**
  - section navigation;
  - dropdowns instead of free text for Affiliation, Tradition, Essence and Affinity, plus "Custom…".
- **Grimoire:**
  - opens from the sheet with the character's Spheres filled in;
  - Nephandi rotes come last for characters that aren't Fallen;
  - filters on one row;
  - 25–50 rows per page.
- Keyboard and screen-reader support for dots, tracks and step items.

### Phase 5: Storyteller tools on phones
- **Setting workspace header:** read-only city and year with an edit icon, a one-line Today bar, tabs on one scrolling row, and "← Chronicle". It currently takes about 700px before any content.
- **Relations on phones:** the wizard's "seen from" list in place of the 679px matrix.
- **Editors:**
  - a sticky bar with Save, Cancel and Delete;
  - sourcebook notes behind a `<details>`;
  - goal cards stack on phones.
- **Chronicle page on phones:**
  - the Session card first;
  - member rows wrap, so "No XP awarded yet" no longer overlaps the ⋮ menu.
- The workspace's "+ From a sourcebook" reuses the wizard's tabbed card picker, defaulting to the lines in play, and empty line chips are hidden.
- **Grant XP:** the confirm button turns gold instead of red.

### Ongoing: merge duplicate components
Tabs, chips, badges and buttons become one base component each, and the old class names become aliases. Each phase does this for the pages it touches, rather than in one large refactor.

#### Components (done, 2026-12-04)
The "Components" section near the top of `style.css` (after the tokens and
links) holds one base per family. Older per-feature class names are listed in
the base selectors as aliases, so markup and tests did not change; their own
rules keep only margins and layout.

- **Badge** `.badge`: a read-only label in the label font, small caps, pill
  shape. Size `.badge--sm`. Tones `.badge--gold`, `--purple`/`--info`,
  `--success`, `--warning`, `--danger`; neutral is the default. The tone
  rules are shared with chips and the calendar's `.chip-*` labels.
- **Chip** `.chip`: a pill you press. Selected: `.is-on` or
  `[aria-pressed="true"]` (old: `.setting-chip.active`, `.roll-chip.on`).
  Tones `.chip--gold`, `.chip--purple`. 44px on touch screens.
- **Tabs** `.tabs` > `.tab`: underline tabs; selected is `.is-active` or
  `[aria-selected="true"]`. `.tabs--seg` joins them into a segmented control
  (sign-in); `.tab--pill` gives each tab its own outline (small filters).
- **Buttons**: `.btn-primary` (the one main action), `.btn-secondary`,
  `.btn-ghost` (also plain `.btn`), `.btn-success`, `.btn-danger`
  (destructive only), `.btn-link`, size `.btn-sm`, `.is-active`; one shared
  disabled look. Row tools: `.btn-remove` (small ×) and `.btn-add` (dashed
  "+ Add" row).

To add a variant: use the base class plus a modifier in new markup
(`class="badge badge--gold"`). If a new tone or size is needed, add one
modifier rule in the Components section with the foundation tokens, not a new
one-off rule further down. To fold an old one-off class in, add it to the base
and tone selector lists and delete its duplicated declarations.

Left separate on purpose: `.priority-chip` (a draggable row, not a chip),
`.setting-cal-chip` layout (calendar cells), `.card-chronicle-badge` and
`.sheet-xp-pill` (two-part blocks; they take only the gold tone),
`.nav-btn` (header), `.focus-mode-btn` (option cards), `.consult-fates-btn`,
`.btn-discord` (brand colour), and small icon controls (`.qp-btn`,
`.char-fav-btn`, `.archetype-nd-btn`, `.member-menu-btn`, `.rte-btn`,
`.like-btn`), `.mf-badge-fallen`/`-investment` (their own solid colours).
