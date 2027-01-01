import { z } from "./zod.ts";
import { MAX_NAME_LENGTH, normalizePlatforms } from "./platform.ts";
import { canonicalTimeZone } from "./timeZone.ts";

/** Turns something on or off: lookups, Steam import and sync, Home Assistant sensors, the daily update check. */
export const switchSchema = z.object({ enabled: z.boolean() });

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
  /** The shipped theme it starts from. With nothing else, it is that theme. */
  base: z.string().max(40).optional(),
  name: z.string().max(80).optional(),
  scheme: z.enum(["dark", "light"]).optional(),
  color: tokenMap(200),
  status: tokenMap(200),
  scrim: tokenMap(512),
});
export type ThemeSetting = z.infer<typeof themeSchema>;

const storefront = z.string().trim().min(1).max(MAX_NAME_LENGTH);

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
  /** Discover and Related games leave out other versions of games in my library (not newer remakes). Default off. */
  hideVersions: boolean;
  /** The server's time zone, e.g. "America/New_York": decides the day for start and finish dates and Steam play, and when nightly backups run. */
  timeZone: string;
}

const timeZoneSchema = z
  .string()
  .max(100)
  .transform((name, ctx) => {
    const timeZone = canonicalTimeZone(name);
    if (timeZone) return timeZone;
    ctx.addIssue({ code: "custom", message: "The server doesn't know that time zone" });
    return z.NEVER;
  });

export const settingsPatchSchema = z
  .object({
    theme: themeSchema.nullable(),
    libraryView: libraryViewSchema,
    platforms: z.array(z.string().trim().min(1).max(MAX_NAME_LENGTH)).max(50).transform(normalizePlatforms),
    storefronts: z
      .array(storefront)
      .max(50)
      .transform((list) => [...new Set(list)]),
    discoverUnreleased: z.boolean(),
    hideVersions: z.boolean(),
    timeZone: timeZoneSchema,
  })
  .partial();
export type SettingsPatch = z.output<typeof settingsPatchSchema>;

/** Passwords: long enough to matter, short enough to hash quickly. */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;
/** New passwords need at least this zxcvbn score (0–4): "Good". The server enforces it. */
export const MIN_PASSWORD_SCORE = 3;
const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(MAX_PASSWORD_LENGTH, `Use at most ${MAX_PASSWORD_LENGTH} characters`);

/** zxcvbn's score: 0 is guessable in seconds, 4 is very hard to guess. */
export type PasswordScore = 0 | 1 | 2 | 3 | 4;

/** How strong a password is, from `checkPassword` in `@zeta/shared/password`. */
export interface PasswordStrength {
  score: PasswordScore;
  /** Long and strong enough to save. */
  ok: boolean;
  /** The main thing wrong with it, if anything. */
  warning: string | null;
  /** Ways to make it stronger. */
  suggestions: string[];
  /** Rough time to crack it offline against ZETA's slow hash, e.g. "3 years". */
  crackTime: string;
}

/** A word for each score, for meters. */
export const passwordScoreLabels: Record<PasswordScore, string> = {
  0: "Very weak",
  1: "Weak",
  2: "Fair",
  3: "Good",
  4: "Strong",
};

/** What the web app needs before showing anything: login and first-run state. */
export interface AuthStatus {
  /** A password is set: every API call needs a session. */
  enabled: boolean;
  /** This browser has a valid session (always true when login is off). */
  authenticated: boolean;
  /** First-run setup is done (or skipped). */
  onboarded: boolean;
  /** Opened through Home Assistant. */
  homeAssistant?: true;
  /** Opened through Home Assistant, whose login is enough here. Without it, ZETA asks for its password there too. */
  skipPassword?: true;
  /** Opened through Home Assistant: where ZETA itself is on the home network. Missing when its port is off or unknown. */
  ownAddress?: string;
  /** The password can't be changed or turned off, nor other devices logged out (ZETA_LOCK_LOGIN, for a demo whose password is shared). */
  locked?: boolean;
}

/** A device that is logged in to ZETA. */
export interface LoggedInDevice {
  id: string;
  /** What its browser says it is, e.g. "Chrome on Pixel 10 Pro". Null when it doesn't say, or (with `lastSeenAt` null) wasn't asked yet. */
  name: string | null;
  loggedInAt: string;
  /** Last use, to within a few minutes. Null when not seen since ZETA started keeping this. */
  lastSeenAt: string | null;
  /** The device asking. */
  current: boolean;
}

/** The current password: to log in, or to turn login off. */
export const currentPasswordSchema = z.object({ password: z.string().min(1).max(MAX_PASSWORD_LENGTH) });

/** Whether Home Assistant's login is enough to open ZETA there. */
export const skipPasswordSchema = z.object({ skipPassword: z.boolean() });

/** Turn login on, or change the password. `currentPassword` is required when login is already on. */
export const setPasswordSchema = z.object({
  currentPassword: z.string().max(MAX_PASSWORD_LENGTH).optional(),
  password,
});

/** One nightly (or manual) SQLite backup in /data/backups. */
export interface BackupInfo {
  name: string;
  bytes: number;
  /** ISO time the file was written. */
  createdAt: string;
}

export interface BackupStatus {
  /** False when the database is not a file (tests). */
  available: boolean;
  /** Newest first. */
  backups: BackupInfo[];
  /** How many are kept. */
  keep: number;
}
