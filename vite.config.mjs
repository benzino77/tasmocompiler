import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const publicUrl = env.PUBLIC_URL || '';
  const target = env.API_PROXY_TARGET || 'http://localhost:3001';
  // Preserve CRA's public environment contract without exposing server secrets.
  const clientEnv = Object.fromEntries(
    Object.entries(env).filter(([key]) => key.startsWith('REACT_APP_'))
  );

  return {
    plugins: [react()],
    base: publicUrl || '/',
    define: {
      'process.env': JSON.stringify({
        ...clientEnv,
        NODE_ENV: process.env.NODE_ENV || (mode === 'production' ? 'production' : 'development'),
        PUBLIC_URL: publicUrl.replace(/\/$/, ''),
      }),
    },
    build: {
      outDir: 'build',
      // The application already depends on native fetch and modern browser APIs.
      target: ['chrome117', 'edge121', 'firefox121', 'safari17'],
    },
    server: {
      host: env.HOST || '0.0.0.0',
      port: Number(env.PORT || 3000),
      strictPort: true,
      proxy: {
        '/api': { target, changeOrigin: true },
        '/download': { target, changeOrigin: true },
        '/socket.io': { target, changeOrigin: true, ws: true },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      environmentOptions: { jsdom: { url: 'http://localhost:3000/' } },
      setupFiles: ['./src/setupTests.js'],
      include: ['src/**/*.test.{js,jsx}'],
    },
  };
});
