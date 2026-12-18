// Tests for ../doctor.mjs, the doctor of the Claude Code plugin of the skill (section "The doctor" of the plugin design;
// spec R10, M17, B12).
//
// The public surface the tests call: `node scripts/doctor.mjs`, no argument. It checks the install it lies in (the plugin whose root is
// two folders above the skill's folder) and prints, per check, `ok <name>` when the check has no fault, else one line
// `fault <name>: <what is wrong>. Fix: <the fix>` per fault and no `ok` line for that check. The names, in this order: `Hook scripts`,
// `Agent files`, `State folder`. Exit code 0 when no check has a fault, 1 when one or more have. A file of the install is named by its
// path from the root with `/`. With an argument: a line on stderr, exit code 1, no check run. The folder of check 3 is
// `PLAN_FILE_STATE_DIR` when that is set and not empty, else `.agent-swarm/state` under the home folder.
// The tests ask a line for the check's name, the file's path and the part of the fix that the section names for that check (check 1:
// `README.md`; check 2: the command `node ".../scripts/make-agents.mjs"`; check 3: the folder and `PLAN_FILE_STATE_DIR`), and not for
// the line's other words. (The one exception: the fault of a hooks.json that is no JSON is asked to say so, by one of the words json,
// pars, syntax, invalid.)
//
// The tests that put a stand-in `make-agents.mjs` in the copy give it the stderr form that the real script prints for a file it finds
// wrong: `agents/agent-swarm-<type>.md: missing` or `: differs`, one line per file, and exit code 1.
//
// Where they run: each test makes a copy of the repository in a temp folder (without `.git`, `node_modules` and `skills/agent-swarm/scripts/tests`),
// makes one fault in the copy, and runs the copy's `skills/agent-swarm/scripts/doctor.mjs` there. The tests run at the same time (a suite with
// `concurrency`, at the end of this file): each test has its own copy and its own environment. A run is a worker thread that runs the doctor as its
// main module, or, where the case needs a folder to run from or the home folder and TEMP of its environment, a process (the function `run`). HOME and USERPROFILE point at a temp folder, so does
// PLAN_FILE_STATE_DIR (unless the test is about that variable), and TEMP, TMP, TMPDIR point at an empty temp folder, so that no test writes
// into the worktree or into `~/.agent-swarm/`. A test that does not find `scripts/doctor.mjs` in the repository fails on that, as the first
// thing it does.
//
// Row UB of the settings design (the plan's «The cut», :283; section (3), :218-249): a fourth check, `Settings`, which reads the Claude Code
// values from the user's `settings.json` (the folder `CLAUDE_CONFIG_DIR`, else `.claude` under the home folder) and prints `ok Settings`
// with no problem, else one line `fault Settings: <what>. Fix: <fix>` per problem, exit code 1. The tests of that check are at the end of
// this file (the section "check 4"). Each expected line is written out below word for word from (3): the `<what>` of the row, then the `<fix>`
// (`claude plugin configure <plugin id> --values-stdin, or /plugin configure agent-swarm; see TUNING.md`, with the id of the enabled
// install, or the row's own fix). Each test of that section sets its own `CLAUDE_CONFIG_DIR` (a temp folder), and the helper `envOf`
// removes every variable of the machine that starts `DSH_`, `CLAUDE`, `AGENT_SWARM` or `PLAN_FILE` (so `CLAUDE_CONFIG_DIR`,
// `AGENT_SWARM_SETTINGS` and `CLAUDE_PLUGIN_OPTION_*` too) from every run, so that no file of the user's `~/.claude/` and no variable of
// the machine reaches the doctor. The tests do not ask where the line of `Settings` stands among the others (the section does not say),
// nor in which order two problems of the check are printed.
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/)
import { test as nodeTest, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, realpathSync, statSync, utimesSync, chmodSync,
} from 'node:fs';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = realpathSync.native(join(HERE, '..', '..', '..', '..')); // the worktree's root: tests/ -> scripts/ -> agent-swarm/ -> skills/ -> root
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const AGENT = (type) => `agents/agent-swarm-${type}.md`;
const SCRIPTS = 'skills/agent-swarm/scripts';
const HOOK_SCRIPTS = ['plan-file.mjs', 'called-files.mjs', 'dispatch-guard.mjs', 'plan-dispatch.mjs', 'plan-write.mjs', 'scope-words-guard.mjs'];
const LONG_AGO = new Date('2001-01-01T00:00:00Z');
/** The three checks, in the order the doctor prints them, with the names the section gives. */
const KEYS = ['hooks', 'agents', 'state'];
const NAME = { hooks: 'Hook scripts', agents: 'Agent files', state: 'State folder' };

// ---- the copy of the repository, the runs and the reading of the output --------------------------------------------------------

const temps = [];
const undoers = [];
after(async () => {
  for (const u of undoers) { try { u(); } catch { /* the folder is removed below if it can be */ } }
  await Promise.all(temps.map((t) => rm(t, { recursive: true, force: true, maxRetries: 3 })));
});

// The tests are collected here and registered at the end of the file, in a suite that runs them at the same time.
const CONCURRENCY = 12;
const cases = [];
const test = (name, fn) => { cases.push({ name, fn }); };

const doctorPath = (w) => join(w.s, 'scripts', 'doctor.mjs');
const at = (w, rel) => join(w.root, ...rel.split('/'));
/** The text with every `\` written `/` and in lower case, for a comparison of paths of this PC (the form of a Windows path is not the point). */
const norm = (s) => s.replace(/\\/g, '/').toLowerCase();

/** The folders and files (paths from REPO, with `/`) a copy of the repository holds: all but `.git`, `node_modules` and the folder of the tests. */
const COPY_LEAVES_OUT = ['.git', 'node_modules', `${SCRIPTS}/tests`];
const COPY_DIRS = [];
const COPY_FILES = [];
(function listRepo(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(REPO, full).split(sep).join('/');
    if (COPY_LEAVES_OUT.includes(rel)) continue;
    if (entry.isDirectory()) { COPY_DIRS.push(rel); listRepo(full); } else COPY_FILES.push(rel);
  }
})(REPO);

/**
 * A copy of the repository at `<tmp>/install`, an empty home folder, an empty state folder (the value of PLAN_FILE_STATE_DIR), an empty
 * folder to run from and an empty TEMP folder. The first thing: scripts/doctor.mjs must be in the copy.
 */
async function makeWorld() {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), 'doctor-'));
  temps.push(tmp);
  const root = join(tmp, 'install');
  mkdirSync(root);
  await Promise.all(COPY_DIRS.map((d) => mkdir(join(root, d), { recursive: true })));
  await Promise.all(COPY_FILES.map((f) => copyFile(join(REPO, f), join(root, f))));
  const mk = (name) => { const p = join(tmp, name); mkdirSync(p); return p; };
  const w = { tmp, root, s: join(root, 'skills', 'agent-swarm'), home: mk('home'), state: mk('state'), cwd: mk('cwd'), tempdir: mk('tempdir') };
  assert.ok(existsSync(doctorPath(w)), 'skills/agent-swarm/scripts/doctor.mjs is not in the repository: the doctor (piece 21) is not merged with this test file');
  return w;
}

/** The environment of a run. `extra` sets a variable, or removes it with `undefined`; a name counts in any case (Windows). */
function envOf(w, extra = {}) {
  const env = { ...process.env };
  const set = (k, v) => {
    for (const name of Object.keys(env)) if (name.toUpperCase() === k.toUpperCase()) delete env[name];
    if (v !== undefined) env[k] = v;
  };
  // No variable of this PC that starts DSH_, CLAUDE, AGENT_SWARM or PLAN_FILE reaches a run (the fix round, section R, the third shared rule).
  // The check Settings (row UB) reads the user's settings.json by CLAUDE_CONFIG_DIR, and a hook's values come as CLAUDE_PLUGIN_OPTION_*:
  // none of the machine's is among what stays. The variables a run reads are set below to temp folders (`extra` sets one for a test that is about it).
  for (const name of Object.keys(env)) if (/^(DSH_|CLAUDE|AGENT_SWARM|PLAN_FILE)/i.test(name)) delete env[name];
  set('HOME', w.home); set('USERPROFILE', w.home); set('DSH_HOME', w.home);
  set('TEMP', w.tempdir); set('TMP', w.tempdir); set('TMPDIR', w.tempdir);
  set('PLAN_FILE_STATE_DIR', w.state);
  for (const [k, v] of Object.entries(extra)) set(k, v);
  return env;
}

/**
 * The doctor of the copy, run with `args`; resolves to { status, signal, stdout, stderr }. Where a case needs no more than the argument list and
 * the environment, the script (unchanged) is the main module of a worker thread (the doctor starts `make-agents.mjs --check` as a process in both
 * kinds of run). A case runs as a process, from the skill's folder of the copy unless `cwd` says, when
 *  - it gives `cwd` (a worker has no chdir and takes the test's folder),
 *  - it says `process: true` (the case is about what a run leaves in the home folder or TEMP of its environment), or
 *  - its environment has no PLAN_FILE_STATE_DIR value (plan-lib.mjs's stateDir() then takes os.homedir(), which a worker answers with the real home
 *    folder of this PC and not with the HOME or USERPROFILE of the case; a process gets them from its environment).
 */
function run(w, args = [], { cwd, env, process: asProcess = false } = {}) {
  const runEnv = env ?? envOf(w);
  const stateDirSet = Object.entries(runEnv).some(([k, v]) => k.toUpperCase() === 'PLAN_FILE_STATE_DIR' && v);
  return cwd !== undefined || asProcess || !stateDirSet ? runAsProcess(w, args, cwd ?? w.s, runEnv) : runAsWorker(w, args, runEnv);
}

function runAsProcess(w, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [doctorPath(w), ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`doctor.mjs ran over 120 s: ${args.join(' ')}`)); }, 120000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (status, signal) => { clearTimeout(timer); resolve({ status, signal, stdout, stderr }); });
  });
}

const readAll = (stream) => new Promise((resolve, reject) => {
  let text = '';
  stream.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => resolve(text)).on('error', reject);
});

function runAsWorker(w, args, env) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(pathToFileURL(doctorPath(w)), { argv: args, env, stdin: false, stdout: true, stderr: true, execArgv: [] });
    let uncaught = '';
    worker.on('error', (e) => { uncaught += `${e?.stack ?? e}\n`; }); // what a process prints on stderr for an error nothing caught
    const timer = setTimeout(() => { worker.terminate(); reject(new Error(`doctor.mjs ran over 120 s: ${args.join(' ')}`)); }, 120000);
    const exited = new Promise((res) => worker.on('exit', res));
    Promise.all([exited, readAll(worker.stdout), readAll(worker.stderr)]).then(([status, stdout, stderr]) => {
      clearTimeout(timer);
      resolve({ status, signal: null, stdout, stderr: stderr + uncaught });
    }, (e) => { clearTimeout(timer); reject(e); });
  });
}

