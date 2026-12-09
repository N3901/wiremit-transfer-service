# Wiremit Transfer Service

A first version of Wiremit's USD transfer service: a small Postgres schema, a
corrected integer-cent fee calculation, a validated HTTP API with a thorough
test suite, a small demo web page, and Docker/CI setup.

The service lets a customer send USD to a recipient they have saved. The
customer is debited the transfer amount plus Wiremit's fee, atomically.

## Business rules

- **Currency:** USD only.
- **Amount:** minimum **$10.00**, maximum **$1,000.00** (inclusive).
- **Fee:** **3% of the amount**, with a **minimum of $2.00**.
- **Total charged:** amount + fee.
- **Recipient:** must be saved by, and belong to, the sending customer.
- **Funds:** the wallet must be able to cover the total, or the transfer is
  rejected and nothing changes.
- **Idempotency:** an optional `idempotencyKey` makes retries safe. Repeating
  the same request returns the original transfer instead of sending twice.

## Quick start (Docker)

The only requirement is Docker.

```bash
docker compose up --build
```

Then open:

- Demo web page: <http://localhost:3000>
- Health check: <http://localhost:3000/health>
- API base: <http://localhost:3000/api>

On startup the `api` container runs migrations, seeds a demo customer with a
**$10,000.00** wallet and two saved recipients, then starts the server. The
seed is idempotent and does not overwrite an existing wallet balance; use
`docker compose down -v` for a clean reset.

To stop:

```bash
docker compose down
```

To wipe the database and start fresh:

```bash
docker compose down -v
docker compose up --build
```

## Demo web page

`public/index.html` is a small vanilla-JS page served by the API. It:

- loads the seeded demo customer and wallet balance,
- lists that customer's saved recipients,
- shows a live fee/total preview,
- creates a transfer with a fresh idempotency key,
- refreshes the balance and recent transfers after sending.

The demo customer id is `11111111-1111-4111-8111-111111111111` (see
`scripts/seed.ts`).

## Local development

Requirements: Node.js 22+ and a Postgres 16 instance.

```bash
cp .env.example .env
docker compose up -d db

npm ci
npm run migrate
npm run seed
npm run dev
```

The API listens on `http://localhost:3000`.

`npm test` uses `TEST_DATABASE_URL` and **truncates tables between tests**, so
never point it at your development database. With the Compose database, the
`wiremit_test` database is created by `db/init/01-create-test-db.sql` on the
first initialisation. If you already have an old volume, either create the
database manually or run `docker compose down -v`.

### Useful scripts

| Command             | What it does                                      |
| ------------------- | ------------------------------------------------- |
| `npm run dev`       | Run the API with TypeScript watch mode            |
| `npm run migrate`   | Apply pending SQL migrations                      |
| `npm run seed`      | Create/refresh the demo customer and recipients   |
| `npm run typecheck` | Type-check `src` and `scripts`                    |
| `npm test`          | Run the test suite once                           |
| `npm run test:watch`| Run the test suite in watch mode                  |
| `npm run build`     | Compile to `dist/`                                |
| `npm start`         | Run the compiled server                           |

## API reference

All API routes live under `/api`. Errors use a consistent envelope:

```json
{
  "error": {
    "code": "AMOUNT_OUT_OF_RANGE",
    "message": "Amount must be between USD 10.00 and USD 1,000.00.",
    "details": { "min": "10.00", "max": "1000.00" }
  }
}
```

Money is returned both as a fixed 2dp string (`"103.00"`) and as integer cents
(`10300`). Requests accept either a string or a JSON number, but reject
anything with more than two decimal places.

### Health

```http
GET /health
```

```json
{ "status": "ok", "database": "up", "timestamp": "2026-01-01T12:00:00.000Z" }
```

### Create a customer

```http
POST /api/customers
Content-Type: application/json

{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "initialBalance": "250.00"
}
```

`initialBalance` is optional and defaults to zero. Returns `201`:

```json
{
  "data": {
    "id": "…",
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "wallet": { "currency": "USD", "balance": "250.00", "balanceCents": 25000 },
    "createdAt": "2026-01-01T12:00:00.000Z"
  }
}
```

`GET /api/customers/:id` returns the same shape.

### Save a recipient

