import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2019',
  },
  server: {
    port: Number(process.env.DEPLOY_RUN_PORT),
    host: '0.0.0.0',
    allowedHosts: true,
    hmr: {
      overlay: true,
      path: '/hot/vite-hmr',
      port: 6000,
      clientPort: 443,
      timeout: 30000,
    },
    watch: {
      usePolling: true,
      interval: 100,
    }
  },
});
