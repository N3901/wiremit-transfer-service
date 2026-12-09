import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  closeTestContext,
  createTestContext,
  resetDatabase,
  seedCustomer,
  type Fixtures,
  type TestContext,
} from './test-utils.js';

describe('recipients API', () => {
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

  const createRecipient = (payload: Record<string, unknown>) =>
    ctx.app.inject({ method: 'POST', url: '/api/recipients', payload });

  it('saves a recipient and only returns a masked account number', async () => {
    const response = await createRecipient({
      customerId: fixtures.customerId,
      name: 'Amara Okafor',
      accountNumber: '555566667777',
      bankName: 'Horizon Bank',
    });

    expect(response.statusCode).toBe(201);

    const { data } = response.json();
    expect(data).toMatchObject({
      customerId: fixtures.customerId,
      name: 'Amara Okafor',
      bankName: 'Horizon Bank',
      accountNumberMasked: '********7777',
    });
    expect(JSON.stringify(data)).not.toContain('555566667777');
  });

  it('rejects a recipient for an unknown customer', async () => {
    const response = await createRecipient({
      customerId: randomUUID(),
      name: 'Nobody',
      accountNumber: '12345678',
      bankName: 'Nowhere Bank',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'CUSTOMER_NOT_FOUND' } });
  });

  it('validates the recipient fields', async () => {
    const badAccount = await createRecipient({
      customerId: fixtures.customerId,
      name: 'Bad Account',
      accountNumber: '12',
      bankName: 'Bank',
    });
    expect(badAccount.statusCode).toBe(400);

    const missingName = await createRecipient({
      customerId: fixtures.customerId,
      accountNumber: '12345678',
      bankName: 'Bank',
    });
    expect(missingName.statusCode).toBe(400);

    const extraKey = await createRecipient({
      customerId: fixtures.customerId,
      name: 'Extra',
      accountNumber: '12345678',
      bankName: 'Bank',
      favourite: true,
    });
    expect(extraKey.statusCode).toBe(400);
  });

  it('rejects a duplicate saved recipient with 409', async () => {
    const response = await createRecipient({
      customerId: fixtures.customerId,
      name: 'Test Recipient',
      accountNumber: '1234567890',
      bankName: 'Test Bank',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'RECIPIENT_EXISTS' } });
  });

  it('lists only the customer’s own recipients', async () => {
    await createRecipient({
      customerId: fixtures.customerId,
      name: 'Second Recipient',
      accountNumber: '555566667777',
      bankName: 'Horizon Bank',
    });

    const other = await seedCustomer(ctx.pool, { email: 'other@example.com' });

    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/recipients?customerId=${fixtures.customerId}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toHaveLength(2);
    expect(
      response.json().data.every((recipient: { customerId: string }) => recipient.customerId === fixtures.customerId),
    ).toBe(true);

    const otherResponse = await ctx.app.inject({
      method: 'GET',
      url: `/api/recipients?customerId=${other.customerId}`,
    });
    expect(otherResponse.json().data).toHaveLength(1);
  });

  it('returns 404 when listing recipients for an unknown customer', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/recipients?customerId=${randomUUID()}`,
    });

    expect(response.statusCode).toBe(404);
  });

  it('requires a valid customer id in the query string', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/recipients' });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});
