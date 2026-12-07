import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // three.js (the sprite studio) accounts for most of the bundle; it is one
  // cacheable download, so the default 500 kB warning is raised to fit it.
  build: { chunkSizeWarningLimit: 1100 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
