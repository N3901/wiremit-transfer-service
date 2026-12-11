# Wiremit Transfer Service

A small USD transfer service built for the Wiremit graduate take-home practical:
PostgreSQL schema, a corrected fee calculation, a validated REST API, automated
tests, Docker Compose, and CI.

Customers can send **USD 10.00–$1,000.00** to a saved recipient. The fee is
**3% with a $2.00 minimum**, and the customer pays **amount + fee**. Transfers
start life as **PENDING** and can be cancelled while they are in that state.

## The brief at a glance

| Task | Where it lives |
| ---- | -------------- |
| 1. Database, sample data, queries | `schema.sql`, `sample_data.sql`, `queries.sql` |
| 2. Fee fix and unit tests | `src/domain/fee.ts`, `tests/fee.test.ts` |
| 3. API and endpoint tests | `src/routes/`, `src/services/`, `tests/` |
| 4. Docker, config, CI, README | `Dockerfile`, `docker-compose.yml`, `.env.example`, `.github/workflows/ci.yml` |

## Quick start (Docker)

The only requirement is Docker.

```bash
docker compose up --build
```

Then open:

- Demo page: <http://localhost:3000>
- Health: <http://localhost:3000/health>
- API: <http://localhost:3000> (the brief paths) or <http://localhost:3000/api>

On the first start, Postgres loads `schema.sql` and `sample_data.sql`. The API
container then runs the migrations (idempotent), seeds a demo customer with two
saved recipients, and starts the server. Every later start reuses the volume.

Reset to a clean database:

```bash
docker compose down -v
docker compose up --build
```

Stop without deleting data:

```bash
docker compose down
```

## API

Routes are available at both the root (`/transfers`) and under `/api`
(`/api/transfers`). Errors use a consistent envelope:

```json
{
  "error": {
    "code": "AMOUNT_OUT_OF_RANGE",
    "message": "Amount must be between USD 10.00 and USD 1,000.00.",
    "details": { "min": "10.00", "max": "1000.00" }
  }
}
```

Money is returned as a 2dp string (`"103.00"`) and as integer cents (`10300`).
Requests accept a string or a JSON number, but reject more than 2 decimals.

### `GET /health`

Returns `{"status":"ok",...}` and `503` if Postgres cannot be reached.

### `POST /transfers`

```http
POST /transfers
Content-Type: application/json

{
  "customerId": "c0000000-0000-4000-8000-000000000001",
  "recipientId": "d0000000-0000-4000-8000-000000000001",
  "amount": "100.00",
  "idempotencyKey": "optional-retry-key"
}
```

Checks that the customer exists, the recipient belongs to that customer, and the
amount is between USD 10.00 and USD 1,000.00. Calculates the fee and total,
stores the transfer as **PENDING**, and returns **201**:

```json
{
  "data": {
    "id": "…",
    "reference": "WMT-8A3F2C91B7D4E605",
    "status": "PENDING",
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
      "name": "Grace Wanjiru",
      "bankName": "Equity Bank",
      "accountNumberMasked": "********3333"
    },
    "createdAt": "2026-01-01T12:00:00.000Z"
  },
  "status": "PENDING",
  "id": "…"
}
```

The same fields appear at the top level and inside `data`, so simple clients can
read either. Invalid input returns **400** with a clear message.

`idempotencyKey` is optional: replaying the same request returns the original
transfer (`200`) instead of creating a second one. Reusing a key for a
different transfer returns **409**.

### `GET /transfers/{id}`

Returns one transfer, or **404** if it does not exist.

### `PATCH /transfers/{id}/cancel`

Cancels a **PENDING** transfer and returns it with status `CANCELLED`.
Returns **409** if the transfer is already PAID, FAILED, or CANCELLED.

### `GET /customers/{id}/transfers`

Lists a customer's transfers newest first. Optional filter:

```http
GET /customers/{id}/transfers?status=PENDING
```

Valid statuses: `PENDING`, `PAID`, `FAILED`, `CANCELLED`. Returns
`{ "data": [...], "count": n }`.

