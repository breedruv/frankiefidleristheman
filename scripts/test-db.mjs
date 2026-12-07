// Runs every test, including the database suites, against the local disposable PostgreSQL on this PC
// (portable PostgreSQL 17 in %LOCALAPPDATA%\ffi-postgres, port 54329, password in %USERPROFILE%\.ffi-test-pg).
// Starts the server if it is stopped. Never touches Supabase. Usage: npm run test:db
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const home = path.join(process.env.LOCALAPPDATA || '', 'ffi-postgres');
const pgCtl = path.join(home, 'pgsql', 'bin', 'pg_ctl.exe');
const data = path.join(home, 'data');
const passwordFile = path.join(process.env.USERPROFILE || '', '.ffi-test-pg');
if (!existsSync(pgCtl) || !existsSync(data) || !existsSync(passwordFile)) {
  console.error('Local test PostgreSQL is not set up (see docs/season.md, "Database tests").');
  process.exit(1);
}
if (spawnSync(pgCtl, ['-D', data, 'status']).status !== 0) {
  execFileSync(pgCtl, ['-D', data, '-l', path.join(home, 'server.log'), '-w', 'start'], { stdio: 'inherit' });
}
const password = readFileSync(passwordFile, 'utf8').trim();
const env = { ...process.env, COMMISSIONER_TEST_DATABASE_URL: `postgres://postgres:${encodeURIComponent(password)}@127.0.0.1:54329/ffi_test` };
const result = spawnSync('npm', ['test'], { stdio: 'inherit', env, shell: true });
process.exit(result.status ?? 1);
