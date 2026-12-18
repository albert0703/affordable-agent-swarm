// Tests for the event `Compacted` of ../called-files.mjs (step 28; spec section 1): after a compaction a called
// session gets its type's reading order again. A test sends one hook payload (stdin JSON, or the CLI `--print`) to a
// copy of the hook that sits in a scratch folder beside a stub plan-make.mjs, with DSH_HOME pointing at a scratch skill
// folder, so the expected full paths are the scratch ones and no file under the real ~/.dsh is read.
// How the cases reach the hook: called-files.mjs exports no function (it runs at import), so it runs unmodified as the main module of a
// worker thread (no node start). A case that checks what the hook decides sends its payload to a worker started with `--batch` (one JSON
// payload per stdin line, one line out per payload, the same `render` as the stdin form): one worker answers the cases of a DSH_HOME. A
// case of the CLI (`--print`) runs the script as a worker of its own. The cases run at the same time (the suite below). A worker has the
// environment of the case in process.env, and so has the hook's `homedir()` of a process only: a worker's os.homedir() is the real one, as
// the HOME of these runs is (the PC's own); I1 sets a HOME of its own and stays a process. W1 shows that the stdin form (a process) prints
// what the --batch form prints; W2 that a worker and a process print the same.
// Run: node --test tests\called-files-compacted.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (used for the run on the copy before the change).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOOK = process.env.CALLED_FILES_HOOK ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'called-files.mjs');
const SKILL = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
// Cases run at once, and --batch workers per DSH_HOME.
const CONCURRENCY = 40;
const MAX_SERVERS = 1;

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-compacted-')));
after(async () => {
  await closeServers();
  rmSync(root, { recursive: true, force: true });
});

// The hook under test, copied under the name called-files.mjs with the .mjs files beside it, and a stub plan-make.mjs when
// there is none: UserPromptSubmit prints the plan step of lead and designer when plan-make.mjs sits beside the hook,
// so with the stub the `Compacted` text for those two types is checked against a hook that does print a plan step elsewhere.
/** The hook as `dir\called-files.mjs` with the .mjs files beside it (the names in `skip` left out) and a stub plan-make.mjs when there is none. */
function putHook(dir, skip = []) {
  mkdirSync(dir);
  for (const name of readdirSync(dirname(HOOK))) {
    if (name.endsWith('.mjs') && !skip.includes(name)) copyFileSync(join(dirname(HOOK), name), join(dir, name));
  }
  copyFileSync(HOOK, join(dir, 'called-files.mjs'));
  if (!existsSync(join(dir, 'plan-make.mjs'))) writeFileSync(join(dir, 'plan-make.mjs'), '// stub\n');
  return join(dir, 'called-files.mjs');
}
const HOOK_COPY = putHook(join(root, 'hook'));

