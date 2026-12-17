// npm run start — set up everything Fusion Close needs and run it.
//   1. npm install                 4. Postgres inside the container
//   2. Docker (install / start)    5. tables + dummy data (npm run db:migrate)
//   3. the fusionClose container   6. npm run server + npm run dev
// Built-in Node modules only, so it works before node_modules exists.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';

const CONTAINER = process.env.FC_CONTAINER ?? 'fusionClose';
const PORT = process.env.FC_PG_PORT ?? '5432';
const PASSWORD = '123456'; // what server/config.ts connects with by default
const IMAGE = 'postgres:17';
const DATABASE_URL = process.env.DATABASE_URL ?? `postgres://postgres:${PASSWORD}@localhost:${PORT}/postgres`;
const env = { ...process.env, DATABASE_URL };

const say = (msg) => console.log(`\n▶ ${msg}`);
const ok = (msg) => console.log(`  ✓ ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}

/** run a command to completion; returns { ok, out } */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', shell: win && /^npm/.test(cmd), ...opts });
  return { ok: r.status === 0 && !r.error, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), status: r.status };
}
const docker = (...args) => run('docker', args);
const inContainer = (script) => docker('exec', CONTAINER, 'sh', '-c', script);

async function ask(question) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`  ${question} (y/N) `)).trim().toLowerCase();
  rl.close();
  return answer === 'y' || answer === 'yes';
}

/** wait for `check()` to pass, polling every 2 s */
async function waitFor(what, seconds, check) {
  for (let t = 0; t < seconds; t += 2) {
    if (await check()) return true;
    if (t === 0) console.log(`  … waiting for ${what}`);
    await sleep(2000);
  }
  return false;
}

/* ------------------------------ 1. dependencies ------------------------------ */

function installDependencies() {
  say('Installing project dependencies');
  const r = run('npm', ['install', '--no-save'], { stdio: 'inherit' });
  if (!r.ok) fail('npm install failed — see the output above.');
  ok('dependencies are installed');
}

/* ---------------------------------- 2. docker ---------------------------------- */

async function installDocker() {
  const cmd = win ? ['winget', ['install', '-e', '--id', 'Docker.DockerDesktop', '--accept-package-agreements', '--accept-source-agreements']]
    : mac ? ['brew', ['install', '--cask', 'docker']]
      : ['sh', ['-c', 'curl -fsSL https://get.docker.com | sudo sh']];
  if (!(await ask(`Docker is not installed. Install it now with "${cmd[0]}"?`))) {
    fail('Docker is required for the database. Install it from https://docs.docker.com/get-docker/ and run npm run start again.');
  }
  const r = run(cmd[0], cmd[1], { stdio: 'inherit', shell: false });
  if (!r.ok) fail(`Could not install Docker with ${cmd[0]}. Install it from https://docs.docker.com/get-docker/ and run npm run start again.`);
  ok('Docker installed');
  // a fresh install usually needs a new session (PATH, WSL, sign-out) before the docker command works
  if (!docker('--version').ok) {
    fail('Docker is installed, but this terminal cannot see it yet. Restart (or sign out and in), open Docker Desktop once to finish its setup, then run npm run start again.');
  }
}

