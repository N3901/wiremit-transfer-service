import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  MAX_TRANSFER_CENTS,
  MIN_TRANSFER_CENTS,
  formatCents,
  parseUsdToCents,
} from '../domain/money.js';
import { AppError } from '../errors.js';
import { customerExists } from '../repositories/customers.js';
import { findTransferById, listTransfers } from '../repositories/transfers.js';
import {
  createTransferSchema,
  customerTransfersQuerySchema,
  listTransfersQuerySchema,
  uuidSchema,
} from '../schemas.js';
import { serializeTransfer } from '../serializers.js';
import { cancelTransfer, createTransfer } from '../services/transfers.js';
import type { RouteOptions } from './types.js';

const transferParamsSchema = z.object({ id: uuidSchema }).strict();

export const transferRoutes: FastifyPluginAsync<RouteOptions> = async (app, { pool }) => {
  app.post('/transfers', async (request, reply) => {
    const input = createTransferSchema.parse(request.body);
    const amountCents = parseUsdToCents(input.amount);

    if (amountCents < MIN_TRANSFER_CENTS || amountCents > MAX_TRANSFER_CENTS) {
      throw new AppError(
        400,
        'AMOUNT_OUT_OF_RANGE',
        'Amount must be between USD 10.00 and USD 1,000.00.',
        {
          min: formatCents(MIN_TRANSFER_CENTS),
          max: formatCents(MAX_TRANSFER_CENTS),
        },
      );
    }

    const result = await createTransfer(pool, {
      customerId: input.customerId,
      recipientId: input.recipientId,
      amountCents,
      idempotencyKey: input.idempotencyKey,
    });

    // `data` matches the rest of the API; the top-level fields are a
    // convenience for simple clients that read the transfer directly.
    return reply
      .code(result.created ? 201 : 200)
      .header('Location', `/transfers/${result.transfer.id}`)
      .send({ data: serializeTransfer(result.transfer), ...serializeTransfer(result.transfer) });
  });

  app.get<{ Params: { id: string } }>('/transfers/:id', async (request) => {
    const { id } = transferParamsSchema.parse(request.params);
    const transfer = await findTransferById(pool, id);

    if (!transfer) {
      throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    }

    const serialized = serializeTransfer(transfer);
    return { data: serialized, ...serialized };
  });

  app.patch<{ Params: { id: string } }>('/transfers/:id/cancel', async (request) => {
    const { id } = transferParamsSchema.parse(request.params);
    const transfer = await cancelTransfer(pool, id);
    const serialized = serializeTransfer(transfer);

    return { data: serialized, ...serialized };
  });

  // Required by the brief: a customer's transfers, newest first.
  // Optional ?status=PENDING|PAID|FAILED|CANCELLED.
  app.get<{ Params: { id: string } }>('/customers/:id/transfers', async (request) => {
    const { id } = transferParamsSchema.parse({ id: request.params.id });
    const query = customerTransfersQuerySchema.parse(request.query);

    if (!(await customerExists(pool, id))) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    }

    const { transfers, total } = await listTransfers(pool, {
      customerId: id,
      status: query.status,
    });

    return {
      data: transfers.map(serializeTransfer),
      count: total,
    };
  });

  // Paginated variant kept for the demo page and for clients that prefer one
  // listing endpoint.
  app.get('/transfers', async (request) => {
    const query = listTransfersQuerySchema.parse(request.query);

    if (!(await customerExists(pool, query.customerId))) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    }

    const { transfers, total } = await listTransfers(pool, {
      customerId: query.customerId,
      limit: query.limit,
      offset: query.offset,
    });

    return {
      data: transfers.map(serializeTransfer),
      pagination: {
        limit: query.limit,
        offset: query.offset,
        total,
      },
    };
  });
};
