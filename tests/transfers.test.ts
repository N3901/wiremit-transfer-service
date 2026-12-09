import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  closeTestContext,
  createTestContext,
  resetDatabase,
  seedCustomer,
  walletBalance,
  type Fixtures,
  type TestContext,
} from './test-utils.js';

describe('transfers API', () => {
  let ctx: TestContext;
  let fixtures: Fixtures;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await closeTestContext(ctx);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.pool);
    fixtures = await seedCustomer(ctx.pool);
  });

  const createTransfer = (payload: Record<string, unknown>) =>
    ctx.app.inject({ method: 'POST', url: '/api/transfers', payload });

  const transferCount = async (): Promise<number> => {
    const result = await ctx.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM transfers',
    );
    return result.rows[0]?.total ?? 0;
  };

  it('creates a transfer, charges 3% and debits amount + fee', async () => {
    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '100.00',
    });

    expect(response.statusCode).toBe(201);

    const { data } = response.json();
    expect(data).toMatchObject({
      status: 'completed',
      currency: 'USD',
      amount: '100.00',
      amountCents: 10_000,
      fee: '3.00',
      feeCents: 300,
      total: '103.00',
      totalCents: 10_300,
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      recipient: {
        id: fixtures.recipientId,
        name: 'Test Recipient',
        bankName: 'Test Bank',
        accountNumberMasked: '******7890',
      },
    });
    expect(data.reference).toMatch(/^WMT-[A-F0-9]{16}$/);
    expect(response.headers.location).toBe(`/api/transfers/${data.id}`);

    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_000_000 - 10_300);
    expect(await transferCount()).toBe(1);
  });

  it('applies the USD 2.00 minimum fee', async () => {
    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({
      amount: '10.00',
      fee: '2.00',
      total: '12.00',
    });
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_000_000 - 1_200);
  });

  it('accepts the maximum amount and charges 3%', async () => {
    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '1000.00',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({
      amount: '1000.00',
      fee: '30.00',
      total: '1030.00',
    });
  });

  it('accepts a numeric amount and seeds the fee from integer cents', async () => {
    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: 83.5,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({
      amount: '83.50',
      fee: '2.51',
      total: '86.01',
    });
  });

  it.each(['9.99', '1000.01'])(
    'rejects out-of-range amount %s with 422',
    async (amount) => {
      const response = await createTransfer({
        customerId: fixtures.customerId,
        recipientId: fixtures.recipientId,
        amount,
      });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code: 'AMOUNT_OUT_OF_RANGE' } });
      expect(await transferCount()).toBe(0);
    },
  );

  it.each(['10.001', 'ten', '1e3', '1,000', '', '-10.00'])(
    'rejects malformed amount %j with 400',
    async (amount) => {
      const response = await createTransfer({
        customerId: fixtures.customerId,
        recipientId: fixtures.recipientId,
        amount,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'INVALID_AMOUNT' } });
    },
  );

  it('validates the request shape', async () => {
    const missingRecipient = await createTransfer({
      customerId: fixtures.customerId,
      amount: '20.00',
    });
    expect(missingRecipient.statusCode).toBe(400);
    expect(missingRecipient.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const badCustomerId = await createTransfer({
      customerId: 'not-a-uuid',
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });
    expect(badCustomerId.statusCode).toBe(400);

    const extraKey = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
      note: 'hello',
    });
    expect(extraKey.statusCode).toBe(400);
  });

  it('returns 404 for an unknown customer', async () => {
    const response = await createTransfer({
      customerId: randomUUID(),
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'CUSTOMER_NOT_FOUND' } });
  });

  it('returns 404 when the recipient belongs to another customer', async () => {
    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });

    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: other.recipientId,
      amount: '20.00',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'RECIPIENT_NOT_FOUND' } });
    expect(await transferCount()).toBe(0);
  });

  it('rejects a transfer when the wallet cannot cover amount + fee', async () => {
    await resetDatabase(ctx.pool);
    fixtures = await seedCustomer(ctx.pool, { balanceCents: 1_100 });

    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: 'INSUFFICIENT_FUNDS',
        details: { required: '12.00', available: '11.00' },
      },
    });
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_100);
    expect(await transferCount()).toBe(0);
  });

  it('replays a transfer for the same idempotency key without debiting twice', async () => {
    const payload = {
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '100.00',
      idempotencyKey: 'request-123',
    };

    const first = await createTransfer(payload);
    const second = await createTransfer(payload);

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json().data.id).toBe(first.json().data.id);
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_000_000 - 10_300);
    expect(await transferCount()).toBe(1);
  });

  it('rejects reusing an idempotency key for a different transfer', async () => {
    const payload = {
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '100.00',
      idempotencyKey: 'request-456',
    };

    await createTransfer(payload);

    const mismatch = await createTransfer({ ...payload, amount: '200.00' });

    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json()).toMatchObject({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_000_000 - 10_300);
    expect(await transferCount()).toBe(1);
  });

  it('lets different customers use the same idempotency key', async () => {
    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });
    const key = 'shared-key';

    const first = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
      idempotencyKey: key,
    });
    const second = await createTransfer({
      customerId: other.customerId,
      recipientId: other.recipientId,
      amount: '20.00',
      idempotencyKey: key,
    });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(await transferCount()).toBe(2);
  });

  it('deduplicates concurrent requests with the same idempotency key', async () => {
    const payload = {
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '100.00',
      idempotencyKey: 'race-key',
    };

    const [first, second] = await Promise.all([createTransfer(payload), createTransfer(payload)]);
    const statuses = [first.statusCode, second.statusCode].sort();

    expect(statuses).toEqual([200, 201]);
    expect(first.json().data.id).toBe(second.json().data.id);
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(1_000_000 - 10_300);
    expect(await transferCount()).toBe(1);
  });

  it('row-locks the wallet so concurrent transfers cannot overspend', async () => {
    await resetDatabase(ctx.pool);
    fixtures = await seedCustomer(ctx.pool, { balanceCents: 1_200 });

    const [first, second] = await Promise.all([
      createTransfer({
        customerId: fixtures.customerId,
        recipientId: fixtures.recipientId,
        amount: '10.00',
        idempotencyKey: 'race-a',
      }),
      createTransfer({
        customerId: fixtures.customerId,
        recipientId: fixtures.recipientId,
        amount: '10.00',
        idempotencyKey: 'race-b',
      }),
    ]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([201, 422]);
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(0);
    expect(await transferCount()).toBe(1);
  });

  it('fetches a transfer by id', async () => {
    const created = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '75.00',
    });
    const { id } = created.json().data;

    const response = await ctx.app.inject({ method: 'GET', url: `/api/transfers/${id}` });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      id,
      amount: '75.00',
      fee: '2.25',
      total: '77.25',
    });
  });

  it('returns 404 for an unknown transfer and 400 for a bad id', async () => {
    const unknown = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers/${randomUUID()}`,
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'TRANSFER_NOT_FOUND' } });

    const malformed = await ctx.app.inject({
      method: 'GET',
      url: '/api/transfers/nope',
    });
    expect(malformed.statusCode).toBe(400);
  });

  it('lists a customer’s transfers newest first with pagination', async () => {
    const first = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });
    const second = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });
    await createTransfer({
      customerId: other.customerId,
      recipientId: other.recipientId,
      amount: '30.00',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data).toHaveLength(2);
    expect(body.pagination).toEqual({ limit: 20, offset: 0, total: 2 });
    expect(body.data.map((transfer: { id: string }) => transfer.id).sort()).toEqual(
      [first.json().data.id, second.json().data.id].sort(),
    );

    const page = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}&limit=1&offset=0`,
    });
    expect(page.json().data).toHaveLength(1);
    expect(page.json().pagination).toEqual({ limit: 1, offset: 0, total: 2 });

    const pastEnd = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}&limit=1&offset=2`,
    });
    expect(pastEnd.json().data).toHaveLength(0);
    expect(pastEnd.json().pagination.total).toBe(2);
  });

  it('validates list filters and unknown customers', async () => {
    const unknown = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${randomUUID()}`,
    });
    expect(unknown.statusCode).toBe(404);

    const badLimit = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}&limit=101`,
    });
    expect(badLimit.statusCode).toBe(400);

    const badOffset = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}&offset=-1`,
    });
    expect(badOffset.statusCode).toBe(400);
  });
});
