# App Identity: Mood, Tone & Theme

The look comes from the screenshots in [`reference/inspiration/`](./reference/inspiration/): a dark music-theory
workspace (a transport bar, a circle of fifths, a keyboard, track lanes, a geometry canvas). Net-monitor takes its
style and tone, not its content. The values live in `src/styles.css` and the primitives' `*.styles.ts`; keep this page in
step with them.

## Mood

- **Instrument panel**: the app is a console you read at a glance. Pages are built from panels (`bg-card`, a hairline
  `ring-border`) on a graphite ground, with recessed wells (`bg-muted`) for trays, inputs and readouts.
- **Lit, not loud**: one colour, mint (`primary` / `highlight`), marks what is live or current: the main action with a
  soft glow (`shadow-glow`), the current tab, a live readout, the brand tile. Everything else is greys.
- **Readable at a glance**: numbers sit under small labels, like a transport bar (`ReadoutStrip`); state is a
  coloured lane stripe, chip or icon, always with its word.
- **Calm**: hairlines instead of heavy borders, few shadows, motion only on hover and press.
- **Explains itself**: a page says in one line how to use it (`Hint`), the way the reference says "Click a key to
  light it".

## Tone (copy)

Persian is the reference copy; every other language carries the same tone in its own idiom, not a word-for-word
translation ([i18n.md](./i18n.md)).

- Formal and warm: address the reader as «شما» (in English: plain, polite, second person).
- Persian digits and the Persian thousands separator «٬»; Jalali dates. These come from the locale through the
  formatting helpers, never typed into a message. Phone numbers, e-mail addresses and URLs are set `dir="ltr"` in
  every language.
- Short and instructive, like a patient teacher: a hint is one imperative sentence on what to do and what happens
  («روی یک ساختمان بزنید تا نقشهٔ آن باز شود» / "Pick a building to open its map"). Say what the reader sees, not how
  the system works inside.
- Labels over values are one or two words («آخرین بررسی» / "Last check"). In English they are set in capitals with
  wide tracking by `Kicker`; Persian has neither, so it never gets letter spacing.
- Errors say what happened and what to do next, without blame.

## Brand

- **Mark**: `BrandMark` (`src/components/shared/brand-mark/`), a mint tile with a pulse line beside the app's name. It
  is decorative; the name always stands as text (hidden visually only on phones, in the top bar).
- **Areas**: a page's kicker names its part of the app: «پایش» / Monitor (map, events, availability) or «مدیریت» /
  Admin (configs, topology, notifications).
- **Drawing surfaces**: the building map and empty states sit on a faint square grid (`bg-grid`), like graph paper.
- **References**: [`reference/inspiration/`](./reference/inspiration/) (screenshots of the feel to aim for).

## Theme

- Use the theme's Tailwind classes (`bg-primary`, `text-muted-foreground`, `text-h2`…), never raw hex or the Tailwind
  palette. A new colour or type style is declared in `src/styles.css` first.
- Token names follow shadcn so the primitives keep working. **Naming trap**: the brand call-to-action fill is
  `highlight`; shadcn's `accent` is the quiet wash for hover and selected states.
- **Dark is the default** (no saved choice means dark; `src/lib/theme.ts`), because the reference is dark and the app
  runs on monitoring screens. Light is the same design by day: paper-grey ground, white panels, darker mint text. Both
  are the `.dark` class on `<html>` (the theme toggle); recolour through the tokens, never by theme in component code.
- **Shell**: the navigation is a sidebar on the reading-start edge (right in Persian, left in English; the `sidebar`
  primitive in `SiteSidebar`), grouped by area, collapsing to its icons (Ctrl/⌘+B; the choice is kept in a cookie
  and rendered by the server) and a sheet on phones. Beside it a top bar holds only the settings: language, theme,
  account. A page can add its own tools to that bar (the route's `staticData.topBar`): the building map puts its
  title, building switcher, state, filters and hint (a lightbulb with a tooltip) there, so its canvas fills the window
  below the bar. Other pages scroll.
- **Shared pieces of the look**: `PageHeader` / `Kicker` / `Hint` (`shared/page-header/`) top every page;
  `ReadoutStrip` / `Readout` (`shared/readout-strip/`) show live numbers; `SegmentedNav` (`shared/segmented-nav/`) is
  the tray of links between views (the building switcher). Tables and lists are panels with a `bg-muted` header row of kickers.
- **Button roles**: `highlight` (mint + glow) once per view; `default` (mint) for a form's submit; `outline` a raised
  tile, with `aria-pressed` lighting a toggle mint; `ghost` for icon controls; `dashed` for an "add" slot.
- **Status colours**: success green, warning amber, destructive coral, info blue; map traffic keeps its own three.
- Icons are Lucide. Their stroke width is set in `styles.css`; change it with a `stroke-*` class, not the `strokeWidth`
  prop.

## Constraints

These come from the language and accessibility, not from taste, so they hold whatever the design:

- Persian needs tall lines: keep line heights generous and text at 12px or larger. The same type styles serve
  English.
- Both directions: the layout mirrors between Persian (right-to-left) and English (left-to-right), and
  forward-pointing icons point the way the text reads. The code rules are in
  [architecture.md](./architecture.md#language-direction-and-accessibility) and [i18n.md](./i18n.md).
- Text pairs at least 4.5:1; control edges, focus rings and large text at least 3:1. Check new colours in both themes.
- Every interactive element shows a visible keyboard focus. Status colours travel with an icon or a word, never colour
  alone. Movement respects `prefers-reduced-motion` (`motion-safe:` / `motion-reduce:`).
- Tap targets are at least 40px.
