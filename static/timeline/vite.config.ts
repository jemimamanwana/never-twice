import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Custom UI is served from a sub-path, so assets must be relative.
export default defineConfig({ plugins: [react()], base: './', build: { outDir: 'build' } });