const FAULT_FIX = /\. Fix: \S/;
/**
 * The stdout of a run, read: per check the `ok` lines and the fault lines (as { line, what, fix }), the fault lines of no known check, and
 * the lines in order. A line belongs to the check whose name its text starts with.
 */
function parse(stdout) {
  const res = { ok: {}, fault: {}, strayFaults: [], lines: [], order: [] };
  for (const k of KEYS) { res.ok[k] = []; res.fault[k] = []; }
  for (const line of stdout.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    res.lines.push(line);
    const m = /^(ok|fault) (.*)$/.exec(line);
    if (!m) continue;
    if (m[1] === 'ok') {
      const k = KEYS.find((key) => m[2].startsWith(NAME[key]));
      if (k) { res.ok[k].push(line); res.order.push(k); }
      continue;
    }
    const k = KEYS.find((key) => m[2].startsWith(`${NAME[key]}:`));
    if (!k) { res.strayFaults.push(line); continue; }
    const cut = line.lastIndexOf('. Fix: ');
    res.fault[k].push({ line, what: cut < 0 ? line : line.slice(0, cut), fix: cut < 0 ? '' : line.slice(cut + '. Fix: '.length) });
    res.order.push(k);
  }
  return res;
}
const show = (r) => `exit code ${r.status}\nstdout:\n${r.stdout.slice(0, 1500)}\nstderr:\n${r.stderr.slice(0, 800)}`;

/**
 * A run's result against the faults a test made: `faults` is the count of fault lines per check ({ hooks: 1 } means one line for
 * Hook scripts and none for the others). A check with no fault has one `ok` line; a check with a fault has no `ok` line. A fault line
 * has the form `fault <name>: <what is wrong>. Fix: <the fix>`. The exit code is 1 when a fault is expected and 0 when none is.
 */
function expectFaults(r, faults = {}) {
  const res = parse(r.stdout);
  const want = (k) => faults[k] ?? 0;
  const total = KEYS.reduce((n, k) => n + want(k), 0);
  assert.deepEqual(res.strayFaults, [], `a fault line of no check\n${show(r)}`);
  for (const k of KEYS) {
    assert.equal(res.fault[k].length, want(k), `${NAME[k]}: ${want(k)} fault line(s) expected\n${show(r)}`);
    assert.equal(res.ok[k].length, want(k) === 0 ? 1 : 0, `${NAME[k]}: ${want(k) === 0 ? 'one ok line' : 'no ok line'} expected\n${show(r)}`);
    for (const f of res.fault[k]) assert.match(f.line, FAULT_FIX, `${NAME[k]}: a fault line reads "fault <name>: <what is wrong>. Fix: <the fix>"\n${show(r)}`);
  }
  assert.equal(r.status, total > 0 ? 1 : 0, `exit code\n${show(r)}`);
  return res;
}
/** Exactly one fault line of the check names `path`, and a line that names it is of no other kind of file. Returns that line. */
function lineNaming(res, key, path) {
  const hits = res.fault[key].filter((f) => f.line.includes(path));
  assert.equal(hits.length, 1, `${NAME[key]}: one fault line names ${path}; the fault lines: ${JSON.stringify(res.fault[key].map((f) => f.line))}`);
  return hits[0];
}
const fixNamesReadme = (f) => assert.match(f.fix, /README\.md/, `the fix names README.md: ${f.line}`);
function fixRunsMakeAgents(f) {
  assert.match(f.fix, /\bnode\b/, `the fix is a node command: ${f.line}`);
  assert.ok(norm(f.fix).includes('scripts/make-agents.mjs'), `the fix names scripts/make-agents.mjs: ${f.line}`);
  assert.ok(!f.fix.includes('--check'), `the fix writes the files, it is not the check: ${f.line}`);
}

// ---- making a fault ------------------------------------------------------------------------------------------------------------

const readHooks = (w) => JSON.parse(readFileSync(at(w, 'hooks/hooks.json'), 'utf8'));
function editHooks(w, change) {
  const j = readHooks(w);
  change(j);
  writeFileSync(at(w, 'hooks/hooks.json'), `${JSON.stringify(j, null, 2)}\n`);
}
/** One more hook command in the SessionStart row of the copy's hooks.json. */
const addCommand = (w, command) => editHooks(w, (j) => j.hooks.SessionStart[0].hooks.push({ type: 'command', command, timeout: 20 }));
const front = (arg) => `node "\${CLAUDE_PLUGIN_ROOT}/${SCRIPTS}/cc-hook.mjs" ${arg}`;
/** One byte of the file changed to another byte of the same kind; the length stays. */
function changeOneByte(path) {
  const buf = readFileSync(path);
  const i = Math.floor(buf.length / 2);
  assert.ok(buf[i] < 0x80, 'the byte to change is ASCII');
  const b = Buffer.from(buf);
  b[i] = b[i] === 0x58 ? 0x59 : 0x58;
  assert.notDeepEqual(b, buf);
  writeFileSync(path, b);
}
/** The copy's make-agents.mjs is replaced by a script that prints what it is told to, whatever the files are. */
function stubMakeAgents(w, { code, stdout = '', stderr = '' }) {
  writeFileSync(join(w.s, 'scripts', 'make-agents.mjs'),
    `process.stdout.write(${JSON.stringify(stdout)});\nprocess.stderr.write(${JSON.stringify(stderr)});\nprocess.exitCode = ${code};\n`);
}

// ---- the tree of a world, to see that a run changes nothing --------------------------------------------------------------------

/** relative path -> { kind, sha, mtimeMs } for every file and folder under `dir` (the time of a folder is not kept: a probe file makes it move). */
function snapshot(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const rel = relative(dir, p).split(sep).join('/');
      const st = statSync(p);
      if (st.isDirectory()) { out.set(rel, { kind: 'dir' }); walk(p); }
      else out.set(rel, { kind: 'file', sha: createHash('sha256').update(readFileSync(p)).digest('hex'), mtimeMs: st.mtimeMs });
    }
  };
  walk(dir);
  return out;
}
function diffSnapshots(a, b) {
  return {
    added: [...b.keys()].filter((k) => !a.has(k)).sort(),
    removed: [...a.keys()].filter((k) => !b.has(k)).sort(),
    changed: [...a.keys()].filter((k) => b.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k))).sort(),
  };
}
/** Puts the time of every file under `dir` far back, so that a write shows in the file's time. */
function pinTimes(dir) {
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p); else utimesSync(p, LONG_AGO, LONG_AGO);
    }
  };
  walk(dir);
}

// ---- an unchanged copy ---------------------------------------------------------------------------------------------------------

test('an unchanged copy gives three ok lines, one per check, in the order Hook scripts, Agent files, State folder, no fault line, and exit code 0', async () => {
  const w = await makeWorld();
  const r = await run(w);
  const res = expectFaults(r, {});
  assert.ok(res.lines.filter((l) => l.startsWith('ok ')).length >= 3, `three ok lines or more\n${show(r)}`);
  assert.deepEqual(res.order, KEYS, `one line per check, in the order of the section\n${show(r)}`);
});

test('the doctor checks the install it lies in, not the folder it is run from: run from a folder with a broken hooks.json and no agents/, and from the folder above the install, it gives the lines it gives from the skill\'s folder', async () => {
  const w = await makeWorld();
  const decoy = join(w.tmp, 'decoy');
  mkdirSync(join(decoy, 'hooks'), { recursive: true });
  writeFileSync(join(decoy, 'hooks', 'hooks.json'), 'this is no json');
  mkdirSync(join(decoy, 'skills', 'agent-swarm'), { recursive: true });
  const [fromS, fromDecoy, fromRoot] = await Promise.all([
    run(w),
    run(w, [], { cwd: join(decoy, 'skills', 'agent-swarm') }),
    run(w, [], { cwd: w.tmp }),
  ]);
  expectFaults(fromDecoy, {});
  assert.equal(fromDecoy.stdout, fromS.stdout, 'the same lines from another folder');
  assert.equal(fromRoot.stdout, fromS.stdout, 'the same lines from the folder above the install');
});

// ---- check 1: hook scripts -------------------------------------------------------------------------------------------------------

test('Hook scripts: the front script cc-hook.mjs missing gives one fault line that names it, though several commands of hooks.json name it, and the fix names README.md', async () => {
  const w = await makeWorld();
  const named = Object.values(readHooks(w).hooks).flat().flatMap((row) => row.hooks).filter((h) => h.command.includes('cc-hook.mjs')).length;
  assert.ok(named >= 2, 'the copy\'s hooks.json names the front script in more than one command');
  rmSync(at(w, `${SCRIPTS}/cc-hook.mjs`));
  const res = expectFaults(await run(w), { hooks: 1 });
  fixNamesReadme(lineNaming(res, 'hooks', `${SCRIPTS}/cc-hook.mjs`));
});

// The five arguments of hook commands whose loss gives no other fault are removed together in one copy: one fault line per script, each naming its own file.
const ALONE_SCRIPTS = HOOK_SCRIPTS.filter((script) => script !== 'called-files.mjs');
test(`Hook scripts: ${ALONE_SCRIPTS.join(', ')}, the arguments of hook commands, all missing give one fault line each that names its own file ${SCRIPTS}/<script> and no other fault`, async () => {
  const w = await makeWorld();
  for (const script of ALONE_SCRIPTS) rmSync(at(w, `${SCRIPTS}/${script}`));
  const res = expectFaults(await run(w), { hooks: ALONE_SCRIPTS.length });
  for (const script of ALONE_SCRIPTS) fixNamesReadme(lineNaming(res, 'hooks', `${SCRIPTS}/${script}`));
});

// A missing called-files.mjs also breaks the agent files' check (make-agents.mjs runs it): there only the Hook scripts line is asked for.
test(`Hook scripts: called-files.mjs, the argument of a hook command, missing gives one fault line that names ${SCRIPTS}/called-files.mjs (the other checks are not asked: make-agents.mjs runs this script)`, async () => {
  const w = await makeWorld();
  rmSync(at(w, `${SCRIPTS}/called-files.mjs`));
  const r = await run(w);
  const res = parse(r.stdout);
  assert.equal(res.fault.hooks.length, 1, `one Hook scripts fault line\n${show(r)}`);
  assert.equal(res.ok.hooks.length, 0, `no Hook scripts ok line\n${show(r)}`);
  fixNamesReadme(lineNaming(res, 'hooks', `${SCRIPTS}/called-files.mjs`));
  assert.equal(r.status, 1, show(r));
});

test('Hook scripts: a script that is there and is no file (a folder in its place) is a fault line that names it: the front script, and an argument', async () => {
  for (const script of ['cc-hook.mjs', 'scope-words-guard.mjs']) {
    const w = await makeWorld();
    rmSync(at(w, `${SCRIPTS}/${script}`));
    mkdirSync(at(w, `${SCRIPTS}/${script}`));
    const res = expectFaults(await run(w), { hooks: 1 });
    fixNamesReadme(lineNaming(res, 'hooks', `${SCRIPTS}/${script}`));
  }
});

