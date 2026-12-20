/**
 * Password strength, with zxcvbn-ts. Its word lists are a few MB, so this file
 * is its own entry (`@zeta/shared/password`): the web app loads it only on
 * screens that set a password, and the main bundle stays small.
 */
import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import * as common from "@zxcvbn-ts/language-common";
import * as en from "@zxcvbn-ts/language-en";
import { MIN_PASSWORD_LENGTH, MIN_PASSWORD_SCORE, type PasswordStrength, passwordScoreLabels } from "./settings.ts";

const zxcvbn = new ZxcvbnFactory({
  dictionary: { ...common.dictionary, ...en.dictionary },
  graphs: common.adjacencyGraphs,
  translations: en.translations,
  // Catches near misses of common passwords ("passw0rd1").
  useLevenshteinDistance: true,
});

/** Words anyone guessing a ZETA password would try first. */
const APP_WORDS = ["zeta", "zetaapp", "backlog", "games", "gaming", "library", "selfhosted", "homelab"];

/** Scores a password. `ok` is the bar the server holds new passwords to. */
export function checkPassword(password: string): PasswordStrength {
  const result = zxcvbn.check(password, APP_WORDS);
  const tooShort = password.length < MIN_PASSWORD_LENGTH;
  return {
    score: result.score,
    ok: !tooShort && result.score >= MIN_PASSWORD_SCORE,
    warning: tooShort ? `Use at least ${MIN_PASSWORD_LENGTH} characters` : result.feedback.warning,
    suggestions: result.feedback.suggestions,
    // ZETA hashes with scrypt, so "slow hashing" is the honest offline estimate.
    crackTime: result.crackTimes.offlineSlowHashingXPerSecond.display,
  };
}

/** Why the server refuses a password, or null when it's fine. */
export function passwordProblem(password: string): string | null {
  const s = checkPassword(password);
  if (s.ok) return null;
  const bar = passwordScoreLabels[MIN_PASSWORD_SCORE];
  const fallback = `It rates ${passwordScoreLabels[s.score]}, and needs ${bar} or better`;
  return [s.warning ?? fallback, s.suggestions[0] ?? "Add more words or characters."]
    .map((line) => (/[.!?]$/.test(line) ? line : `${line}.`))
    .join(" ");
}

/** The diceware word list, for suggesting passphrases. */
export const passphraseWords: readonly string[] = common.dictionary["diceware-common"];
