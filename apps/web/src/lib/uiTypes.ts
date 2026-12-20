import type { GameStatus, LibraryViewSetting } from "@zeta/shared";
import type { GameStatus as UiGameStatus, LibraryView } from "@zeta/ui";

/*
 * @zeta/ui is a standalone design system, so it names a few app types itself.
 * These checks fail the typecheck if they drift from @zeta/shared's.
 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export const sameGameStatus: Same<GameStatus, UiGameStatus> = true;
export const sameLibraryView: Same<LibraryViewSetting, LibraryView> = true;
