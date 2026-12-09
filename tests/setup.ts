process.env.NODE_ENV = 'test';

// Always test against a dedicated database: the suite truncates tables between
// cases. `TEST_DATABASE_URL` wins so a developer can point at a different host.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://wiremit:wiremit@localhost:5432/wiremit_test';
