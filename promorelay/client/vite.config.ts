import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In development the API runs separately on :5000; in production Express serves this build.
    proxy: {
      '/api': 'http://localhost:5000',
      '/webhooks': 'http://localhost:5000',
    },
  },
});
