import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";

describe("config", () => {
  it("defaults to the Docker layout", () => {
    const c = loadConfig({}, "/app/dist");
    expect(c).toMatchObject({ port: 8080, dataDir: "/data", dbFile: "/data/zeta.db", imagesDir: "/data/images" });
  });

  it("reads env vars", () => {
    const c = loadConfig({ PORT: "3000", ZETA_DATA_DIR: "/srv/zeta", ZETA_WEB_DIR: "/srv/web" }, "/app/dist");
    expect(c).toMatchObject({ port: 3000, dbFile: "/srv/zeta/zeta.db", webDir: "/srv/web" });
  });

  it("reads proxy, host and reset switches", () => {
    expect(loadConfig({}, "/app/dist")).toMatchObject({ trustProxy: false, allowedHosts: [], resetLogin: false });
    const c = loadConfig({ ZETA_TRUST_PROXY: "1", ZETA_ALLOWED_HOSTS: " Zeta.Example.com:443, games.example ", ZETA_RESET_LOGIN: "true" }, "/app/dist");
    expect(c).toMatchObject({ trustProxy: true, allowedHosts: ["zeta.example.com", "games.example"], resetLogin: true });
  });

  it("rejects a bad port", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/PORT/);
  });
});
