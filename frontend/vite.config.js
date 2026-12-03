import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        fan: resolve(import.meta.dirname, 'index.html'),
        organizer: resolve(import.meta.dirname, 'organizer.html'),
      },
    },
  },
});
