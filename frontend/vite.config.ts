import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const API = process.env.VITE_API_URL ?? 'http://localhost:3000';
const WS = process.env.VITE_WS_URL ?? 'ws://localhost:3001';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    // Same-origin proxying keeps session cookies simple in dev — no CORS dance.
    proxy: {
      // BetterAuth + tRPC HTTP
      '/api': { target: API, changeOrigin: true },
      '/trpc': { target: API, changeOrigin: true },
      // tRPC WebSocket subscriptions
      '/ws': { target: WS, ws: true, changeOrigin: true },
    },
  },
});
