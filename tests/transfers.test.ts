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

  const createTransfer = (payload: Record<string, unknown>, url = '/transfers') =>
    ctx.app.inject({ method: 'POST', url, payload });

  const transferCount = async (): Promise<number> => {
    const result = await ctx.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM transfers',
    );
    return result.rows[0]?.total ?? 0;
  };

  it('creates a PENDING transfer and charges 3%', async () => {
    const balanceBefore = await walletBalance(ctx.pool, fixtures.customerId);

    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '100.00',
    });

    expect(response.statusCode).toBe(201);

    const body = response.json();
    const { data } = body;

    expect(data).toMatchObject({
      status: 'PENDING',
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
    expect(response.headers.location).toBe(`/transfers/${data.id}`);

    // The brief models transfers, not wallets: creating a transfer must not
    // change the demo balance.
    expect(body.status).toBe('PENDING');
    expect(await walletBalance(ctx.pool, fixtures.customerId)).toBe(balanceBefore);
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

  it('accepts a numeric amount and calculates the fee from integer cents', async () => {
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

  it('rejects amounts outside USD 10.00-1,000.00 with 400', async () => {
    for (const amount of ['9.99', '1000.01']) {
      const response = await createTransfer({
        customerId: fixtures.customerId,
        recipientId: fixtures.recipientId,
        amount,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: 'AMOUNT_OUT_OF_RANGE' },
      });
    }

    expect(await transferCount()).toBe(0);
  });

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
    expect(missingRecipient.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });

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

  it('returns 400 for an unknown customer', async () => {
    const response = await createTransfer({
      customerId: randomUUID(),
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'CUSTOMER_NOT_FOUND' } });
  });

  it('returns 400 when the recipient belongs to another customer', async () => {
    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });

    const response = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: other.recipientId,
      amount: '20.00',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'RECIPIENT_NOT_FOUND' } });
    expect(await transferCount()).toBe(0);
  });

  it('replays a transfer for the same idempotency key', async () => {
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
    expect(mismatch.json()).toMatchObject({
      error: { code: 'IDEMPOTENCY_KEY_REUSED' },
    });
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

    const [first, second] = await Promise.all([
      createTransfer(payload),
      createTransfer(payload),
    ]);
    const statuses = [first.statusCode, second.statusCode].sort();

    expect(statuses).toEqual([200, 201]);
    expect(first.json().data.id).toBe(second.json().data.id);
    expect(await transferCount()).toBe(1);
  });

  it('fetches a transfer by id and serves the root alias', async () => {
    const created = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '75.00',
    });
    const { id } = created.json().data;

    const response = await ctx.app.inject({ method: 'GET', url: `/transfers/${id}` });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      id,
      status: 'PENDING',
      amount: '75.00',
      fee: '2.25',
      total: '77.25',
    });

    const apiAlias = await ctx.app.inject({ method: 'GET', url: `/api/transfers/${id}` });
    expect(apiAlias.statusCode).toBe(200);
    expect(apiAlias.json().data.id).toBe(id);
  });

  it('returns 404 for an unknown transfer and 400 for a bad id', async () => {
    const unknown = await ctx.app.inject({
      method: 'GET',
      url: `/transfers/${randomUUID()}`,
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'TRANSFER_NOT_FOUND' } });

    const malformed = await ctx.app.inject({
      method: 'GET',
      url: '/transfers/nope',
    });
    expect(malformed.statusCode).toBe(400);
  });

  it('cancels a PENDING transfer', async () => {
    const created = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '40.00',
    });
    const { id } = created.json().data;

    const cancelled = await ctx.app.inject({
      method: 'PATCH',
      url: `/transfers/${id}/cancel`,
    });

    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ status: 'CANCELLED', data: { status: 'CANCELLED' } });

    const stored = await ctx.pool.query<{ status: string }>(
      'SELECT status FROM transfers WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]?.status).toBe('CANCELLED');
  });

  it('returns 409 when cancelling a transfer that is not PENDING', async () => {
    const created = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '40.00',
    });
    const { id } = created.json().data;

    await ctx.pool.query(`UPDATE transfers SET status = 'PAID' WHERE id = $1`, [id]);

    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/transfers/${id}/cancel`,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: 'TRANSFER_NOT_PENDING', details: { status: 'PAID' } },
    });
  });

  it('returns 404 when cancelling an unknown transfer', async () => {
    const response = await ctx.app.inject({
      method: 'PATCH',
      url: `/transfers/${randomUUID()}/cancel`,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'TRANSFER_NOT_FOUND' } });
  });

  it('lists a customer’s transfers newest first', async () => {
    const older = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });
    const newer = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    await ctx.pool.query(
      `UPDATE transfers SET created_at = now() - INTERVAL '2 hours' WHERE id = $1`,
      [older.json().data.id],
    );
    await ctx.pool.query(
      `UPDATE transfers SET created_at = now() - INTERVAL '1 hour' WHERE id = $1`,
      [newer.json().data.id],
    );

    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });
    await createTransfer({
      customerId: other.customerId,
      recipientId: other.recipientId,
      amount: '30.00',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/customers/${fixtures.customerId}/transfers`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.count).toBe(2);
    expect(body.data.map((transfer: { id: string }) => transfer.id)).toEqual([
      newer.json().data.id,
      older.json().data.id,
    ]);
  });

  it('filters customer transfers by status', async () => {
    const pending = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });
    const paid = await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    await ctx.pool.query(`UPDATE transfers SET status = 'PAID' WHERE id = $1`, [
      paid.json().data.id,
    ]);

    const pendingList = await ctx.app.inject({
      method: 'GET',
      url: `/customers/${fixtures.customerId}/transfers?status=PENDING`,
    });
    expect(pendingList.statusCode).toBe(200);
    expect(pendingList.json().data).toHaveLength(1);
    expect(pendingList.json().data[0].id).toBe(pending.json().data.id);

    const paidList = await ctx.app.inject({
      method: 'GET',
      url: `/customers/${fixtures.customerId}/transfers?status=PAID`,
    });
    expect(paidList.statusCode).toBe(200);
    expect(paidList.json().data).toHaveLength(1);
    expect(paidList.json().data[0].id).toBe(paid.json().data.id);
  });

  it('validates the customer transfers route', async () => {
    const unknown = await ctx.app.inject({
      method: 'GET',
      url: `/customers/${randomUUID()}/transfers`,
    });
    expect(unknown.statusCode).toBe(404);

    const badStatus = await ctx.app.inject({
      method: 'GET',
      url: `/customers/${fixtures.customerId}/transfers?status=DONE`,
    });
    expect(badStatus.statusCode).toBe(400);

    const badId = await ctx.app.inject({
      method: 'GET',
      url: '/customers/not-a-uuid/transfers',
    });
    expect(badId.statusCode).toBe(400);
  });

  it('keeps the paginated /transfers list working for the demo', async () => {
    await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '10.00',
    });
    await createTransfer({
      customerId: fixtures.customerId,
      recipientId: fixtures.recipientId,
      amount: '20.00',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/transfers?customerId=${fixtures.customerId}&limit=1&offset=0`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toHaveLength(1);
    expect(response.json().pagination).toEqual({ limit: 1, offset: 0, total: 2 });
  });
});
