import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        fan: resolve(import.meta.dirname, 'event.html'),
        organizer: resolve(import.meta.dirname, 'organizer.html'),
        profile: resolve(import.meta.dirname, 'profile.html'),
      },
    },
  },
});
