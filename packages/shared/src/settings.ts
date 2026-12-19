import { z } from "./zod.ts";
import { normalizePlatforms } from "./platform.ts";

/** How the library shows games by default. */
export const libraryViews = ["grid", "list"] as const;
export const libraryViewSchema = z.enum(libraryViews);
export type LibraryViewSetting = z.infer<typeof libraryViewSchema>;

const tokenMap = (max: number) => z.record(z.string().max(40), z.string().max(max)).optional();

/**
 * A user theme: only the token values it changes. The server stores it as
 * given (size-capped); the web app drops unknown keys and unsafe values
 * before applying it (see `resolveTheme` in @zeta/ui).
 */
export const themeSchema = z.object({
  name: z.string().max(80).optional(),
  scheme: z.enum(["dark", "light"]).optional(),
  color: tokenMap(200),
  status: tokenMap(200),
  scrim: tokenMap(512),
});
export type ThemeSetting = z.infer<typeof themeSchema>;

const storefront = z.string().trim().min(1).max(60);

/** Display and "what I own" settings, as the API returns them. */
export interface AppSettings {
  /** null = ZETA Default. */
  theme: ThemeSetting | null;
  libraryView: LibraryViewSetting;
  /** Platforms I own, offered first when adding or editing a game. */
  platforms: string[];
  /** Storefronts and formats I use (Steam, Physical…). */
  storefronts: string[];
  /** Discover's series row shows games that aren't out yet. Default on. */
  discoverUnreleased: boolean;
}

export const settingsPatchSchema = z
  .object({
    theme: themeSchema.nullable(),
    libraryView: libraryViewSchema,
    platforms: z.array(z.string().trim().min(1).max(60)).max(50).transform(normalizePlatforms),
    storefronts: z
      .array(storefront)
      .max(50)
      .transform((list) => [...new Set(list)]),
    discoverUnreleased: z.boolean(),
  })
  .partial();
export type SettingsPatch = z.output<typeof settingsPatchSchema>;

/** Passwords: long enough to matter, short enough to hash quickly. */
const password = z.string().min(8, "Use at least 8 characters").max(200);

/** What the web app needs before showing anything: login and first-run state. */
export interface AuthStatus {
  /** A password is set: every API call needs a session. */
  enabled: boolean;
  /** This browser has a valid session (always true when login is off). */
  authenticated: boolean;
  /** First-run setup is done (or skipped). */
  onboarded: boolean;
}

export const loginSchema = z.object({ password: z.string().min(1).max(200) });

/** Turn login on, or change the password. `currentPassword` is required when login is already on. */
export const setPasswordSchema = z.object({
  currentPassword: z.string().max(200).optional(),
  password,
});

/** Turn login off. Needs the current password. */
export const disableLoginSchema = z.object({ password: z.string().min(1).max(200) });

/** One nightly (or manual) SQLite backup in /data/backups. */
export interface BackupInfo {
  name: string;
  bytes: number;
  /** ISO time the file was written. */
  createdAt: string;
}

export interface BackupStatus {
  /** False when the database is not a file (tests) or backups can't be written. */
  available: boolean;
  /** Newest first. */
  backups: BackupInfo[];
  /** How many are kept. */
  keep: number;
}
