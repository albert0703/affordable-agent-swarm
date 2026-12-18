// Tests for ../make-agents.mjs, the script that writes the seven agent files of the Claude Code plugin
// (spec M3; the hooks design «M3: the agent files» and row HF of «Cut into pieces»; the settings design «The cut», row HF).
//
// The public surface the tests call: `node scripts/make-agents.mjs [--check]`. It writes `agents/agent-swarm-<type>.md`, seven
// files, into the repository's root (two folders above the skill's folder), prints one line per file, and exits with 0;
// `--check` writes no file, exits 0 when the seven files are there and equal what the script writes, and else exits 1 with one
// line on stderr per file that is missing or differs. A file holds the frontmatter `name`, `description`, `model` and `effort`
// (the values of `DEFAULTS` in scripts/settings.mjs, no user value), `skills` for a lead and a designer, and a body that is the
// text of `references/called.md`, one blank line and the text of `references/<type>.md`, with the skill's folder and the rest of
// its path written `${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm/...`. A text that holds a drive path stops the build: exit 1, and none
// of the seven files is written or changed.
//
// Where they run: each test works in a world made in a temp folder: the files the script reads, in their places of the repository
// (`skills/agent-swarm/scripts/make-agents.mjs`, `scripts/settings.mjs` and `references/`; the skill's folder is `skills/agent-swarm/`
// of the world). One test, the one that holds that no other file is written, works in a copy of the whole repository. The script is
// run there, and the worktree is only read. HOME, USERPROFILE and DSH_HOME of the script's run point at an empty folder, so nothing of
// this PC's home reaches the files. A test that needs other texts or other `DEFAULTS` writes them into its world, so the worktree's
// `references/` and `scripts/` stay as they are. A model or an effort in a case comes from `DEFAULTS`; a description is held to what
// M3 fixes for it (no `agent-swarm:` line, no DSH name, one text per type), not to words. The last test reads the repository's own
// `agents/` folder: the seven committed files equal what the script writes.
// The tests run at the same time (see the end of the file): a run of the script is the script as the main module of a worker thread
// that the test waits for (execWorker; the script exports no function, so a case cannot call it in the test), and no two tests
// share a folder, a file or a variable that one of them changes: a test that changes or pins files has a world of its own; the base
// world is only read. Two cases start a process: the run from another folder (a worker has the test run's working folder) and the
// test that holds a worker run equal to a process run.
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/, with DSH_HOME set to the repository's root)
import { test as nodeTest, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, realpathSync,
  copyFileSync,
} from 'node:fs';
import { cp, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { text as streamText } from 'node:stream/consumers';
import { DEFAULTS } from '../settings.mjs';
import { dshHits } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = realpathSync.native(join(HERE, '..', '..', '..', '..')); // the worktree's root: tests/ -> scripts/ -> agent-swarm/ -> skills/ -> root
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const FILE = (type) => `agent-swarm-${type}.md`;
const SEVEN = TYPES.map(FILE).sort();
/** What the skill's folder is written as in a body (a literal text: the plugin's root variable is not set here). */
const R = '${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm';
const LONG_AGO = new Date('2001-01-01T00:00:00Z');
/** The key of a type in DEFAULTS: test-writer -> test_writer_model, test_writer_effort. */
const MODEL_KEY = (type) => `${type.replace('-', '_')}_model`;
const EFFORT_KEY = (type) => `${type.replace('-', '_')}_effort`;
/** The types whose file holds `skills` (M3). */
const WITH_SKILLS = ['lead', 'designer'];

// ---- the copy of the repository and the runs ---------------------------------------------------------------------------

const temps = [];
after(() => Promise.all(temps.map((t) => rm(t, { recursive: true, force: true }))));

/** The tests are collected here and run together at the end of the file (a suite that runs them at the same time). */
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

/** Makes a world at `<tmp>/<parts...>` (`repo` when no part): `copyFiles(dir)` fills the folder, then an empty home folder and an empty folder to run from are made. `parts` lets a test put the copy in a folder of another depth or name. */
async function buildWorld(parts, copyFiles) {
  const tmp = await mkdtemp(join(realpathSync.native(tmpdir()), 'mkag-'));
  temps.push(tmp);
  const repo = join(tmp, ...(parts.length ? parts : ['repo']));
  await mkdir(repo, { recursive: true });
  await copyFiles(repo);
  const home = join(tmp, 'home');
  const elsewhere = join(tmp, 'elsewhere');
  await Promise.all([mkdir(home), mkdir(elsewhere)]);
  return { tmp, repo, s: join(repo, 'skills', 'agent-swarm'), agents: join(repo, 'agents'), home, elsewhere };
}
/** The files make-agents.mjs reads (itself, settings.mjs, references/), at their places of the repository. */
const SCRIPTS_READ = ['make-agents.mjs', 'settings.mjs'];
const makeWorld = (...parts) => buildWorld(parts, async (repo) => {
  const skill = join('skills', 'agent-swarm');
  await mkdir(join(repo, skill, 'scripts'), { recursive: true });
  await Promise.all([
    cp(join(REPO, skill, 'references'), join(repo, skill, 'references'), { recursive: true }),
    ...SCRIPTS_READ.map((name) => copyFile(join(REPO, skill, 'scripts', name), join(repo, skill, 'scripts', name))),
  ]);
});
/** A copy of the whole repository (without its `.git`, `node_modules` and `agents` at the root). */
const makeFullWorld = (...parts) => buildWorld(parts, (repo) => cp(REPO, repo, {
  recursive: true,
  filter: (src) => !['.git', 'node_modules', 'agents'].includes(relative(REPO, src).split(sep)[0]),
}));

const envOf = (w) => ({ ...process.env, DSH_HOME: w.home, HOME: w.home, USERPROFILE: w.home });
/** `node <script> ...args` in `cwd` with `env`: { status, stdout, stderr } when the child ran and ended with an exit code; it rejects when the child could not start or was killed after the 120 s. */
const execNode = (args, cwd, env) => new Promise((resolve, reject) => {
  execFile(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 120000, windowsHide: true }, (error, stdout, stderr) => {
    if (error && typeof error.code !== 'number') reject(error);
    else resolve({ status: error ? error.code : 0, stdout, stderr });
  });
});
/**
 * The same result from the script run as the main module of a worker thread (no node start): the script is not changed, the
 * worker gets `args` as its arguments and `env` as its environment, and its stdout and stderr are read here (the test run's own
 * stdout is not touched). It rejects when the worker throws or runs past 120 s. A worker cannot change its working folder, so a
 * case that needs a working folder other than the test run's is a process (execNode).
 */