A paginated variant is also available for the demo page:
`GET /transfers?customerId=…&limit=20&offset=0`.

### Status and error codes

| Status | Code                     | Meaning |
| ------ | ------------------------ | ------- |
| 400 | `VALIDATION_ERROR`         | Missing/invalid fields, bad UUID, bad query params |
| 400 | `INVALID_AMOUNT`           | Not a positive USD value with 2 decimals |
| 400 | `AMOUNT_OUT_OF_RANGE`      | Outside USD 10.00–1,000.00 |
| 400 | `CUSTOMER_NOT_FOUND`       | No customer with that id (transfer request) |
| 400 | `RECIPIENT_NOT_FOUND`      | Unknown recipient, or not owned by the customer |
| 404 | `CUSTOMER_NOT_FOUND`       | No customer with that id (lookup/list request) |
| 404 | `TRANSFER_NOT_FOUND`       | No transfer with that id |
| 409 | `TRANSFER_NOT_PENDING`     | Only PENDING transfers can be cancelled |
| 409 | `IDEMPOTENCY_KEY_REUSED`   | Key already used for a different transfer |
| 409 | `EMAIL_TAKEN` / `RECIPIENT_EXISTS` | Duplicate customer email / saved recipient |
| 503 | —                          | Health check cannot reach Postgres |

## The fee calculation

The colleague's version had three bugs:

```python
fee = amount * 0.3      # 30%, not 3%
if fee < 2:
    fee == 2            # comparison, not assignment
return round(fee)       # float rounding, minimum applied before rounding
```

The corrected implementation works in **integer cents** and rounds **half-up**:

```ts
const rounded = Math.floor((amountCents * 300 + 5_000) / 10_000);
return Math.max(rounded, 200); // USD 2.00 minimum
```

The minimum applies to the **fee only**, never to the amount or total.

| Amount | Raw 3% | Fee charged | Total |
| ------ | ------ | ----------- | ----- |
| $10.00 | $0.30 | **$2.00** | $12.00 |
| $50.00 | $1.50 | **$2.00** | $52.00 |
| $66.67 | $2.0001 | **$2.00** | $68.67 |
| $83.50 | $2.505 | **$2.51** | $86.01 |
| $100.00 | $3.00 | $3.00 | $103.00 |
| $1,000.00 | $30.00 | $30.00 | $1,030.00 |

`tests/fee.test.ts` proves the five required cases plus the half-cent and
minimum boundaries.

## Database

`schema.sql` contains three core tables:

```
customers 1 ──< recipients
    │               │
    └──< transfers >┘
```

- **`customers`** — id, name, unique email, created_at.
- **`recipients`** — belongs to one customer; name, account number, bank.
- **`transfers`** — customer, recipient, amount, fee, total, status, created_at.

Database-level rules:

- `amount_cents BETWEEN 1000 AND 100000` (USD 10.00–1,000.00).
- `fee_cents >= 200` (USD 2.00 minimum).
- `total_cents = amount_cents + fee_cents`.
- `status IN ('PENDING','PAID','FAILED','CANCELLED')`, default `PENDING`.
- Composite FK `(recipient_id, customer_id)` → `recipients (id, customer_id)`,
  so a transfer cannot point at another customer's recipient.
- `UNIQUE (customer_id, idempotency_key)` — many NULLs, one use per real key.

Money is stored in integer cents everywhere, never floating point.

`wallets` is an optional extra used only by the demo page's available-balance
display. The transfer API does not depend on it.

### Sample data

`sample_data.sql` adds 4 customers, 4 recipients and 12 transfers across all
four statuses and a range of dates. `Dana Kim` deliberately has no transfers.
The inserts are idempotent.

### Queries

`queries.sql` answers the three required questions:

1. PENDING transfers older than 1 hour, with customer and recipient names.
2. Total amount and total fees per customer for the current month, highest
   first.
3. Customers who have never sent a transfer.

Run them against the Compose database:

