export interface Config {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  logLevel: string;
}

const DEFAULT_DATABASE_URL = 'postgres://wiremit:wiremit@localhost:5432/wiremit';

export function loadConfig(): Config {
  const rawPort = process.env.PORT ?? '3000';
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid PORT "${rawPort}": expected an integer between 1 and 65535.`);
  }

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port,
    databaseUrl: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
    logLevel: process.env.LOG_LEVEL ?? 'info',
  };
}
