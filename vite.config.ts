import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One build for both halves: the React site (static assets) and the Worker in worker/,
// which serves /api/*, adds share tags to memorial pages and hands everything else to
// the static assets. `npm run dev` runs both locally in workerd, the Workers runtime.
// The Worker's settings live in cloudflare.config.ts. Remote bindings are off, so local
// development never touches a Cloudflare account.
export default defineConfig({
  plugins: [react(), cloudflare({ remoteBindings: true, inspectorPort: 9230 })],
  optimizeDeps: {
    // Pre-bundle the lazy-loaded 3D park deps on dev startup so opening /park/* never hits 504 Outdated Optimize Dep.
    include: ['three', '@react-three/fiber'],
  },
  build: {
    target: 'es2022',
    // three.js with React Three Fiber is one ~940 kB chunk (~250 kB gzipped), loaded only
    // when someone walks into a park.
    chunkSizeWarningLimit: 1000,
  },
});
