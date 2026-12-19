import type { PlaySession } from "@zeta/shared";
import { createContext, useContext } from "react";

/** App-wide sheets any screen can open. */
export interface AppActions {
  addGame: () => void;
  /** Log a session (for a game, or pick one), or edit a logged one. */
  logSession: (target?: { entryId?: number; session?: PlaySession }) => void;
}

export const AppActionsContext = createContext<AppActions | null>(null);

export function useAppActions(): AppActions {
  const actions = useContext(AppActionsContext);
  if (!actions) throw new Error("useAppActions must be used inside AppShell");
  return actions;
}
