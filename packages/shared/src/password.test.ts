import { describe, expect, it } from "vitest";
import { checkPassword, passphraseWords, passwordProblem } from "./password.ts";

describe("password strength", () => {
  it("refuses short and common passwords", () => {
    expect(checkPassword("short")).toMatchObject({ ok: false, warning: "Use at least 8 characters" });
    expect(checkPassword("password1")).toMatchObject({ score: 0, ok: false });
    expect(checkPassword("Passw0rd!")).toMatchObject({ ok: false });
  });

  it("treats ZETA's own words as easy to guess", () => {
    expect(checkPassword("zetabacklog").ok).toBe(false);
  });

  it("accepts passphrases and long random strings", () => {
    expect(checkPassword("violin ember dusk")).toMatchObject({ score: 4, ok: true, warning: null });
    expect(checkPassword("q7#Vt9!mWz2$").ok).toBe(true);
  });

  it("gives a crack time and a reason the server can show", () => {
    expect(checkPassword("violin ember dusk").crackTime).toBe("centuries");
    expect(passwordProblem("violin ember dusk")).toBeNull();
    expect(passwordProblem("zeta2024!")).toBe("It rates Fair, and needs Good or better. Add more words that are less common.");
  });

  it("ships a diceware list for passphrases", () => {
    expect(passphraseWords).toHaveLength(7776);
  });
});
