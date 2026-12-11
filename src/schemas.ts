import { z } from 'zod';

export const uuidSchema = z.string().uuid('Must be a valid UUID.');

/** Money is accepted as a string or a JSON number, then parsed into cents. */
export const moneyInputSchema = z.union([z.string(), z.number()]);

export const createCustomerSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(120),
    email: z.string().trim().email('Must be a valid email address.').max(254),
    initialBalance: moneyInputSchema.optional(),
  })
  .strict();

export const createRecipientSchema = z
  .object({
    customerId: uuidSchema,
    name: z.string().trim().min(1, 'Recipient name is required.').max(120),
    accountNumber: z
      .string()
      .trim()
      .regex(
        /^[A-Za-z0-9-]{4,34}$/,
        'Account number must be 4-34 letters, digits or hyphens.',
      ),
    bankName: z.string().trim().min(1, 'Bank name is required.').max(120),
  })
  .strict();

export const transferStatusSchema = z.enum([
  'PENDING',
  'PAID',
  'FAILED',
  'CANCELLED',
]);

/** Body for PATCH /transfers/:id/cancel - the id is in the path. */
export const cancelTransferSchema = z.object({}).strict();

export const createTransferSchema = z
  .object({
    customerId: uuidSchema,
    recipientId: uuidSchema,
    amount: moneyInputSchema,
    idempotencyKey: z.string().trim().min(1).max(255).optional(),
  })
  .strict();

export const listTransfersQuerySchema = z
  .object({
    customerId: uuidSchema,
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export const customerTransfersQuerySchema = z
  .object({
    status: transferStatusSchema.optional(),
  })
  .strict();

export const listRecipientsQuerySchema = z
  .object({
    customerId: uuidSchema,
  })
  .strict();

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type CreateRecipientInput = z.infer<typeof createRecipientSchema>;
export type CreateTransferInput = z.infer<typeof createTransferSchema>;
