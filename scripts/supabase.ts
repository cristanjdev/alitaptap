/**
 * The Supabase CLI with this project's own access token, from the git-ignored .env.supabase:
 *   npm run supabase -- db push --remote=<project ref>
 * `supabase login` keeps one account for the whole computer, so signing in for another project
 * would lock this one out. A token in SUPABASE_ACCESS_TOKEN goes before that sign-in.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const VERSION = '3.6.0';
const FILE = '.env.supabase';

function token(): string {
  try {
    return parseEnv(readFileSync(fileURLToPath(new URL(`../${FILE}`, import.meta.url)), 'utf8')).SUPABASE_ACCESS_TOKEN?.trim() ?? '';
  } catch {
    return '';
  }
}

const npm = process.env.npm_execpath;
const own = token();
if (!npm) {
  console.error('Run this with `npm run supabase -- <command>`.');
  process.exitCode = 1;
} else if (!own) {
  console.error(`Put this project's Supabase access token in ${FILE}, as SUPABASE_ACCESS_TOKEN=... (README, "Development").`);
  process.exitCode = 1;
} else {
  const { status } = spawnSync(process.execPath, [join(dirname(npm), 'npx-cli.js'), '--yes', `supabase@${VERSION}`, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, SUPABASE_ACCESS_TOKEN: own },
  });
  process.exitCode = status ?? 1;
}
