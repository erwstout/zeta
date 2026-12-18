# @zeta/ui

ZETA's component library: design tokens, user theming and React components.
Built on [shadcn/ui](https://ui.shadcn.com) conventions (Radix primitives + Tailwind v4 + `cva`), in atomic order to match the design sheets.

- Design sheets: ZETA design canvas, page "Component library"
- Spec: Notion › GameAppZeta › Component library (v0.1)

## Use it

```tsx
import "@zeta/ui/fonts.css";   // self-hosted Inter + Bricolage Grotesque (no Google Fonts calls)
import "@zeta/ui/styles.css";  // prebuilt CSS
import { ThemeProvider, ToastProvider, Button } from "@zeta/ui";

<ThemeProvider theme={savedUserTheme}>
  <ToastProvider>
    <Button variant="primary" icon="play">Log session</Button>
  </ToastProvider>
</ThemeProvider>
```

Apps that run Tailwind v4 themselves can skip `styles.css` and use the tokens as utilities (`bg-surface`, `text-accent`, `bg-status-playing/16`…):

```css
@import "tailwindcss";
@import "@zeta/ui/theme.css";
@source "../node_modules/@zeta/ui/dist";
```

## Theming

- Components use **semantic tokens only**. Tailwind's default palette is removed, so a raw color class won't compile.
- **Themeable** (by the user): `color.*`, `status.*`, `scrim.*`. **Fixed**: type, spacing, radius, elevation, wordmark.
- We ship one theme: **ZETA Default** (dark). A user theme is a small JSON of only the values it changes:

```json
{ "name": "Ocean", "color": { "accent": "#5CE1E6", "bg": "#0A1418" } }
```

- `parseTheme(json)` validates untrusted JSON (unknown keys and unsafe values are dropped) and fills the rest from the default.
- `useTheme().setTheme(...)` swaps it at runtime; `onThemeChange` on the provider lets the app save it.
- `src/styles/tokens.css` must match `defaultTheme` in `src/theme/tokens.ts`; a test enforces it.

## What's in it

| Level | Components |
| --- | --- |
| Tokens | `defaultTheme`, `ThemeProvider`, `useTheme`, `applyTheme`, `parseTheme`, `resolveTheme` |
| Atoms | Wordmark · Button · IconButton · Chip · StatusPill · Switch · Checkbox · Radio · Label · TextInput · Textarea · Select · Star · ProgressBar · PageDots · Icon · Art · NumberBadge |
| Molecules | GameCover · GameRow · StatBlock · StarRating · DurationStepper · ChipGroup · SearchField · Banner · Toast · SettingRow · OptionCard · StatusOption · MetaGrid · SectionHeader · ScreenHeader |
| Organisms | NowPlayingHero · GameHero · UpNextStrip · QueueCard · AppNav · LibraryToolbar · LibraryGrid · BulkBar · Sheet · SetupStep · ImportReview |

The task sheets (LogSession, AddGame, Status, Finish, BacklogPicker) are app flows: they go inside `<Sheet>` in the app, built from these parts.

## Rules

- Touch targets 44px minimum. Icon-only buttons require a `label`.
- Change token values, not components, when the look changes.
- New shadcn components: `npx shadcn@latest add <name>` from this folder (see `components.json`), then swap its colors for ZETA tokens.

## Scripts

```sh
pnpm --filter @zeta/ui build       # dist/index.js, index.d.ts, styles.css
pnpm --filter @zeta/ui test        # vitest + Testing Library
pnpm --filter @zeta/ui typecheck
pnpm --filter @zeta/ui storybook   # http://localhost:6006
```