test('Hook scripts: hooks/hooks.json missing gives one fault line that names hooks/hooks.json; the other checks still run and give ok', async () => {
  const w = await makeWorld();
  rmSync(at(w, 'hooks/hooks.json'));
  const res = expectFaults(await run(w), { hooks: 1 });
  fixNamesReadme(lineNaming(res, 'hooks', 'hooks/hooks.json'));
});

for (const [what, text] of [['text that is no JSON', 'these are not json; { "hooks": ] \n'], ['JSON cut short', '{ "hooks": { "SessionStart": [ { "hooks": [ ']]) {
  test(`Hook scripts: hooks/hooks.json holding ${what} gives one fault line that names hooks/hooks.json and says it is no JSON; the other checks still run`, async () => {
    const w = await makeWorld();
    writeFileSync(at(w, 'hooks/hooks.json'), text);
    const res = expectFaults(await run(w), { hooks: 1 });
    const f = lineNaming(res, 'hooks', 'hooks/hooks.json');
    fixNamesReadme(f);
    assert.match(f.what.replace('hooks/hooks.json', ''), /json|pars|syntax|invalid/i, `the line says that the file is no JSON: ${f.line}`);
  });
}

test('Hook scripts: two files missing give two fault lines, one per file, each naming its own file: the front script and an argument', async () => {
  const w = await makeWorld();
  rmSync(at(w, `${SCRIPTS}/cc-hook.mjs`));
  rmSync(at(w, `${SCRIPTS}/plan-write.mjs`));
  const res = expectFaults(await run(w), { hooks: 2 });
  const a = lineNaming(res, 'hooks', `${SCRIPTS}/cc-hook.mjs`);
  const b = lineNaming(res, 'hooks', `${SCRIPTS}/plan-write.mjs`);
  assert.notEqual(a.line, b.line);
});

test('Hook scripts: a command that names another script under ${CLAUDE_PLUGIN_ROOT} (hooks/extra-hook.mjs): missing it is a fault line that names it; with the file there the check gives ok', async () => {
  const w = await makeWorld();
  addCommand(w, 'node "${CLAUDE_PLUGIN_ROOT}/hooks/extra-hook.mjs"');
  const res = expectFaults(await run(w), { hooks: 1 });
  fixNamesReadme(lineNaming(res, 'hooks', 'hooks/extra-hook.mjs'));
  writeFileSync(at(w, 'hooks/extra-hook.mjs'), '// a hook script\n');
  expectFaults(await run(w), {});
});

test('Hook scripts: an argument of the front script that ends .mjs and is none of the six (ghost.mjs) is looked for next to it: missing, a fault line naming it; there, ok', async () => {
  const w = await makeWorld();
  addCommand(w, front('ghost.mjs'));
  const res = expectFaults(await run(w), { hooks: 1 });
  fixNamesReadme(lineNaming(res, 'hooks', `${SCRIPTS}/ghost.mjs`));
  writeFileSync(at(w, `${SCRIPTS}/ghost.mjs`), '// a hook script\n');
  expectFaults(await run(w), {});
});

test('Hook scripts: an argument that does not end .mjs is no file (cc-hook.mjs nonesuch-word, and a command that names no script under ${CLAUDE_PLUGIN_ROOT}) and gives no fault', async () => {
  const w = await makeWorld();
  addCommand(w, front('nonesuch-word'));
  addCommand(w, 'echo hello from a hook');
  expectFaults(await run(w), {});
  assert.ok(!existsSync(at(w, `${SCRIPTS}/nonesuch-word`)), 'the word is no file of the copy');
});

// ---- check 2: agent files --------------------------------------------------------------------------------------------------------

// The seven agent files (TYPES) are made missing in one copy, and changed in another: one fault line per file, each naming its own file.
test(`Agent files: the seven agent files (${AGENT('<type>')}), all missing, give seven fault lines, one per file, each naming its own file and a fix that runs make-agents.mjs; the other checks give ok`, async () => {
  const w = await makeWorld();
  for (const type of TYPES) rmSync(at(w, AGENT(type)));
  const res = expectFaults(await run(w), { agents: TYPES.length });
  for (const type of TYPES) fixRunsMakeAgents(lineNaming(res, 'agents', AGENT(type)));
});

test(`Agent files: the seven agent files (${AGENT('<type>')}), each changed by one byte (the length stays), give seven fault lines, one per file, each naming its own file and a fix that runs make-agents.mjs; the other checks give ok`, async () => {
  const w = await makeWorld();
  for (const type of TYPES) changeOneByte(at(w, AGENT(type)));
  const res = expectFaults(await run(w), { agents: TYPES.length });
  for (const type of TYPES) fixRunsMakeAgents(lineNaming(res, 'agents', AGENT(type)));
});

test('Agent files: three files at once (the first missing, one in the middle changed, the last missing) give three fault lines, one per file, each naming its own file', async () => {
  const w = await makeWorld();
  rmSync(at(w, AGENT('lead')));
  changeOneByte(at(w, AGENT('reviewer')));
  rmSync(at(w, AGENT('helper')));
  const res = expectFaults(await run(w), { agents: 3 });
  for (const t of ['lead', 'reviewer', 'helper']) fixRunsMakeAgents(lineNaming(res, 'agents', AGENT(t)));
});

test('Agent files: the doctor goes by what make-agents.mjs --check says: a stand-in that names helper as differing (the bytes are right) gives a fault line for helper and for no other file', async () => {
  const w = await makeWorld();
  stubMakeAgents(w, { code: 1, stderr: `${AGENT('helper')}: differs\n` });
  const res = expectFaults(await run(w), { agents: 1 });
  fixRunsMakeAgents(lineNaming(res, 'agents', AGENT('helper')));
});

test('Agent files: the doctor holds no copy of the rule: a stand-in that exits 0 with nothing on stderr gives ok although an agent file is missing and another differs', async () => {
  const w = await makeWorld();
  rmSync(at(w, AGENT('lead')));
  changeOneByte(at(w, AGENT('reviewer')));
  stubMakeAgents(w, { code: 0, stdout: TYPES.map((t) => `ok ${AGENT(t)}\n`).join('') });
  expectFaults(await run(w), {});
});

test('Agent files: a command that fails in another way (a stand-in: exit 1, one text on stderr that names no file) gives one fault line that holds its text', async () => {
  const w = await makeWorld();
  stubMakeAgents(w, { code: 1, stderr: 'make-agents.mjs: kaboom-9f3e7 happened\n' });
  const res = expectFaults(await run(w), { agents: 1 });
  assert.ok(res.fault.agents[0].line.includes('kaboom-9f3e7'), `the line holds the command's text: ${res.fault.agents[0].line}`);
});

test('Agent files: make-agents.mjs itself missing gives one Agent files fault line and the other checks give ok', async () => {
  const w = await makeWorld();
  rmSync(join(w.s, 'scripts', 'make-agents.mjs'));
  expectFaults(await run(w), { agents: 1 });
});

// ---- check 3: the state folder ---------------------------------------------------------------------------------------------------

test('State folder: PLAN_FILE_STATE_DIR set to a path under a file gives one fault line whose fix names the folder and PLAN_FILE_STATE_DIR; the other checks give ok', async () => {
  for (const sub of ['state', join('a', 'b', 'state')]) {
    const w = await makeWorld();
    const blocker = join(w.tmp, 'a-file');
    writeFileSync(blocker, 'a file, not a folder');
    const folder = join(blocker, sub);
    const res = expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: folder }) }), { state: 1 });
    const f = res.fault.state[0];
    assert.ok(norm(f.fix).includes(norm(folder)), `the fix names the folder ${folder}: ${f.line}`);
    assert.ok(f.fix.includes('PLAN_FILE_STATE_DIR'), `the fix names the variable: ${f.line}`);
  }
});

test('State folder: PLAN_FILE_STATE_DIR set and empty counts as not set: the folder under the home counts, and a file in the way gives a fault line that names it and the variable', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.home, '.agent-swarm'), 'a file where the folder of the home should be');
  const res = expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: '' }) }), { state: 1 });
  const f = res.fault.state[0];
  assert.ok(norm(f.fix).includes('.agent-swarm/state'), `the fix names the folder under the home: ${f.line}`);
  assert.ok(f.fix.includes('PLAN_FILE_STATE_DIR'), `the fix names the variable: ${f.line}`);
});

test('State folder: PLAN_FILE_STATE_DIR not set: the folder under the home counts, and a file in the way gives a fault line that names it and the variable', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.home, '.agent-swarm'), 'a file where the folder of the home should be');
  const res = expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: undefined }) }), { state: 1 });
  const f = res.fault.state[0];
  assert.ok(norm(f.fix).includes('.agent-swarm/state'), `the fix names the folder under the home: ${f.line}`);
  assert.ok(f.fix.includes('PLAN_FILE_STATE_DIR'), `the fix names the variable: ${f.line}`);
});

test('State folder: PLAN_FILE_STATE_DIR set and not empty decides: a good folder there gives ok although the folder under the home is broken', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.home, '.agent-swarm'), 'a file where the folder of the home should be');
  expectFaults(await run(w), {});
});

test('State folder: a folder that is there and takes a file gives ok and the folder holds the same files after the run (no probe file is left)', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.state, 'PLAN-sentinel.txt'), 'a file of another session');
  expectFaults(await run(w), {});
  assert.deepEqual(readdirSync(w.state), ['PLAN-sentinel.txt']);
  assert.equal(readFileSync(join(w.state, 'PLAN-sentinel.txt'), 'utf8'), 'a file of another session');
});

test('State folder: a folder that is not there, under a folder that takes a file, gives ok and the doctor does not make it (nor the folders between)', async () => {
  const w = await makeWorld();
  const folder = join(w.tmp, 'not-made-a', 'not-made-b', 'state');
  expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: folder }) }), {});
  assert.equal(existsSync(join(w.tmp, 'not-made-a')), false, 'the first missing folder is not made');
});

test('State folder: with the variable not set, and with it set and empty, the folder under a home that has no .agent-swarm gives ok and the doctor makes nothing in the home', async () => {
  for (const value of [undefined, '']) {
    const w = await makeWorld();
    expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: value }) }), {});
    assert.deepEqual(readdirSync(w.home), [], `the home folder is still empty (variable ${value === undefined ? 'not set' : 'empty'})`);
  }
});

test('State folder: the folder under the home, when it is there and takes a file, gives ok (the variable not set)', async () => {
  const w = await makeWorld();
  mkdirSync(join(w.home, '.agent-swarm', 'state'), { recursive: true });
  expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: undefined }) }), {});
  assert.deepEqual(readdirSync(join(w.home, '.agent-swarm', 'state')), [], 'no probe file is left');
});