```bash
Get-Content queries.sql | docker compose exec -T db psql -U wiremit -d wiremit -f -
```

On macOS/Linux:

```bash
docker compose exec -T db psql -U wiremit -d wiremit < queries.sql
```

## Tests

```bash
npm test
```

or entirely in Docker:

```bash
docker compose up -d db
docker compose --profile test run --rm test
```

**84 tests** run against real PostgreSQL, not mocks. They cover:

- fee minimum, half-up rounding, float regression, and the required table;
- money parsing/formatting (strings, numbers, precision, signs, exponents);
- customer creation, duplicate emails, wallet defaults;
- recipient creation, masking, duplicates, ownership isolation;
- transfer creation, PENDING status, fee/total maths;
- amount boundaries and malformed input (400);
- unknown customer, recipient from another customer (400);
- idempotent replay, key reuse, concurrent identical retries;
- cancel success, second cancel (409), unknown transfer (404);
- customer transfer list ordering, status filter, validation;
- health endpoint, demo page, and JSON 404s.

## Configuration

Settings come from environment variables — see `.env.example`:

| Variable | Purpose | Default |
| -------- | ------- | ------- |
| `DATABASE_URL` | Postgres connection string | required |
| `TEST_DATABASE_URL` | Separate database for tests | `…/wiremit_test` |
| `PORT` | API port | `3000` |
| `LOG_LEVEL` | Fastify log level | `info` |

`.env` is gitignored; only `.env.example` is committed. The Compose file uses
local development credentials and should not be used for real data.

## Docker and CI

The `Dockerfile` has four stages:

1. `base` — install dependencies from `package-lock.json`.
2. `build` — compile TypeScript and prune dev dependencies.
3. `test` — keep dev dependencies so the suite runs in Docker.
4. `runtime` — small non-root image with the compiled app, migrations, and
   public files.

`docker-compose.yml` starts Postgres (with a healthcheck) and the API (migrations
+ seed + server), and exposes an opt-in `test` profile.

`.github/workflows/ci.yml` runs on every push and pull request:

1. start Postgres 16 as a service;
2. `npm ci` and create the test database;
3. `npm run typecheck`, `npm test`, `npm run build`;
4. build the runtime Docker image.

## Design notes and next steps

Deliberate scope decisions:

- **No authentication.** `customerId` is trusted from the request. A production
  version would derive it from a session/token and scope every query.
- **Transfers are records, not settlement.** They start PENDING and end
  CANCELLED; a real rail would move them to PAID asynchronously.
- **Single entry, no ledger.** Money is in integer cents, but production should
  use an append-only double-entry ledger and an outbox for settlement.
- **Account numbers are stored in plain text** and only masked in responses;
  production should encrypt or tokenise them.
- **Idempotency keys are optional.** Retrying clients should always send one.
- **Offset pagination** is fine at this scale; cursor pagination is better later.
- **No rate limiting, audit log, metrics, or tracing** beyond request logs and
  `/health`.

Natural next steps: auth, ledger + outbox, async settlement, account-number
encryption, rate limiting, structured audit events, and observability.

## Project layout

```
schema.sql              Tables, keys, constraints (Task 1)
sample_data.sql         4 customers, 4 recipients, 12 transfers
queries.sql             The three required reporting queries

migrations/             Migrations applied by the API on startup
scripts/                migrate + seed entry points
src/
  domain/               money and fee rules (pure functions)
  repositories/         SQL queries
  routes/               Fastify route handlers
  services/             transfer create/cancel logic
  app.ts                app assembly, errors, static files
  server.ts             process entry point
  config.ts             environment config
  db.ts                 Postgres pool
  errors.ts             AppError + pg error helpers
  migrate.ts            transactional migration runner
  schemas.ts            Zod request schemas
  serializers.ts        DB row → API response
  types.ts              shared row types
public/                 demo web page
tests/                  Vitest + real-Postgres suite
db/init/                Compose init (test database)
Dockerfile              multi-stage build
docker-compose.yml      Postgres + API + opt-in tests
.github/workflows/      CI pipeline
```
