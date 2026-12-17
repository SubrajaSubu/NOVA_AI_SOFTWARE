/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Calls to /api go to the FastAPI backend during development (NOVA_API_TARGET overrides the port).
    proxy: { '/api': { target: process.env.NOVA_API_TARGET ?? 'http://localhost:8000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } },
  },
  build: { chunkSizeWarningLimit: 1200 }, // three.js core is lazy-loaded
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    testTimeout: 20_000, // the sign-up flows type a lot and are slow on a busy machine
  },
})