/** A DSH_HOME with the skill folder; `omit` names reference files (without .md) left out, `noSkill` leaves the folder out. */
function makeHome(name, { omit = [], noSkill = false } = {}) {
  const home = join(root, name);
  mkdirSync(home, { recursive: true });
  if (noSkill) return home;
  const dir = join(home, 'skills', SKILL);
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${SKILL}\n---\n`);
  for (const file of ['called', ...TYPES]) {
    if (!omit.includes(file)) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  }
  return home;
}
const FULL = makeHome('full');
const EMPTY_DIR = join(root, 'empty-cwd');
mkdirSync(EMPTY_DIR);

// ---- calls ----------------------------------------------------------------------------------------------------------
const envOf = home => ({ ...process.env, DSH_HOME: home });

/** One run of `node <script> <args>` as a process: { status, stdout, stderr }; `input` goes to stdin. */
const spawnRun = (script, args, { input, env }) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { env, windowsHide: true });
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
 * It has no stdin and the working folder of this process.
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

// A --batch worker: one payload per stdin line, the answer of each (the JSON string of what the stdin form prints, '' for nothing) on one stdout line,
// in the order the lines came. A DSH_HOME has up to MAX_SERVERS of them; a payload goes to an idle one, else to a new one while there are fewer than
// MAX_SERVERS, else to the one with the fewest payloads waiting.
const pools = new Map();
function startServer(env) {
  const worker = new Worker(pathToFileURL(HOOK_COPY), { argv: ['--batch'], env, stdin: true, stdout: true, stderr: true });
  const server = { worker, pending: [], buffer: '', stderr: '' };
  worker.stdout.setEncoding('utf8').on('data', chunk => {
    server.buffer += chunk;
    for (let at = server.buffer.indexOf('\n'); at >= 0; at = server.buffer.indexOf('\n')) {
      const line = server.buffer.slice(0, at);
      server.buffer = server.buffer.slice(at + 1);
      server.pending.shift()?.resolve(JSON.parse(line));
    }
  });
  worker.stderr.setEncoding('utf8').on('data', chunk => { server.stderr += chunk; });
  const fail = error => { for (const p of server.pending.splice(0)) p.reject(error); };
  worker.on('error', fail);
  server.exited = new Promise(resolve => worker.on('exit', status => {
    fail(new Error(`the hook (--batch) exited ${status} with answers owing: ${server.stderr}`));
    resolve({ status, stderr: server.stderr });
  }));
  return server;
}
/** What the stdin form of the hook prints for `payload` (a string, '' for nothing), asked of a --batch worker of `home`. */
function hookOf(payload, home) {
  const pool = pools.get(home) ?? [];
  pools.set(home, pool);
  let server = pool.find(s => s.pending.length === 0);
  if (!server && pool.length < MAX_SERVERS) { server = startServer(envOf(home)); pool.push(server); }
  server ??= pool.reduce((best, s) => (s.pending.length < best.pending.length ? s : best));
  return new Promise((resolve, reject) => {
    server.pending.push({ resolve, reject });
    server.worker.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}
/** Ends every --batch worker (its stdin) and returns how each exited. */
async function closeServers() {
  const all = [...pools.values()].flat();
  pools.clear();
  for (const server of all) server.worker.stdin.end();
  const timer = setTimeout(() => { for (const server of all) server.worker.terminate(); }, 20_000);
  const exits = await Promise.all(all.map(server => server.exited));
  clearTimeout(timer);
  return exits;
}

/** stdin form: the raw stdout of one hook run (asked of a --batch worker). */
const hookOut = (event, prompt, { home = FULL, cwd = '' } = {}) => hookOf({ hook_event_name: event, prompt, cwd }, home);
const compactedOut = (prompt, options) => hookOut('Compacted', prompt, options);
/** The parsed output of a run; a run that printed no output fails here. */
function json(out) {
  assert.notEqual(out, '', 'the hook printed no output');
  return JSON.parse(out);
}
/** The additionalContext of a run, '' when the hook printed no output. */
function context(out, event) {
  if (out === '') return '';
  const parsed = JSON.parse(out);
  assert.deepEqual(parsed, { hookSpecificOutput: { hookEventName: event, additionalContext: parsed.hookSpecificOutput?.additionalContext } });
  assert.equal(typeof parsed.hookSpecificOutput.additionalContext, 'string');
  return parsed.hookSpecificOutput.additionalContext;
}
/** CLI form: the text printed by `--print`, without a final line break (a worker). */
async function cli(args, home = FULL) {
  const r = await workerRun(HOOK_COPY, ['--print', ...args], { env: envOf(home) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr} ${r.error?.stack ?? ''}`);
  return r.stdout.replace(/\r?\n$/, '');
}

// ---- expected texts -------------------------------------------------------------------------------------------------
const refs = home => join(home, 'skills', SKILL, 'references');
const PLAIN_PRE = `${SKILL}: `;
// The trial prefix is what UserPromptSubmit puts before `you are a lead.` for `trial lead` (`<pre>` of textFor).
const trialUps = context(await hookOut('UserPromptSubmit', `${SKILL}: trial lead`), 'UserPromptSubmit');
const TRIAL_PRE = trialUps.slice(0, trialUps.indexOf('you are a lead.'));

/** The text of spec section 1 for `type`; `pre` is PLAIN_PRE, or TRIAL_PRE for a trial. */
function expectedText(type, { home = FULL, pre = PLAIN_PRE } = {}) {
  const called = join(refs(home), 'called.md');
  const file = join(refs(home), `${type}.md`);
  const lines = [`${pre}a compaction removed your type's files from your context. Before your next act, in this order:`, `1. Read ${called}`, `2. Read ${file}`];
  if (type === 'lead') lines.push('3. Load the skill agent-swarm.');
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}
const wrap = text => ({ hookSpecificOutput: { hookEventName: 'Compacted', additionalContext: text } });
const dispatchOf = (type, rest = '\nModel: sonnet-5.5\nEffort: high\nTask: do the thing') => `${SKILL}: ${type}${rest}`;

