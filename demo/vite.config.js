import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const gateway = new URL(process.env.DEMO_GATEWAY_URL ?? 'http://127.0.0.1:3000');
if (
  !['http:', 'https:'].includes(gateway.protocol) ||
  gateway.username ||
  gateway.password ||
  gateway.pathname !== '/' ||
  gateway.search ||
  gateway.hash
) {
  throw new Error('DEMO_GATEWAY_URL deve conter a origem HTTP do Gateway.');
}

const proxy = Object.fromEntries(
  ['/api', '/gateway/health'].map((prefix) => [
    prefix,
    { target: gateway.origin, changeOrigin: true },
  ])
);
const localServer = { host: '127.0.0.1', strictPort: true, proxy };

export default defineConfig({
  plugins: [react()],
  server: localServer,
  preview: localServer,
});
