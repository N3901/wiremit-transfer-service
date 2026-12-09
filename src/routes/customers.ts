import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseUsdToCents } from '../domain/money.js';
import { AppError, isUniqueViolation } from '../errors.js';
import { createCustomer, findCustomerById } from '../repositories/customers.js';
import { createCustomerSchema, uuidSchema } from '../schemas.js';
import { serializeCustomer } from '../serializers.js';
import type { RouteOptions } from './types.js';

const customerParamsSchema = z.object({ id: uuidSchema }).strict();

export const customerRoutes: FastifyPluginAsync<RouteOptions> = async (app, { pool }) => {
  app.post('/customers', async (request, reply) => {
    const input = createCustomerSchema.parse(request.body);
    const initialBalanceCents =
      input.initialBalance === undefined ? 0 : parseUsdToCents(input.initialBalance);

    try {
      const customer = await createCustomer(pool, {
        name: input.name,
        email: input.email,
        initialBalanceCents,
      });

      return reply.code(201).send({ data: serializeCustomer(customer) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(
          409,
          'EMAIL_TAKEN',
          'A customer with that email already exists.',
        );
      }

      throw error;
    }
  });

  app.get<{ Params: { id: string } }>('/customers/:id', async (request) => {
    const { id } = customerParamsSchema.parse(request.params);
    const customer = await findCustomerById(pool, id);

    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    }

    return { data: serializeCustomer(customer) };
  });
};
