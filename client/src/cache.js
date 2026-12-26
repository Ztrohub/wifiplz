// Local cache for PUBLIC data only (geo lists, popular spots, search results).
// These responses are the same for every user, so they can be kept on the device in IndexedDB.
// Anything per user (login, bookmarks, votes, profile, location details with votes) never goes through
// publicGet() and is never saved here.
import { QueryClient } from '@tanstack/react-query';
import { createStore, get, set, del } from 'idb-keyval';
import { api } from './api.js';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // public lists are reused for a minute before a background refresh
      gcTime: 24 * 60 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const store = createStore('wifiplz', 'public-cache');

// Used by PersistQueryClientProvider. Saves one snapshot in IndexedDB.
export const persister = {
  persistClient: (client) => set('client', client, store),
  restoreClient: () => get('client', store),
  removeClient: () => del('client', store),
};

export const persistOptions = {
  persister,
  maxAge: 24 * 60 * 60 * 1000,
  dehydrateOptions: {
    // Only successful queries under the 'public' prefix are saved. Nothing else reaches IndexedDB.
    shouldDehydrateQuery: (q) => q.queryKey[0] === 'public' && q.state.status === 'success',
  },
};

// Returns the cached value straight away (if any) and refreshes it in the background when stale.
export function cachedValue(queryKey) {
  return queryClient.getQueryData(['public', ...queryKey]);
}

export function publicGet(path, queryKey, staleTime = 60 * 1000) {
  return queryClient.fetchQuery({
    queryKey: ['public', ...queryKey],
    queryFn: () => api(path, { auth: false }),
    staleTime,
  });
}
