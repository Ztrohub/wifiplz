import { createRoot } from 'react-dom/client';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import App from './App.jsx';
import { queryClient, persistOptions } from './cache.js';
import { startTheme } from './theme.js';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './styles.css';

startTheme();

createRoot(document.getElementById('root')).render(
  <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
    <App />
  </PersistQueryClientProvider>
);