/** Makes `dir` take no new file; returns the function that undoes it, or null when this PC cannot make it (root; no icacls). */
function refuseWrites(dir) {
  let undo = null;
  if (process.platform === 'win32') {
    const who = spawnSync('whoami', { encoding: 'utf8' }).stdout.trim();
    if (!who) return null;
    const r = spawnSync('icacls', [dir, '/deny', `${who}:(OI)(CI)(WD,AD)`], { encoding: 'utf8' });
    if (r.status !== 0) return null;
    undo = () => { spawnSync('icacls', [dir, '/reset', '/t'], { encoding: 'utf8' }); };
  } else {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return null;
    chmodSync(dir, 0o555);
    undo = () => chmodSync(dir, 0o755);
  }
  undoers.push(undo);
  try {
    writeFileSync(join(dir, 'probe-by-test'), 'x');
    rmSync(join(dir, 'probe-by-test'));
    undo();
    return null; // the folder still takes a file
  } catch { return undo; }
}

test('State folder: a folder that is there and takes no file (a deny on adding files) gives one fault line whose fix names the folder and PLAN_FILE_STATE_DIR', async (t) => {
  const w = await makeWorld();
  const folder = join(w.tmp, 'refusing');
  mkdirSync(folder);
  if (!refuseWrites(folder)) return t.skip('this PC cannot make a folder that refuses a new file');
  const res = expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: folder }) }), { state: 1 });
  const f = res.fault.state[0];
  assert.ok(norm(f.fix).includes(norm(folder)), `the fix names the folder ${folder}: ${f.line}`);
  assert.ok(f.fix.includes('PLAN_FILE_STATE_DIR'), `the fix names the variable: ${f.line}`);
});

// ---- several faults, and what a run changes -------------------------------------------------------------------------------------

test('three faults at once (hooks.json missing, an agent file changed, the state folder under a file) give three fault lines in the order of the checks, no ok line and exit code 1', async () => {
  const w = await makeWorld();
  rmSync(at(w, 'hooks/hooks.json'));
  changeOneByte(at(w, AGENT('designer')));
  const blocker = join(w.tmp, 'a-file');
  writeFileSync(blocker, 'a file, not a folder');
  const r = await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: join(blocker, 'state') }) });
  const res = expectFaults(r, { hooks: 1, agents: 1, state: 1 });
  assert.deepEqual(res.order, KEYS, `the lines come in the order of the checks\n${show(r)}`);
  lineNaming(res, 'hooks', 'hooks/hooks.json');
  lineNaming(res, 'agents', AGENT('designer'));
});

test('two faults at once (a hook script missing, the state folder under a file) give their two lines, and the agent files check gives ok', async () => {
  const w = await makeWorld();
  rmSync(at(w, `${SCRIPTS}/dispatch-guard.mjs`));
  const blocker = join(w.tmp, 'a-file');
  writeFileSync(blocker, 'a file, not a folder');
  const res = expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: join(blocker, 'state') }) }), { hooks: 1, state: 1 });
  lineNaming(res, 'hooks', `${SCRIPTS}/dispatch-guard.mjs`);
});

test('two faults at once (an agent file missing, a hook script missing) give their two lines, and the state check still gives ok', async () => {
  const w = await makeWorld();
  rmSync(at(w, AGENT('implementer')));
  rmSync(at(w, `${SCRIPTS}/plan-dispatch.mjs`));
  const res = expectFaults(await run(w), { hooks: 1, agents: 1 });
  lineNaming(res, 'hooks', `${SCRIPTS}/plan-dispatch.mjs`);
  lineNaming(res, 'agents', AGENT('implementer'));
});

test('a run changes no file of the copy and leaves no file behind: the files of the copy, the home, the state folder, the folder run from and TEMP keep their bytes and their times, and nothing is made', async () => {
  const w = await makeWorld();
  writeFileSync(join(w.state, 'PLAN-sentinel.txt'), 'a file of another session');
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  const r = await run(w, [], { process: true });
  expectFaults(r, {});
  assert.deepEqual(diffSnapshots(before, snapshot(w.tmp)), { added: [], removed: [], changed: [] });
});

test('a run on a copy with faults repairs nothing and leaves no file: an agent file missing, another changed, a hook script missing, the state folder not there', async () => {
  const w = await makeWorld();
  rmSync(at(w, AGENT('lead')));
  changeOneByte(at(w, AGENT('reviewer')));
  rmSync(at(w, `${SCRIPTS}/plan-file.mjs`));
  const folder = join(w.tmp, 'not-made', 'state');
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  const r = await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: folder }), process: true });
  expectFaults(r, { hooks: 1, agents: 2 });
  assert.deepEqual(diffSnapshots(before, snapshot(w.tmp)), { added: [], removed: [], changed: [] });
});

test('a run on a copy whose state folder is under the home, not there, leaves the home as it was', async () => {
  const w = await makeWorld();
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  expectFaults(await run(w, [], { env: envOf(w, { PLAN_FILE_STATE_DIR: undefined }) }), {});
  assert.deepEqual(diffSnapshots(before, snapshot(w.tmp)), { added: [], removed: [], changed: [] });
});

test('a line holds no path of the PC but the ones its check is about: the lines of Hook scripts and Agent files hold no state folder, no home and no folder run from; the State folder line holds no folder of the install', async () => {
  const w = await makeWorld();
  const cwd = join(w.tmp, 'run-from-folder');
  mkdirSync(cwd);
  const folder = join(w.tmp, 'state-folder-of-the-test');
  mkdirSync(folder);
  rmSync(at(w, `${SCRIPTS}/plan-write.mjs`));
  rmSync(at(w, AGENT('helper')));
  const r = await run(w, [], { cwd, env: envOf(w, { PLAN_FILE_STATE_DIR: folder }) });
  const res = expectFaults(r, { hooks: 1, agents: 1 });
  const foreign = [folder, w.home, cwd].map(norm);
  for (const line of [...res.fault.hooks.map((f) => f.line), ...res.fault.agents.map((f) => f.line)]) {
    for (const p of foreign) assert.ok(!norm(line).includes(p), `the line holds a path it is not about (${p}): ${line}`);
  }
  for (const line of res.ok.state) {
    for (const p of [norm(w.root), norm(w.home), norm(cwd)]) assert.ok(!norm(line).includes(p), `the State folder line holds a path it is not about (${p}): ${line}`);
  }
});

// ---- an argument ---------------------------------------------------------------------------------------------------------------

test('an argument the doctor does not know gives a line on stderr, exit code 1 and no check line, on an unchanged copy and on a copy with faults; with no argument it checks (a control)', async () => {
  const w = await makeWorld();
  const args = [['--bogus'], ['an-argument'], ['--check']];
  const lines = (s) => s.split(/\r?\n/).filter((l) => /^(ok|fault) /.test(l));
  const [control, ...withArgs] = await Promise.all([run(w), ...args.map((a) => run(w, a))]);
  expectFaults(control, {});
  args.forEach((a, i) => {
    const r = withArgs[i];
    assert.equal(r.status, 1, `exit code 1 for ${a}\n${show(r)}`);
    assert.notEqual(r.stderr.trim(), '', `a line on stderr for ${a}\n${show(r)}`);
    assert.deepEqual(lines(r.stdout), [], `no check line for ${a}\n${show(r)}`);
  });
  rmSync(at(w, AGENT('lead')));
  rmSync(at(w, 'hooks/hooks.json'));
  const [withFaults, again, ...withArgsAndFaults] = await Promise.all([run(w), run(w), ...args.map((a) => run(w, a))]);
  expectFaults(withFaults, { hooks: 1, agents: 1 });
  args.forEach((a, i) => {
    const r = withArgsAndFaults[i];
    assert.equal(r.status, 1, `exit code 1 for ${a} on a copy with faults\n${show(r)}`);
    assert.notEqual(r.stderr.trim(), '', `a line on stderr for ${a} on a copy with faults\n${show(r)}`);
    assert.deepEqual(lines(r.stdout), [], `no check line for ${a} on a copy with faults\n${show(r)}`);
  });
  assert.equal(again.stdout, withFaults.stdout, 'a run with no argument gives the same lines again');
});

// ---- a worker thread and a process -----------------------------------------------------------------------------------------------

test('a run in a worker thread gives the same stdout, stderr and exit code as a run as a process: an unchanged copy (exit code 0), a copy with faults (exit code 1, fault lines) and an unknown argument (exit code 1, a line on stderr)', async () => {
  const [clean, faulty] = await Promise.all([makeWorld(), makeWorld()]);
  rmSync(at(faulty, 'hooks/hooks.json'));
  changeOneByte(at(faulty, AGENT('designer')));
  for (const [w, args, status] of [[clean, [], 0], [faulty, [], 1], [clean, ['--bogus'], 1]]) {
    const [inWorker, inProcess] = await Promise.all([runAsWorker(w, args, envOf(w)), runAsProcess(w, args, w.s, envOf(w))]);
    assert.equal(inProcess.status, status, `exit code of the process run of [${args}]\n${show(inProcess)}`);
    assert.deepEqual({ status: inWorker.status, stdout: inWorker.stdout, stderr: inWorker.stderr }, { status: inProcess.status, stdout: inProcess.stdout, stderr: inProcess.stderr }, `the worker run of [${args}] and the process run give the same output`);
  }
});

// ---- check 4: Settings (row UB of the settings design, «The cut» :283; section (3), :218-249) ---------------------------------------
//
// The user's `settings.json` is in the folder `CLAUDE_CONFIG_DIR` names (a temp folder per test) or, with no such variable, in `.claude`
// under the home folder (a temp folder: HOME and USERPROFILE of a run). The values of the Claude Code install are
// `pluginConfigs."<plugin id>".options` of that file; the plugin id is the key that starts `agent-swarm@` and that `enabledPlugins`
// holds `true` (section (1), :92). A fault line is `fault Settings: <what>. Fix: <fix>`; `<fix>` is `claude plugin configure <plugin id>
// --values-stdin, or /plugin configure agent-swarm; see TUNING.md` unless the row has its own (:225).

const ID_X = 'agent-swarm@x';
const FIX_X = 'claude plugin configure agent-swarm@x --values-stdin, or /plugin configure agent-swarm; see TUNING.md';
const fixFor = (id) => `claude plugin configure ${id} --values-stdin, or /plugin configure agent-swarm; see TUNING.md`;
const DEFAULTS_TEXT = 'check 30, close 60 minutes'; // `<defaults>`, :226
const MODEL_KEYS = TYPES.map((t) => `${t.replace('-', '_')}_model`);
const EFFORT_KEYS = TYPES.map((t) => `${t.replace('-', '_')}_effort`);
const MARK_KEYS = ['check_minutes', 'close_minutes'];
const fault = (what, fix = FIX_X) => `fault Settings: ${what}. Fix: ${fix}`;