async function execWorker(script, args, env) {
  const worker = new Worker(pathToFileURL(script), { argv: args, env, stdout: true, stderr: true });
  const timer = setTimeout(() => worker.terminate(), 120000);
  try {
    const [stdout, stderr, status] = await Promise.all([
      streamText(worker.stdout), streamText(worker.stderr),
      new Promise((resolve, reject) => { worker.once('error', reject); worker.once('exit', (code) => resolve(code)); }),
    ]);
    return { status, stdout, stderr };
  } finally {
    clearTimeout(timer);
  }
}
const scriptOf = (w) => join(w.s, 'scripts', 'make-agents.mjs');
/** `make-agents.mjs ...args` of the world, in a worker thread, or in a process started in `cwd` when `cwd` is given. */
const run = (w, args = [], cwd) => (cwd === undefined ? execWorker(scriptOf(w), args, envOf(w)) : execNode([scriptOf(w), ...args], cwd, envOf(w)));
/** The same with `extraEnv` laid over the environment of the run (the home folder stays the copy's empty one). */
const runWith = (w, extraEnv, args = []) => execWorker(scriptOf(w), args, { ...envOf(w), ...extraEnv });
/** The same, and it must exit 0: the step of a test that needs the files to be there. */
async function mustRun(w, args = [], cwd) {
  const r = await run(w, args, cwd);
  assert.equal(r.status, 0, `make-agents.mjs ${args.join(' ')} exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
  return r;
}
const textLines = (s) => s.split(/\r?\n/).filter((l) => l.trim() !== '');

/** The seven files of a world: type -> Buffer. */
function readAgents(w) {
  const out = {};
  for (const t of TYPES) out[t] = readFileSync(join(w.agents, FILE(t)));
  return out;
}

/** The base world: the script has run in it once and exited 0. Tests only read it; a test that changes or pins files takes `baseClone()`. */
let baseWorld;
const base = () => (baseWorld ??= (async () => {
  const w = await makeWorld();
  await mustRun(w);
  return w;
})());
/** A world of its own that holds the seven files of the base world (no run of the script). */
async function baseClone() {
  const [b, w] = await Promise.all([base(), makeWorld()]);
  await cp(b.agents, w.agents, { recursive: true });
  return w;
}

/** relative path (forward slashes) -> { kind, sha, mtimeMs } for every file and folder under `dir`. */
async function snapshot(dir) {
  const out = new Map();
  const walk = async (d) => {
    await Promise.all((await readdir(d)).map(async (name) => {
      const p = join(d, name);
      const rel = relative(dir, p).split(sep).join('/');
      const st = await stat(p);
      if (st.isDirectory()) { out.set(rel, { kind: 'dir' }); await walk(p); }
      else out.set(rel, { kind: 'file', sha: createHash('sha256').update(await readFile(p)).digest('hex'), mtimeMs: st.mtimeMs });
    }));
  };
  await walk(dir);
  return out;
}
function diffSnapshots(a, b) {
  const added = [...b.keys()].filter((k) => !a.has(k)).sort();
  const removed = [...a.keys()].filter((k) => !b.has(k)).sort();
  const changed = [...a.keys()].filter((k) => b.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k))).sort();
  return { added, removed, changed };
}
/** Sets the time of every file under `dir` to the same old time, so that a later write shows in the file's time. */
async function pinTimes(dir) {
  await Promise.all((await readdir(dir)).map(async (name) => {
    const p = join(dir, name);
    if ((await stat(p)).isDirectory()) await pinTimes(p); else await utimes(p, LONG_AGO, LONG_AGO);
  }));
}

// ---- reading a file --------------------------------------------------------------------------------------------------------

/** A value of the frontmatter as a YAML reader takes it on one line: a quoted text, or a plain one that has no `: ` and no ` #`. */
function yamlScalar(v, what) {
  if (v.startsWith('"')) {
    try { return JSON.parse(v); } catch { assert.fail(`${what}: ${v.slice(0, 80)}... is not a double-quoted text of one line`); }
  }
  if (v.startsWith("'")) {
    assert.ok(v.length >= 2 && v.endsWith("'") && !/(^|[^'])'(?!')/.test(v.slice(1, -1)), `${what}: ${v.slice(0, 80)}... is not a single-quoted text of one line`);
    return v.slice(1, -1).replace(/''/g, "'");
  }
  assert.ok(v !== '' && !/^[`@&*!|>%[\]{},#]/.test(v) && !/^[-?:](\s|$)/.test(v), `${what}: ${v.slice(0, 80)}... starts as no plain YAML text can`);
  assert.ok(!/:(\s|$)/.test(v) && !/\s#/.test(v), `${what}: a plain YAML text with ': ' or ' #' in it; it needs quotes`);
  return v;
}

/** { keys: Map key -> raw value, body: lines } of an agent file's text; the frontmatter is the lines between the first two `---`. */
function parseAgent(text) {
  const lines = text.split(/\r?\n/);
  assert.equal(lines[0], '---', 'the file starts with a line ---');
  const close = lines.indexOf('---', 1);
  assert.ok(close > 1, 'the frontmatter is closed by a line ---');
  const keys = new Map();
  for (const l of lines.slice(1, close)) {
    const m = /^([A-Za-z][\w-]*):(?: (.*))?$/.exec(l);
    assert.ok(m, `every frontmatter line is a key with its value on the same line; got: ${l.slice(0, 100)}`);
    assert.ok(!keys.has(m[1]), `the key ${m[1]} is given once`);
    keys.set(m[1], (m[2] ?? '').trim());
  }
  let body = lines.slice(close + 1);
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  while (body.length && body[0].trim() === '') body.shift();
  return { keys, body };
}
/** `parseAgent` of the file of `type` in the world `w`. */
const readFront = (w, type) => parseAgent(readFileSync(join(w.agents, FILE(type)), 'utf8'));

/** The lines of a text file as the body holds them: the file's last line end is no empty line. */
const fileLines = (text) => text.replace(/\r?\n$/, '').split(/\r?\n/);

/**
 * `lines` with the skill's folder `skillDir` and the rest of its path written as the body holds them (M3 b): the folder is
 * `${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm` and the rest of that path has forward slashes.
 */
function rewritten(lines, skillDir) {
  return lines.map((l) => l.split(skillDir).join(R).replace(/\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/agent-swarm(\S*)/g, (_, rest) => R + rest.replace(/\\/g, '/')));
}

/** The body M3 a gives for `type`, as lines, from the two texts of the copy `w`: called.md, one blank line, then <type>.md. */
function expectedBody(w, type) {
  const text = (name) => rewritten(fileLines(readFileSync(join(w.s, 'references', name), 'utf8')), w.s);
  return [...text('called.md'), '', ...text(`${type}.md`)];
}

// ---- the files: where, how many, and nothing else --------------------------------------------------------------------------

test('the script writes the seven files agent-swarm-<type>.md into <root>/agents/ and nothing else there, prints one line per file and exits 0', async () => {
  const w = await makeWorld();
  assert.equal(existsSync(w.agents), false, 'the copy starts with no agents/ folder');
  const r = await mustRun(w);
  assert.deepEqual(readdirSync(w.agents).sort(), SEVEN);
  assert.equal(textLines(r.stdout).length, 7, `one line on stdout per file; got: ${JSON.stringify(r.stdout)}`);
  assert.equal(r.stderr, '', 'nothing on stderr');
});

test('the script writes no file but those seven: the copy, the home folder and the working folder differ from before by the seven files and their folder', async () => {
  const w = await makeFullWorld();
  const before = await snapshot(w.tmp);
  await mustRun(w);
  const d = diffSnapshots(before, await snapshot(w.tmp));
  assert.deepEqual(d.added, ['repo/agents', ...SEVEN.map((n) => `repo/agents/${n}`)]);
  assert.deepEqual(d.removed, []);
  assert.deepEqual(d.changed, []);
});

test('the root is two folders above the skill\'s folder and not the working folder: run from another folder, the seven files land in the copy and that folder stays empty', async () => {
  const w = await makeWorld();
  assert.equal(existsSync(w.agents), false);
  await mustRun(w, [], w.elsewhere);
  assert.deepEqual(readdirSync(w.agents).sort(), SEVEN);
  assert.deepEqual(readdirSync(w.elsewhere), [], 'the working folder holds no file');
  assert.deepEqual(readdirSync(w.home), [], 'the home folder holds no file');
  assert.equal(existsSync(join(w.s, 'agents')), false, 'the skill\'s own folder holds no agents/ folder');
});

test('a run in a worker thread gives the stdout, the stderr and the exit code of a run in a process: a run that writes the seven files (exit 0, seven lines), --check with no file there (exit 1, seven lines on stderr), an unknown argument (exit 1, a message)', async () => {
  const cases3 = [[[], 0], [['--check'], 1], [['--zq-unknown'], 1]];
  for (const [args, status] of cases3) {
    const [a, b] = await Promise.all([makeWorld(), makeWorld()]);
    const inWorker = await run(a, args);
    const inProcess = await execNode([scriptOf(b), ...args], b.s, envOf(b));
    assert.equal(inProcess.status, status, `the process run of "${args.join(' ')}": exit code; stderr: ${inProcess.stderr.slice(0, 300)}`);
    assert.ok(inProcess.stdout !== '' || inProcess.stderr !== '', `the process run of "${args.join(' ')}" printed a text`);
    assert.deepEqual(inWorker, inProcess, `"${args.join(' ')}": the worker's { status, stdout, stderr } equal the process's`);
  }
});

test('a second run exits 0, prints one line per file and leaves the seven files with the bytes of the first run', async () => {
  const w = await makeWorld();
  await mustRun(w);
  const first = readAgents(w);
  const r = await mustRun(w);
  assert.equal(textLines(r.stdout).length, 7, `one line per file on the second run; got: ${JSON.stringify(r.stdout)}`);
  const second = readAgents(w);
  for (const t of TYPES) assert.ok(second[t].equals(first[t]), `${FILE(t)} is the same after the second run`);
});

test('a file that holds other text is written again with the right bytes', async () => {
  const w = await makeWorld();
  await mustRun(w);
  const first = readAgents(w);
  for (const t of ['lead', 'test-writer']) writeFileSync(join(w.agents, FILE(t)), 'stale text of another version\n');
  await mustRun(w);
  const again = readAgents(w);
  for (const t of TYPES) assert.ok(again[t].equals(first[t]), `${FILE(t)} equals what the first run wrote`);
});

// ---- what a file holds ------------------------------------------------------------------------------------------------------

/** A frontmatter value with its quotes taken off, if it has any; what it says, with no check that a YAML reader takes it. */
function unquoted(v) {
  if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

for (const t of TYPES) {
  test(`frontmatter of ${FILE(t)}: name agent-swarm-${t} and no tools key`, async () => {
    const { keys } = readFront(await base(), t);
    assert.equal(unquoted(keys.get('name') ?? ''), `agent-swarm-${t}`);
    for (const k of keys.keys()) assert.notEqual(k.toLowerCase(), 'tools', `no ${k} key`);
  });
}

for (const t of TYPES) {
  test(`frontmatter of ${FILE(t)}: model and effort are ${MODEL_KEY(t)} and ${EFFORT_KEY(t)} of DEFAULTS in settings.mjs`, async () => {
    const { keys } = readFront(await base(), t);
    assert.ok(keys.has('model'), 'a model key');
    assert.ok(keys.has('effort'), 'an effort key');
    assert.equal(yamlScalar(keys.get('model'), `${FILE(t)} model`), DEFAULTS[MODEL_KEY(t)]);
    assert.equal(yamlScalar(keys.get('effort'), `${FILE(t)} effort`), DEFAULTS[EFFORT_KEY(t)]);
  });
}

test('the designer\'s file holds model inherit, which DEFAULTS gives as the designer\'s model, and not a named model', async () => {
  assert.equal(DEFAULTS.designer_model, 'inherit', 'DEFAULTS gives the designer the model inherit');
  const { keys } = readFront(await base(), 'designer');
  assert.ok(keys.has('model'), 'a model key');
  assert.equal(yamlScalar(keys.get('model'), `${FILE('designer')} model`), 'inherit');
});

test('frontmatter skills: the lead and the designer hold skills [agent-swarm:agent-swarm]; the other five files have no skills key', async () => {
  const w = await base();
  for (const t of TYPES) {
    const { keys } = readFront(w, t);
    if (!WITH_SKILLS.includes(t)) {
      assert.ok(!keys.has('skills'), `${FILE(t)} has no skills key; got: ${keys.get('skills')}`);
      continue;
    }
    assert.ok(keys.has('skills'), `${FILE(t)} has a skills key`);
    const m = /^\[(.*)\]$/.exec(keys.get('skills'));
    assert.ok(m, `${FILE(t)}: skills is a list in [ ] on one line; got: ${keys.get('skills')}`);
    assert.deepEqual(m[1].split(',').map((s) => unquoted(s.trim())), ['agent-swarm:agent-swarm'], `${FILE(t)} skills`);
  }
});

for (const t of TYPES) {
  test(`frontmatter of ${FILE(t)}: a description with no line that begins "agent-swarm:" and no "agent-swarm: <type>" for any of the seven types`, async () => {
    const { keys } = readFront(await base(), t);
    assert.ok(keys.has('description'), 'a description key');
    const desc = yamlScalar(keys.get('description'), `${FILE(t)} description`);
    assert.ok(desc.trim() !== '', 'the description is not empty');
    for (const line of desc.split(/\r?\n/)) assert.doesNotMatch(line, /^\s*agent-swarm:/, `a line of the description begins agent-swarm: ${line}`);
    for (const type of TYPES) assert.doesNotMatch(desc, new RegExp(`agent-swarm: ?${type}(?![A-Za-z0-9_-])`), `the description names the first line "agent-swarm: ${type}": ${desc}`);
  });
}

test('the seven descriptions are seven different texts', async () => {
  const w = await base();
  const descs = TYPES.map((t) => yamlScalar(readFront(w, t).keys.get('description') ?? '', `${FILE(t)} description`));
  assert.equal(new Set(descs).size, TYPES.length, `descriptions: ${JSON.stringify(descs)}`);
});

test('the name and the description of each of the seven files are YAML that a parser reads as one line of text (a description that holds ": " is in quotes)', async () => {
  const w = await base();
  for (const t of TYPES) {
    const { keys } = parseAgent(readFileSync(join(w.agents, FILE(t)), 'utf8'));
    assert.equal(yamlScalar(keys.get('name') ?? '', `${FILE(t)} name`), `agent-swarm-${t}`);
    const desc = yamlScalar(keys.get('description') ?? '', `${FILE(t)} description`);
    assert.ok(desc.length > 0 && !desc.includes('\n'), `${FILE(t)}: a description of one line`);
  }
});

for (const t of TYPES) {
  test(`dshHits gives no hit on the description and on the body of ${FILE(t)}`, async () => {
    const { keys, body } = readFront(await base(), t);
    assert.ok(keys.has('description'), 'a description key');
    assert.deepEqual(dshHits(yamlScalar(keys.get('description'), `${FILE(t)} description`)), [], 'the description');
    assert.deepEqual(dshHits(body.join('\n')), [], 'the body');
  });
}

// ---- the body: called.md, one blank line, the type's file ------------------------------------------------------------------

for (const t of TYPES) {
  test(`the body of ${FILE(t)} is the text of references/called.md, one blank line, then the text of references/${t}.md, each whole`, async () => {
    const w = await base();
    const { body } = readFront(w, t);
    assert.ok(body.length > 0, 'the body is not empty');
    assert.deepEqual(body, expectedBody(w, t));
  });
}

test('the map line is gone: no body names references/claude-code.md', async () => {
  const w = await base();
  for (const t of TYPES) assert.ok(!readFront(w, t).body.join('\n').includes('claude-code.md'), `the body of ${FILE(t)} names the map`);
});

// ---- the same text on any PC ----------------------------------------------------------------------------------------------

/** A text of a path in the two forms of its slashes. */
const bothSlashes = (p) => [p, p.split('\\').join('/'), p.split('/').join('\\')];

for (const t of TYPES) {
  test(`${FILE(t)} holds no path of the PC (the copy's folder, the temp folder, the worktree, the home), no drive-letter path and no \\r, a path under \${CLAUDE_PLUGIN_ROOT} has forward slashes, and the file ends with one \\n`, async () => {
    const w = await base();
    const text = readFileSync(join(w.agents, FILE(t)), 'utf8');
    assert.ok(!text.includes('\r'), 'no \\r: the line ends are \\n');
    assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), `one line end after the last line; the file ends with ${JSON.stringify(text.slice(-12))}`);
    for (const p of [w.repo, w.tmp, dirname(w.tmp), REPO, homedir()]) {
      for (const form of bothSlashes(p)) assert.ok(!text.includes(form), `the text holds the path ${form}`);
    }
    assert.doesNotMatch(text, /[A-Za-z]:[\\/]/, 'no drive-letter path');
    assert.doesNotMatch(text, /\$\{CLAUDE_PLUGIN_ROOT\}[^\s"'`]*\\/, 'a path under ${CLAUDE_PLUGIN_ROOT} has forward slashes');
  });
}

test('two copies of the repository in two folders (other names, other depth) get the same bytes in each of the seven files', async () => {
  const a = await makeWorld('repo');
  const b = await makeWorld('some', 'deeper', 'nested', 'folder-of-another-length', 'clone');
  await Promise.all([mustRun(a), mustRun(b)]);
  assert.notEqual(a.repo, b.repo);
  const fa = readAgents(a);
  const fb = readAgents(b);
  for (const t of TYPES) assert.ok(fa[t].equals(fb[t]), `${FILE(t)} is the same in the two copies`);
});

test('a copy in a folder whose name has a space and a non-ASCII character gets the same bytes as a copy in a plain folder', async () => {
  const a = await makeWorld('repo');
  const b = await makeWorld('work dir 桌面', 'my repo');
  await Promise.all([mustRun(a), mustRun(b)]);
  const fa = readAgents(a);
  const fb = readAgents(b);
  for (const t of TYPES) assert.ok(fa[t].equals(fb[t]), `${FILE(t)} is the same in the two copies`);
});

// ---- the body is taken from the two texts -----------------------------------------------------------------------------------

/**
 * Stand-in texts of a copy `w`: other words than the real ones, paths of the copy's skill folder with a rest (a file under
 * references/, one under references/sub/, one under scripts/), a double blank line, and a line with no path. `form` gives a path as
 * it stands in a text (this PC's form) or as the body must hold it (M3 b).
 */
const calledLines = (form) => [
  '# ZQ-called',
  '',
  `ZQ-C1 read ${form(['references', 'zq-called.md'])} first.`,
  '',
  '',
  `ZQ-C2 run \`node "${form(['scripts', 'zq-called.mjs'])}" --zq\` and read ${form(['references', 'sub', 'zq-deeper.md'])}.`,
  'ZQ-C3 a line with no path.',
];
const typeLines = (type, form) => [
  `# ZQ-${type}`,
  '',
  `ZQ-T1 ${type} reads ${form(['references', 'sub', `zq-${type}.md`])} for its type.`,
  `ZQ-T2 \`${form(['scripts', 'zq.mjs'])}\``,
];
function writeStandInTexts(w) {
  const asWritten = (parts) => join(w.s, ...parts);
  writeFileSync(join(w.s, 'references', 'called.md'), `${calledLines(asWritten).join('\n')}\n`);
  for (const t of TYPES) writeFileSync(join(w.s, 'references', `${t}.md`), `${typeLines(t, asWritten).join('\n')}\n`);
}

test('the body is taken from the two texts of the copy: stand-in called.md and <type>.md give "called.md, one blank line, <type>.md", the skill\'s folder and the rest of its path written ${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm/... with /', async () => {
  const w = await makeWorld();
  writeStandInTexts(w);
  await mustRun(w);
  const asBody = (parts) => `${R}/${parts.join('/')}`;
  for (const t of TYPES) {
    assert.deepEqual(readFront(w, t).body, [...calledLines(asBody), '', ...typeLines(t, asBody)], t);
  }
});

test('a backslash that is no path of this PC does not stop the build: "plan\\<first 8 characters of your agent id>" in a text gives exit 0 and stands in the seven bodies as it is', async () => {
  const w = await makeWorld();
  const line = 'ZQ-B your plan is the folder plan\\<first 8 characters of your agent id> of the folder you started in.';
  const p = join(w.s, 'references', 'called.md');
  writeFileSync(p, `${readFileSync(p, 'utf8')}\n${line}\n`);
  await mustRun(w);
  for (const t of TYPES) assert.ok(readFront(w, t).body.includes(line), `the body of ${FILE(t)} holds the line as it is`);
});

/** A stand-in for called-files.mjs: run with --print it leaves a mark (the file ZQ_MARK names), prints other words and exits 3. */
const STAND_IN_CALLED = `import { writeFileSync } from 'node:fs';
if (process.argv.includes('--print')) {
  writeFileSync(process.env.ZQ_MARK, 'run: ' + process.argv.slice(2).join(' '));
  process.stdout.write('ZQX stand-in output of --print\\n');
  process.exit(3);
}
`;

test('make-agents.mjs does not run called-files.mjs --print: a stand-in that leaves a mark and exits 3 gives exit 0, no mark and the bytes of the real run', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.s, 'scripts', 'called-files.mjs'), STAND_IN_CALLED);
  const mark = join(w.tmp, 'zq-mark.txt');
  const r = await runWith(w, { ZQ_MARK: mark });
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
  assert.equal(existsSync(mark), false, 'called-files.mjs --print was not run');
  const real = readAgents(await base());
  const made = readAgents(w);
  for (const t of TYPES) assert.ok(made[t].equals(real[t]), `${FILE(t)} equals the file of the run beside the real called-files.mjs`);
});

// ---- a text that holds a drive path: exit 1, no file written -------------------------------------------------------------------

/** Two drive paths of folders other than the skill's, in the two cases of the letter (the hooks design M3 b: /[A-Za-z]:\\/). */
const DRIVE_PATHS = ['C:\\zq-folder\\zq-notes.md', 'd:\\zq-other\\zq-notes.md'];
const appendLine = (w, name, line) => {
  const p = join(w.s, 'references', name);
  writeFileSync(p, `${readFileSync(p, 'utf8')}${line}\n`);
};

for (const name of ['called.md', 'reviewer.md']) {
  for (const drive of DRIVE_PATHS) {
    test(`a drive path (${drive}) in references/${name}: exit 1 and none of the seven files written, with no file in place and with the seven files of an earlier run in place (their bytes and times kept)`, async () => {
      const none = await makeWorld();
      appendLine(none, name, `ZQ-D read ${drive} for it.`);
      const r = await run(none);
      assert.equal(r.status, 1, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
      assert.deepEqual(existsSync(none.agents) ? readdirSync(none.agents) : [], [], 'no file written');

      const had = await makeWorld();
      await mustRun(had);
      await pinTimes(had.agents);
      const before = await snapshot(had.agents);
      appendLine(had, name, `ZQ-D read ${drive} for it.`);
      const r2 = await run(had);
      assert.equal(r2.status, 1, `exit code ${r2.status} with the earlier files in place; stderr: ${r2.stderr.slice(0, 500)}`);
      assert.deepEqual(diffSnapshots(before, await snapshot(had.agents)), { added: [], removed: [], changed: [] }, 'the seven files keep their bytes and times');
    });
  }
}

// ---- the skill's folder that the rewrite leaves: exit 1, no file written, no file changed ------------------------------------------
// Ruling M1 (the fix round; the marks notes, "HF rewrite"): the hooks design M3 b (:490, :700) rewrites the skill's folder of this PC
// with the rest of its path and goes on; the check stops the build on what the rewrite leaves, and a stopped build writes none of the
// seven files. What the rewrite leaves, here: the folder with no rest of a path after it, as the investigator's reruns B and C wrote
// it: followed by a full stop, and inside backticks.

/** A line with the skill's folder `s` in a form that the rewrite leaves: followed by a full stop (rerun B), inside backticks (rerun C). */
const FOLDER_LEFT = [
  ['followed by a full stop', (s) => `The skill's folder is ${s}.`],
  ['inside backticks', (s) => `The skill's folder is \`${s}\`.`],
];

/**
 * A world with the seven files of a good run in place and two of them stale: after that run a good line is added to references/lead.md
 * (the first type) and to references/helper.md (the last), so that a build which goes on changes those two files. The times of the
 * files are pinned to an old time, so that a write shows in the time as well as in the bytes.
 */
async function staleWorld() {
  const w = await makeWorld();
  await mustRun(w);
  appendLine(w, 'lead.md', 'ZQ-G1 a line that the lead file does not hold yet.');
  appendLine(w, 'helper.md', 'ZQ-G2 a line that the helper file does not hold yet.');
  await pinTimes(w.agents);
  return w;
}

test('control of the stopped builds: the folder followed by a rest of its path is rewritten and the build goes on (exit 0): in the stale world the files of lead, implementer and helper change, the other four keep their bytes, and no file holds the folder', async () => {
  const w = await staleWorld();
  const before = readAgents(w);
  const line = `The skill's folder is ${w.s}\\references\\zq-control.md.`;
  appendLine(w, 'implementer.md', line);
  const r = await run(w);
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
  const after = readAgents(w);
  assert.deepEqual(TYPES.filter((t) => !after[t].equals(before[t])), ['lead', 'implementer', 'helper']);
  assert.ok(readFront(w, 'implementer').body.includes(rewritten([line], w.s)[0]), 'the line is written with the folder as ${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm and the rest of its path with /');
  for (const t of TYPES) {
    for (const form of bothSlashes(w.s)) assert.ok(!after[t].toString('utf8').includes(form), `${FILE(t)} holds ${form}`);
  }
});

for (const name of ['implementer.md', 'called.md']) {
  for (const [what, make] of FOLDER_LEFT) {
    test(`the skill's folder ${what} in references/${name}: exit 1 and none of the seven files written (no file in place); exit 1 and none written or changed (the seven files in place, two of them stale)`, async () => {
      const none = await makeWorld();
      appendLine(none, name, make(none.s));
      const r = await run(none);
      assert.equal(r.status, 1, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
      assert.deepEqual(existsSync(none.agents) ? readdirSync(none.agents) : [], [], 'no file written');

      const had = await staleWorld();
      const before = await snapshot(had.agents);
      appendLine(had, name, make(had.s));
      const r2 = await run(had);
      assert.equal(r2.status, 1, `exit code ${r2.status} with the earlier files in place; stderr: ${r2.stderr.slice(0, 500)}`);
      assert.deepEqual(diffSnapshots(before, await snapshot(had.agents)), { added: [], removed: [], changed: [] }, 'the seven files keep their bytes and times');
    });
  }
}

// ---- --check ------------------------------------------------------------------------------------------------------------------

const check = (w) => run(w, ['--check']);
const stderrLines = (r) => textLines(r.stderr);

/** `--check` must write nothing: the files of the copy keep their bytes and their time, and no file or folder appears or goes. */
async function checkWritesNothing(w, args = ['--check']) {
  await pinTimes(w.tmp);
  const before = await snapshot(w.tmp);
  const r = await run(w, args);
  const d = diffSnapshots(before, await snapshot(w.tmp));
  assert.deepEqual(d, { added: [], removed: [], changed: [] }, '--check writes no file');
  return r;
}
/** Puts `mutate`'s change on one file for the length of `fn`, then puts the bytes back. */
async function withFile(w, type, mutate, fn) {
  const p = join(w.agents, FILE(type));
  const original = readFileSync(p);
  try {
    mutate(p, original);
    return await fn();
  } finally {
    writeFileSync(p, original);
  }
}

test('--check exits 0 after a run, prints nothing on stderr and writes no file', async () => {
  const w = await baseClone();
  const r = await checkWritesNothing(w);
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 300)}`);
  assert.equal(r.stderr, '');
});

test('--check with the whole agents/ folder gone (after a run that exited 0 and a check that gave 0) gives exit 1 with seven lines on stderr, writes no file and makes no agents/ folder', async () => {
  const w = await makeWorld();
  await mustRun(w);
  assert.equal((await check(w)).status, 0, 'exit 0 before the folder goes');
  rmSync(w.agents, { recursive: true });
  const r = await checkWritesNothing(w);
  assert.equal(r.status, 1);
  assert.equal(stderrLines(r).length, 7, `one stderr line per missing file; stderr: ${r.stderr.slice(0, 500)}`);
  assert.equal(existsSync(w.agents), false);
});

for (const t of TYPES) {
  test(`--check gives exit 1 with one line on stderr and writes no file after one byte of ${FILE(t)} is changed (the length stays)`, async () => {
    const w = await baseClone();
    assert.equal((await check(w)).status, 0, 'exit 0 before the change');
    const r = await withFile(w, t, (p, buf) => {
      const at = Math.floor(buf.length / 2);
      assert.ok(buf[at] < 0x80, 'the byte to change is ASCII');
      const b = Buffer.from(buf);
      b[at] = b[at] === 0x58 ? 0x59 : 0x58;
      writeFileSync(p, b);
    }, () => checkWritesNothing(w));
    assert.equal(r.status, 1, `exit code ${r.status}`);
    assert.equal(stderrLines(r).length, 1, `one line on stderr for the one file; stderr: ${r.stderr.slice(0, 500)}`);
  });
}

test('--check gives exit 1 for a file with one byte added at its end, for one with its last byte removed, and for one with every \\n written \\r\\n (it holds bytes)', async () => {
  const w = await baseClone();
  assert.equal((await check(w)).status, 0, 'exit 0 before the changes');
  const variants = {
    'a byte added at the end': (buf) => Buffer.concat([buf, Buffer.from('x')]),
    'the last byte removed': (buf) => buf.subarray(0, buf.length - 1),
    '\\n written \\r\\n': (buf) => Buffer.from(buf.toString('utf8').replace(/\n/g, '\r\n')),
  };
  for (const [what, make] of Object.entries(variants)) {
    const r = await withFile(w, 'investigator', (p, buf) => writeFileSync(p, make(buf)), () => checkWritesNothing(w));
    assert.equal(r.status, 1, `${what}: exit code ${r.status}`);
    assert.equal(stderrLines(r).length, 1, `${what}: one line on stderr`);
  }
  assert.equal((await check(w)).status, 0, 'exit 0 again with the bytes put back');
});

for (const t of TYPES) {
  test(`--check gives exit 1 with one line on stderr, and writes no file, when ${FILE(t)} is missing`, async () => {
    const w = await baseClone();
    assert.equal((await check(w)).status, 0, 'exit 0 before the file goes');
    const r = await withFile(w, t, (p) => rmSync(p), async () => {
      const out = await checkWritesNothing(w);
      assert.equal(existsSync(join(w.agents, FILE(t))), false, 'the file is not made again');
      return out;
    });
    assert.equal(r.status, 1, `exit code ${r.status}`);
    assert.equal(stderrLines(r).length, 1, `one line on stderr for the one file; stderr: ${r.stderr.slice(0, 500)}`);
  });
}

test('--check gives one line on stderr per file that is missing or differs: one file missing and one changed make two lines, not one and not seven', async () => {
  const w = await baseClone();
  assert.equal((await check(w)).status, 0, 'exit 0 before the changes');
  const r = await withFile(w, 'helper', (p) => rmSync(p), () => withFile(w, 'reviewer', (p, buf) => {
    const b = Buffer.from(buf);
    b[b.length - 2] = b[b.length - 2] === 0x58 ? 0x59 : 0x58;
    writeFileSync(p, b);
  }, () => checkWritesNothing(w)));
  assert.equal(r.status, 1);
  assert.equal(stderrLines(r).length, 2, `stderr: ${r.stderr.slice(0, 500)}`);
});

test('--check follows the texts: after a run, a line added to references/helper.md gives exit 1 with one line, a line added to references/called.md gives seven lines, and no file is written', async () => {
  const w = await makeWorld();
  await mustRun(w);
  assert.equal((await check(w)).status, 0, 'exit 0 before the changes');
  for (const [name, lines] of [['helper.md', 1], ['called.md', 7]]) {
    const p = join(w.s, 'references', name);
    const original = readFileSync(p);
    try {
      writeFileSync(p, Buffer.concat([original, Buffer.from('ZQ-extra a line that the files do not hold yet.\n')]));
      const r = await checkWritesNothing(w);
      assert.equal(r.status, 1, `${name}: exit code ${r.status}`);
      assert.equal(stderrLines(r).length, lines, `${name}: ${lines} line(s) on stderr; stderr: ${r.stderr.slice(0, 500)}`);
    } finally {
      writeFileSync(p, original);
    }
  }
  assert.equal((await check(w)).status, 0, 'exit 0 again with the texts put back');
});

// ---- a default stands once: the files follow DEFAULTS, and only DEFAULTS -------------------------------------------------------

/**
 * Puts into the copy `w` a settings.mjs whose `DEFAULTS` is the real one with `changes` laid over it; the real module stays beside
 * it as settings-real.mjs, and KEYS and readSettings are its exports.
 */
function standInDefaults(w, changes) {
  const dir = join(w.s, 'scripts');
  copyFileSync(join(dir, 'settings.mjs'), join(dir, 'settings-real.mjs'));
  writeFileSync(join(dir, 'settings.mjs'), [
    "import * as real from './settings-real.mjs';",
    'export const KEYS = real.KEYS;',
    'export const readSettings = real.readSettings;',
    `export const DEFAULTS = Object.freeze({ ...real.DEFAULTS, ...${JSON.stringify(changes)} });`,
    '',
  ].join('\n'));
}
const putRealDefaultsBack = (w) => copyFileSync(join(w.s, 'scripts', 'settings-real.mjs'), join(w.s, 'scripts', 'settings.mjs'));

/** The model of each type moved to the next type of TYPES (the models are those of DEFAULTS): the changes of a stand-in DEFAULTS. */
const MODELS_MOVED = Object.fromEntries(TYPES.map((t, i) => [MODEL_KEY(t), DEFAULTS[MODEL_KEY(TYPES[(i + 1) % TYPES.length])]]));
/** The effort of each type set to the word of its model in DEFAULTS (DEFAULTS holds one effort, so no other effort of its own exists). */
const EFFORTS_FROM_MODELS = Object.fromEntries(TYPES.map((t) => [EFFORT_KEY(t), DEFAULTS[MODEL_KEY(t)]]));

test('a default stands once: with other models in DEFAULTS (those of DEFAULTS moved to other types) each file holds the model its type has there, and --check goes with DEFAULTS', async () => {
  const movedTypes = TYPES.filter((t) => MODELS_MOVED[MODEL_KEY(t)] !== DEFAULTS[MODEL_KEY(t)]);
  assert.ok(movedTypes.length >= 2, `the stand-in changes the model of at least two types; it changes ${movedTypes}`);
  const w = await makeWorld();
  standInDefaults(w, MODELS_MOVED);
  await mustRun(w);
  for (const t of TYPES) {
    const { keys } = readFront(w, t);
    assert.ok(keys.has('model'), `${FILE(t)} has a model key`);
    assert.equal(yamlScalar(keys.get('model'), `${FILE(t)} model`), MODELS_MOVED[MODEL_KEY(t)], `${FILE(t)} model`);
  }
  assert.equal((await check(w)).status, 0, '--check against the same DEFAULTS gives exit 0');
  putRealDefaultsBack(w);
  const r = await checkWritesNothing(w);
  assert.equal(r.status, 1, `--check against DEFAULTS that differ from the files: exit code ${r.status}`);
  assert.equal(stderrLines(r).length, movedTypes.length, `one line per file whose model differs (${movedTypes.length}); stderr: ${r.stderr.slice(0, 500)}`);
});

test('a default stands once: with other efforts in DEFAULTS (the effort of each type set to the word of its model) each file holds the effort its type has there', async () => {
  const w = await makeWorld();
  standInDefaults(w, EFFORTS_FROM_MODELS);
  await mustRun(w);
  for (const t of TYPES) {
    const { keys } = readFront(w, t);
    assert.ok(keys.has('effort'), `${FILE(t)} has an effort key`);
    assert.equal(yamlScalar(keys.get('effort'), `${FILE(t)} effort`), EFFORTS_FROM_MODELS[EFFORT_KEY(t)], `${FILE(t)} effort`);
    assert.notEqual(EFFORTS_FROM_MODELS[EFFORT_KEY(t)], DEFAULTS[EFFORT_KEY(t)], 'the stand-in effort differs from the default');
  }
});

test('no user value: a model set for each type in the plugin options of the environment, in AGENT_SWARM_SETTINGS and in the settings files of the home folder does not reach the seven files', async () => {
  const w = await makeWorld();
  // for each type a model of DEFAULTS other than its own: the lead's model for a type that has another one, else the implementer's
  const other = (t) => (DEFAULTS[MODEL_KEY(t)] === DEFAULTS.lead_model ? DEFAULTS.implementer_model : DEFAULTS.lead_model);
  const user = Object.fromEntries(TYPES.map((t) => [MODEL_KEY(t), other(t)]));
  for (const t of TYPES) assert.notEqual(user[MODEL_KEY(t)], DEFAULTS[MODEL_KEY(t)], `the user's model for ${t} differs from the default`);
  const env = Object.fromEntries(Object.entries(user).map(([k, v]) => [`CLAUDE_PLUGIN_OPTION_${k.toUpperCase()}`, v]));
  const dshFile = join(w.tmp, 'user-settings.json');
  writeFileSync(dshFile, JSON.stringify(user));
  mkdirSync(join(w.home, '.agent-swarm'));
  writeFileSync(join(w.home, '.agent-swarm', 'settings.json'), JSON.stringify(user));
  mkdirSync(join(w.home, '.claude'));
  writeFileSync(join(w.home, '.claude', 'settings.json'), JSON.stringify({
    enabledPlugins: { 'agent-swarm@zq': true },
    pluginConfigs: { 'agent-swarm@zq': { options: user } },
  }));
  const r = await runWith(w, { ...env, AGENT_SWARM_SETTINGS: dshFile, CLAUDE_CONFIG_DIR: join(w.home, '.claude') });
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
  const real = readAgents(await base());
  const written = readAgents(w);
  for (const t of TYPES) {
    const { keys } = readFront(w, t);
    assert.ok(keys.has('model'), `${FILE(t)} has a model key`);
    assert.equal(yamlScalar(keys.get('model'), `${FILE(t)} model`), DEFAULTS[MODEL_KEY(t)], `${FILE(t)} holds the default model`);
    assert.ok(written[t].equals(real[t]), `${FILE(t)} equals the file of a run with no user setting`);
  }
});

// ---- the files committed in the repository ----------------------------------------------------------------------------------

test('the seven agent files committed in the repository equal what the script writes (FAILS until piece 16\'s seven files are merged with this test file)', async () => {
  const committed = join(REPO, 'agents');
  assert.ok(existsSync(committed), `${committed} is not there: piece 16's seven files are not merged`);
  assert.deepEqual(readdirSync(committed).sort(), SEVEN);
  const written = readAgents(await base());
  for (const t of TYPES) {
    assert.ok(readFileSync(join(committed, FILE(t))).equals(written[t]), `agents/${FILE(t)} of the repository differs from what make-agents.mjs writes`);
  }
});

// ---- the tests run at the same time ------------------------------------------------------------------------------------------

describe('make-agents.mjs', { concurrency: true }, () => {
  for (const [name, fn] of cases) nodeTest(name, fn);
});
