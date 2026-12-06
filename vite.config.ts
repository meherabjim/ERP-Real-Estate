import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  // PGlite loads its own WebAssembly files, so Vite must not bundle it in advance.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es' },
  // `npm run dev` sends its requests to the server started by `npm start`.
  server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:5175' } },
});
