import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env['DATABASE_URL']?.trim();
    const useConnectionString =
      Boolean(connectionString) &&
      (!process.env['SQL_HOST'] || process.env['PREFER_DATABASE_URL'] === 'true');
    const isLocalDb =
      Boolean(connectionString?.includes('localhost')) ||
      Boolean(connectionString?.includes('127.0.0.1'));

    global._postgresPool = new Pool(
      useConnectionString
        ? {
            connectionString,
            ssl: isLocalDb ? undefined : { rejectUnauthorized: false },
            // Keep pool compact for Supabase Transaction/Session pooler compatibility
            max: isLocalDb ? 15 : 5,
            connectionTimeoutMillis: 15000,
          }
        : {
            host: process.env['SQL_HOST'],
            user: process.env['SQL_USER'],
            password: process.env['SQL_PASSWORD'],
            database: process.env['SQL_DB_NAME'],
            max: 15,
            connectionTimeoutMillis: 15000,
          }
    );

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
