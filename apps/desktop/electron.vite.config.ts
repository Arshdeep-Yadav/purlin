import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        external: ['electron', '@purlin/db', '@purlin/core', '@purlin/sync', '@purlin/ai'],
      },
    },
  },
  preload: {
    build: {
      rollupOptions: { external: ['electron'] },
    },
  },
  renderer: {
    plugins: [react()],
  },
});
