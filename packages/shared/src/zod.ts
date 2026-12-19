import { z } from "zod";

// No `new Function`: ZETA's strict CSP (no unsafe-eval) reports Zod's eval
// probe as a violation in the browser. Every schema file imports z from here
// so this runs before any schema is built.
z.config({ jitless: true });

export { z };
