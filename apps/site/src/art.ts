/**
 * The game art on the site. It is openly licensed and republished with credit, except where
 * `license` is "Used with permission": that art is here by its maker's okay, for this site only.
 *
 * To swap a game: replace its files in ./art (and retake ./screens), then edit its entry here.
 * The buttons under the hero and the credits in the footer are built from this list.
 */
export interface GameArt {
  /** File name in ./art: `<slug>-cover.webp`, and `<slug>-hero.webp` when `hero` is set. */
  slug: string;
  title: string;
  url: string;
  credit: string;
  license: keyof typeof licenses | "Used with permission";
  /** Has art large enough to fill the hero. The first one is shown on load. */
  hero?: true;
}

const licenses = {
  "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  "GPL 2.0+": "https://www.gnu.org/licenses/old-licenses/gpl-2.0.html",
} as const;

export const art: GameArt[] = [
  {
    slug: "too-much-baggage",
    title: "Too Much Baggage",
    url: "https://store.steampowered.com/app/5124540/Too_Much_Baggage/",
    credit: "Turbo Moth Games",
    license: "Used with permission",
    hero: true,
  },
  { slug: "0ad", title: "0 A.D.", url: "https://play0ad.com", credit: "Wildfire Games", license: "CC BY-SA 3.0", hero: true },
  {
    slug: "unknown-horizons",
    title: "Unknown Horizons",
    url: "https://unknown-horizons.org",
    credit: "Unknown Horizons Team",
    license: "CC BY-SA 3.0",
    hero: true,
  },
  { slug: "wesnoth", title: "The Battle for Wesnoth", url: "https://www.wesnoth.org", credit: "Wesnoth contributors", license: "GPL 2.0+", hero: true },
  { slug: "freedroidrpg", title: "FreedroidRPG", url: "https://www.freedroid.org", credit: "FreedroidRPG Team", license: "GPL 2.0+", hero: true },
  { slug: "warzone-2100", title: "Warzone 2100", url: "https://wz2100.net", credit: "Bruce V. Edwards", license: "CC BY-SA 3.0", hero: true },
  { slug: "widelands", title: "Widelands", url: "https://www.widelands.org", credit: "Widelands Development Team", license: "GPL 2.0+", hero: true },
  { slug: "supertuxkart", title: "SuperTuxKart", url: "https://supertuxkart.net", credit: "Jean-Manuel Clémençon", license: "CC BY-SA 4.0" },
  { slug: "flare", title: "Flare: Empyrean Campaign", url: "https://flarerpg.org", credit: "Clint Bellanger and others", license: "CC BY-SA 3.0" },
  { slug: "endless-sky", title: "Endless Sky", url: "https://endless-sky.github.io", credit: "Maximilian Korber", license: "CC BY-SA 4.0" },
];

const licenseHtml = (license: GameArt["license"]) =>
  license === "Used with permission" ? "used with permission" : `<a href="${licenses[license]}">${license}</a>`;

export const artHtml = {
  buttons: (list: GameArt[]) =>
    list
      .filter((g) => g.hero)
      .map(
        (
          g,
          i,
        ) => `<li><button type="button" class="cover" data-art="${g.slug}" data-credit="${g.title} · ${g.credit}" aria-pressed="${i === 0}" aria-label="Show art from ${g.title}">
          <img src="./src/art/${g.slug}-cover.webp" alt="" width="480" height="640" />
        </button></li>`,
      )
      .join("\n"),
  credits: (list: GameArt[]) => list.map((g) => `<li><a href="${g.url}">${g.title}</a> <span>${g.credit}, ${licenseHtml(g.license)}</span></li>`).join("\n"),
};
