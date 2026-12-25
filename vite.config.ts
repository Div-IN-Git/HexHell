import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  root: 'apps/client',
  test: { root: '.', dir: 'test' },
  plugins: mode === 'single' ? [viteSingleFile()] : [],
  define: mode === 'single' ? { 'import.meta.env.VITE_OFFLINE': '"1"' } : {},
  build: { outDir: mode === 'single' ? '../../dist-single' : '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
}));
