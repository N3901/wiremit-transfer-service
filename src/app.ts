import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import { isAppError } from './errors.js';
import { customerRoutes } from './routes/customers.js';
import { healthRoutes } from './routes/health.js';
import { recipientRoutes } from './routes/recipients.js';
import { transferRoutes } from './routes/transfers.js';

export interface BuildAppOptions {
  pool: Pool;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp({
  pool,
  logger = false,
}: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  app.setErrorHandler((error, request, reply) => {
    if (isAppError(error)) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
    }

    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
    }

    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : undefined;

    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: {
          code: (error as { code?: string }).code ?? 'BAD_REQUEST',
          message: error instanceof Error ? error.message : 'Bad request.',
        },
      });
    }

    request.log.error({ err: error }, 'Unhandled request error');

    return reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
  });

  // Serve the demo page from a tiny, explicit allowlist rather than exposing a
  // general-purpose static file handler. Only these three assets are public.
  const publicRoot = path.resolve(process.cwd(), 'public');
  const assets = [
    { route: '/', file: 'index.html', type: 'text/html; charset=utf-8' },
    { route: '/index.html', file: 'index.html', type: 'text/html; charset=utf-8' },
    { route: '/app.js', file: 'app.js', type: 'text/javascript; charset=utf-8' },
    { route: '/styles.css', file: 'styles.css', type: 'text/css; charset=utf-8' },
  ] as const;

  const loadedAssets = await Promise.all(
    assets.map(async (asset) => ({
      ...asset,
      body: await readFile(path.join(publicRoot, asset.file)),
    })),
  );

  for (const asset of loadedAssets) {
    app.get(asset.route, async (_request, reply) => reply.type(asset.type).send(asset.body));
  }

  await app.register(healthRoutes, { pool });

  await app.register(
    async (api) => {
      await api.register(customerRoutes, { pool });
      await api.register(recipientRoutes, { pool });
      await api.register(transferRoutes, { pool });
    },
    { prefix: '/api' },
  );

  // The brief uses paths such as POST /transfers and
  // GET /customers/{id}/transfers, so expose the transfer routes at the root
  // too. /api/... remains available for the demo page and existing clients.
  await app.register(transferRoutes, { pool });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found.`,
      },
    }),
  );

  return app;
}