/** The world that tests which change nothing of the install share (each test brings its own CLAUDE_CONFIG_DIR). */
let sharedWorld;
const shared = () => (sharedWorld ??= makeWorld()); // one promise, whichever test asks first

let configCount = 0;
/** A folder for CLAUDE_CONFIG_DIR in the world's temp folder: `content` an object (JSON), a string (raw text) or null (no settings.json). */
function configDir(w, content) {
  const d = join(w.tmp, `config-${++configCount}`);
  mkdirSync(d);
  if (content !== null) writeFileSync(join(d, 'settings.json'), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return d;
}
/** The user's settings.json as Claude Code keeps it: `on` ids enabled, `off` ids disabled, `configs` id -> options; `extra` more keys. */
const plugins = ({ on = [], off = [], configs = {}, ...extra } = {}) => ({
  enabledPlugins: { ...Object.fromEntries(on.map((id) => [id, true])), ...Object.fromEntries(off.map((id) => [id, false])) },
  pluginConfigs: Object.fromEntries(Object.entries(configs).map(([id, options]) => [id, { options }])),
  ...extra,
});
/** One enabled install, agent-swarm@x, with these options. */
const withX = (options, extra = {}) => plugins({ on: [ID_X], configs: { [ID_X]: options }, ...extra });
/** A run with CLAUDE_CONFIG_DIR a new folder that holds this settings.json. */
function runSettings(w, content, { env } = {}) {
  return run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: configDir(w, content), ...env }) });
}

/** The lines of a stdout: `mine` those that start `ok Settings` or `fault Settings`, `other` the rest. */
function settingsLines(stdout) {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim() !== '');
  const isMine = (l) => /^(ok|fault) Settings/.test(l);
  return { mine: lines.filter(isMine), other: lines.filter((l) => !isMine(l)) };
}
/**
 * A run against the lines of the check Settings: `want.ok` (the one line `ok Settings`) or `want.faults` (the fault lines, each word for
 * word, one per problem, in any order, and no `ok Settings`). The other checks' lines are read as `expectFaults` reads them (`others`: the
 * fault lines per check), and the exit code is 1 when the check or another check has a fault, else 0.
 */
function expectSettings(r, want, others = {}) {
  const s = settingsLines(r.stdout);
  if (want.ok) assert.deepEqual(s.mine, ['ok Settings'], `the lines of the check Settings\n${show(r)}`);
  else assert.deepEqual([...s.mine].sort(), [...want.faults].sort(), `the lines of the check Settings\n${show(r)}`);
  const otherFaults = KEYS.reduce((n, k) => n + (others[k] ?? 0), 0);
  expectFaults({ stdout: s.other.join('\n'), stderr: r.stderr, status: otherFaults > 0 ? 1 : 0 }, others);
  assert.equal(r.status, want.ok && otherFaults === 0 ? 0 : 1, `exit code\n${show(r)}`);
  return s;
}

// -- row "No value set, no file": ok Settings (:230) ---------------------------------------------------------------------------------

test('Settings: no value set and no settings.json in CLAUDE_CONFIG_DIR gives the one line "ok Settings", ok for the other three checks, and exit code 0', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, null), { ok: true });
});

test('Settings: an install enabled with no options, and one whose 16 keys are all "" (what configure saves for an empty value), give "ok Settings": an empty string is an unset key (:135)', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, plugins({ on: [ID_X] })), { ok: true });
  expectSettings(await runSettings(w, withX({})), { ok: true });
  const empty = Object.fromEntries([...MODEL_KEYS, ...EFFORT_KEYS, ...MARK_KEYS].map((k) => [k, '']));
  assert.equal(Object.keys(empty).length, 16);
  expectSettings(await runSettings(w, withX(empty)), { ok: true });
});

test('Settings: good values give "ok Settings": the four models and the five efforts, trimmed and in any case, marks that increase by 1 minute (29, 30 as a number) and a fraction', async () => {
  const w = await shared();
  const good = {
    designer_model: ' Sonnet ', lead_model: 'opus', investigator_model: 'haiku', implementer_model: 'fable', test_writer_model: 'OPUS',
    reviewer_model: 'sonnet', helper_model: 'Haiku',
    designer_effort: 'low', lead_effort: 'medium', investigator_effort: 'high', implementer_effort: 'xhigh', test_writer_effort: 'max',
    reviewer_effort: ' High ', helper_effort: 'XHIGH',
    check_minutes: '29', close_minutes: 30,
  };
  assert.equal(Object.keys(good).length, 16);
  expectSettings(await runSettings(w, withX(good)), { ok: true });
  expectSettings(await runSettings(w, withX({ check_minutes: '0.5' })), { ok: true });
});

test('Settings: a model that the user\'s plan may lack (fable) with no availableModels gives "ok Settings": the doctor names no model of the plan (:235)', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ lead_model: 'fable', helper_model: 'haiku' })), { ok: true });
});

// -- rows "A model not in its list" and "<provider>/<model> in Claude Code" (:231, :232) ---------------------------------------------

test('Settings: each of the seven <type>_model keys = "gpt-4-<key>" (its own bad value, all seven in one file) gives seven fault lines, one per key, "<key> = \\"gpt-4-<key>\\" is not opus, sonnet, haiku or fable" with the fix naming the enabled install, exit code 1, ok for the other checks', async () => {
  const w = await shared();
  const r = await runSettings(w, withX(Object.fromEntries(MODEL_KEYS.map((key) => [key, `gpt-4-${key}`]))));
  expectSettings(r, { faults: MODEL_KEYS.map((key) => fault(`${key} = "gpt-4-${key}" is not opus, sonnet, haiku or fable`)) });
});

test('Settings: lead_model = "claude-plan/sonnet" (a <provider>/<model> in Claude Code) gives the fault line "lead_model = \\"claude-plan/sonnet\\" is not opus, sonnet, haiku or fable"', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ lead_model: 'claude-plan/sonnet' }));
  expectSettings(r, { faults: [fault('lead_model = "claude-plan/sonnet" is not opus, sonnet, haiku or fable')] });
});

// -- row "An effort not in its list" (:234) -----------------------------------------------------------------------------------------

test('Settings: each of the seven <type>_effort keys = "huge-<key>" (its own bad value, all seven in one file) gives seven fault lines, one per key, "<key> = \\"huge-<key>\\" is not low, medium, high, xhigh or max" with the fix naming the enabled install, exit code 1', async () => {
  const w = await shared();
  const r = await runSettings(w, withX(Object.fromEntries(EFFORT_KEYS.map((key) => [key, `huge-${key}`]))));
  expectSettings(r, { faults: EFFORT_KEYS.map((key) => fault(`${key} = "huge-${key}" is not low, medium, high, xhigh or max`)) });
});

test('Settings: lead_effort = "none" (an effort of DSH only, a fault in Claude Code) gives the fault line "lead_effort = \\"none\\" is not low, medium, high, xhigh or max"', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ lead_effort: 'none' }));
  expectSettings(r, { faults: [fault('lead_effort = "none" is not low, medium, high, xhigh or max')] });
});

// -- row "A mark that is not a number, or <= 0" (:238) ----------------------------------------------------------------------------

for (const bad of ['ten', '-5', '0']) {
  test(`Settings: close_minutes = "${bad}" gives the one fault line "close_minutes = \\"${bad}\\" is not a number of minutes above 0, so the timer uses check 30, close 60 minutes"`, async () => {
    const w = await shared();
    const r = await runSettings(w, withX({ close_minutes: bad }));
    expectSettings(r, { faults: [fault(`close_minutes = "${bad}" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`)] });
  });
}

test('Settings: a bad mark names its own key: check_minutes = "ten" and close_minutes = "-5", each alone, give a line about that key, and the other mark, set, adds no line (the two take their defaults)', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ check_minutes: 'ten', close_minutes: '45' })), {
    faults: [fault(`check_minutes = "ten" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`)],
  });
  expectSettings(await runSettings(w, withX({ check_minutes: '5', close_minutes: '-5' })), {
    faults: [fault(`close_minutes = "-5" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`)],
  });
});

test('Settings: a number in the file that is not above 0 (close_minutes -5 and 0, as numbers) gives the fault line with the number written bare: "close_minutes = -5 is not a number of minutes above 0, ..." (:158)', async () => {
  const w = await shared();
  for (const bad of [-5, 0]) {
    const r = await runSettings(w, withX({ close_minutes: bad }));
    expectSettings(r, { faults: [fault(`close_minutes = ${bad} is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`)] });
  }
});

// -- row "Marks that do not increase" (:239) --------------------------------------------------------------------------------------

test('Settings: check_minutes "40" and close_minutes "30" give the fault line "check_minutes 40 and close_minutes 30 do not increase, so the timer uses check 30, close 60 minutes"', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ check_minutes: '40', close_minutes: '30' }));
  expectSettings(r, { faults: [fault(`check_minutes 40 and close_minutes 30 do not increase, so the timer uses ${DEFAULTS_TEXT}`)] });
});

test('Settings: the two marks are written as they act, set or default: close_minutes "20" alone gives "check_minutes 30 and close_minutes 20 do not increase, ..."; check_minutes "65" alone gives "check_minutes 65 and close_minutes 60 ..."', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ close_minutes: '20' })), {
    faults: [fault(`check_minutes 30 and close_minutes 20 do not increase, so the timer uses ${DEFAULTS_TEXT}`)],
  });
  expectSettings(await runSettings(w, withX({ check_minutes: '65' })), {
    faults: [fault(`check_minutes 65 and close_minutes 60 do not increase, so the timer uses ${DEFAULTS_TEXT}`)],
  });
});

test('Settings: equal marks do not increase (the row UA ruling, :163): check_minutes "60" with close_minutes at its default 60 gives "check_minutes 60 and close_minutes 60 do not increase, ..."', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ check_minutes: '60' })), {
    faults: [fault(`check_minutes 60 and close_minutes 60 do not increase, so the timer uses ${DEFAULTS_TEXT}`)],
  });
});

test('Settings: a mark in the line is written as String(n) (:226): check_minutes "40.50" and close_minutes "30.0" give "check_minutes 40.5 and close_minutes 30 do not increase, ..."', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ check_minutes: '40.50', close_minutes: '30.0' })), {
    faults: [fault(`check_minutes 40.5 and close_minutes 30 do not increase, so the timer uses ${DEFAULTS_TEXT}`)],
  });
});

test('Settings: overdue_minutes, a key of the DSH timer alone, gives the fault line "overdue_minutes is no key of agent-swarm. Fix: remove it, or use a key of TUNING.md"; close_minutes 90 alone is good', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, withX({ overdue_minutes: '100' })), { faults: [fault('overdue_minutes is no key of agent-swarm', 'remove it, or use a key of TUNING.md')] });
  expectSettings(await runSettings(w, withX({ close_minutes: '90' })), { ok: true });
});

