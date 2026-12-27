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

  it("locks the login only when asked", () => {
    expect(loadConfig({}, "/app/dist").lockLogin).toBe(false);
    expect(loadConfig({ ZETA_LOCK_LOGIN: "0" }, "/app/dist").lockLogin).toBe(false);
    expect(loadConfig({ ZETA_LOCK_LOGIN: "1" }, "/app/dist").lockLogin).toBe(true);
  });

  it("reads and checks the trusted proxy list", () => {
    expect(loadConfig({}, "/app/dist").trustedProxies).toEqual([]);
    expect(loadConfig({ ZETA_TRUSTED_PROXIES: " 172.18.0.0/16, 10.0.0.2 ,fd00::/8" }, "/app/dist").trustedProxies).toEqual([
      "172.18.0.0/16",
      "10.0.0.2",
      "fd00::/8",
    ]);
    for (const bad of ["caddy", "10.0.0.0/33", "10.0.0.0/x", "::1/129", "10.0.0.0/8/junk"]) {
      expect(() => loadConfig({ ZETA_TRUSTED_PROXIES: bad }), bad).toThrow(/ZETA_TRUSTED_PROXIES/);
    }
  });

  it("reads the MQTT broker, and keeps its login out of the address and of errors", () => {
    expect(loadConfig({}, "/app/dist").mqtt).toBeNull();
    expect(loadConfig({ ZETA_MQTT_URL: "mqtt://nas:1883/", ZETA_MQTT_USERNAME: "zeta", ZETA_MQTT_PASSWORD: " p " }, "/app/dist").mqtt).toEqual({
      url: "mqtt://nas:1883",
      username: "zeta",
      password: " p ",
    });
    for (const url of ["nas:1883", "http://nas", "mqtt://", "mqtt://me:hunter2@nas"]) {
      expect(() => loadConfig({ ZETA_MQTT_URL: url }), url).toThrow(/^(?!.*hunter2).*ZETA_MQTT_URL/);
    }
    expect(() => loadConfig({ ZETA_MQTT_PASSWORD: "x" })).toThrow(/need ZETA_MQTT_URL/);
    expect(() => loadConfig({ ZETA_MQTT_URL: "mqtt://nas", ZETA_MQTT_PASSWORD: "x" })).toThrow(/needs ZETA_MQTT_USERNAME/);
  });

  it("reads and checks the client address header", () => {
    expect(loadConfig({}, "/app/dist").clientIpHeader).toBeUndefined();
    expect(loadConfig({ ZETA_CLIENT_IP_HEADER: " CF-Connecting-IP " }, "/app/dist").clientIpHeader).toBe("CF-Connecting-IP");
    for (const bad of ["CF Connecting IP", "x-real-ip,cf-connecting-ip", "a:b"]) {
      expect(() => loadConfig({ ZETA_CLIENT_IP_HEADER: bad }), bad).toThrow(/ZETA_CLIENT_IP_HEADER/);
    }
  });

  it("reads Watchtower settings, both or neither", () => {
    expect(loadConfig({}, "/app/dist").watchtower).toBeNull();
    expect(loadConfig({ ZETA_WATCHTOWER_URL: "http://watchtower:8080/", ZETA_WATCHTOWER_TOKEN: " s3cret " }, "/app/dist").watchtower).toEqual({
      url: "http://watchtower:8080",
      token: "s3cret",
      image: "ghcr.io/erwstout/zeta",
    });
    const tagged = { ZETA_WATCHTOWER_URL: "http://wt:8080", ZETA_WATCHTOWER_TOKEN: "t", ZETA_IMAGE: "registry.local:5000/me/zeta:0.6" };
    expect(loadConfig(tagged, "/app/dist").watchtower?.image).toBe("registry.local:5000/me/zeta");
    expect(() => loadConfig({ ZETA_WATCHTOWER_URL: "http://wt:8080" })).toThrow(/go together/);
    expect(() => loadConfig({ ZETA_WATCHTOWER_TOKEN: "t" })).toThrow(/go together/);
    expect(() => loadConfig({ ZETA_WATCHTOWER_URL: "watchtower", ZETA_WATCHTOWER_TOKEN: "t" })).toThrow(/must be a URL/);
    // Without the value: it can hold a password.
    expect(() => loadConfig({ ZETA_WATCHTOWER_URL: "http://me:hunter2@", ZETA_WATCHTOWER_TOKEN: "t" })).toThrow(/^(?!.*hunter2).*must be a URL/);
    expect(() => loadConfig({ ZETA_WATCHTOWER_URL: "ftp://wt", ZETA_WATCHTOWER_TOKEN: "t" })).toThrow(/http/);
  });

  it("knows when it runs as a Home Assistant app", () => {
    expect(loadConfig({}, "/app/dist").homeAssistant).toBe(false);
    expect(loadConfig({ ZETA_HOME_ASSISTANT: "1" }, "/app/dist").homeAssistant).toBe(true);
  });

  it("takes a blank variable as not set", () => {
    const blank = { ZETA_DATA_DIR: "", ZETA_WEB_DIR: " ", ZETA_MIGRATIONS_DIR: "", HOST: "", PORT: "" };
    expect(loadConfig(blank, "/app/dist")).toEqual(loadConfig({}, "/app/dist"));
  });

  it("rejects a bad port", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/PORT/);
  });
});
