import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // During development the React app talks to the API on port 4000
      '/api': 'http://localhost:4000',
    },
  },
});
