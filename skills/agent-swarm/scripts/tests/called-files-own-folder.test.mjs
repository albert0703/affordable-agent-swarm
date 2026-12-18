// Tests of the two changes of ../called-files.mjs made for the Claude Code plugin (the plugin design of the plan folder, "The changes of
// `S\scripts\called-files.mjs`"; spec M1 and M3):
//   1. Its own skill folder first: the folder above the script's folder, when it holds SKILL.md, is the first place the script takes
//      the skill from, before the skills folders of the project and of the home.
//   2. SubagentStart: the `agent_type` it takes is `agent-swarm:agent-swarm-<type>` (the plugin's name and a colon in front) and
//      `agent-swarm-<type>`; a type with another name in front of the colon is not taken.
// Every run has a DSH_HOME, a HOME and a working folder of the test's own, so that no result depends on a skill installed on the PC
// that runs the tests. A test whose name starts `O` is about change 1, a test whose name starts `A` is about change 2.
// How the cases reach the hook: called-files.mjs exports no function (it runs at import). A case that checks what the hook decides sends its
// payload to a process started with `--batch` (one JSON payload per stdin line, one line out per payload, the same `render` as the stdin form),
// which answers many cases; a case of the CLI (`--print`) runs the script once. The cases run at the same time (the suite below).
// A script with its SKILL.md in the parent folder (OWN_SCRIPT) takes the skill from there before any home, so what it prints does not depend on
// the home, and it runs as the main module of a worker thread (no node start; a worker's os.homedir() is the real one, whatever its HOME). The
// other scripts read the HOME and DSH_HOME folders: they run as processes with the HOME of the case. W1 shows that the stdin form prints what
// the --batch form prints, and W2 that a worker and a process print the same.
// Run: node --test scripts\tests\called-files-own-folder.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (the files beside it are copied with it).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOOK = process.env.CALLED_FILES_HOOK ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'called-files.mjs');
const SKILL = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const PLAN_TYPES = ['lead', 'designer'];
// Cases run at once, and --batch processes per script and environment.
const CONCURRENCY = 40;
const MAX_SERVERS = 2;

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-own-folder-')));
after(async () => {
  await closeServers();
  rmSync(root, { recursive: true, force: true });
});
const folder = (...parts) => { const dir = join(root, ...parts); mkdirSync(dir, { recursive: true }); return dir; };

