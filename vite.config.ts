import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { Readable } from 'node:stream';
import { agentPaths, agentState, defaultArtemisHome } from './server/agent';
import { handleAgent, resolveLink } from './server/agent-route';

/**
 * The console's route to her (/agent/status, /agent/chat): her gateway's address and key stay in
 * this server (the launcher's environment, or her runtime file), never in the page.
 */
const agentRoute = (): Plugin => ({
  name: 'artemis-agent-route',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/agent/')) return next();
      void (async () => {
        const paths = agentPaths(defaultArtemisHome());
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const method = req.method ?? 'GET';
        const body = method === 'GET' || method === 'HEAD' ? undefined : (Readable.toWeb(req) as ReadableStream);
        const request = new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`, { method, headers, body, duplex: 'half' } as RequestInit);
        const answer = await handleAgent(request, { link: resolveLink(process.env, paths), state: agentState(paths), paths });
        if (!answer) return next();
        res.statusCode = answer.status;
        answer.headers.forEach((v, k) => res.setHeader(k, v));
        if (!answer.body) return res.end();
        const reader = answer.body.getReader();
        res.on('close', () => void reader.cancel().catch(() => {}));
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          res.write(value);
        }
        res.end();
      })().catch((e: unknown) => {
        res.statusCode = 500;
        res.end(String(e));
      });
    });
  }
});

export default defineConfig({
  plugins: [react(), agentRoute()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000
  }
});
