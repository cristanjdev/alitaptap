import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * What a Supabase project already has before our migrations run: the three API roles, the
 * auth schema with auth.uid(), and Supabase's default grants, which hand every new table
 * and function in public to anon and authenticated. Our migrations must close that.
 */
const SUPABASE_STUB = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, created_at timestamptz not null default now(), last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(
    current_setting('request.jwt.claim.sub', true),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export type Role = 'anon' | 'authenticated' | 'service_role';

export class TestDb {
  readonly pg: PGlite;

  constructor(pg: PGlite) {
    this.pg = pg;
  }

  async rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(sql, params)).rows;
  }

  async one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
    const rows = await this.rows<T>(sql, params);
    if (rows.length !== 1) throw new Error(`expected one row, got ${rows.length}: ${sql}`);
    return rows[0]!;
  }

  /** Runs `fn` as a PostgREST request would: in the given role, with the JWT claims set. */
  async as<T>(role: Role, userId: string | null, fn: () => Promise<T>): Promise<T> {
    const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
    await this.pg.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
    await this.pg.exec(`set role ${role}`);
    try {
      return await fn();
    } finally {
      await this.pg.exec('reset role');
      await this.pg.query(`select set_config('request.jwt.claims', '', false)`);
    }
  }

  async addUser(id: string, email = `${id.slice(0, 8)}@example.com`): Promise<string> {
    await this.pg.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    return id;
  }
}

export function readProjectFile(path: string): string {
  return readFileSync(`${ROOT}${path}`, 'utf8');
}

export async function createDb(options: { seed?: boolean } = {}): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_STUB);
  const dir = 'supabase/migrations';
  for (const file of readdirSync(`${ROOT}${dir}`).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await pg.exec(readProjectFile(`${dir}/${file}`));
    } catch (error) {
      throw new Error(`migration ${file} failed: ${(error as Error).message}`);
    }
  }
  if (options.seed) await pg.exec(readProjectFile('supabase/seed.sql'));
  return new TestDb(pg);
}