/** The hook as `dir\called-files.mjs` with the files beside it (the names in `skip` left out), and a stub plan-make.mjs when the hook has none beside it. Returns the script's path. */
function putScripts(dir, skip = []) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dirname(HOOK), { withFileTypes: true })) {
    if (entry.isFile() && !skip.includes(entry.name)) copyFileSync(join(dirname(HOOK), entry.name), join(dir, entry.name));
  }
  copyFileSync(HOOK, join(dir, 'called-files.mjs'));
  if (!existsSync(join(dir, 'plan-make.mjs'))) writeFileSync(join(dir, 'plan-make.mjs'), '// stub\n');
  return join(dir, 'called-files.mjs');
}
/** SKILL.md and references\called.md and references\<type>.md in `dir`. */
function putSkill(dir) {
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${SKILL}\n---\n`);
  for (const file of ['called', ...TYPES]) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  return dir;
}

const EMPTY_DSH = folder('empty-dsh-home');   // a DSH_HOME with no skill in it
const EMPTY_HOME = folder('empty-home');      // a HOME with no skill in it
const PROJECT = folder('project');            // the working folder of every run: no skills folder in it
// The skill folder of a copy, named as no installed skill is; its script sits in its scripts\ folder.
const OWN_DIR = putSkill(folder('own', 'skill-copy-7'));
const OWN_SCRIPT = putScripts(join(OWN_DIR, 'scripts'));
// A DSH_HOME and a HOME that each hold a skill, with paths that differ from the copy's.
const DSH_WITH_SKILL = folder('dsh-with-skill');
const DSH_SKILL_DIR = putSkill(join(DSH_WITH_SKILL, 'skills', SKILL));
const HOME_WITH_DSH_SKILL = folder('home-with-dsh-skill');
const HOME_DSH_SKILL_DIR = putSkill(join(HOME_WITH_DSH_SKILL, '.dsh', 'skills', SKILL));
const HOME_WITH_CLAUDE_SKILL = folder('home-with-claude-skill');
const HOME_CLAUDE_SKILL_DIR = putSkill(join(HOME_WITH_CLAUDE_SKILL, '.claude', 'skills', SKILL));
// Scripts whose parent folder holds no SKILL.md: beside nothing, with SKILL.md in the scripts folder itself, and with SKILL.md two folders above.
const LOOSE_SCRIPT = putScripts(folder('loose', 'scripts'));
const SKILL_IN_SCRIPTS_DIR = putSkill(folder('skill-in-scripts', 'scripts'));
const SKILL_IN_SCRIPTS_SCRIPT = putScripts(SKILL_IN_SCRIPTS_DIR);
const TWO_UP_DIR = putSkill(folder('two-up'));
const TWO_UP_SCRIPT = putScripts(folder('two-up', 'mid', 'scripts'));

// ---- calls ----------------------------------------------------------------------------------------------------------
/**
 * The environment of a run: the PC's own, with DSH_HOME, HOME and USERPROFILE as the test says (a DSH_HOME left out is unset), and
 * PLAN_FILE_CLOCK=node (the local time of a new plan is node's: no powershell.exe is started to read it).
 */
function envOf({ dshHome, home = EMPTY_HOME } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!['DSH_HOME', 'HOME', 'USERPROFILE'].includes(key.toUpperCase())) env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  env.PLAN_FILE_CLOCK = 'node';
  if (dshHome !== undefined) env.DSH_HOME = dshHome;
  return env;
}
/** Whether the script runs as a worker: its answer does not depend on the home (see the head of this file). */
const inWorker = script => script === OWN_SCRIPT;

/** One run of `node <script> <args>` as a process, in the working folder PROJECT: { status, stdout, stderr }; `input` goes to stdin. */
const spawnRun = (script, args, { input, env }) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { cwd: PROJECT, env, windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', () => {});
  child.on('error', reject);
  child.on('close', status => resolve({ status, stdout, stderr }));
  child.stdin.end(input);
});
/**
 * One run of `script` as the main module of a worker, the file as it is (M7): `args` are in process.argv, `env` is process.env, the exit code is
 * the worker's. { status, stdout, stderr, error }: `error` is the error of a script that threw out of its load (a worker has no stderr line for it).
 * A worker has no stdin and the working folder of this process, and `--print` takes its working folder from `--cwd`: the callers give `--cwd PROJECT`.
 */
const workerRun = (script, args, { env }) => new Promise(resolve => {
  const worker = new Worker(pathToFileURL(script), { argv: args, env, stdout: true, stderr: true });
  let stdout = '';
  let stderr = '';
  let error;
  const ended = [worker.stdout, worker.stderr].map(stream => new Promise(done => stream.on('end', done)));
  worker.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  worker.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  worker.on('error', e => { error = e; });
  worker.on('exit', status => Promise.all(ended).then(() => resolve({ status, stdout, stderr, error })));
});
/** `--print` as the case runs it: a worker with `--cwd PROJECT` or a process in PROJECT, by `inWorker`. */
const printRun = (script, args, options) => (inWorker(script)
  ? workerRun(script, ['--print', ...args, '--cwd', PROJECT], { env: envOf(options) })
  : spawnRun(script, ['--print', ...args], { env: envOf(options) }));
/** CLI form: the text `--print` prints, without a final line break. */
async function cli(script, args, options) {
  const r = await printRun(script, args, options);
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr} ${r.error?.stack ?? ''}`);
  return r.stdout.replace(/\r?\n$/, '');
}

