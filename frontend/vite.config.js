import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    allowedHosts: true,
    proxy: {
      // Pipecat WebRTC signaling (must be before the broad /api rule)
      '/api/offer': {
        target: 'http://127.0.0.1:7860',
        changeOrigin: true,
      },
      // Memory API + personas + documents
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
