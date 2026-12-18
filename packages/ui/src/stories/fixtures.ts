import type { GameSummary } from "../types/game";

export const sampleGames: GameSummary[] = [
  { id: "1", title: "Hollow Tide", status: "playing", platform: "Switch", ownership: "Physical", minutesPlayed: 1430, genres: ["Adventure", "Puzzle"] },
  { id: "2", title: "Neon Meridian", status: "playing", platform: "PC", ownership: "Steam", minutesPlayed: 310 },
  { id: "3", title: "Mire & Moss", status: "paused", platform: "PS5", ownership: "Digital" },
  { id: "4", title: "Cinder Saints", status: "completed", platform: "PC", ownership: "Steam", rating: 4.5 },
  { id: "5", title: "Lumen Drift", status: "backlog", platform: "Switch", ownership: "Digital", queuePosition: 2 },
  { id: "6", title: "Paper Lanterns", status: "backlog", platform: "PC", ownership: "GOG", queuePosition: 3 },
  { id: "7", title: "Ashen Crown", status: "backlog", platform: "PS5", ownership: "Physical", queuePosition: 1 },
  { id: "8", title: "Starfall Rally", status: "wishlist", platform: "Xbox" },
  { id: "9", title: "Grey Harbor", status: "dropped", platform: "PC" },
];
