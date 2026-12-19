import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { ThemeProvider, ToastProvider, useTheme } from "@zeta/ui";
import { useEffect } from "react";
import type { AppRouter } from "./router.tsx";

export interface AppProps {
  router: AppRouter;
  queryClient: QueryClient;
}

/**
 * Providers for the whole app. The theme is ZETA Default for now; saving a
 * user theme comes with the settings API.
 */
export function App({ router, queryClient }: AppProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider className="min-h-dvh">
        <ToastProvider>
          <ThemeColorMeta />
          <RouterProvider router={router} />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/** Keeps the browser's theme-color (phone status bar) in step with the theme. */
function ThemeColorMeta() {
  const bg = useTheme().theme.color.bg;
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [bg]);
  return null;
}
