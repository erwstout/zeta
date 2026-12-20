import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", env: { ZETA_LOG_LEVEL: "silent" } },
});
