import { createMemoryHistory } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { App } from "../App.tsx";
import { createAppRouter, createQueryClient } from "../router.tsx";

/** Renders the whole app at a URL, over whatever `fakeApi` was set up. Queries don't retry. */
export function renderApp(path: string) {
  const queryClient = createQueryClient({ retry: false });
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<App router={router} queryClient={queryClient} />);
  return { router, queryClient };
}

/** Same, for tests that only need the router. */
export const renderAt = (path: string) => renderApp(path).router;

/** A ConfirmSheet ignores taps right after it opens (useSettling): wait that out before confirming. */
export const settled = () => new Promise((done) => setTimeout(done, 650));
