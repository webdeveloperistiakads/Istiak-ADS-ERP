import type { ApiClient } from "./types";

/** All adapter methods are async. Load mock modules only on an actual mock request. */
export function lazyClient(load: () => Promise<ApiClient>): ApiClient {
  let client: Promise<ApiClient> | undefined;
  return new Proxy({} as ApiClient, {
    get: (_, group: keyof ApiClient) =>
      new Proxy(
        {},
        {
          get:
            (_, method: string) =>
            async (...args: unknown[]) => {
              const adapter = await (client ??= load());
              const methods = adapter[group] as unknown as Record<string, (...args: unknown[]) => unknown>;
              return methods[method](...args);
            },
        },
      ),
  });
}
