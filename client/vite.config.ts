import { defineConfig } from 'vite';

// `host: true` listens on every network interface so a phone on the same Wi-Fi can connect.
// Vite accepts IP addresses by default; `.local` also allows names such as http://my-mac.local:5173.
const network = { host: true, port: 5173, strictPort: true, allowedHosts: ['.local'] };

export default defineConfig({
  server: network,
  preview: network,
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
