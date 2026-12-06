import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleGuerrillaProxy } from './server/guerrillaProxy';

function tempMailPlugin(): Plugin {
  const attach = (middlewares: {
    use: (
      path: string,
      handler: (
        req: import('node:http').IncomingMessage,
        res: import('node:http').ServerResponse,
        next: () => void
      ) => void
    ) => void;
  }) => {
    middlewares.use('/api/health', (_req, res) => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, provider: 'guerrillamail' }));
    });
    middlewares.use('/api/gm', (req, res) => {
      void handleGuerrillaProxy(req, res);
    });
  };

  return {
    name: 'temp-mail-proxy',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), tempMailPlugin()],
  server: {
    port: 5174,
    host: true,
  },
});
