import { QueryClient, type QueryObserverOptions } from "@tanstack/react-query";

export function createQueryClient(
  queries?: Pick<QueryObserverOptions, "networkMode">,
): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        // Short staleTime so a glance at the board (refetchOnWindowFocus) reflects
        // out-of-process DB writes — binds, subagent discovery, hook updates —
        // instead of waiting out a multi-minute window.
        staleTime: 1000 * 3,
        ...queries,
      },
      mutations: {
        retry: false,
        ...queries,
      },
    },
  });
}

export const queryClient = createQueryClient();
