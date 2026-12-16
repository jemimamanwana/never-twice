import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The public replay (static/hq/replay): the production panel and HQ components with @forge/bridge
// swapped for an in-browser back end, and Node's crypto for a pure-JS hash. Deployed to GitHub Pages.
export default defineConfig({
  root: here('./replay'),
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@forge/bridge', replacement: here('./replay/bridge.ts') },
      { find: /^(node:)?crypto$/, replacement: here('./replay/crypto.ts') },
    ],
    // One React for the panel's and HQ's components (the panel lives in another package).
    dedupe: ['react', 'react-dom'],
  },
  build: { outDir: here('./replay-dist'), emptyOutDir: true },
});