function dockerDesktopPath() {
  return [process.env.ProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')]
    .filter(Boolean).map((d) => join(d, 'Docker', 'Docker', 'Docker Desktop.exe')).find(existsSync);
}

async function ensureDocker() {
  say('Checking Docker');
  if (!docker('--version').ok) await installDocker();
  ok(docker('--version').out);

  if (docker('info').ok) return ok('the Docker engine is running');
  console.log('  Docker is installed but not running — starting it');
  if (win) {
    const exe = dockerDesktopPath();
    if (!exe) fail('Start Docker Desktop, then run npm run start again.');
    spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
  } else if (mac) {
    run('open', ['-a', 'Docker']);
  } else {
    fail('The Docker engine is not running. Start it (sudo systemctl start docker) and run npm run start again.');
  }
  if (!(await waitFor('the Docker engine (up to 3 minutes)', 180, () => docker('info').ok))) {
    fail('The Docker engine did not start. Open Docker Desktop, wait until it says it is running, then run npm run start again.');
  }
  ok('the Docker engine is running');
}

/* --------------------------------- 3. container --------------------------------- */

function containerState() {
  const r = docker('inspect', '-f', '{{.State.Running}}', CONTAINER);
  return !r.ok ? 'missing' : r.out === 'true' ? 'running' : 'stopped';
}

function ensureContainer() {
  say(`Checking the ${CONTAINER} container`);
  const state = containerState();
  if (state === 'running') return ok(`${CONTAINER} is running`);
  if (state === 'stopped') {
    const r = docker('start', CONTAINER);
    if (!r.ok) fail(`Could not start ${CONTAINER}: ${r.out}`);
    return ok(`${CONTAINER} was stopped — started it`);
  }
  console.log(`  ${CONTAINER} does not exist — creating it from ${IMAGE} (the first pull can take a minute)`);
  const r = docker('run', '-d', '--name', CONTAINER, '-e', `POSTGRES_PASSWORD=${PASSWORD}`, '-p', `${PORT}:5432`,
    '-v', `${CONTAINER.toLowerCase()}-pgdata:/var/lib/postgresql/data`, IMAGE);
  if (!r.ok) fail(`Could not create ${CONTAINER}: ${r.out}\n  (If port ${PORT} is taken, stop what uses it or set FC_PG_PORT.)`);
  ok(`created ${CONTAINER}`);
}

/* ---------------------------------- 4. postgres ---------------------------------- */

const pgReady = () => inContainer('pg_isready -U postgres -q').ok;

async function ensurePostgres() {
  say('Checking Postgres in the container');
  const installed = inContainer('command -v postgres >/dev/null 2>&1 || command -v pg_isready >/dev/null 2>&1 || ls /usr/lib/postgresql/*/bin/postgres >/dev/null 2>&1').ok;
  if (!installed) {
    console.log('  Postgres is not installed in the container — installing it');
    if (!inContainer('command -v apt-get').ok) {
      fail(`${CONTAINER} is not a Postgres image and has no apt-get to install it with. Remove it (docker rm -f ${CONTAINER}) and run npm run start to recreate it.`);
    }
    const r = inContainer('apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql && service postgresql start'
      + ` && su postgres -c "psql -c \\"ALTER USER postgres PASSWORD '${PASSWORD}'\\""`
      + ` && echo "listen_addresses='*'" >> $(ls /etc/postgresql/*/main/postgresql.conf) && echo "host all all 0.0.0.0/0 scram-sha-256" >> $(ls /etc/postgresql/*/main/pg_hba.conf) && service postgresql restart`);
    if (!r.ok) fail(`Could not install Postgres in ${CONTAINER}: ${r.out.split('\n').slice(-5).join('\n')}`);
    ok('Postgres installed');
  }
  if (!(await waitFor('Postgres to accept connections', 60, pgReady))) {
    fail(`Postgres in ${CONTAINER} is not accepting connections. See: docker logs ${CONTAINER}`);
  }
  ok('Postgres is ready');

  // the host must reach it with the app's DATABASE_URL
  const { default: pg } = await import('pg');
  let last = '';
  const reachable = await waitFor(`${DATABASE_URL.replace(/:[^:@/]*@/, ':***@')}`, 20, async () => {
    const client = new pg.Client({ connectionString: DATABASE_URL });
    try { await client.connect(); await client.end(); return true; } catch (e) { last = e.message; return false; }
  });
  if (!reachable) fail(`The app cannot connect to the database (${last}). Check the port ${PORT} and the password for ${CONTAINER}, or set DATABASE_URL.`);
  ok('the app can connect');
}

/* ------------------------------- 5. tables and data ------------------------------- */

async function migrate() {
  say('Checking the tables');
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const { rows: tables } = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    if (tables.length) {
      // the tables are there: leave the database exactly as it is
      ok(`${tables.length} tables already exist — leaving the database untouched`);
      const applied = new Set(tables.some((t) => t.table_name === 'schema_migration')
        ? (await client.query('SELECT name FROM schema_migration')).rows.map((r) => r.name) : []);
      const pending = readdirSync(join(root, 'server', 'db', 'migrations')).filter((f) => f.endsWith('.sql') && !applied.has(f));
      if (pending.length) console.log(`  note: ${pending.length} newer migration${pending.length === 1 ? ' is' : 's are'} not applied (${pending.join(', ')}) — run npm run db:migrate to apply${pending.length === 1 ? ' it' : ' them'}`);
      return;
    }
  } finally {
    await client.end();
  }

  say('No tables yet — creating them and loading the dummy data');
  const r = run('npm', ['run', '--silent', 'db:migrate']);
  if (!r.ok) fail(`Migrations failed: ${r.out}`);
  console.log(r.out.split(/\r?\n/).map((l) => `  ${l}`).join('\n'));

  const done = new pg.Client({ connectionString: DATABASE_URL });
  await done.connect();
  try {
    const { rows } = await done.query(`SELECT
      (SELECT count(*) FROM project_details) AS periods, (SELECT count(*) FROM legal_entity_master) AS entities,
      (SELECT count(*) FROM trial_balance_master) AS trial_balances`);
    ok(`${rows[0].periods} project periods · ${rows[0].entities} legal entities · ${rows[0].trial_balances} trial balances`);
  } finally {
    await done.end();
  }
}

/* ----------------------------------- 6. run ----------------------------------- */

function startApp() {
  say('Starting the API server and the web app');
  const children = [];
  let stopping = false;
  const stopAll = (code = 0) => {
    if (stopping) return;
    stopping = true;
    for (const c of children) {
      if (c.exitCode !== null) continue;
      if (win) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F']);
      else c.kill('SIGTERM');
    }
    setTimeout(() => process.exit(code), 500);
  };
  const launch = (name, color, script) => {
    const child = spawn(win ? 'npm.cmd' : 'npm', ['run', script], { cwd: root, env, shell: win, stdio: ['ignore', 'pipe', 'pipe'] });
    const tag = `\x1b[${color}m[${name}]\x1b[0m `;
    const pipe = (stream, out) => {
      let buf = '';
      stream.on('data', (d) => {
        buf += d;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach((l) => out.write(`${tag}${l}\n`));
      });
    };
    pipe(child.stdout, process.stdout);
    pipe(child.stderr, process.stderr);
    child.on('exit', (code) => {
      if (!stopping) console.error(`\n✗ ${name} stopped (exit ${code}) — shutting down.`);
      stopAll(code ?? 1);
    });
    children.push(child);
  };
  launch('server', '36', 'server');
  launch('web', '35', 'dev');
  process.on('SIGINT', () => stopAll(0));
  process.on('SIGTERM', () => stopAll(0));
  setTimeout(() => console.log('\n  Fusion Close  →  http://localhost:5173   (API on http://localhost:3001, Ctrl+C stops both)\n'), 4000);
}

/* ------------------------------------ main ------------------------------------ */

installDependencies();
if (process.env.FC_SKIP_DOCKER === '1') {
  say('Skipping Docker (FC_SKIP_DOCKER=1) — using the database at DATABASE_URL');
} else {
  await ensureDocker();
  ensureContainer();
  await ensurePostgres();
}
await migrate();
startApp();
