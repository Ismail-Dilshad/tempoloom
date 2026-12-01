/// <reference types="vitest/config" />
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

// Tauri loads the dev server at a fixed port, and builds for the system web view it runs in.
export default defineConfig({
  plugins: [react()],
  resolve: {alias: {'@': fileURLToPath(new URL('./src', import.meta.url))}},
  clearScreen: false,
  server: {port: 1420, strictPort: true, watch: {ignored: ['**/src-tauri/**']}},
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {target: 'es2022', sourcemap: true},
  test: {environment: 'jsdom', setupFiles: ['src/test/setup.ts'], css: false},
});
