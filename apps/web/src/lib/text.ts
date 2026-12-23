/** For searching: lower case and without accents, so "pokemon" finds "Pokémon". */
export const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