// A --batch process (or worker, `inWorker`): one payload per stdin line, the answer of each (the JSON string of what the stdin form prints, '' for
// nothing) on one stdout line, in the order the lines came. A script and an environment have up to MAX_SERVERS of them; a payload goes to an idle one,
// else to a new one while there are fewer than MAX_SERVERS, else to the one with the fewest payloads waiting.
const pools = new Map();
function startServer(script, env) {
  const worker = inWorker(script);
  const unit = worker
    ? new Worker(pathToFileURL(script), { argv: ['--batch'], env, stdin: true, stdout: true, stderr: true })
    : spawn(process.execPath, [script, '--batch'], { cwd: PROJECT, env, windowsHide: true });
  const server = { unit, pending: [], buffer: '', stderr: '' };
  unit.stdout.setEncoding('utf8').on('data', chunk => {
    server.buffer += chunk;
    for (let at = server.buffer.indexOf('\n'); at >= 0; at = server.buffer.indexOf('\n')) {
      const line = server.buffer.slice(0, at);
      server.buffer = server.buffer.slice(at + 1);
      server.pending.shift()?.resolve(JSON.parse(line));
    }
  });
  unit.stderr.setEncoding('utf8').on('data', chunk => { server.stderr += chunk; });
  unit.stdin.on('error', () => {});
  const fail = error => { for (const p of server.pending.splice(0)) p.reject(error); };
  unit.on('error', fail);
  server.exited = new Promise(resolve => unit.on(worker ? 'exit' : 'close', status => {
    fail(new Error(`the hook (--batch) exited ${status} with answers owing: ${server.stderr}`));
    resolve({ status, stderr: server.stderr });
  }));
  return server;
}
/** What the stdin form of `script` prints for `payload` ('' for nothing), asked of a --batch process. */
function hookOut(script, payload, options) {
  const key = `${script}\n${JSON.stringify(options ?? {})}`;
  const pool = pools.get(key) ?? [];
  pools.set(key, pool);
  let server = pool.find(s => s.pending.length === 0);
  if (!server && pool.length < MAX_SERVERS) { server = startServer(script, envOf(options)); pool.push(server); }
  server ??= pool.reduce((best, s) => (s.pending.length < best.pending.length ? s : best));
  return new Promise((resolve, reject) => {
    server.pending.push({ resolve, reject });
    server.unit.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}
/** Ends every --batch process (its stdin) and returns how each exited. */
async function closeServers() {
  const all = [...pools.values()].flat();
  pools.clear();
  for (const server of all) server.unit.stdin.end();
  const timer = setTimeout(() => { for (const server of all) (server.unit.terminate ?? server.unit.kill).call(server.unit); }, 20_000);
  const exits = await Promise.all(all.map(server => server.exited));
  clearTimeout(timer);
  return exits;
}
const dispatchOf = type => `${SKILL}: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;
/** stdin form: the parsed output of one hook run on `payload`; the output is '' when the hook prints none. */
async function hookJson(script, payload, options) {
  const out = await hookOut(script, payload, options);
  assert.notEqual(out, '', `the hook printed no output for ${JSON.stringify(payload)}`);
  return JSON.parse(out);
}

/** The UserPromptSubmit text of `type` that the stdin form of `script` gives (asked of a --batch process): one process answers many types. */
const orderOf = async (script, type, options) => (await hookJson(script, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf(type), cwd: PROJECT }, options)).hookSpecificOutput.additionalContext;

// ---- expected texts -------------------------------------------------------------------------------------------------
const PLAN_STEP = /^1\. Make your plan, PLAN\.md: node ".*plan-make\.mjs"( --id \S+)?, run in the folder your dispatch names for it, else in your working folder\. The spec of a step is a file SPEC-<id>\.md beside it, by the template the plan names\.$/;

/** The UserPromptSubmit text of `type` for the skill folder `dir`, as the existing tests of K1 check it. */
function assertOrder(text, type, dir, what = type) {
  const article = /^[aeiou]/.test(type) ? 'an' : 'a';
  const [first, ...rest] = text.split('\n');
  assert.equal(first, `${SKILL}: you are ${article} ${type}. Before your first act on the Task, in this order:`, what);
  const planned = PLAN_TYPES.includes(type);
  if (planned) assert.match(rest.shift(), PLAN_STEP, what);
  const offset = planned ? 2 : 1;
  const expected = [`${offset}. Read ${join(dir, 'references', 'called.md')}`, `${offset + 1}. Read ${join(dir, 'references', `${type}.md`)}`];
  if (type === 'lead') expected.push(`${offset + 2}. Load the skill agent-swarm.`);
  if (type === 'designer') expected.push('Before you call an agent, load the skill agent-swarm.');
  assert.deepEqual(rest, expected, what);
}
/** The text of `--print <type> --compacted` for the skill folder `dir`. */
function compactedText(type, dir) {
  const lines = [
    `${SKILL}: a compaction removed your type's files from your context. Before your next act, in this order:`,
    `1. Read ${join(dir, 'references', 'called.md')}`,
    `2. Read ${join(dir, 'references', `${type}.md`)}`,
  ];
  if (type === 'lead') lines.push('3. Load the skill agent-swarm.');
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}

