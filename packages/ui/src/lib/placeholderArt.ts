/**
 * CSS-drawn scenes for games with no art, from the prototype's hero art.
 * Art is content, not UI: like a real cover, these keep their own colors in every theme.
 * Each one is a CSS `background` value that works at any size and aspect ratio.
 */
export const placeholderPatterns = {
  sunset:
    "radial-gradient(circle at 74% 30%, #FFE8A3 0 11%, transparent 11.5%), radial-gradient(140% 40% at 50% 108%, #0B3C49 0 60%, transparent 60.5%), radial-gradient(120% 40% at 25% 100%, #12606E 0 55%, transparent 55.5%), linear-gradient(180deg, #F28F6B 0%, #C2477A 55%, #3B1E54 100%)",
  synthwave:
    "radial-gradient(circle at 50% 100%, #FFB86B 0 30%, #FF3D9A 30.5% 44%, transparent 44.5%) 0 0/100% 58% no-repeat, linear-gradient(180deg, #12042E 0%, #45107A 58%, transparent 58%), repeating-linear-gradient(90deg, #22E5D4 0 2px, transparent 2px 34px), repeating-linear-gradient(180deg, #22E5D4 0 2px, transparent 2px 22px), #0A0420",
  volcano:
    "radial-gradient(circle at 50% 34%, #FFB000 0 6%, transparent 6.5%), conic-gradient(from 150deg at 50% 56%, #2B0F0F 0 60deg, transparent 60deg), conic-gradient(from 140deg at 20% 72%, #3E1414 0 80deg, transparent 80deg), conic-gradient(from 140deg at 82% 66%, #4A1A16 0 80deg, transparent 80deg), linear-gradient(180deg, #E2531E, #7A1E12)",
  nebula:
    "radial-gradient(circle at 50% 46%, transparent 0 14%, #4CC9F0 14.5% 18%, transparent 18.5% 27%, #F72585 27.5% 30%, transparent 30.5% 41%, #B5179E 41.5% 43%, transparent 43.5%), #10002B",
  deepSea:
    "radial-gradient(circle at 50% 46%, #90E0EF 0 12%, transparent 12.5% 28%, #00B4D8 28.5% 30%, transparent 30.5%), radial-gradient(#fff 1px, transparent 1.6px) 0 0/30px 30px, #03045E",
  moonrise:
    "radial-gradient(circle at 68% 66%, #FF7B54 0 22%, transparent 22.5%), radial-gradient(circle at 68% 66%, transparent 0 29%, rgba(255,214,165,.8) 29.5% 31%, transparent 31.5%), radial-gradient(#fff 1px, transparent 1.6px) 0 0/26px 26px, #0B1026",
  fireflies:
    "radial-gradient(circle at 28% 34%, #FFD27A 0 8%, transparent 8.5%), radial-gradient(circle at 64% 20%, #FFB347 0 6%, transparent 6.5%), radial-gradient(circle at 78% 50%, #FFD27A 0 7%, transparent 7.5%), radial-gradient(circle at 44% 66%, #FF9F43 0 5%, transparent 5.5%), linear-gradient(180deg, #1D1B3A, #3A2C5E)",
  forest:
    "radial-gradient(circle at 24% 46%, #9BE564 0 14%, transparent 14.5%), radial-gradient(circle at 55% 38%, #4FA845 0 18%, transparent 18.5%), radial-gradient(circle at 84% 48%, #9BE564 0 13%, transparent 13.5%), linear-gradient(180deg, transparent 64%, #2F5233 64%), linear-gradient(180deg, #B7E4C7, #52B788)",
  peaks:
    "conic-gradient(from 150deg at 50% 36%, #E0FBFC 0 60deg, transparent 60deg), conic-gradient(from 145deg at 18% 58%, #C2DFE3 0 70deg, transparent 70deg), conic-gradient(from 145deg at 86% 52%, #9DB4C0 0 70deg, transparent 70deg), linear-gradient(180deg, #253237, #5C6B73)",
  dawn: "radial-gradient(circle at 50% 120%, #FFBA08 0 30%, #F48C06 30% 42%, #DC2F02 42% 56%, transparent 56.5%), #370617",
  waves: "radial-gradient(circle at 50% 0, transparent 14px, #2A9D8F 15px 22px, transparent 23px) 0 0/36px 26px, #264653",
  quilt: "conic-gradient(from 45deg, #FFBE0B 0 25%, #FB5607 0 50%, #FF006E 0 75%, #8338EC 0) 0 0/80px 80px",
  racer:
    "linear-gradient(115deg, transparent 38%, #E63946 38% 56%, transparent 56%), conic-gradient(#111 25%, #E9E4D4 0 50%, #111 0 75%, #E9E4D4 0) 0 0/56px 56px",
  orb: "radial-gradient(circle at 50% 42%, #FFD6FF 0 20%, #0D0E12 20.5% 23%, transparent 23.5%), repeating-linear-gradient(135deg, #7B2CBF 0 18px, #9D4EDD 18px 36px)",
} as const;

export type PlaceholderPattern = keyof typeof placeholderPatterns;

export const placeholderPatternNames = Object.keys(placeholderPatterns) as PlaceholderPattern[];

/** FNV-1a: a small, well-spread string hash. */
function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The pattern for a game, picked at random but stable: the same seed (the title) always gets
 * the same scene, so a game looks the same in the library, Discover and on reload.
 */
export function placeholderPatternFor(seed: string): PlaceholderPattern {
  return placeholderPatternNames[hash(seed) % placeholderPatternNames.length] ?? "sunset";
}

/** CSS `background` for a game with no art. */
export function placeholderArt(seed: string) {
  return placeholderPatterns[placeholderPatternFor(seed)];
}
