import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import process from 'node:process';
import os from 'node:os';

const PUBLISH_API = process.env.PUBLISH_API_TARGET || 'http://localhost:4000';
const DEV_PORT = 3000;

/** First private IPv4 address of this machine, so a phone on the same Wi-Fi can reach the dev server. */
const lanAddress = (): string | null => {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return null;
};

export default defineConfig(({ mode }) => {
  // `npm run dev:mobile`: HTTPS on the LAN. Phones need both — WebXR AR and the
  // camera are disabled on plain-http pages, and localhost is unreachable from them.
  const mobile = mode === 'mobile';
  const lan = mobile ? lanAddress() : null;

  return {
    plugins: [react(), ...(mobile ? [basicSsl()] : [])],
    define: {
      // Lets QR codes generated on localhost point at an address the phone can open.
      'import.meta.env.VITE_DEV_LAN_HOST': JSON.stringify(lan || ''),
    },
    server: {
      port: DEV_PORT,
      // The files bucket allows this address only. On another port its shared
      // files are blocked, so stop with a message instead of moving to 3001.
      strictPort: true,
      open: false,
      ...(mobile ? { host: true } : {}),
      proxy: {
        // Publish backend (backend/index.js). Keeps AWS credentials off the client.
        '/api': {
          target: PUBLISH_API,
          changeOrigin: true,
        },
      },
    },
    build: {
      // Oldest browsers the build must run on: Safari/iOS 14, Chrome/Android 87,
      // Firefox 78, Edge 88. Newer syntax is compiled down to these.
      target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'],
      cssTarget: ['chrome87', 'safari14', 'firefox78'],
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            // three only. model-viewer must NOT share this chunk: a chunk runs all of its
            // modules when any is imported, which would register <model-viewer> a second
            // time (index.html's CDN copy defines it first) and throw. It is its own
            // lazily-loaded chunk, fetched only by the fallback in src/main.tsx.
            'vendor-3d': ['three'],
            'vendor-ui': ['lucide-react', 'qrcode.react'],
          },
        },
      },
    },
  };
});
