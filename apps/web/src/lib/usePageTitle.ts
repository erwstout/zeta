import { useEffect } from "react";

/** Sets the browser tab's title. Leave it out (undefined) while the name is still loading. */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · ZETA`;
  }, [title]);
}
