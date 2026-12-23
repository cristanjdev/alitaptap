import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The admin app: run from the repository root with `npm run dev:admin` (port 5175).
// Its Worker's type is written by hand (admin/worker/env.ts), so type generation is off and
// the public Worker's generated types stay the only ones.
export default defineConfig({
  root: import.meta.dirname,
  // Keep admin's Vite dep cache separate from the public site so running both dev servers never invalidates each other.
  cacheDir: '../node_modules/.vite-admin',
  plugins: [react(), cloudflare({ remoteBindings: true, inspectorPort: 9231, types: { generate: false } })],
  server: { port: 5175, strictPort: true },
  preview: { port: 5175 },
  build: { target: 'es2022' },
});
