import type { FastifyPluginAsync } from 'fastify';
import type { RouteOptions } from './types.js';

export const healthRoutes: FastifyPluginAsync<RouteOptions> = async (app, { pool }) => {
  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');

      return {
        status: 'ok',
        database: 'up',
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      app.log.error({ err: error }, 'Health check failed');

      return reply.code(503).send({
        status: 'error',
        database: 'down',
        timestamp: new Date().toISOString(),
      });
    }
  });
};
