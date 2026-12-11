import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootEnv, '');
  const host = env.HOST || '127.0.0.1';
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      strictPort: true,
      proxy: { '/api': `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${env.PORT || 3001}` },
    },
  };
});