describe('called-files.mjs skill folder and agent_type', { concurrency: CONCURRENCY }, () => {
// ---- the way the cases reach the hook -------------------------------------------------------------------------------------
test('W1 the stdin form of the hook (a process) prints what its --batch form prints, for a UserPromptSubmit text, a SubagentStart text and no byte, with the copy\'s script and a loose script; the stdin form exits 0', async () => {
  const options = { dshHome: DSH_WITH_SKILL };
  const payloads = [
    [OWN_SCRIPT, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf('designer'), cwd: PROJECT }],
    [LOOSE_SCRIPT, startPayload('agent-swarm:agent-swarm-investigator', 'a1b2c3d4e5f607182')],
    [LOOSE_SCRIPT, startPayload('other:agent-swarm-lead', 'a1b2c3d4e5f607183')],
  ];
  const viaStdin = await Promise.all(payloads.map(async ([script, payload]) => {
    const r = await spawnRun(script, [], { input: JSON.stringify(payload), env: envOf(options) });
    assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
    return r.stdout;
  }));
  for (const [index, [script, payload]] of payloads.entries()) {
    assert.equal(await hookOut(script, payload, options), viaStdin[index], `${payload.hook_event_name} ${payload.agent_type ?? payload.prompt}`);
  }
  for (const index of [0, 1]) assert.notEqual(viaStdin[index], '', `control: payload ${index} gives a text`);
  assert.equal(viaStdin[2], '', 'control: another name in front of the colon gives no byte');
});

test('W2 a worker runs the script as a process does: `--print lead` (a text, exit 0), `--print wizard` (no byte, exit 0) and a copy of the hook without plan-lib.mjs (exit not 0) give the same stdout, stderr and exit code both ways, and the same load error for the third', async () => {
  const noLib = putScripts(join(OWN_DIR, 'no-lib-scripts'), ['plan-lib.mjs']);
  const cases = [['lead', OWN_SCRIPT], ['wizard', OWN_SCRIPT], ['lead', noLib]];
  const env = envOf({ dshHome: EMPTY_DSH });
  await Promise.all(cases.map(async ([type, script]) => {
    const [asProcess, asWorker] = await Promise.all([
      spawnRun(script, ['--print', type], { env }),
      workerRun(script, ['--print', type, '--cwd', PROJECT], { env }),
    ]);
    const what = `--print ${type}, ${script === noLib ? 'no plan-lib.mjs' : 'the copy'}`;
    assert.equal(asWorker.status, asProcess.status, `${what}: exit code`);
    assert.equal(asWorker.stdout, asProcess.stdout, `${what}: stdout`);
    if (script === noLib) {
      // the load error: a process prints it on stderr, a worker gives it to its parent (the 'error' event); both name the same code
      assert.notEqual(asProcess.status, 0, `${what}: exits other than 0`);
      assert.match(asProcess.stderr, /ERR_MODULE_NOT_FOUND/, `${what}: the process names the missing module`);
      assert.equal(asWorker.error?.code, 'ERR_MODULE_NOT_FOUND', `${what}: the worker names the missing module`);
    } else {
      assert.equal(asWorker.stderr, asProcess.stderr, `${what}: stderr`);
      assert.equal(asProcess.status, 0, `${what}: exits 0`);
    }
  }));
  assert.notEqual((await spawnRun(OWN_SCRIPT, ['--print', 'lead'], { env })).stdout, '', 'control: a text is printed');
});

// ---- change 1: the script's own skill folder first ---------------------------------------------------------------------
for (const type of TYPES) {
  test(`O1 a copy of the skill's folder (named skill-copy-7), DSH_HOME at an empty folder and an empty home: --print ${type} prints the order with the copy's own paths`, async () => {
    assertOrder(await cli(OWN_SCRIPT, [type], { dshHome: EMPTY_DSH }), type, OWN_DIR);
  });
}

test('O2 the same copy, DSH_HOME unset: --print <type> and --print <type> --compacted print the order with the copy\'s paths', async () => {
  await Promise.all(['lead', 'investigator'].map(async type => {
    assertOrder(await cli(OWN_SCRIPT, [type]), type, OWN_DIR, `${type}, --print`);
    assert.equal(await cli(OWN_SCRIPT, [type, '--compacted']), compactedText(type, OWN_DIR), `${type}, --compacted`);
  }));
});

test('O3 the same copy: the hook\'s stdin forms (UserPromptSubmit and Compacted) give the order with the copy\'s paths', async () => {
  await Promise.all(['designer', 'reviewer'].map(async type => {
    const ups = await hookJson(OWN_SCRIPT, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf(type), cwd: PROJECT }, { dshHome: EMPTY_DSH });
    assert.equal(ups.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assertOrder(ups.hookSpecificOutput.additionalContext, type, OWN_DIR, `${type}, UserPromptSubmit`);
    const compacted = await hookJson(OWN_SCRIPT, { hook_event_name: 'Compacted', prompt: dispatchOf(type), cwd: PROJECT }, { dshHome: EMPTY_DSH });
    assert.deepEqual(compacted, { hookSpecificOutput: { hookEventName: 'Compacted', additionalContext: compactedText(type, OWN_DIR) } }, `${type}, Compacted`);
  }));
});

test('O4 a skill under DSH_HOME and the copy: the order has the copy\'s paths and none of DSH_HOME\'s (control: a script with no skill folder above it reads the DSH_HOME skill)', async () => {
  await Promise.all(['lead', 'investigator'].map(async type => {
    assertOrder(await orderOf(LOOSE_SCRIPT, type, { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR, `control, ${type}`);
    const text = await cli(OWN_SCRIPT, [type], { dshHome: DSH_WITH_SKILL });
    assertOrder(text, type, OWN_DIR, type);
    assert.ok(!text.includes(DSH_WITH_SKILL), `a path of DSH_HOME is in the order:\n${text}`);
  }));
  // the stdin form takes the same place
  const out = await hookJson(OWN_SCRIPT, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf('investigator'), cwd: PROJECT }, { dshHome: DSH_WITH_SKILL });
  assertOrder(out.hookSpecificOutput.additionalContext, 'investigator', OWN_DIR, 'stdin form');
});

test('O5 a skill in the home\'s ~\\.dsh\\skills (DSH_HOME unset) and the copy: the copy\'s paths (control: a script with no skill folder above it reads the home\'s skill)', async () => {
  assertOrder(await cli(LOOSE_SCRIPT, ['investigator'], { home: HOME_WITH_DSH_SKILL }), 'investigator', HOME_DSH_SKILL_DIR, 'control');
  const text = await cli(OWN_SCRIPT, ['investigator'], { home: HOME_WITH_DSH_SKILL });
  assertOrder(text, 'investigator', OWN_DIR);
  assert.ok(!text.includes(HOME_WITH_DSH_SKILL), `a path of the home is in the order:\n${text}`);
});

test('O6 a skill in the home\'s ~\\.claude\\skills (DSH_HOME unset) and the copy: the copy\'s paths (control: a script with no skill folder above it reads the home\'s skill)', async () => {
  assertOrder(await cli(LOOSE_SCRIPT, ['investigator'], { home: HOME_WITH_CLAUDE_SKILL }), 'investigator', HOME_CLAUDE_SKILL_DIR, 'control');
  const text = await cli(OWN_SCRIPT, ['investigator'], { home: HOME_WITH_CLAUDE_SKILL });
  assertOrder(text, 'investigator', OWN_DIR);
  assert.ok(!text.includes(HOME_WITH_CLAUDE_SKILL), `a path of the home is in the order:\n${text}`);
});

test('O7 a script whose parent folder holds no SKILL.md finds the skill in DSH_HOME, as before the change', async () => {
  // the seven types through the stdin form (one process answers them), and --print for one
  await Promise.all(TYPES.map(async type => assertOrder(await orderOf(LOOSE_SCRIPT, type, { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR)));
  assertOrder(await cli(LOOSE_SCRIPT, ['investigator'], { dshHome: DSH_WITH_SKILL }), 'investigator', DSH_SKILL_DIR, '--print');
  const out = await hookJson(LOOSE_SCRIPT, { hook_event_name: 'Compacted', prompt: dispatchOf('helper'), cwd: PROJECT }, { dshHome: DSH_WITH_SKILL });
  assert.equal(out.hookSpecificOutput.additionalContext, compactedText('helper', DSH_SKILL_DIR));
});

test('O8 a SKILL.md in the script\'s own folder (the parent holds none) is not the skill folder: the order is the DSH_HOME skill\'s', async () => {
  assert.ok(existsSync(join(SKILL_IN_SCRIPTS_DIR, 'SKILL.md')) && !existsSync(join(dirname(SKILL_IN_SCRIPTS_DIR), 'SKILL.md')), 'the fixture: SKILL.md in the scripts folder, none above it');
  // assertOrder compares the Read lines whole; the plan line of a lead names plan-make.mjs beside the script, so a path of the scripts folder is no fault there
  await Promise.all(['lead', 'investigator'].map(async type => assertOrder(await orderOf(SKILL_IN_SCRIPTS_SCRIPT, type, { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR)));
});

test('O9 a SKILL.md two folders above the script (the parent holds none) is not the skill folder: the order is the DSH_HOME skill\'s', async () => {
  assert.ok(existsSync(join(TWO_UP_DIR, 'SKILL.md')) && !existsSync(join(TWO_UP_DIR, 'mid', 'SKILL.md')), 'the fixture: SKILL.md two folders above the script, none in its parent');
  await Promise.all(['lead', 'investigator'].map(async type => assertOrder(await orderOf(TWO_UP_SCRIPT, type, { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR)));
});

// ---- change 2: SubagentStart takes `agent-swarm:agent-swarm-<type>` --------------------------------------------------------
// The payload of a SubagentStart of Claude Code 2.1.325 (a run of the trial plugin; the paths are made neutral).
const startPayload = (agentType, agentId) => ({
  session_id: 'c0c0c009-0000-4000-8000-000000000009',
  transcript_path: join(root, '.claude', 'projects', 'project', 'c0c0c009-0000-4000-8000-000000000009.jsonl'),
  cwd: PROJECT,
  prompt_id: 'c0c0c010-0000-4000-8000-000000000010',
  agent_id: agentId,
  agent_type: agentType,
  hook_event_name: 'SubagentStart',
});
/** The raw stdout of the hook on a SubagentStart of `agentType`; '' when it prints none. */
const startOut = (agentType, agentId) => hookOut(LOOSE_SCRIPT, startPayload(agentType, agentId), { dshHome: DSH_WITH_SKILL });
// What the hook prints at SubagentStart for each of the seven types (lines 1 to 4 of M18, the hooks design) is held in
// called-files-start.test.mjs, which also holds the `agent-swarm:agent-swarm-<type>` and `agent-swarm-<type>` forms and the five
// types with no plan. Here only which `agent_type` the hook takes is held: a control must see an answer, and an answer of either
// text (the old plan command, M18's lines) names the agent's id.
/** The output is a SubagentStart answer of the hook whose text names the agent's id. */
function assertStartAnswer(out, agentId, what) {
  assert.notEqual(out, '', `${what}: the hook printed no output`);
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed), ['hookSpecificOutput'], what);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SubagentStart', what);
  const text = parsed.hookSpecificOutput.additionalContext;
  assert.equal(typeof text, 'string', what);
  assert.ok(text.includes(agentId), `${what}: the text does not name the agent id ${agentId}:\n${text}`);
}
const AGENT_IDS = { lead: 'a0000000000000005', designer: 'a0f9e8d7c6b5a4938', other: 'a1b2c3d4e5f607182' };

test('A6 SubagentStart with another name in front of the colon, or none of the skill\'s agents, gives no line: other:agent-swarm-lead, other:agent-swarm-designer, affordable-agent-swarm:agent-swarm-lead, general-purpose', async () => {
  assertStartAnswer(await startOut('agent-swarm-lead', AGENT_IDS.lead), AGENT_IDS.lead, 'control: the lead');
  assertStartAnswer(await startOut('agent-swarm-designer', AGENT_IDS.designer), AGENT_IDS.designer, 'control: the designer');
  for (const agentType of ['other:agent-swarm-lead', 'other:agent-swarm-designer', 'affordable-agent-swarm:agent-swarm-lead', 'general-purpose']) {
    assert.equal(await startOut(agentType, AGENT_IDS.other), '', agentType);
  }
});
});

// It stands after the suite above (a test at this level starts when the one before it, the suite, has ended) and ends the --batch processes, which the cases
// above asked for the text of the stdin form: each exits 0 with nothing on stderr, as the exit code of every run was held before.
test('Z1 every --batch worker or process of the cases above exited 0 with nothing on stderr', async () => {
  const exits = await closeServers();
  assert.ok(exits.length > 0, 'the --batch processes ran');
  for (const exit of exits) assert.deepEqual(exit, { status: 0, stderr: '' });
});