```http
POST /api/recipients
Content-Type: application/json

{
  "customerId": "…",
  "name": "Amara Okafor",
  "accountNumber": "0123456789",
  "bankName": "Horizon Bank"
}
```

Returns `201` with a **masked** account number:

```json
{
  "data": {
    "id": "…",
    "customerId": "…",
    "name": "Amara Okafor",
    "bankName": "Horizon Bank",
    "accountNumberMasked": "******6789",
    "createdAt": "2026-01-01T12:00:00.000Z"
  }
}
```

`GET /api/recipients?customerId=…` lists a customer's recipients.

### Create a transfer

```http
POST /api/transfers
Content-Type: application/json

{
  "customerId": "11111111-1111-4111-8111-111111111111",
  "recipientId": "22222222-2222-4222-8222-222222222222",
  "amount": "100.00",
  "idempotencyKey": "2f1c3f2e-…"
}
```

Returns `201` on the first request and `200` on an idempotent replay:

```json
{
  "data": {
    "id": "…",
    "reference": "WMT-8A3F2C91B7D4E605",
    "status": "completed",
    "currency": "USD",
    "amount": "100.00",
    "amountCents": 10000,
    "fee": "3.00",
    "feeCents": 300,
    "total": "103.00",
    "totalCents": 10300,
    "customerId": "…",
    "recipientId": "…",
    "recipient": {
      "id": "…",
      "name": "Amara Okafor",
      "bankName": "Horizon Bank",
      "accountNumberMasked": "******6789"
    },
    "createdAt": "2026-01-01T12:00:00.000Z"
  }
}
```

Other transfer endpoints:

```http
GET /api/transfers/:id
GET /api/transfers?customerId=…&limit=20&offset=0
```

The list endpoint returns `{ data, pagination: { limit, offset, total } }`.

### Status and error codes

| Status | Code                        | Meaning                                              |
| ------ | --------------------------- | ---------------------------------------------------- |
| 400    | `VALIDATION_ERROR`          | Missing/invalid fields, bad UUID, bad query params    |
| 400    | `INVALID_AMOUNT`            | Amount is not a valid positive USD value              |
| 404    | `CUSTOMER_NOT_FOUND`        | No customer with that id                             |
| 404    | `RECIPIENT_NOT_FOUND`       | Recipient is unknown or belongs to another customer  |
| 404    | `TRANSFER_NOT_FOUND`        | No transfer with that id                             |
| 409    | `EMAIL_TAKEN`               | Customer email is already registered                 |
| 409    | `RECIPIENT_EXISTS`          | That recipient is already saved                      |
| 409    | `IDEMPOTENCY_KEY_REUSED`    | Key was used for a different transfer                |
| 422    | `AMOUNT_OUT_OF_RANGE`       | Amount is outside $10.00–$1,000.00                   |
| 422    | `INSUFFICIENT_FUNDS`        | Wallet cannot cover amount + fee                     |
| 503    | —                           | Health check cannot reach Postgres                   |

## The fee calculation

This is the corrected implementation. The bug class it fixes is the classic
floating-point fee calculation:

```ts
// Wrong: float maths, and the minimum is easy to apply to the wrong thing.
const fee = Math.max(amount * 0.03, 2);
```

`amount * 0.03` can produce values such as `2.9999999999999996`, and applying
`Math.round` in the wrong place can lose or gain a cent. The service now works
in **integer cents** and rounds **half-up** to the nearest cent:

```ts
const rounded = Math.floor((amountCents * 300 + 5_000) / 10_000);
return Math.max(rounded, 200); // USD 2.00 minimum
```

The minimum is applied to the **fee only**, never to the transfer amount or
total. `src/domain/fee.ts` is unit-tested around the minimum boundary and the
half-cent boundary.

| Amount   | Raw 3%   | Fee charged | Total charged |
| -------- | -------- | ----------- | ------------- |
| $10.00   | $0.30    | **$2.00**   | $12.00        |
| $50.00   | $1.50    | **$2.00**   | $52.00        |
| $66.67   | $2.0001  | **$2.00**   | $68.67        |
| $83.50   | $2.505   | **$2.51**   | $86.01        |
| $100.00  | $3.00    | $3.00       | $103.00       |
| $1,000.00| $30.00   | $30.00      | $1,030.00     |

## Database

Migrations live in `migrations/` and are applied transactionally by
`src/migrate.ts`. Applied versions are tracked in `schema_migrations`, and an
advisory lock stops two migrators racing each other.

