import type { PlaySession } from "@zeta/shared";
import { createContext, useContext } from "react";

/** What to log: a game (left out: pick one), or a logged session to edit. */
export interface LogTarget {
  entryId?: number;
  session?: PlaySession;
}

/** App-wide sheets any screen can open. */
export interface AppActions {
  addGame: () => void;
  /** Log a session (for a game, or pick one), or edit a logged one. */
  logSession: (target?: LogTarget) => void;
  /** A game was just finished: the full-screen moment for it. */
  celebrate: (entryId: number) => void;
}

export const AppActionsContext = createContext<AppActions | null>(null);

export function useAppActions(): AppActions {
  const actions = useContext(AppActionsContext);
  if (!actions) throw new Error("useAppActions must be used inside AppShell");
  return actions;
}
