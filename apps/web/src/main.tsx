import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-serif/500.css';
import './design-system/tokens.css';
import './design-system/base.css';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from './app/router.tsx';
import { isSessionEnded, SESSION_KEY, sessionEndNotice } from './features/auth/session.ts';
import { ApiError } from './lib/api-client.ts';

/** Any API call that finds the session gone sends the user back to sign-in. */
function onApiError(error: unknown): void {
  if (!isSessionEnded(error)) return;
  sessionEndNotice.shown = true;
  queryClient.setQueryData(SESSION_KEY, null);
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onApiError }),
  mutationCache: new MutationCache({ onError: onApiError }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Client errors (4xx) are final; network and server errors are retried twice.
      retry: (failures, error) =>
        failures < 2 &&
        !(error instanceof ApiError && error.status !== undefined && error.status < 500),
    },
  },
});

const container = document.getElementById('root');
if (container === null) throw new Error('Root element #root is missing');

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
