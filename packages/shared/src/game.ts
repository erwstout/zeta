import { z } from "./zod.ts";

/** One clear status per game, no overlapping flags. */
export const gameStatuses = [
  "wishlist",
  "backlog",
  "playing",
  "paused",
  "completed",
  "dropped",
] as const;

export const gameStatusSchema = z.enum(gameStatuses);
export type GameStatus = z.infer<typeof gameStatusSchema>;

/** Where a game's metadata came from. */
export const gameSources = ["manual", "igdb"] as const;
export const gameSourceSchema = z.enum(gameSources);
export type GameSource = z.infer<typeof gameSourceSchema>;

/** Rating in half stars: 1 = half a star, 10 = five stars. */
export const ratingSchema = z.number().int().min(1).max(10);

export const importSources = ["steam", "backloggd", "playnite", "csv"] as const;
export const importSourceSchema = z.enum(importSources);
export type ImportSource = z.infer<typeof importSourceSchema>;

/**
 * An import's life: matching ("running"), waiting for me ("review"), adding
 * games ("applying"), then "done". "failed" when it stopped on an error.
 */
export const importJobStatuses = ["pending", "running", "review", "applying", "done", "failed"] as const;
export const importJobStatusSchema = z.enum(importJobStatuses);
export type ImportJobStatus = z.infer<typeof importJobStatusSchema>;
