// Live mode: pooled Snowflake connections. The app's own work runs as the least-privilege
// EGOV_DEMO_ROLE; "Who sees what" opens one connection per persona role so the same query really
// runs under each role. Secondary roles are turned off, so each query has exactly one role.
// Server only. Every statement uses bind variables; identifiers come from fixed allow-lists.
import snowflake from 'snowflake-sdk';

snowflake.configure({ logLevel: 'ERROR' });

export const ROLE = process.env.SNOWFLAKE_ROLE ?? 'EGOV_DEMO_ROLE';
export const DATABASE = process.env.SNOWFLAKE_DATABASE ?? 'EXAM_GOVERNANCE_DEMO';
const pools = new Map<string, Promise<snowflake.Connection>>();

export function isSnowflakeConfigured(): boolean {
  return !!(process.env.SNOWFLAKE_ACCOUNT && process.env.SNOWFLAKE_USERNAME &&
    (process.env.SNOWFLAKE_PRIVATE_KEY_PATH || process.env.SNOWFLAKE_TOKEN || process.env.SNOWFLAKE_BROWSER_AUTH === 'true'));
}

function config(role: string): snowflake.ConnectionOptions {
  const base: snowflake.ConnectionOptions = {
    account: process.env.SNOWFLAKE_ACCOUNT!,
    username: process.env.SNOWFLAKE_USERNAME!,
    role,
    warehouse: process.env.SNOWFLAKE_WAREHOUSE ?? 'EGOV_WH',
    database: DATABASE,
    schema: 'GOV',
    clientSessionKeepAlive: true,
  };
  // Key-pair auth is recommended. A programmatic access token or browser SSO also work for local testing.
  if (process.env.SNOWFLAKE_PRIVATE_KEY_PATH) return { ...base, authenticator: 'SNOWFLAKE_JWT', privateKeyPath: process.env.SNOWFLAKE_PRIVATE_KEY_PATH };
  if (process.env.SNOWFLAKE_TOKEN) return { ...base, authenticator: 'PROGRAMMATIC_ACCESS_TOKEN', token: process.env.SNOWFLAKE_TOKEN };
  return { ...base, authenticator: 'EXTERNALBROWSER' };
}

async function connect(role: string): Promise<snowflake.Connection> {
  const conn = snowflake.createConnection(config(role));
  await new Promise<void>((resolve, reject) => {
    const cb = (err: snowflake.SnowflakeError | undefined) => (err ? reject(err) : resolve());
    if (process.env.SNOWFLAKE_BROWSER_AUTH === 'true' && !process.env.SNOWFLAKE_PRIVATE_KEY_PATH && !process.env.SNOWFLAKE_TOKEN) conn.connectAsync(cb);
    else conn.connect(cb);
  });
  await run(conn, 'USE SECONDARY ROLES NONE');
  return conn;
}

function run<T>(conn: snowflake.Connection, sqlText: string, binds?: snowflake.Binds): Promise<{ rows: T[]; queryId: string }> {
  return new Promise((resolve, reject) => {
    conn.execute({ sqlText, binds, complete: (err, s, rows) => (err ? reject(new Error(err.message)) : resolve({ rows: (rows ?? []) as T[], queryId: s.getQueryId() })) });
  });
}

export async function execAs<T = Record<string, unknown>>(role: string, sqlText: string, binds?: snowflake.Binds): Promise<{ rows: T[]; queryId: string }> {
  let pool = pools.get(role);
  if (!pool) { pool = connect(role); pools.set(role, pool); pool.catch(() => pools.delete(role)); }
  const conn = await pool;
  if (!conn.isUp()) { pools.delete(role); return execAs(role, sqlText, binds); }
  return run<T>(conn, sqlText, binds);
}
export const exec = <T = Record<string, unknown>>(sqlText: string, binds?: snowflake.Binds) => execAs<T>(ROLE, sqlText, binds);
export const query = async <T = Record<string, unknown>>(sqlText: string, binds?: snowflake.Binds) => (await exec<T>(sqlText, binds)).rows;
export const queryAs = async <T = Record<string, unknown>>(role: string, sqlText: string, binds?: snowflake.Binds) => (await execAs<T>(role, sqlText, binds)).rows;
