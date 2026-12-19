import { queryOptions } from "@tanstack/react-query";
import type { ApiRoutes } from "@zeta/server/api";
import { hc } from "hono/client";

/**
 * Typed client for the ZETA API. Request and response types come straight
 * from the server's Hono routes, so there is no codegen step.
 */
export function createApiClient(baseUrl = "/api", fetchImpl?: typeof fetch) {
  return hc<ApiRoutes>(baseUrl, fetchImpl ? { fetch: fetchImpl } : undefined);
}

export type ApiClient = ReturnType<typeof createApiClient>;

export const api = createApiClient();

export const healthQuery = (client: ApiClient = api) =>
  queryOptions({
    queryKey: ["health"],
    // 503 still carries a Health body, so read it either way.
    queryFn: async () => (await client.health.$get()).json(),
  });