```
customers 1 ─── 1 wallets
    │ 1
    │
    └──< recipients
    │
    └──< transfers >── 1 recipients
```

Key choices:

- **Integer cents** (`INTEGER`) everywhere. No floating-point money.
- **Database-level invariants** mirror the business rules: amount range, fee
  minimum, `total = amount + fee`, non-negative wallet balance, USD-only
  currency, allowed statuses, and a composite foreign key that prevents a
  transfer from pointing at another customer's recipient.
- **`UNIQUE (customer_id, idempotency_key)`** allows many `NULL` keys but only
  one use of a real key per customer.
- **`SELECT … FOR UPDATE`** on the wallet row serialises spending, so two
  concurrent requests cannot spend the same balance. A test covers this.
- Transfers are inserted and the wallet debited inside one transaction; any
  failure rolls both back.
- Account numbers are stored with the recipient but only ever returned masked.
  In production this field should be encrypted/tokenised (see limitations).

## Tests

```bash
npm test
```

or, entirely in Docker:

```bash
docker compose up -d db
docker compose --profile test run --rm test
```

The suite runs against real Postgres, not a mock. It covers:

- money parsing/formatting (strings, numbers, bad precision, signs, exponents),
- the fee minimum, half-up rounding, and the floating-point regression,
- customer creation, duplicate emails, validation, wallet defaults,
- recipient creation, masking, duplicates, ownership isolation,
- transfer creation, fee/total maths, wallet debits,
- amount boundaries and malformed amounts,
- recipient ownership and insufficient funds,
- idempotent replays, key reuse, and concurrent retries,
- concurrent transfers that would overspend without a row lock,
- transfer lookup, list pagination, filtering, and validation,
- health endpoint, static demo page, and JSON 404s.

## Docker and CI

The `Dockerfile` has four stages:

- `base` — installs dependencies from the lockfile,
- `build` — compiles TypeScript and prunes dev dependencies,
- `test` — keeps dev dependencies so the suite can run in Docker,
- `runtime` — small non-root image containing only the compiled app,
  migrations, and the web page.

`docker-compose.yml` runs Postgres with a healthcheck, the API (migrations +
seed + server), and an opt-in `test` profile.

`.github/workflows/ci.yml` runs on pushes and pull requests:

1. spin up Postgres 16 as a service,
2. `npm ci`, create the test database,
3. `npm run typecheck`, `npm test`, `npm run build`,
4. build the runtime Docker image.

## Design notes and limitations

This is deliberately a first version. Decisions worth calling out:

- **No authentication/authorisation.** The API trusts `customerId` in the
  body/query. A real service would derive the customer from an authenticated
  session/token and scope every query to it.
- **Transfers complete synchronously.** There is no payment rail or settlement
  worker yet; status is recorded as `completed` on acceptance.
- **Single-entry wallet balance.** A production money-mover should use an
  append-only double-entry ledger and derive balances from it, plus an outbox
  for downstream settlement.
- **Full account number is stored.** The API masks it, but at rest it should be
  encrypted or tokenised with a payments provider.
- **Idempotency keys are optional.** Clients that retry should always send one.
- **Offset pagination.** Fine at this scale; cursor pagination is better later.
- **No rate limiting, audit log, or observability beyond request logs/health.**

Natural next steps: auth, ledger + outbox, async settlement, encryption,
rate limiting, structured audit events, metrics/tracing, and richer recipient
verification.

## Project layout

```
migrations/            SQL schema, applied in order
scripts/               migrate + seed entry points
src/
  domain/              money and fee rules (pure functions)
  repositories/        SQL queries
  routes/              Fastify route handlers
  services/            transfer transaction logic
  app.ts               app assembly, error handling, static files
  server.ts            process entry point
  config.ts            environment config
  db.ts                Postgres pool
  errors.ts            AppError + pg error helpers
  migrate.ts           transactional migration runner
  schemas.ts           Zod request schemas
  serializers.ts       DB row -> API response
  types.ts             shared row types
public/                demo web page
tests/                 Vitest + real-Postgres suite
db/init/               Compose init (creates the test database)
Dockerfile             multi-stage build (prod + test)
docker-compose.yml     Postgres + API + opt-in tests
.github/workflows/     CI pipeline
```
