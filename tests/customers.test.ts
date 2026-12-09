import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  closeTestContext,
  createTestContext,
  resetDatabase,
  type TestContext,
} from './test-utils.js';

describe('customers API', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await closeTestContext(ctx);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.pool);
  });

  const createCustomer = (payload: Record<string, unknown>) =>
    ctx.app.inject({ method: 'POST', url: '/api/customers', payload });

  it('creates a customer with a funded wallet', async () => {
    const response = await createCustomer({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      initialBalance: '250.00',
    });

    expect(response.statusCode).toBe(201);

    const { data } = response.json();
    expect(data).toMatchObject({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      wallet: { currency: 'USD', balance: '250.00', balanceCents: 25_000 },
    });
    expect(data.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('defaults the wallet balance to zero', async () => {
    const response = await createCustomer({ name: 'Grace Hopper', email: 'grace@example.com' });

    expect(response.statusCode).toBe(201);
    expect(response.json().data.wallet).toMatchObject({ balance: '0.00', balanceCents: 0 });
  });

  it('rejects a duplicate email with 409', async () => {
    await createCustomer({ name: 'First', email: 'same@example.com' });

    const response = await createCustomer({ name: 'Second', email: 'same@example.com' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'EMAIL_TAKEN' } });
  });

  it('rejects invalid input', async () => {
    const invalidEmail = await createCustomer({ name: 'No', email: 'not-an-email' });
    expect(invalidEmail.statusCode).toBe(400);
    expect(invalidEmail.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const negativeBalance = await createCustomer({
      name: 'Negative',
      email: 'negative@example.com',
      initialBalance: '-5.00',
    });
    expect(negativeBalance.statusCode).toBe(400);
    expect(negativeBalance.json()).toMatchObject({ error: { code: 'INVALID_AMOUNT' } });

    const tooPrecise = await createCustomer({
      name: 'Precise',
      email: 'precise@example.com',
      initialBalance: '10.005',
    });
    expect(tooPrecise.statusCode).toBe(400);

    const extraKey = await createCustomer({
      name: 'Extra',
      email: 'extra@example.com',
      isAdmin: true,
    });
    expect(extraKey.statusCode).toBe(400);
  });

  it('returns a customer by id', async () => {
    const created = await createCustomer({
      name: 'Katherine Johnson',
      email: 'katherine@example.com',
      initialBalance: '42.50',
    });
    const { id } = created.json().data;

    const response = await ctx.app.inject({ method: 'GET', url: `/api/customers/${id}` });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      id,
      name: 'Katherine Johnson',
      wallet: { balance: '42.50', balanceCents: 4_250 },
    });
  });

  it('returns 404 for an unknown customer and 400 for a bad id', async () => {
    const unknown = await ctx.app.inject({
      method: 'GET',
      url: '/api/customers/11111111-1111-4111-8111-111111111111',
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'CUSTOMER_NOT_FOUND' } });

    const malformed = await ctx.app.inject({
      method: 'GET',
      url: '/api/customers/not-a-uuid',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});
