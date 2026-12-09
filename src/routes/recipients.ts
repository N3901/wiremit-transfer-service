import type { FastifyPluginAsync } from 'fastify';
import { AppError, isUniqueViolation } from '../errors.js';
import { customerExists } from '../repositories/customers.js';
import { createRecipient, listRecipients } from '../repositories/recipients.js';
import { createRecipientSchema, listRecipientsQuerySchema } from '../schemas.js';
import { serializeRecipient } from '../serializers.js';
import type { RouteOptions } from './types.js';

export const recipientRoutes: FastifyPluginAsync<RouteOptions> = async (app, { pool }) => {
  app.post('/recipients', async (request, reply) => {
    const input = createRecipientSchema.parse(request.body);

    if (!(await customerExists(pool, input.customerId))) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    }

    try {
      const recipient = await createRecipient(pool, input);
      return reply.code(201).send({ data: serializeRecipient(recipient) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(
          409,
          'RECIPIENT_EXISTS',
          'This recipient has already been saved for this customer.',
        );
      }

      throw error;
    }
  });

  app.get('/recipients', async (request) => {
    const query = listRecipientsQuerySchema.parse(request.query);

    if (!(await customerExists(pool, query.customerId))) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    }

    const recipients = await listRecipients(pool, query.customerId);

    return { data: recipients.map(serializeRecipient) };
  });
};