// -- row "An unknown key" (:241) ---------------------------------------------------------------------------------------------------

test('Settings: an unknown key (lead_modle) gives the fault line "lead_modle is no key of agent-swarm. Fix: remove it, or use a key of TUNING.md", and the good keys beside it add no line', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ lead_model: 'sonnet', lead_modle: 'sonnet', helper_effort: 'high' }));
  expectSettings(r, { faults: [fault('lead_modle is no key of agent-swarm', 'remove it, or use a key of TUNING.md')] });
});

test('Settings: two unknown keys (lead_modle, helper_effrot) give two fault lines, one per key, each with the fix "remove it, or use a key of TUNING.md"', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ lead_modle: 'sonnet', helper_effrot: 'high' }));
  expectSettings(r, {
    faults: [
      fault('lead_modle is no key of agent-swarm', 'remove it, or use a key of TUNING.md'),
      fault('helper_effrot is no key of agent-swarm', 'remove it, or use a key of TUNING.md'),
    ],
  });
});

// -- row "Two installs enabled" (:242) and the plugin id (:92) ---------------------------------------------------------------------

test('Settings: two installs enabled (agent-swarm@a and agent-swarm@b true in enabledPlugins) give the one fault line "two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b. Fix: disable one: claude plugin disable <id>", and no value is read: bad values of both installs add no line', async () => {
  const w = await shared();
  const r = await runSettings(w, plugins({
    on: ['agent-swarm@a', 'agent-swarm@b'],
    configs: { 'agent-swarm@a': { lead_model: 'gpt-4' }, 'agent-swarm@b': { helper_effort: 'huge', close_minutes: 'ten' } },
  }));
  expectSettings(r, { faults: [fault('two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b', 'disable one: claude plugin disable <id>')] });
});

test('Settings: only an enabled key that starts "agent-swarm@" counts: beside two enabled installs, a disabled one (agent-swarm@c false), another plugin (other@m true) and a name that starts "agent-swarm-" (agent-swarm-extras@m true) are not named in the two-installs line', async () => {
  const w = await shared();
  const r = await runSettings(w, {
    enabledPlugins: { 'other@m': true, 'agent-swarm@a': true, 'agent-swarm@c': false, 'agent-swarm-extras@m': true, 'agent-swarm@b': true },
    pluginConfigs: {},
  });
  expectSettings(r, { faults: [fault('two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b', 'disable one: claude plugin disable <id>')] });
});

test('Settings: three installs enabled give the one fault line "3 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b and agent-swarm@c. Fix: disable one: claude plugin disable <id>" (the row UA ruling, :162)', async () => {
  const w = await shared();
  const r = await runSettings(w, plugins({ on: ['agent-swarm@a', 'agent-swarm@b', 'agent-swarm@c'] }));
  expectSettings(r, { faults: [fault('3 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b and agent-swarm@c', 'disable one: claude plugin disable <id>')] });
});

test('Settings: one install enabled under a fork\'s name (agent-swarm@x true, an old agent-swarm@y false with a bad lead_model beside it) is read: its values and its id in the fix; the old install\'s values are not read', async () => {
  const w = await shared();
  const r = await runSettings(w, plugins({
    on: [ID_X], off: ['agent-swarm@y'],
    configs: { [ID_X]: { helper_effort: 'huge' }, 'agent-swarm@y': { lead_model: 'gpt-4' } },
  }));
  expectSettings(r, { faults: [fault('helper_effort = "huge" is not low, medium, high, xhigh or max', fixFor('agent-swarm@x'))] });
});

test('Settings: another plugin\'s options are not read: other@m enabled with a bad lead_model, and agent-swarm@x enabled with a good one, give "ok Settings"; the same file with the bad value under agent-swarm@x gives the fault line', async () => {
  const w = await shared();
  const r = await runSettings(w, plugins({ on: ['other@m', ID_X], configs: { 'other@m': { lead_model: 'gpt-4' }, [ID_X]: { lead_model: 'sonnet' } } }));
  expectSettings(r, { ok: true });
  const control = await runSettings(w, plugins({ on: ['other@m', ID_X], configs: { 'other@m': { lead_model: 'sonnet' }, [ID_X]: { lead_model: 'gpt-4' } } }));
  expectSettings(control, { faults: [fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable')] });
});

test('Settings: no install enabled and one agent-swarm@ key under pluginConfigs (agent-swarm@z): its values are read and its id is in the fix (:92)', async () => {
  const w = await shared();
  const r = await runSettings(w, plugins({ configs: { 'agent-swarm@z': { lead_model: 'gpt-4' } } }));
  expectSettings(r, { faults: [fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable', fixFor('agent-swarm@z'))] });
});

test('Settings: no install enabled and no agent-swarm@ key under pluginConfigs (a --plugin-dir load) gives "ok Settings": no id, no values read', async () => {
  const w = await shared();
  expectSettings(await runSettings(w, plugins({ on: ['other@m'] })), { ok: true });
  expectSettings(await runSettings(w, plugins({ configs: { 'other@m': { lead_model: 'gpt-4' } } })), { ok: true });
});

// -- where the values are read from (:144-145, :152, :222) -----------------------------------------------------------------------

test('Settings: the values are the file\'s, not the environment\'s: CLAUDE_PLUGIN_OPTION_LEAD_MODEL=gpt-4 with a file that has no options gives "ok Settings"; CLAUDE_PLUGIN_OPTION_LEAD_MODEL=sonnet with a file whose lead_model is gpt-4 gives the fault line', async () => {
  const w = await shared();
  const r1 = await runSettings(w, withX({}), { env: { CLAUDE_PLUGIN_OPTION_LEAD_MODEL: 'gpt-4', CLAUDE_PLUGIN_OPTION_CLOSE_MINUTES: 'ten' } });
  expectSettings(r1, { ok: true });
  const r2 = await runSettings(w, withX({ lead_model: 'gpt-4' }), { env: { CLAUDE_PLUGIN_OPTION_LEAD_MODEL: 'sonnet' } });
  expectSettings(r2, { faults: [fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable')] });
});

test('Settings: with CLAUDE_CONFIG_DIR not set the file is .claude/settings.json under the home folder: a bad lead_model there gives the fault line', async () => {
  const w = await makeWorld();
  mkdirSync(join(w.home, '.claude'));
  writeFileSync(join(w.home, '.claude', 'settings.json'), JSON.stringify(withX({ lead_model: 'gpt-4' })));
  const r = await run(w, [], { env: envOf(w) });
  expectSettings(r, { faults: [fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable')] });
});

test('Settings: CLAUDE_CONFIG_DIR decides: a folder with no settings.json, or a good one, gives "ok Settings" although .claude/settings.json under the home folder holds a bad lead_model', async () => {
  const w = await makeWorld();
  mkdirSync(join(w.home, '.claude'));
  writeFileSync(join(w.home, '.claude', 'settings.json'), JSON.stringify(withX({ lead_model: 'gpt-4' })));
  expectSettings(await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: configDir(w, null) }) }), { ok: true });
  expectSettings(await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: configDir(w, withX({ lead_model: 'sonnet' })) }) }), { ok: true });
});

test('Settings: the doctor checks Claude Code, not DSH: a DSH file ~/.agent-swarm/settings.json with a bad lead_model and a bad close_minutes, and AGENT_SWARM_SETTINGS naming a file that is no JSON, give "ok Settings"; the same bad lead_model in the Claude Code file gives the fault line (:243)', async () => {
  const w = await makeWorld();
  mkdirSync(join(w.home, '.agent-swarm'));
  writeFileSync(join(w.home, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'gpt-4', close_minutes: 'ten' }));
  const notJson = join(w.tmp, 'dsh-not-json.json');
  writeFileSync(notJson, 'not json at all');
  const clean = configDir(w, withX({}));
  expectSettings(await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: clean }) }), { ok: true });
  expectSettings(await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: clean, AGENT_SWARM_SETTINGS: notJson }) }), { ok: true });
  const bad = configDir(w, withX({ lead_model: 'gpt-4' }));
  expectSettings(await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: bad }) }), { faults: [fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable')] });
});

// -- row "A model (set or default) outside availableModels" (:236), with the caller's two rulings on what (3) leaves open ---------------
//
// The rulings (from the caller; the implementer of row UB has the same two):
//   1. The list permits a type's alias when an entry, lowercased, is the alias, or holds it bounded on its two sides by the entry's end or a
//      character outside a-z (`claude-opus-4-6`, `anthropic.claude-opus-4-6-v1`; not `opusplan`). A type whose model the list permits gets no line.
//   2. `<list>` in the fix is the aliases the list permits, in the order opus, sonnet, haiku, fable (`set lead_model to one of sonnet or haiku`).
//      When the list permits none of the four, the fix is `availableModels permits none of opus, sonnet, haiku or fable: change the list`.
//   The designer's default (`inherit`, main's model) is not judged against the list. A list that is no array or holds no text entry: no line.
// The fix round (the fix round, section B; the tests of both are at the end of this block):
//   B1. `"availableModels": []` is a list that permits no model: the check prints the lines and the exit code it prints for a list that permits
//       none (the `permits none` lines of `["gpt-4"]`). (Before B1 `[]` was taken as no list.)
//   B2. While two installs are enabled, the check prints no `availableModels` line; the line on the two installs stands.
//   B3. A `settings.json` that is not JSON, or that holds JSON that is no object, is one problem of the reader with the key `settings.json`;
//       its line names the file and says it is not JSON. The check prints it as one `fault Settings:` line, prints no `availableModels` line
//       and exits 1. With no `settings.json` the check prints `ok Settings`, as before. (The wording of that line is not given: the tests ask
//       for the shape `fault Settings: <what>. Fix: <fix>`, the name `settings.json`, and for a file that is not JSON the words `not JSON`.)
// Not decided, so not asked: the form of `<list>` with one alias or with three or four (the tests ask of three only the order of the aliases);
// whether `test-writer` is written `test-writer` or `test_writer` in the line (either is taken); a type whose model has a problem; the row
// when no install is enabled; the row when three installs are enabled.

const LEFT_OUT = 'which availableModels leaves out; Claude Code runs another model';
const NONE_PERMITTED = 'availableModels permits none of opus, sonnet, haiku or fable: change the list';
/** The seven `<type>_model` keys, each set to `base`; `over` (by type name) sets some types to another model. */
const models = (base, over = {}) => Object.fromEntries(TYPES.map((t) => [`${t.replace('-', '_')}_model`, over[t] ?? base]));
/** The type's name in a line of this row: `test-writer` (the type's name) or `test_writer` (its key), whichever the run wrote; the others have one form. */
const nameIn = (r, type) => {
  const key = type.replace('-', '_');
  return settingsLines(r.stdout).mine.some((l) => l.startsWith(`fault Settings: ${key} runs on `)) ? key : type;
};
/** The fault line of a type the list leaves out; `fix` is the text after "Fix: ". */
const leftOut = (r, type, model, fix) => fault(`${nameIn(r, type)} runs on ${model}, ${LEFT_OUT}`, fix);
const oneOf = (type, list) => `set ${type.replace('-', '_')}_model to one of ${list}`;
/** A run on a settings.json that enables agent-swarm@x with these options and this `availableModels`. */
const withList = async (options, availableModels) => runSettings(await shared(), withX(options, { availableModels }));

