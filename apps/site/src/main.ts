const heroes = import.meta.glob<string>("./art/*-hero.webp", { eager: true, query: "?url", import: "default" });

const hero = document.querySelector<HTMLImageElement>(".hero-art");
const credit = document.querySelector<HTMLElement>("#hero-credit");
const covers = [...document.querySelectorAll<HTMLButtonElement>("button[data-art]")];
let wanted = "";

/** Tap a cover to fill the hero with that game's art. */
async function show(button: HTMLButtonElement) {
  const slug = button.dataset.art ?? "";
  const src = heroes[`./art/${slug}-hero.webp`];
  if (!hero || !credit || !src) return;
  wanted = slug;
  for (const c of covers) c.setAttribute("aria-pressed", String(c === button));

  // Load it first, so the swap never shows a blank hero. A later tap wins.
  const next = new Image();
  next.src = src;
  const loaded = await next.decode().then(
    () => true,
    () => false,
  );
  if (!loaded || wanted !== slug) return;

  // Fade out a copy of the old art on top of the new. The page stays clickable meanwhile.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const old = hero.cloneNode() as HTMLImageElement;
    old.decoding = "sync";
    hero.after(old);
    old.animate({ opacity: [1, 0] }, { duration: 300, easing: "ease-out" }).onfinish = () => old.remove();
  }
  hero.src = src;
  hero.dataset.art = slug;
  credit.textContent = button.dataset.credit ?? "";
}

for (const c of covers) c.addEventListener("click", () => void show(c));

const copy = document.querySelector<HTMLButtonElement>("#copy");
const command = document.querySelector<HTMLElement>("#command");
// The clipboard only exists on HTTPS and localhost. Without it, the command can still be selected.
if (copy && command && navigator.clipboard) {
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    const copied = await navigator.clipboard.writeText(command.textContent ?? "").then(
      () => true,
      () => false,
    );
    copy.textContent = copied ? "Copied" : "Couldn't copy";
    setTimeout(() => {
      copy.textContent = "Copy";
    }, 2000);
  });
}
