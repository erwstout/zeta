import { resolveTheme, shippedThemeId, type ThemeId, themeIds, themes, themeToCssVars, type ZetaTheme, type ZetaThemeOverrides } from "@zeta/ui/theme";
import { copyButton } from "./copyButton.ts";
import { contrast, customTheme } from "./customTheme.ts";

const root = document.documentElement;
const tiles = document.querySelector<HTMLElement>("#theme-tiles");
const mixer = document.querySelector<HTMLElement>("#theme-mixer");
const bg = document.querySelector<HTMLInputElement>("#theme-bg");
const accent = document.querySelector<HTMLInputElement>("#theme-accent");
const note = document.querySelector<HTMLElement>("#theme-note");
const copy = document.querySelector<HTMLButtonElement>("#theme-copy");
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

const setVars = (el: HTMLElement, theme: ZetaTheme) => {
  el.style.colorScheme = theme.scheme;
  for (const [name, value] of Object.entries(themeToCssVars(theme))) el.style.setProperty(name, value);
};

/** Repaints the page. From a tap, the new colors spread out from the tapped tile. */
function paint(theme: ZetaTheme, from?: HTMLElement) {
  const apply = () => {
    setVars(root, theme);
    root.dataset.scheme = theme.scheme;
    if (themeColor) themeColor.content = theme.color.bg;
  };
  if (!from || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  const box = from.getBoundingClientRect();
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(apply).ready.then(
    () =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        { duration: 450, easing: "ease-out", pseudoElement: "::view-transition-new(root)" },
      ),
    // Skipped, e.g. by a second tap. The colors are applied all the same.
    () => {},
  );
}

if (tiles && mixer && bg && accent && note && copy) {
  /** The theme the two color pickers start from. */
  let base: ThemeId = "zeta";
  let mine: ZetaThemeOverrides = {};

  const buttons = themeIds.map((id) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme-tile";
    button.textContent = themes[id].name;
    setVars(button, themes[id]);
    button.addEventListener("click", () => {
      base = id;
      bg.value = themes[id].color.bg;
      accent.value = themes[id].color.accent;
      update({ base: id }, button);
    });
    const item = document.createElement("li");
    item.append(button);
    tiles.append(item);
    return { id, button };
  });

  const update = (next: ZetaThemeOverrides, from?: HTMLElement) => {
    mine = next;
    const shipped = shippedThemeId(next);
    const { color } = resolveTheme(next);
    for (const { id, button } of buttons) button.setAttribute("aria-pressed", String(id === shipped));
    copy.hidden = shipped !== null || !navigator.clipboard;
    const text =
      shipped !== null
        ? "Pick your own colors, then take them with you."
        : contrast(color.accent, color.bg) < 3
          ? "These two are close. Buttons and links will be hard to see."
          : "Like it? Copy it, then paste it in ZETA under Settings → Display → Customize.";
    // Only when it changes: a screen reader reads it out.
    if (note.textContent !== text) note.textContent = text;
    paint(resolveTheme(next), from);
  };

  for (const input of [bg, accent]) input.addEventListener("input", () => update(customTheme(base, bg.value, accent.value)));
  copyButton(copy, () => JSON.stringify(mine, null, 2));

  // A reload can bring back what the color inputs held. The page itself starts in ZETA Default.
  bg.value = themes.zeta.color.bg;
  accent.value = themes.zeta.color.accent;
  update({ base });
  tiles.hidden = false;
  mixer.hidden = false;
}
