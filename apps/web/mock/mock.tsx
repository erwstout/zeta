import "@zeta/ui/fonts.css";
import "../src/styles.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import cover from "../../site/src/art/supertuxkart-cover.webp?inline";
import c1 from "../../site/src/art/wesnoth-cover.webp?inline";
import c2 from "../../site/src/art/0ad-cover.webp?inline";
import c3 from "../../site/src/art/warzone-2100-cover.webp?inline";
import { App } from "../src/App.tsx";
import { createAppRouter, createQueryClient } from "../src/router.tsx";
import { fakeApi, makeEntry } from "../src/test/fakeApi.ts";
import { type Design, pick, shots, useMock } from "./variant.ts";

const related = (igdbId: number, title: string, coverUrl: string, releaseYear: number, genres: string[]) => ({
  igdbId,
  title,
  coverUrl,
  releaseYear,
  genres,
  relation: "similar" as const,
  comingSoon: false,
  summary: null,
});
fakeApi({
  lookups: { configured: true, enabled: true, available: true } as never,
  entries: [
    makeEntry({
      id: 1,
      platforms: ["PC"],
      storefront: "Direct",
      upNextPosition: 1,
      createdAt: "2026-12-20T10:00:00.000Z",
      game: {
        id: 1,
        source: "igdb",
        sourceId: "101",
        title: "SuperTux\u200bKart",
        releaseYear: 2007,
        genres: ["Racing", "Arcade"],
        studios: ["SuperTuxKart Team"],
        gameModes: ["Single player", "Multiplayer", "Split screen"],
        coverUrl: cover,
        heroUrl: shots[0]!,
        summary:
          "A 3D open source arcade racer with a variety of characters, tracks and modes to play. Race underwater, through farmlands and jungles, or even in space.\n\nSample game. Pictures by the SuperTuxKart team; related covers by the 0 A.D., Wesnoth and Warzone 2100 teams. All openly licensed.",
        timeToBeat: { hastily: 240, normally: 480, completely: 1200 } as never,
      },
    }),
  ],
  related: [
    related(1, "0 A.D.", c2, 2024, ["Strategy"]),
    related(2, "The Battle for Wesnoth", c1, 2005, ["Strategy"]),
    related(3, "Warzone 2100", c3, 1999, ["Strategy"]),
  ],
});

const names: Record<Design, string> = { row: "Row", button: "Button" };
const show = (d: Design, behavior: ScrollBehavior) => {
  const row = document.querySelector('section[aria-label="Screenshots"]');
  if (d === "button") window.scrollTo({ top: 0, behavior });
  else if (row) window.scrollTo({ top: row.getBoundingClientRect().top + scrollY - 150, behavior });
};
/** Not part of the design: switches between the two. */
function Switch() {
  const { design } = useMock();
  useEffect(() => {
    const t = setTimeout(() => show(design, matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"), 350);
    return () => clearTimeout(t);
  }, [design]);
  return (
    <div
      role="group"
      aria-label="Design"
      style={{
        position: "fixed",
        zIndex: 45,
        left: 16,
        bottom: "calc(env(safe-area-inset-bottom) + 74px)",
        display: "flex",
        gap: 4,
        padding: 4,
        borderRadius: 99,
        background: "#fff",
        boxShadow: "0 8px 30px #000a",
        font: "600 13px Inter Variable, sans-serif",
        whiteSpace: "nowrap",
      }}
    >
      {(["row", "button"] as const).map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={design === d}
          onClick={() => pick(d)}
          style={{
            minHeight: 40,
            padding: "0 18px",
            borderRadius: 99,
            background: design === d ? "#0D0E12" : "transparent",
            color: design === d ? "#fff" : "#444",
          }}
        >
          {names[d]}
        </button>
      ))}
    </div>
  );
}
const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ["/library/1"] }) });
createRoot(document.getElementById("root")!).render(
  <>
    <App router={router} queryClient={createQueryClient()} />
    <Switch />
  </>,
);
