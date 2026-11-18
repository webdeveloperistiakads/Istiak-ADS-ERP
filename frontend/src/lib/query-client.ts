import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/types";

export function createQueryClient() {
  const signedOut = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      client.setQueryData(["auth", "me"], null);
    }
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError: signedOut }),
    mutationCache: new MutationCache({ onError: signedOut }),
    defaultOptions: {
      queries: { staleTime: 60_000, retry: false, refetchOnWindowFocus: false },
    },
  });
  return client;
}