describe('called-files.mjs event Compacted', { concurrency: CONCURRENCY }, () => {
test('K0 the harness is sound: the trial prefix names a trial, and the scratch tree gives UserPromptSubmit a plan step for lead', async () => {
  assert.ok(TRIAL_PRE.startsWith(PLAIN_PRE) && TRIAL_PRE.length > PLAIN_PRE.length && /trial/.test(TRIAL_PRE), `trial prefix: ${JSON.stringify(TRIAL_PRE)}`);
  assert.match(context(await hookOut('UserPromptSubmit', dispatchOf('lead')), 'UserPromptSubmit'), /plan-make\.mjs/);
});

// ---- the way the cases reach the hook -------------------------------------------------------------------------------
test('W1 the stdin form of the hook (a process) prints what its --batch form (a worker) prints, for a Compacted text, a UserPromptSubmit text, a trial text and no byte; the stdin form exits 0', async () => {
  const payloads = [
    { hook_event_name: 'Compacted', prompt: dispatchOf('lead'), cwd: '' },
    { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf('designer'), cwd: EMPTY_DIR },
    { hook_event_name: 'Compacted', prompt: `${SKILL}: trial investigator\nTask: a trial`, cwd: '' },
    { hook_event_name: 'Compacted', prompt: dispatchOf('wizard'), cwd: '' },
  ];
  const viaStdin = await Promise.all(payloads.map(async payload => {
    const r = await spawnRun(HOOK_COPY, [], { input: JSON.stringify(payload), env: envOf(FULL) });
    assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
    return r.stdout;
  }));
  for (const [index, payload] of payloads.entries()) {
    assert.equal(await hookOf(payload, FULL), viaStdin[index], `${payload.hook_event_name} ${payload.prompt.split('\n')[0]}`);
  }
  for (const index of [0, 1, 2]) assert.notEqual(viaStdin[index], '', `control: payload ${index} gives a text`);
  assert.equal(viaStdin[3], '', 'control: an unknown type gives no byte');
});

test('W2 a worker runs the script as a process does: `--print reviewer --compacted` (a text, exit 0), `--print wizard --compacted` (no byte, exit 0) and a copy of the hook without plan-lib.mjs (exit not 0) give the same stdout, stderr and exit code both ways, and the same load error for the third', async () => {
  const noLib = putHook(join(root, 'hook-no-plan-lib'), ['plan-lib.mjs']);
  const cases = [['reviewer', HOOK_COPY], ['wizard', HOOK_COPY], ['reviewer', noLib]];
  await Promise.all(cases.map(async ([type, script]) => {
    const [asProcess, asWorker] = await Promise.all([
      spawnRun(script, ['--print', type, '--compacted'], { env: envOf(FULL) }),
      workerRun(script, ['--print', type, '--compacted'], { env: envOf(FULL) }),
    ]);
    const what = `--print ${type} --compacted, ${script === noLib ? 'no plan-lib.mjs' : 'the copy'}`;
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
  assert.equal((await workerRun(HOOK_COPY, ['--print', 'reviewer', '--compacted'], { env: envOf(FULL) })).stdout.replace(/\r?\n$/, ''), expectedText('reviewer'), 'control: the text is printed');
});

// ---- the text, stdin form -------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`C1 Compacted on stdin, ${type}: the order text of spec section 1, as the hook's JSON output`, async () => {
    const out = await compactedOut(dispatchOf(type));
    assert.deepEqual(json(out), wrap(expectedText(type)));
  });
}

test('C2 the Compacted text of lead and designer has no plan step, while UserPromptSubmit of the same hook has one', async () => {
  for (const type of ['lead', 'designer']) {
    const ups = context(await hookOut('UserPromptSubmit', dispatchOf(type)), 'UserPromptSubmit');
    assert.match(ups, /Make your plan, PLAN\.md: node "/, `${type}: the plan step is switched on in the scratch tree`);
    const text = context(await compactedOut(dispatchOf(type)), 'Compacted');
    assert.equal(text, expectedText(type));
    assert.doesNotMatch(text, /Make your plan and spec|plan-make|PLAN\.md/, type);
    assert.equal(text.split('\n').length, 4, `${type}: the first line, 2 Read lines and the closing line`);
  }
});

test('C3 the last line differs by type: lead step 3, designer an unnumbered line, the five others end at the type file', async () => {
  const lastLine = async type => context(await compactedOut(dispatchOf(type)), 'Compacted').split('\n').at(-1);
  assert.equal(await lastLine('lead'), '3. Load the skill agent-swarm.');
  assert.equal(await lastLine('designer'), 'Before you call an agent, load the skill agent-swarm.');
  for (const type of ['investigator', 'implementer', 'test-writer', 'reviewer', 'helper']) {
    assert.equal(await lastLine(type), `2. Read ${join(refs(FULL), `${type}.md`)}`, type);
  }
});

test('C4 a trial: `agent-swarm: trial lead` gives the trial prefix, then the same text as a plain lead', async () => {
  const text = context(await compactedOut(`${SKILL}: trial lead\nTask: a trial`), 'Compacted');
  assert.equal(text, expectedText('lead', { pre: TRIAL_PRE }));
  assert.notEqual(text, expectedText('lead'));
  // another type, to separate "the trial prefix is for lead" from "the trial prefix is for a trial"
  assert.equal(context(await compactedOut(`${SKILL}: trial investigator\nTask: a trial`), 'Compacted'), expectedText('investigator', { pre: TRIAL_PRE }));
  assert.equal(context(await compactedOut(`${SKILL}: trial designer\nTask: a trial`), 'Compacted'), expectedText('designer', { pre: TRIAL_PRE }));
});

test('C5 a dispatch after the `The working directory changed from "…" to "…".` lead-in is classified', async () => {
  const notice = 'The working directory changed from "C:\\Users\\x\\old dir" to "C:\\Users\\x\\new dir".';
  const want = wrap(expectedText('reviewer'));
  assert.deepEqual(json(await compactedOut(`${notice}\n\n${dispatchOf('reviewer')}`)), want, 'a blank line after the lead-in');
  assert.deepEqual(json(await compactedOut(`${notice}\n${dispatchOf('reviewer')}`)), want, 'a single line break after the lead-in');
  // the lead-in is cut off and the first line with text after it decides: a marker on a later line does not count
  assert.equal(await compactedOut(`${notice}\n\nTask: first\n${dispatchOf('reviewer')}`), '');
  assert.equal(await compactedOut(notice), '');
});

test('C6 a dispatch with CRLF line breaks and one with leading blank lines are classified', async () => {
  const want = wrap(expectedText('implementer'));
  assert.deepEqual(json(await compactedOut(dispatchOf('implementer', '\r\nModel: sonnet-5.5\r\nTask: x'))), want);
  assert.deepEqual(json(await compactedOut(`\n\n${dispatchOf('implementer')}`)), want);
});

test('C7 the cwd field does not change the text', async () => {
  const want = wrap(expectedText('helper'));
  assert.deepEqual(json(await compactedOut(dispatchOf('helper'), { cwd: '' })), want);
  assert.deepEqual(json(await compactedOut(dispatchOf('helper'), { cwd: EMPTY_DIR })), want);
});

// ---- outputs that are '' --------------------------------------------------------------------------------------------
/** A prompt of the list gives ''; first a control: a good prompt through the same call gives text, so an unknown event cannot pass. */
async function assertEmpty(prompts, options) {
  assert.equal(context(await compactedOut(dispatchOf('reviewer'), options), 'Compacted'), expectedText('reviewer', options), 'control: a reviewer dispatch gives its text');
  for (const prompt of prompts) assert.equal(await compactedOut(prompt, options), '', JSON.stringify(prompt));
}

test('E1 a prompt with no `agent-swarm: <type>` first line gives \'\' (the marker later, mid-line, or without its colon does not count)', async () => {
  await assertEmpty([
    '',
    '   \n\n  ',
    'Model: sonnet-5.5\nTask: do the thing',
    `Task: do the thing\n${dispatchOf('reviewer')}`,
    `please follow ${SKILL}: reviewer`,
    `${SKILL} reviewer\nTask: x`,
  ]);
});

test('E2 an unknown type gives \'\'', async () => {
  await assertEmpty([dispatchOf('wizard'), dispatchOf('reviewers'), dispatchOf('lead-2')]);
});

test('E3 a main session gives \'\': `main`, a main trial `trial`, and `trial main`', async () => {
  await assertEmpty([`${SKILL}: main\nTask: x`, `${SKILL}: trial\nTask: x`, `${SKILL}: trial main\nTask: x`]);
});

test('E4 a missing skill folder, called.md or type file gives \'\'; a type whose own file is there still gets its text', async () => {
  const noSkill = makeHome('no-skill', { noSkill: true });
  const noCalled = makeHome('no-called', { omit: ['called'] });
  const noReviewer = makeHome('no-reviewer', { omit: ['reviewer'] });
  assert.equal(context(await compactedOut(dispatchOf('reviewer')), 'Compacted'), expectedText('reviewer'), 'control: the full tree gives text');
  assert.equal(await compactedOut(dispatchOf('reviewer'), { home: noSkill }), '', 'no skill folder');
  assert.equal(await compactedOut(dispatchOf('reviewer'), { home: noCalled }), '', 'no references\\called.md');
  assert.equal(await compactedOut(dispatchOf('investigator'), { home: noCalled }), '', 'no references\\called.md, another type');
  assert.equal(await compactedOut(dispatchOf('reviewer'), { home: noReviewer }), '', 'no references\\reviewer.md');
  assert.equal(context(await compactedOut(dispatchOf('helper'), { home: noReviewer }), 'Compacted'), expectedText('helper', { home: noReviewer }), 'reviewer.md missing does not stop helper');
});

// ---- the old name, and a name that ends in the new one --------------------------------------------------------------
const OLD_NAME = 'subagent-task-division'; // the skill's name before spec M11: no first line of a dispatch after the rename

/** A DSH_HOME whose skills folder holds the skill under the new name and under the old one, so that a first line is refused for its name and not for a missing folder. */
function makeHomeWithOldFolder(name) {
  const home = makeHome(name);
  const dir = join(home, 'skills', OLD_NAME);
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${OLD_NAME}\n---\n`);
  for (const file of ['called', ...TYPES]) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  return home;
}
const dispatchNamed = (name, type = 'investigator') => `${name}: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;

test('N1 a first line with the old name gets no reading order, on UserPromptSubmit and on Compacted, with the skill folder of each name in place; the new name gets it (control)', async () => {
  const home = makeHomeWithOldFolder('both-names');
  for (const event of ['UserPromptSubmit', 'Compacted']) {
    const old = await hookOut(event, dispatchNamed(OLD_NAME), { home });
    const control = await hookOut(event, dispatchNamed(SKILL), { home });
    assert.equal(old, '', `${event}: the old first line got a reading order`);
    assert.match(context(control, event), /^agent-swarm: .*\n1\. Read .*called\.md\n2\. Read .*investigator\.md$/, `${event}, control: the new first line gets its reading order`);
  }
});

test('N2 a first line `affordable-agent-swarm: investigator` gets no reading order, on UserPromptSubmit and on Compacted: the name counts at the start of the first line, not at the end of a longer name', async () => {
  for (const event of ['UserPromptSubmit', 'Compacted']) {
    const longer = await hookOut(event, dispatchNamed(`affordable-${SKILL}`));
    const control = await hookOut(event, dispatchNamed(SKILL));
    assert.equal(longer, '', `${event}: a first line with a longer name got a reading order`);
    assert.match(context(control, event), /^agent-swarm: .*\n1\. Read .*called\.md\n2\. Read .*investigator\.md$/, `${event}, control: the first line with the name alone gets its reading order`);
  }
});

// ---- the CLI --------------------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`P1 CLI --print ${type} --compacted prints the text alone`, async () => {
    assert.equal(await cli([type, '--compacted']), expectedText(type));
  });
}

test('P2 CLI --print ... --compacted --cwd <dir> prints the same text; a trial and the \'\' cases work as on stdin', async () => {
  assert.equal(await cli(['reviewer', '--compacted', '--cwd', EMPTY_DIR]), expectedText('reviewer'));
  assert.equal(await cli(['trial lead', '--compacted']), expectedText('lead', { pre: TRIAL_PRE }));
  assert.equal(await cli(['wizard', '--compacted']), '');
  assert.equal(await cli(['main', '--compacted']), '');
  assert.equal(await cli(['trial', '--compacted']), '');
});

test('P3 CLI --print <type> without --compacted still prints the UserPromptSubmit text, not the compaction text', async () => {
  const text = await cli(['investigator']);
  assert.match(text, /^agent-swarm: you are an investigator\. Before your first act on the Task, in this order:\n/);
  assert.doesNotMatch(text, /a compaction removed/);
  assert.match(await cli(['lead']), /Make your plan, PLAN\.md: node "/);
});

// ---- what stays -----------------------------------------------------------------------------------------------------
test('K1 UserPromptSubmit still prints the type\'s files, with the plan step for lead and designer', async () => {
  for (const type of TYPES) {
    const article = /^[aeiou]/.test(type) ? 'an' : 'a';
    const called = join(refs(FULL), 'called.md');
    const file = join(refs(FULL), `${type}.md`);
    const text = context(await hookOut('UserPromptSubmit', dispatchOf(type)), 'UserPromptSubmit');
    const lines = text.split('\n');
    assert.equal(lines[0], `${SKILL}: you are ${article} ${type}. Before your first act on the Task, in this order:`, type);
    const rest = lines.slice(1);
    if (type === 'lead' || type === 'designer') {
      assert.match(rest[0], /^1\. Make your plan, PLAN\.md: node ".*plan-make\.mjs"( --id \S+)?, run in the folder your dispatch names for it, else in your working folder\. The spec of a step is a file SPEC-<id>\.md beside it, by the template the plan names\.$/, type);
      rest.shift();
    }
    const offset = type === 'lead' || type === 'designer' ? 2 : 1;
    const expected = [`${offset}. Read ${called}`, `${offset + 1}. Read ${file}`];
    if (type === 'lead') expected.push(`${offset + 2}. Load the skill agent-swarm.`);
    if (type === 'designer') expected.push('Before you call an agent, load the skill agent-swarm.');
    assert.deepEqual(rest, expected, type);
  }
});

test('K2 an unknown event prints no output and exits 0', async () => {
  assert.equal(await hookOut('PostToolUse', dispatchOf('reviewer')), '');
});

test('H1 the header comment of the hook names the event Compacted', () => {
  const header = [];
  for (const line of readFileSync(HOOK, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('//')) break;
    header.push(line);
  }
  assert.ok(header.some(line => line.includes('Compacted')), `the leading // lines:\n${header.join('\n')}`);
});

test('I1 the installed skill (made under a home of the test\'s own, with DSH_HOME unset): --print designer --compacted prints the designer text with the installed references paths', async () => {
  // No skill of the PC that runs the test is read: HOME and USERPROFILE name a scratch home that holds <home>\.dsh\skills\agent-swarm, and DSH_HOME is left out.
  // A process: a worker's os.homedir() is the real one, whatever its HOME.
  const home = join(root, 'installed-home');
  makeHome(join('installed-home', '.dsh'));
  const installed = join(home, '.dsh', 'skills', SKILL, 'references');
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!['DSH_HOME', 'HOME', 'USERPROFILE'].includes(key.toUpperCase())) env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  const r = await spawnRun(HOOK_COPY, ['--print', 'designer', '--compacted'], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.replace(/\r?\n$/, ''), [
    `${PLAIN_PRE}a compaction removed your type's files from your context. Before your next act, in this order:`,
    `1. Read ${join(installed, 'called.md')}`,
    `2. Read ${join(installed, 'designer.md')}`,
    'Before you call an agent, load the skill agent-swarm.',
  ].join('\n'));
});
});

// It stands after the suite above (a test at this level starts when the one before it, the suite, has ended) and ends the --batch workers, which the cases
// above asked for the text of the stdin form: each exits 0 with nothing on stderr, as the exit code of every run was held before.
test('Z1 every --batch worker of the cases above exited 0 with nothing on stderr', async () => {
  const exits = await closeServers();
  assert.ok(exits.length > 0, 'the --batch workers ran');
  for (const exit of exits) assert.deepEqual(exit, { status: 0, stderr: '' });
});
