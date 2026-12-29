# @zeta/ui

ZETA's component library: design tokens, user theming and React components.
Built on [shadcn/ui](https://ui.shadcn.com) conventions (Radix primitives + Tailwind v4 + `cva`), in atomic order to match the design sheets.

- Design sheets: ZETA design canvas, page "Component library"
- Spec: Notion › GameAppZeta › Component library (v0.1)

## Use it

```tsx
import "@zeta/ui/fonts.css";   // self-hosted Inter + Bricolage Grotesque (no Google Fonts calls)
import { ThemeProvider, ToastProvider, Button } from "@zeta/ui";

<ThemeProvider defaultTheme={savedUserTheme} onThemeChange={saveTheme}>
  <ToastProvider>
    <Button variant="primary" icon="play">Log session</Button>
  </ToastProvider>
</ThemeProvider>
```

The app runs Tailwind v4 and imports the theme, which also gives it the tokens as utilities (`bg-surface`, `text-accent`, `bg-status-playing/16`…):

```css
@import "tailwindcss";
@import "@zeta/ui/theme.css";
@source "../node_modules/@zeta/ui/dist";
```

## Theming

- Components use **semantic tokens only**. Tailwind's default palette is removed, so a raw color class won't compile.
- **Themeable** (by the user): `color.*`, `status.*`, `scrim.*`. **Fixed**: type, spacing, radius, elevation, wordmark.
- We ship four themes: **ZETA Default** (dark), **Cartridge** (light), **Save Room** (warm, dark green) and **Water Level** (deep blue). `themes` holds them by id; `{ "base": "cartridge" }` is all it takes to use one.
- A user theme is a small JSON of only the values it changes, on top of its `base` (left out = ZETA Default):

```json
{ "name": "Ocean", "color": { "accent": "#5CE1E6", "bg": "#0A1418" } }
```

- `parseThemeOverrides(json)` gives only what a theme changes (save this, so it keeps following its base); `parseTheme(json)` fills it in. Both validate untrusted JSON against an allowlist (plain colors, color functions, gradients; no quotes, escapes or `url()`), so a shared theme can't load anything remote. Unknown keys and rejected values fall back to the default.
- `<ThemeProvider theme>` is controlled (changes apply live); `defaultTheme` is the uncontrolled initial value. `useTheme().setTheme(...)` calls `onThemeChange` so the app can save it.
- Portaled UI (Sheet, Select) applies the same values via `useThemeStyle()`. Apps without a provider can call `applyTheme()` on `<html>`.
- `src/styles/tokens.css` is generated from `defaultTheme` (`pnpm gen:tokens`, runs on build). Don't edit it by hand.

## What's in it

| Level | Components |
| --- | --- |
| Tokens | `defaultTheme`, `themes`, `ThemeProvider`, `useTheme`, `applyTheme`, `parseTheme`, `resolveTheme` |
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
pnpm --filter @zeta/ui build       # dist/: index.js, index.d.ts and the CSS files
pnpm --filter @zeta/ui test        # vitest + Testing Library
pnpm --filter @zeta/ui typecheck
pnpm --filter @zeta/ui storybook   # http://localhost:6006
```
