import { describe, expect, it } from "vitest";
import { placeholderArt, placeholderPatternFor, placeholderPatternNames, placeholderPatterns } from "../lib/placeholderArt";

const titles = [
  "Hollow Knight",
  "Celeste",
  "Hades",
  "Stardew Valley",
  "Outer Wilds",
  "Disco Elysium",
  "Elden Ring",
  "Baldur's Gate 3",
  "Return of the Obra Dinn",
  "Tunic",
  "Inscryption",
  "Slay the Spire",
  "Dead Cells",
  "Persona 5 Royal",
  "Final Fantasy VII Remake",
  "Metroid Dread",
  "Super Mario Odyssey",
  "Hollow Tide",
  "Neon Meridian",
  "Ashen Crown",
  "Cocoon",
  "Animal Well",
  "Balatro",
  "Pentiment",
  "Sea of Stars",
  "Chained Echoes",
  "Cassette Beasts",
  "Dave the Diver",
  "Lies of P",
  "Pizza Tower",
  "Hi-Fi Rush",
  "Alan Wake 2",
  "Signalis",
  "Norco",
  "Citizen Sleeper",
  "Spiritfarer",
  "Gris",
  "Ori and the Will of the Wisps",
  "Katana Zero",
  "Hyper Light Drifter",
  "Undertale",
  "Into the Breach",
  "FTL: Faster Than Light",
  "Night in the Woods",
  "A Short Hike",
  "Death's Door",
  "Sable",
  "Unpacking",
  "Loop Hero",
  "Vampire Survivors",
];

describe("placeholderArt", () => {
  // Pinned: if these change, every game's placeholder changed. Scenes are append only.
  it.each([
    ["Hollow Tide", "sunset"],
    ["Resident Evil", "orb"],
    ["igdb:1942", "forest"],
    ["igdb:7346", "moonrise"],
  ] as const)("%s keeps its scene", (seed, scene) => {
    expect(placeholderPatternFor(seed)).toBe(scene);
  });

  it("ignores case and spacing in the seed", () => {
    expect(placeholderPatternFor("  hollow   TIDE ")).toBe(placeholderPatternFor("Hollow Tide"));
    expect(placeholderArt("Hollow Tide")).toBe(placeholderPatterns.sunset);
  });

  it("spreads real titles across most scenes", () => {
    const seen = new Set(titles.map(placeholderPatternFor));
    expect(seen.size).toBeGreaterThanOrEqual(placeholderPatternNames.length - 2);
  });

  it("handles an empty title", () => {
    expect(placeholderPatternNames).toContain(placeholderPatternFor(""));
  });
});