test('Settings: availableModels ["claude-opus-4-6","haiku"]: a type whose model is opus gets no line, a type whose model is sonnet gets "<type> runs on sonnet, which availableModels leaves out; Claude Code runs another model. Fix: set <type>_model to one of opus or haiku"', async () => {
  const r = await withList(models('opus', { designer: 'haiku', implementer: 'sonnet', 'test-writer': 'haiku', helper: 'sonnet' }), ['claude-opus-4-6', 'haiku']);
  expectSettings(r, {
    faults: [
      leftOut(r, 'implementer', 'sonnet', oneOf('implementer', 'opus or haiku')),
      leftOut(r, 'helper', 'sonnet', oneOf('helper', 'opus or haiku')),
    ],
  });
});

test('Settings: availableModels ["sonnet","haiku"] with lead_model, investigator_model and reviewer_model unset (their default is opus) gives one line per type of the three, "<type> runs on opus, ... Fix: set <type>_model to one of sonnet or haiku"; the types whose default is sonnet and the designer (inherit) get none', async () => {
  const r = await withList({}, ['sonnet', 'haiku']);
  expectSettings(r, { faults: ['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', oneOf(t, 'sonnet or haiku'))) });
});

test('Settings: a set model outside the list (lead_model "fable", availableModels ["opus","sonnet"]) gives the one line "lead runs on fable, which availableModels leaves out; Claude Code runs another model. Fix: set lead_model to one of opus or sonnet"', async () => {
  const r = await withList({ lead_model: 'fable' }, ['opus', 'sonnet']);
  expectSettings(r, { faults: [leftOut(r, 'lead', 'fable', oneOf('lead', 'opus or sonnet'))] });
});

// An entry permits an alias when it is the alias or holds it bounded on its two sides by the entry's end or a character outside a-z, case blind.
for (const entry of ['claude-opus-4-6', 'anthropic.claude-opus-4-6-v1', 'OPUS', 'Claude-Opus-4-6', 'opus4', 'my_opus_model', 'claude-opus']) {
  test(`Settings: the entry "${entry}" permits opus: with availableModels ["${entry}","sonnet","haiku"] a type whose model is opus gets no line and the check gives "ok Settings"`, async () => {
    const r = await withList(models('sonnet', { lead: 'opus' }), [entry, 'sonnet', 'haiku']);
    expectSettings(r, { ok: true });
  });
}
for (const entry of ['opusplan', 'xopus', 'claude-opusx-4-6']) {
  test(`Settings: the entry "${entry}" does not permit opus (a letter touches the alias): with availableModels ["${entry}","sonnet","haiku"] a type whose model is opus gets the line with the fix "set lead_model to one of sonnet or haiku"`, async () => {
    const r = await withList(models('sonnet', { lead: 'opus' }), [entry, 'sonnet', 'haiku']);
    expectSettings(r, { faults: [leftOut(r, 'lead', 'opus', oneOf('lead', 'sonnet or haiku'))] });
  });
}

for (const list of [['gpt-4'], ['opusplan']]) {
  test(`Settings: availableModels ${JSON.stringify(list)} permits none of the four: the six types that have a model (lead, investigator, reviewer: opus; implementer, test-writer, helper: sonnet, the defaults) each give a line whose fix is "availableModels permits none of opus, sonnet, haiku or fable: change the list", and the designer (inherit) gives none`, async () => {
    const r = await withList({}, list);
    expectSettings(r, {
      faults: [
        ...['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', NONE_PERMITTED)),
        ...['implementer', 'test-writer', 'helper'].map((t) => leftOut(r, t, 'sonnet', NONE_PERMITTED)),
      ],
    });
  });
}

test('Settings: a designer_model that is set (haiku) is judged against the list: with availableModels ["gpt-4"] it gives "designer runs on haiku, ..." with the fix "availableModels permits none of opus, sonnet, haiku or fable: change the list", beside the six lines of the other types', async () => {
  const r = await withList({ designer_model: 'haiku' }, ['gpt-4']);
  expectSettings(r, {
    faults: [
      leftOut(r, 'designer', 'haiku', NONE_PERMITTED),
      ...['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', NONE_PERMITTED)),
      ...['implementer', 'test-writer', 'helper'].map((t) => leftOut(r, t, 'sonnet', NONE_PERMITTED)),
    ],
  });
});

test('Settings: an availableModels that is no array (a string, an object, null, a number) or holds no text entry ([1,null,{},true]) gives no line, "ok Settings" (the control: ["gpt-4"] with the same models gives lines); the empty list [] is not among them (B1, below)', async () => {
  const w = await shared();
  for (const list of ['sonnet', { opus: true }, null, 7, [1, null, {}, true]]) {
    const r = await runSettings(w, withX({}, { availableModels: list }));
    assert.deepEqual(settingsLines(r.stdout).mine, ['ok Settings'], `availableModels ${JSON.stringify(list)} gives no line\n${show(r)}`);
    assert.equal(r.status, 0, `availableModels ${JSON.stringify(list)}: exit code\n${show(r)}`);
  }
  const control = await runSettings(w, withX({}, { availableModels: ['gpt-4'] }));
  assert.equal(settingsLines(control.stdout).mine.length, 6, `the control gives the six lines\n${show(control)}`);
  assert.equal(control.status, 1, show(control));
});

test('Settings: entries of no text in a list that has text entries are not read as entries: availableModels [7,null,{},"haiku","sonnet"] with the default models gives the lines of lead, investigator and reviewer, "<type> runs on opus, ... Fix: set <type>_model to one of sonnet or haiku"', async () => {
  const r = await withList({}, [7, null, {}, 'haiku', 'sonnet']);
  expectSettings(r, { faults: ['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', oneOf(t, 'sonnet or haiku'))) });
});

test('Settings: <list> is in the order opus, sonnet, haiku, fable, not the order of the availableModels: ["haiku","opus"] with lead_model sonnet gives "... one of opus or haiku", ["fable","sonnet"] with lead_model opus gives "... one of sonnet or fable"', async () => {
  const a = await withList(models('opus', { lead: 'sonnet' }), ['haiku', 'opus']);
  expectSettings(a, { faults: [leftOut(a, 'lead', 'sonnet', oneOf('lead', 'opus or haiku'))] });
  const b = await withList(models('sonnet', { lead: 'opus' }), ['fable', 'sonnet']);
  expectSettings(b, { faults: [leftOut(b, 'lead', 'opus', oneOf('lead', 'sonnet or fable'))] });
});

test('Settings: with three aliases permitted the fix names them in the order opus, sonnet, haiku, fable, and not the model left out (the separators are not asked: (3) does not give them)', async () => {
  const cases = [
    { options: models('opus', { lead: 'fable' }), list: ['haiku', 'sonnet', 'opus'], model: 'fable', order: ['opus', 'sonnet', 'haiku'] },
    { options: models('sonnet', { lead: 'opus' }), list: ['fable', 'haiku', 'sonnet'], model: 'opus', order: ['sonnet', 'haiku', 'fable'] },
  ];
  for (const { options, list, model, order } of cases) {
    const r = await withList(options, list);
    const mine = settingsLines(r.stdout).mine;
    assert.equal(mine.length, 1, `one Settings line for availableModels ${JSON.stringify(list)}\n${show(r)}`);
    const head = `fault Settings: lead runs on ${model}, ${LEFT_OUT}. Fix: set lead_model to one of `;
    assert.ok(mine[0].startsWith(head), `the line starts "${head}": ${mine[0]}`);
    assert.match(mine[0].slice(head.length), new RegExp(`^${order.join('\\W+(?:or\\W+)?')}$`), `the aliases in the order ${order.join(', ')}: ${mine[0]}`);
    assert.equal(r.status, 1, show(r));
  }
});

test('Settings: models inside the list give "ok Settings": with the four aliases permitted a set fable and the defaults are good, also when the list holds versions (claude-opus-4-6, claude-sonnet-4-5, claude-haiku-4-5, claude-fable-1)', async () => {
  expectSettings(await withList(models('fable', { lead: 'opus' }), ['opus', 'sonnet', 'haiku', 'fable']), { ok: true });
  expectSettings(await withList({ lead_model: 'fable' }, ['claude-opus-4-6', 'claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-fable-1']), { ok: true });
});

// -- the fix round, B1 and B2 (the fix round) ------------------------------------------------------------------------------

/** `expectSettings`, with a failure that says first which behaviour the test holds (`label`), then the run's lines as `expectSettings` gives them. */
function expectSettingsFor(label, r, want, others = {}) {
  try {
    return expectSettings(r, want, others);
  } catch (e) {
    return assert.fail(`${label}\n${e.message}`);
  }
}
/** The six lines of a list that permits none of the four, for the default models: opus (lead, investigator, reviewer), sonnet (implementer, test-writer, helper). */
const sixNone = (r) => [
  ...['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', NONE_PERMITTED)),
  ...['implementer', 'test-writer', 'helper'].map((t) => leftOut(r, t, 'sonnet', NONE_PERMITTED)),
];
const B1_LABEL = 'B1: "availableModels": [] is a list that permits no model, so the check prints the "permits none" lines it prints for ["gpt-4"], and exit code 1';
const B2_LABEL = 'B2: while two installs are enabled the check prints no availableModels line, only the line on the two installs';
const B1B2_CONTROL_LABEL = 'the control of B2 (the same file, agent-swarm@b disabled: one install enabled) prints the availableModels lines';

// B1: the empty list.
test('Settings: "availableModels": [] (B1) permits no model: with the default models the check gives the six lines "<type> runs on <model>, which availableModels leaves out; Claude Code runs another model. Fix: availableModels permits none of opus, sonnet, haiku or fable: change the list" (lead, investigator, reviewer: opus; implementer, test-writer, helper: sonnet), none for the designer (inherit), no "ok Settings", exit code 1', async () => {
  const r = await withList({}, []);
  expectSettingsFor(B1_LABEL, r, { faults: sixNone(r) });
});

test('Settings: "availableModels": [] (B1) judges each model that is set, whatever it is: designer fable, lead haiku, investigator sonnet, implementer opus, test-writer fable, reviewer haiku and helper opus give seven lines, each "<type> runs on <its model>, ... Fix: availableModels permits none of opus, sonnet, haiku or fable: change the list"', async () => {
  const set = { designer: 'fable', lead: 'haiku', investigator: 'sonnet', implementer: 'opus', 'test-writer': 'fable', reviewer: 'haiku', helper: 'opus' };
  const r = await withList(models('opus', set), []);
  expectSettingsFor(B1_LABEL, r, { faults: TYPES.map((t) => leftOut(r, t, set[t], NONE_PERMITTED)) });
});

