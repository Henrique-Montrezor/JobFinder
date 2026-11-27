import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import type { Writable } from 'node:stream';
import { registerAnalysisRoutes, type AnalysisRouteDependencies } from './routes/analysis.js';

const MAX_PDF_BYTES = 10 * 1024 * 1024;

export interface BuildAppOptions extends AnalysisRouteDependencies {
  logStream?: Writable;
}

export function buildApp(options?: BuildAppOptions) {
  const loggerOptions = {
    serializers: {
      req: (request: { method?: string; url?: string; headers: Record<string, unknown> }) => ({
        method: request.method ?? 'UNKNOWN',
        url: request.url?.split('?')[0] ?? '/',
        host: String(request.headers.host ?? ''),
      }),
    },
    ...(options?.logStream ? { stream: options.logStream } : {}),
  };
  const app = Fastify({ logger: loggerOptions });

  app.get('/health', async () => ({ status: 'ok' }));

  if (options) {
    app.register(multipart, { limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 5, parts: 6 } });
    app.register(async (instance) => registerAnalysisRoutes(instance, options));
  }

  return app;
}
