import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { ThemeProvider, ToastProvider } from "@zeta/ui";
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
          <RouterProvider router={router} />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