test('Settings: "availableModels": [] (B1) gives the same Settings lines and the same exit code as ["gpt-4"], a list of one entry that permits none of the four, for the same file (lead_model haiku, helper_model fable, the rest default)', async () => {
  const options = { lead_model: 'haiku', helper_model: 'fable' };
  const none = await withList(options, ['gpt-4']);
  const empty = await withList(options, []);
  const noneLines = settingsLines(none.stdout).mine;
  assert.equal(noneLines.length, 6, `the control, ["gpt-4"], gives six lines (lead, investigator, reviewer, implementer, test-writer, helper)\n${show(none)}`);
  assert.equal(none.status, 1, `the control, ["gpt-4"], exits 1\n${show(none)}`);
  assert.deepEqual([...settingsLines(empty.stdout).mine].sort(), [...noneLines].sort(), `${B1_LABEL}\n${show(empty)}`);
  assert.equal(empty.status, 1, `${B1_LABEL}: exit code\n${show(empty)}`);
});

// B2: two installs enabled; the same file with the second one disabled is the control (the lines are printed).
const TWO_INSTALLS_LINE = fault('two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b', 'disable one: claude plugin disable <id>');
/** A settings.json with agent-swarm@a enabled, agent-swarm@b enabled or disabled, an option each (valid ones), and this availableModels. */
const twoFile = (list, bEnabled) => plugins({
  on: bEnabled ? ['agent-swarm@a', 'agent-swarm@b'] : ['agent-swarm@a'],
  off: bEnabled ? [] : ['agent-swarm@b'],
  configs: { 'agent-swarm@a': { helper_effort: 'high' }, 'agent-swarm@b': { helper_effort: 'low' } },
  availableModels: list,
});

for (const { list, lines } of [
  { list: ['gpt-4'], lines: (r) => sixNone(r) },
  { list: ['sonnet', 'haiku'], lines: (r) => ['lead', 'investigator', 'reviewer'].map((t) => leftOut(r, t, 'opus', oneOf(t, 'sonnet or haiku'))) },
]) {
  test(`Settings: two installs enabled with availableModels ${JSON.stringify(list)} (B2) give the one line "two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b. Fix: disable one: claude plugin disable <id>" and no availableModels line; the same file with agent-swarm@b disabled gives the availableModels lines`, async () => {
    const w = await shared();
    const two = await runSettings(w, twoFile(list, true));
    expectSettingsFor(B2_LABEL, two, { faults: [TWO_INSTALLS_LINE] });
    const one = await runSettings(w, twoFile(list, false));
    expectSettingsFor(B1B2_CONTROL_LABEL, one, { faults: lines(one) });
  });
}

test('Settings: two installs enabled with "availableModels": [] (B1 and B2) give the one line on the two installs and no "permits none" line; the same file with agent-swarm@b disabled gives the six "permits none" lines (B1)', async () => {
  const w = await shared();
  const two = await runSettings(w, twoFile([], true));
  expectSettingsFor(B2_LABEL, two, { faults: [TWO_INSTALLS_LINE] });
  const one = await runSettings(w, twoFile([], false));
  expectSettingsFor(`${B1_LABEL} (the control of B2: the same file, agent-swarm@b disabled, one install enabled)`, one, { faults: sixNone(one) });
});

// B3: a settings.json that is not JSON, or whose JSON is no object (the fix round, section B; the reader's ruling U3c).
const B3_LABEL = 'B3: a settings.json that is not JSON gives one "fault Settings:" line that names the file and says it is not JSON, no availableModels line, and exit code 1';
/**
 * One `fault Settings:` line in the shape `<what>. Fix: <fix>` that names settings.json and matches `says`; no availableModels line (the
 * line of the row that leaves a model out); exit code 1; the other three checks ok. A failure says first which behaviour the test holds.
 */
function expectUnreadableFile(label, r, { says = /not JSON/ } = {}) {
  const s = settingsLines(r.stdout);
  try {
    assert.equal(s.mine.length, 1, 'one Settings line (not "ok Settings", not one line per type)');
    const line = s.mine[0];
    assert.ok(line.startsWith('fault Settings: '), `a fault line: ${line}`);
    assert.match(line, FAULT_FIX, `the line reads "fault Settings: <what>. Fix: <fix>": ${line}`);
    assert.match(line, /settings\.json/, `the line names the file: ${line}`);
    assert.match(line, says, `the line says ${says}: ${line}`);
    assert.doesNotMatch(line, /which availableModels leaves out/, `the line is no availableModels line: ${line}`);
    assert.equal(r.status, 1, 'exit code 1');
    expectFaults({ stdout: s.other.join('\n'), stderr: r.stderr, status: 0 }, {});
  } catch (e) {
    assert.fail(`${label}\n${e.message}\n${show(r)}`);
  }
  return s.mine[0];
}

for (const [what, text] of [
  ['text that is no JSON', 'this is no json { "enabledPlugins": [ \n'],
  ['JSON cut short', '{ "enabledPlugins": { "agent-swarm@x": true '],
]) {
  test(`Settings: a settings.json holding ${what} (B3) gives the one fault line that names settings.json and says it is not JSON, no availableModels line, exit code 1; the same folder with no settings.json gives "ok Settings", and with good JSON and availableModels ["gpt-4"] the six "permits none" lines (the controls)`, async () => {
    const w = await shared();
    const dir = configDir(w, text);
    const at4 = () => run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: dir }) });
    expectUnreadableFile(B3_LABEL, await at4());
    rmSync(join(dir, 'settings.json'));
    expectSettings(await at4(), { ok: true });
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(withX({}, { availableModels: ['gpt-4'] })));
    const control = await at4();
    expectSettings(control, { faults: sixNone(control) });
  });
}

test('Settings: a settings.json whose JSON is no object (an array [], a number 7, a string "text", null) (B3) gives the one fault line that names settings.json and says JSON, no availableModels line, exit code 1', async () => {
  const w = await shared();
  for (const text of ['[]', '7', '"text"', 'null']) {
    expectUnreadableFile(`${B3_LABEL} (the file holds ${text}, JSON that is no object)`, await runSettings(w, text), { says: /JSON/ });
  }
});

test('Settings: with CLAUDE_CONFIG_DIR not set, a .claude/settings.json under the home folder that is not JSON (B3) gives the one fault line that names settings.json and says it is not JSON, exit code 1', async () => {
  const w = await makeWorld();
  mkdirSync(join(w.home, '.claude'));
  writeFileSync(join(w.home, '.claude', 'settings.json'), 'this is no json {');
  expectUnreadableFile(`${B3_LABEL} (the file is .claude/settings.json under the home folder, CLAUDE_CONFIG_DIR not set)`, await run(w, [], { env: envOf(w) }));
});

// -- several problems, and the other checks ---------------------------------------------------------------------------------------

test('Settings: three problems at once (lead_model gpt-4, helper_effort huge, close_minutes ten) give three fault lines, one per problem, no "ok Settings", exit code 1', async () => {
  const w = await shared();
  const r = await runSettings(w, withX({ lead_model: 'gpt-4', helper_effort: 'huge', close_minutes: 'ten' }));
  expectSettings(r, {
    faults: [
      fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable'),
      fault('helper_effort = "huge" is not low, medium, high, xhigh or max'),
      fault(`close_minutes = "ten" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`),
    ],
  });
});

test('Settings: the lines of the other three checks are as today ("ok Hook scripts", "ok Agent files", "ok State folder", nothing more) whether Settings gives ok or a fault, and with faults in two of them (hooks.json missing, an agent file changed) they are the same with either', async () => {
  const TODAY = ['ok Hook scripts', 'ok Agent files', 'ok State folder'];
  const w = await makeWorld();
  const good = withX({ lead_model: 'sonnet' });
  const bad = withX({ lead_model: 'gpt-4' });
  const badLine = fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable');
  const cleanRun = await runSettings(w, good);
  const badRun = await runSettings(w, bad);
  expectSettings(cleanRun, { ok: true });
  expectSettings(badRun, { faults: [badLine] });
  assert.deepEqual(settingsLines(cleanRun.stdout).other, TODAY, `the lines of the other checks, Settings ok\n${show(cleanRun)}`);
  assert.deepEqual(settingsLines(badRun.stdout).other, TODAY, `the lines of the other checks, Settings with a fault\n${show(badRun)}`);
  rmSync(at(w, 'hooks/hooks.json'));
  changeOneByte(at(w, AGENT('designer')));
  const mixClean = await runSettings(w, good);
  const mixBad = await runSettings(w, bad);
  expectSettings(mixClean, { ok: true }, { hooks: 1, agents: 1 });
  expectSettings(mixBad, { faults: [badLine] }, { hooks: 1, agents: 1 });
  assert.deepEqual(settingsLines(mixBad.stdout).other, settingsLines(mixClean.stdout).other, 'the lines of the other checks do not depend on the Settings lines');
});

test('Settings: a fault of Settings and a fault of State folder (the folder under a file) at once give both lines and exit code 1; ok Hook scripts and ok Agent files stay', async () => {
  const w = await makeWorld();
  const blocker = join(w.tmp, 'a-file');
  writeFileSync(blocker, 'a file, not a folder');
  const r = await runSettings(w, withX({ lead_effort: 'huge' }), { env: { PLAN_FILE_STATE_DIR: join(blocker, 'state') } });
  expectSettings(r, { faults: [fault('lead_effort = "huge" is not low, medium, high, xhigh or max')] }, { state: 1 });
});

test('Settings: a run changes no file and makes none, with a fault (a bad lead_model in the config folder) and with none: the install, the home, the config folder, the state folder and TEMP keep their bytes and their times', async () => {
  const w = await makeWorld();
  const goodDir = configDir(w, withX({ lead_model: 'sonnet' }));
  const badDir = configDir(w, withX({ lead_model: 'gpt-4', close_minutes: 'ten' }));
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  const good = await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: goodDir }), process: true });
  const bad = await run(w, [], { env: envOf(w, { CLAUDE_CONFIG_DIR: badDir }), process: true });
  expectSettings(good, { ok: true });
  expectSettings(bad, {
    faults: [
      fault('lead_model = "gpt-4" is not opus, sonnet, haiku or fable'),
      fault(`close_minutes = "ten" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`),
    ],
  });
  assert.deepEqual(diffSnapshots(before, snapshot(w.tmp)), { added: [], removed: [], changed: [] });
});

describe('doctor.mjs', { concurrency: CONCURRENCY }, () => {
  for (const { name, fn } of cases) nodeTest(name, fn);
});
