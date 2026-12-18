// Tests for ../plan-file.mjs (hook A, UserPromptSubmit) and ../plan-make.mjs (the command that makes a session's own
// plan file), rows T1-T17, T27-T37, T38-T41 and T44-T51 of the spec of the plan hooks and of later decisions
// (T18-T26, T42, T43 and T52 are in plan-dispatch.test.mjs).
// Each test works in a folder under the temp folder made per test: `cwd`, and the state folder PLAN_FILE_STATE_DIR. The clock is
// PLAN_FILE_NOW. What a hook decides is run in this process: `run` calls planFileAnswer or planDispatchAnswer of plan-lib.mjs, the
// functions plan-file.mjs and plan-dispatch.mjs run, with the payload and the env a hook run has, and `runMake` calls makeOwnPlan,
// which plan-make.mjs runs. The cases that need a process run one (`runProcess`, `runMakeProcess`, `viaBridge`, `makeViaBridge`,
// with `spawnP`): stdin and stdout of a hook (T6, T27), the bridge's command form (T27, T28), the command's exit code and stderr
// (T30, T31), its --id argument (no switch d1), two runs at one moment (T29), a powershell.exe that fails or hangs (T49). The tests are in one suite that runs its
// tests at the same time: a test that works in process runs to its end before the next one starts, and a test that runs a process
// waits for it without holding the others.
// The local time the hooks show is checked against Windows (powershell.exe), not against node, in T1, T28, T29 and T30. The other cases run with
// PLAN_FILE_CLOCK=node (plan-lib.mjs): the time is node's own, no powershell.exe is started, and the expected text is nodeLocal. T41 (the count of
// starts) and T49 (powershell.exe that fails or hangs) set no PLAN_FILE_CLOCK.
// Changed for the spec file per step (the install spec of the plan hooks): the scripts make
// PLAN.md alone, a spec file SPEC-<id>.md is written by the session, and line 1 of hook A names the spec files that stand.
// Changed for the rule of spec M1 (no plan hook reads `<cwd>\plan\hooks-on`): the folders the
// tests work in carry no `plan\hooks-on`, and the tests named `no switch` hold the rule itself: the file, and a line `except <id8>`
// in it, change nothing.
// Changed for spec R1 to R5 (hook A makes the plan at a session's first message, in the
// folder the session works in, as the package's hook A does; a bare-uuid session gets no plan from hook A): T1 is back from the
// package's tests; T2b, T4, T15, T17, T46, `no switch c1`, `c4` and `c5` hold the package's rule instead of the silence. A plan
// a test needs that hook A did not make is made with the command (makeFor).
// Changed for the plan folder's own `.gitignore` (the line `*`, which keeps the folder out of git's list of untracked files): the folder a
// script makes holds PLAN.md and `.gitignore`, so T1, T4, T29, T30 and `no switch c1` list both; a plan a test seeds with seedPlan or
// writePlan is the folder of the install before this change, PLAN.md alone, and stays as it was. T16d, T16e, T16f and T16g
// hold the clean up of the folder with the `.gitignore`, and T60 and T61 the making in a git repository.
// Run: node --test tests\plan-file.test.mjs
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, realpathSync, openSync, closeSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  planFileAnswer, planDispatchAnswer, powershellStarts, makePlan, sessionPaths, makeOwnPlan, logError, takeNotes,
} from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK_A = join(CH, 'plan-file.mjs');
const HOOK_B = join(CH, 'plan-dispatch.mjs');
const MAKE = join(CH, 'plan-make.mjs');
const TEMPLATE_PATH = join(CH, 'plan-template.md');
const TEMPLATE = readFileSync(TEMPLATE_PATH, 'utf8');
const SPEC_TEMPLATE_PATH = join(CH, 'spec-template.md');
const SPEC_TEMPLATE = readFileSync(SPEC_TEMPLATE_PATH, 'utf8');
const SID = 'session-1a2b3c4d-0000-4000-8000-00000000abcd';
const ID8 = '1a2b3c4d';
const OTHER = 'session-9c8d7e6f-0000-4000-8000-00000000beef';
const SUB = '5e6f7a8b-1111-4222-8333-444455556666';
const SUB8 = '5e6f7a8b';
const NOW = '2026-12-03T16:53:00.000Z';
const NOW2 = '2026-12-03T17:03:00.000Z';
const at = (base, hours) => new Date(Date.parse(base) + hours * 3600_000).toISOString();
const sha = (data) => createHash('sha256').update(data).digest('hex');
const fixture = (name) => readFileSync(join(CH, 'tests', 'fixtures', name), 'utf8');

// ---- helpers -------------------------------------------------------------------------------------------------------

const roots = [];
/** A folder per test: `cwd` with an empty `plan\` folder, and the state folder. No file `plan\hooks-on`: no plan hook reads it. */
function mkWork() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-file-test-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  mkdirSync(join(w.cwd, 'plan'), { recursive: true });
  return w;
}
/** A folder per test with no `plan\` at all, and the state folder. */
function mkBare() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-file-test-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work dir 桌面'), state: join(root, 'state') };
  mkdirSync(w.cwd, { recursive: true });
  return w;
}
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

/** The states of the file `plan\hooks-on` a test puts in a folder: no plan hook reads it, so the output is the same in each. */
const SWITCH_STATES = {
  'no file': () => null,
  'an empty file': () => '',
  'except <id8>': (id8) => `except ${id8}\n`,
  'a note, EXCEPT <ID8> in capitals, then except 00000000, CRLF': (id8) => `a note\r\nEXCEPT ${id8.toUpperCase()}\r\nexcept 00000000\r\n`,
  'except session-<id8>': (id8) => `except session-${id8}\r\n`,
  'except <id8>  # note': (id8) => `except ${id8}  # note\n`,
  'except: <id8>': (id8) => `except: ${id8}\n`,
  'except <id8> in UTF-16LE with its byte order mark': (id8) => Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(`except ${id8}\r\n`, 'utf16le')]),
};
/** Puts `plan\hooks-on` in the state `state` for the session whose id8 is `id8`; in `w.cwd`, which must have its `plan\` folder. */
function setSwitch(w, state, id8) {
  const body = SWITCH_STATES[state](id8);
  if (body !== null) writeFileSync(join(w.cwd, 'plan', 'hooks-on'), body);
}
/** The files under `dir` as relative paths with `/`, sorted; a file `hooks-on` at the top of `dir` is left out. [] when `dir` is not there. */
function treeOf(dir, rel = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? treeOf(join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`]))
    .filter((n) => n !== 'hooks-on').sort();
}

const planDir = (w, id8) => join(w.cwd, 'plan', id8);
const planFile = (w, id8) => join(planDir(w, id8), 'PLAN.md');
const planFolders = (w) => readdirSync(join(w.cwd, 'plan')).filter((n) => n !== 'hooks-on');
const stateFiles = (w) => (existsSync(w.state) ? readdirSync(w.state) : []);
const records = (w, sid) => {
  const f = join(w.state, `${sid}.jsonl`);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

const localCache = new Map();
/** The local time of an ISO instant as Windows shows it: `yyyy-MM-dd HH:mm` (not node's own). */
function winLocal(iso) {
  if (!localCache.has(iso)) {
    const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `[DateTime]::Parse('${iso}', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)`
      + ".ToLocalTime().ToString('yyyy-MM-dd HH:mm')"], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    localCache.set(iso, r.stdout.trim());
  }
  return localCache.get(iso);
}

/**
 * One spawn that the test waits for without holding the others: resolves with `{ status, stdout, stderr }` when the child closes. `input`
 * is its stdin, given as a file: a child that reads its stdin to the end would otherwise wait for this process's event loop to close a pipe,
 * and the loop is held while a test that works in this process runs.
 */
function spawnP(cmd, args, { input = '', cwd, env } = {}) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-file-stdin-'));
  roots.push(root);
  writeFileSync(join(root, 'stdin'), input);
  const fd = openSync(join(root, 'stdin'), 'r');
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, env, stdio: [fd, 'pipe', 'pipe'] });
    } catch (e) {
      reject(e);
      return;
    } finally {
      closeSync(fd);
    }
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

/** Node's own local time of an instant, `yyyy-MM-dd HH:mm`: the text plan-lib.mjs writes under PLAN_FILE_CLOCK=node (its nodeLocal). */
function nodeLocal(iso) {
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** The template with its three fields filled, as a new PLAN.md must be: {spec-template} gets the absolute path of spec-template.md. */
const filledTemplate = (sid, time) => TEMPLATE.replace('{session}', sid).replace('{time}', time).replace('{spec-template}', SPEC_TEMPLATE_PATH);

/** The env of a process run: the state folder, the clock `now` (null: none), and PLAN_FILE_CLOCK=node unless `windows` (the case reads Windows's time through powershell.exe). */
function envFor(w, { now = NOW, env = {}, windows = false } = {}) {
  const e = { ...process.env, PLAN_FILE_STATE_DIR: w.state, ...env };
  if (now === null) delete e.PLAN_FILE_NOW; else e.PLAN_FILE_NOW = now;
  if (windows) delete e.PLAN_FILE_CLOCK; else e.PLAN_FILE_CLOCK = 'node';
  return e;
}
const ups = (sid, w, extra = {}) => ({
  session_id: sid, transcript_path: '', hook_event_name: 'UserPromptSubmit', prompt: 'hello', cwd: w.cwd, ...extra,
});
const pre = (sid, w, toolInput = {}, extra = {}) => ({
  session_id: sid, transcript_path: '', hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: toolInput,
  tool_use_id: 'call-1', cwd: w.cwd, ...extra,
});

/** `fn` with the env of a hook run for `w` and the clock `now` (null: no PLAN_FILE_NOW), PLAN_FILE_CLOCK=node unless `windows`; plan-lib.mjs reads these from the env at each call. The env is put back after. */
function inEnv(w, now, fn, { windows = false } = {}) {
  const names = ['PLAN_FILE_STATE_DIR', 'PLAN_FILE_NOW', 'PLAN_FILE_CLOCK'];
  const saved = names.map((name) => process.env[name]);
  process.env.PLAN_FILE_STATE_DIR = w.state;
  if (now === null) delete process.env.PLAN_FILE_NOW; else process.env.PLAN_FILE_NOW = now;
  if (windows) delete process.env.PLAN_FILE_CLOCK; else process.env.PLAN_FILE_CLOCK = 'node';
  try { return fn(); } finally {
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
}

/** The script and the function each hook runs: plan-file.mjs and plan-dispatch.mjs call runHook(name, answer) of plan-lib.mjs with these. */
const HOOK_ANSWERS = new Map([[HOOK_A, ['plan-file.mjs', planFileAnswer]], [HOOK_B, ['plan-dispatch.mjs', planDispatchAnswer]]]);
/**
 * One run of a hook in this process: its answer function called with the payload (as JSON gives it), as runHook (plan-lib.mjs) does after it has read
 * stdin: an error is logged and gives no byte, the notes the run took are logged, the output is the answer or nothing. Result shaped like a spawn's.
 */
function run(hook, payload, w, { now = NOW, windows = false } = {}) {
  const [name, answer] = HOOK_ANSWERS.get(hook);
  return inEnv(w, now, () => {
    const input = JSON.parse(JSON.stringify(payload));
    const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
    takeNotes();
    let out = null;
    try {
      out = answer(input);
    } catch (e) {
      out = null;
      logError(name, sessionId, `${e?.message ?? e}${e?.code ? ` (${e.code})` : ''}`);
    }
    for (const n of takeNotes()) logError(name, sessionId, n);
    return { status: 0, stdout: out || '', stderr: '' };
  }, { windows });
}
/** One run of a hook as a process with node directly (async); `raw` replaces the payload text, `bom` puts a byte-order mark before it. */
async function runProcess(hook, payload, w, { now = NOW, raw, bom = false, env } = {}) {
  const input = raw !== undefined ? raw : (bom ? '\uFEFF' : '') + JSON.stringify(payload);
  const r = await spawnP(process.execPath, [hook], { input, env: envFor(w, { now, env }) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r;
}
/** The same run through the bridge's command form (async): pwsh -NoLogo -NoProfile -NonInteractive -Command "node \"<hook>\"". */
async function viaBridge(hook, payload, w, { now = NOW } = {}) {
  const r = await spawnP('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `node "${hook}"`],
    { input: JSON.stringify(payload), env: envFor(w, { now }) });
  assert.equal(r.status, 0, `bridge form exited ${r.status}: ${r.stderr}`);
  return r;
}
/** The lines of hook A's additionalContext, or null when it printed no byte. */
function linesOf(r) {
  if (r.stdout === '') return null;
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput']);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  return out.hookSpecificOutput.additionalContext.split('\n');
}
const denyOf = (r) => {
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  return out.hookSpecificOutput.permissionDecisionReason;
};

/** The env of the command in `w`: DSH_SESSION_ID `id` (deleted when undefined), and no CLAUDE_CODE_SESSION_ID (a run inside a Claude Code session has it; the command takes it as the id when there is no other). */
function makeEnv(w, id, now, windows = false) {
  const env = envFor(w, { now, windows });
  delete env.DSH_SESSION_ID;
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.CLAUDECODE; // a run inside a Claude Code session has it: with DSH_SESSION_ID not set it picks Claude Code's text, and these tests hold DSH's
  if (id !== undefined) env.DSH_SESSION_ID = id;
  return env;
}
/**
 * The command plan-make.mjs in this process, in `w.cwd`: makeOwnPlan of plan-lib.mjs with the arguments (`argv`) and the env of the command, and what the script
 * does with its answer: `out` joined by line ends on stdout, `err` on stderr, `code` the exit code. Result shaped like a spawn's.
 */
function runMake(w, id, { now = NOW, cwd = w.cwd, argv = [] } = {}) {
  const r = inEnv(w, now, () => makeOwnPlan(makeEnv(w, id, now), cwd, argv));
  return { status: r.code, stdout: r.out.length > 0 ? `${r.out.join('\n')}\n` : '', stderr: r.err ? `${r.err}\n` : '' };
}
/** The command as a process, started in `w.cwd` (async); same env as runMake. */
function runMakeProcess(w, id, { now = NOW, cwd = w.cwd, windows = false } = {}) {
  return spawnP(process.execPath, [MAKE], { cwd, env: makeEnv(w, id, now, windows) });
}
/** The plan of the session `sid` made with the command, for a test that needs a plan hook A did not make; asserts exit 0. */
function makeFor(w, sid, now = NOW) {
  const r = runMake(w, sid, { now });
  assert.equal(r.status, 0, r.stderr);
  return r;
}
/** The command through the bridge's command form, with the clock of the machine (no PLAN_FILE_NOW) (async). */
async function makeViaBridge(w, sid) {
  const env = envFor(w, { now: null, windows: true });
  env.DSH_SESSION_ID = sid;
  const r = await spawnP('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `node "${MAKE}"`], { cwd: w.cwd, env });
  assert.equal(r.status, 0, `bridge form exited ${r.status}: ${r.stderr}`);
  return r;
}

// A plan file in the form of plan-template.md with what the tests change: the lines of his rules, the rows of the Steps
// table (a row is `[#, step, proved by, state]`; the Reason cell after the `#` is the same filled text), and lines that go after the Steps table (step blocks). The Holder line is not read by the hooks (the check of a write
// leaves it out too).
const REASON = 'a call -> it goes through -> the session that sends it';
function planText({ known = ['- A rule of his, because the work goes wrong without it. [2683]'], steps = [['1', 'Write the code', 'B1', 'outline']], tail = [] } = {}) {
  return ['# The work', '', `Holder: ${SID}, since 2026-12-03 08:00. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`, '',
    '## Steps', '', '| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|',
    ...steps.map(([id, ...rest]) => `| ${[id, REASON, ...rest].join(' | ')} |`), '', ...tail, '## How he wants the work done', '', ...known, ''].join('\n');
}
/** The block of a step in work with one piece row per Who cell. */
const stepBlock = (n, whos) => [`## Step ${n}, in work: build it`, '', 'Path: the goal > its part > the unit > the file', '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|',
  ...whos.map((who, i) => `| ${i + 1} | ${who} | out${i + 1}.txt | B1 | in work |`), ''];
function writePlan(w, id8, text) {
  mkdirSync(planDir(w, id8), { recursive: true });
  writeFileSync(planFile(w, id8), text);
}
const lineNo = (text, line) => text.split('\n').indexOf(line) + 1;
const KNOWN_TEMPLATE_LINE = '- <a rule for how the session works>, because <input> -> <current behavior> -> <reader or caller> [<seq>]';
/** The lines of the plan template that hook A names as not filled in (the lines with < and >). */
const NOT_FILLED_PLAN = 'Not filled in, PLAN.md: lines 1, 4, 10, 12, 14, 15, 16, 20, 24.';
/** The spec file of step `id` in the plan folder of `id8`. */
const specPath = (w, id8, id) => join(planDir(w, id8), `SPEC-${id}.md`);
const reviewPath = (w, id8, n) => join(planDir(w, id8), `review-step-${n}.md`);

// The `local` text of a record a test writes itself: not what a conversion of its `time` gives, so a line that
// prints it has read it from the record.
const SEED_LOCAL = '2026-12-02 06:11';

/** The plan folder of another session, as a hook or the command left it `ageHours` before NOW; one thing can differ. */
function seedPlan(w, sid, { ageHours = 25, recordCwd = w.cwd, change = false, extra = false, noState = false, files = {} } = {}) {
  const id8 = sid.replace(/^session-/, '').slice(0, 8);
  const text = filledTemplate(sid, '2026-12-02 07:00');
  writePlan(w, id8, text);
  if (change) writeFileSync(planFile(w, id8), `${text}x`);
  if (extra) writeFileSync(join(planDir(w, id8), 'notes.txt'), 'n');
  for (const [name, body] of Object.entries(files)) writeFileSync(join(planDir(w, id8), name), body);
  if (!noState) {
    mkdirSync(w.state, { recursive: true });
    writeFileSync(join(w.state, `${sid}.jsonl`),
      `${JSON.stringify({ event: 'made', time: at(NOW, -ageHours), local: SEED_LOCAL, cwd: recordCwd, hash: sha(text) })}\n`);
  }
  return id8;
}

/** Hook A's first line: the plan named, `(made now)` after it when this run made it; then the spec files that stand, or `No spec beside it.` */
const line1Of = (w, id8, { plan = false, specs = [] } = {}) => `Plan of this session: ${planFile(w, id8)}${plan ? ' (made now)' : ''}. ${specs.length === 0 ? 'No spec beside it.' : `Specs beside it: ${specs.join(', ')}.`}`;
/** Hook A prints no line that starts with this: the line of the install before this change, `When this message changes what the work must deliver, ...`, is gone. */
const CHANGE_LINE_START = 'When this message changes';
const noChangeLine = (ls, what = '') => assert.ok(!ls.some((l) => l.startsWith(CHANGE_LINE_START)), `${what}${ls.join('\n')}`);
/** Line 1b and line 4 as section 5 gives them. */
const line1bOf = (madeLocal) => `This session has no plan file: the one made ${madeLocal} was removed. For new work make it again: node "${MAKE}"`;
const line4Of = (w, id8, n, k) => `Step ${n} has ${k} pieces for other sessions and no review: a subagent call is refused until ${reviewPath(w, id8, n)} has text. Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first; after his OK, send one reviewer, which writes its findings there. He asked to pass the review: write his words and their seq into ${reviewPath(w, id8, n)}.`;

// R2 as the install spec gives it (section 8), for the test of the hooks' text. `specName` is the name of the spec file of the
// step as it stands on disk (the reviewer reads it too), or null when no such file stands.
const expectedR2 = (w, id8, sid, n, k, file, specName = null) => [
  `Blocked by plan-dispatch.mjs: step ${n} of ${file} has ${k} pieces for other sessions and no ${reviewPath(w, id8, n)}.`,
  `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: its prompt's first line is "agent-swarm: reviewer", and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). It reads ${planFile(w, id8)} ${specName === null ? '' : `and the spec of the step, ${join(planDir(w, id8), specName)}, `}and writes ${reviewPath(w, id8, n)}. Its task:`,
  '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.',
  `2. What it would have to ask before it could do the first piece of step ${n} from these files.`,
  '3. A wrong result of a piece that its Shown done by passes.',
  '4. A row that stands for the work of several sessions.',
  '5. A line that stands because the template has a place for it and gives no act.',
  '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.',
  'A finding names its case. Change the plan for the findings, then send this call again.',
  `He asked to pass the review: write his words and their seq into ${reviewPath(w, id8, n)}, then send this call again.`,
].join('\n');

// The tests below run at the same time in one suite (the body is not indented, to keep the diff of the tests small). A test that works in
// this process runs to its end before another starts, because it makes no `await`: the env it sets for plan-lib.mjs (inEnv) is put back
// before any other test runs. A test that runs a process waits for it with `await`, and the others go on.
describe('plan-file.mjs, plan-dispatch.mjs and plan-make.mjs', { concurrency: true }, () => {

// ---- hook A: when it acts, what it makes ---------------------------------------------------------------------------

// R1: at the next message of a session the human talks to that has no plan, hook A makes PLAN.md in the folder
// the session works in. The folders of these tests carry no `plan\hooks-on`: R2 lets no file in the folder turn hook A on or off.
test('T1: A, id session-<uuid>, no plan and no record: PLAN.md made beside a .gitignore, with the path of spec-template.md in its header; line 1 (made now, no spec beside it), a Not filled in line, no last line; a made record with no specHash', () => {
  const w = mkWork();
  const ls = linesOf(run(HOOK_A, ups(SID, w), w, { windows: true }));  // reads Windows's time through powershell.exe
  assert.notEqual(ls, null, 'hook A printed no byte for a session with no plan');
  const file = planFile(w, ID8);
  assert.ok(existsSync(file), 'PLAN.md is made');
  const text = readFileSync(file, 'utf8');
  assert.equal(text, filledTemplate(SID, winLocal(NOW)), 'PLAN.md is the template with the full id, the local time and the path of the spec template');
  assert.ok(text.includes(`Holder: ${SID}, since ${winLocal(NOW)}. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`));
  assert.ok(!text.includes('\r'), 'LF line ends');
  assert.deepEqual(planFolders(w), [ID8]);
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md'], 'no spec file is made');
  assert.deepEqual(ls, [
    line1Of(w, ID8, { plan: true }),
    NOT_FILLED_PLAN,
  ]);
  noChangeLine(ls);
  assert.deepEqual(records(w, SID), [{ event: 'made', time: NOW, local: winLocal(NOW), cwd: w.cwd, hash: sha(text) }]);
  assert.deepEqual(stateFiles(w), [`${SID}.jsonl`]);
});

test('T2: A, the plan made by the command, then A again, file untouched: line 1 without made now; same bytes; one made record', () => {
  const w = mkWork();
  makeFor(w, SID, NOW);
  const before = readFileSync(planFile(w, ID8));
  const ls = linesOf(run(HOOK_A, ups(SID, w), w, { now: NOW2 }));
  assert.equal(ls[0], line1Of(w, ID8));
  assert.ok(!ls.join('\n').includes('made now'));
  assert.ok(readFileSync(planFile(w, ID8)).equals(before), 'the file is as before');
  assert.equal(records(w, SID).filter((r) => r.event === 'made').length, 1);
});

test('T2b: A makes the plan at the first message; the second and the third message: line 1 without made now and the Not filled in line; the file as made, byte for byte; one made record', () => {
  const w = mkWork();
  const first = linesOf(run(HOOK_A, ups(SID, w), w, { now: NOW }));
  assert.notEqual(first, null, 'the first message: hook A printed no byte');
  assert.equal(first[0], line1Of(w, ID8, { plan: true }));
  const made = readFileSync(planFile(w, ID8));
  for (const now of [NOW2, at(NOW, 2)]) {
    const ls = linesOf(run(HOOK_A, ups(SID, w), w, { now }));
    assert.notEqual(ls, null, `a later message at ${now}: hook A printed no byte`);
    assert.deepEqual(ls, [line1Of(w, ID8), NOT_FILLED_PLAN]);
    assert.ok(readFileSync(planFile(w, ID8)).equals(made), 'the file is as made');
    assert.deepEqual(records(w, SID).map((r) => r.event), ['made'], 'no second made record');
  }
  assert.deepEqual(planFolders(w), [ID8]);
});

test('T3: A, bare-uuid id, no plan folder: no byte, no folder, no state file', () => {
  const w = mkWork();
  const r = run(HOOK_A, ups(SUB, w), w);
  assert.equal(r.stdout, '');
  assert.deepEqual(planFolders(w), []);
  assert.deepEqual(stateFiles(w), []);
});

test('T4: A, a session the human talks to with no plan file and no record, no plan\\hooks-on, in a folder with an empty plan\\ and in a folder with no plan\\ at all: a byte, the folder plan\\<id8>\\ with PLAN.md, one state file with one made record', () => {
  const w = mkWork();
  const r = run(HOOK_A, ups(SID, w), w);
  assert.notEqual(r.stdout, '', 'hook A printed no byte: the plan hook is silent for a session with no plan');
  assert.deepEqual(planFolders(w), [ID8]);
  assert.deepEqual(treeOf(join(w.cwd, 'plan')), [`${ID8}/.gitignore`, `${ID8}/PLAN.md`]);
  assert.deepEqual(stateFiles(w), [`${SID}.jsonl`]);
  assert.deepEqual(records(w, SID).map((x) => x.event), ['made']);
  // a folder the session works in with no plan\ in it: the file does not need the folder to be prepared
  const b = mkBare();
  const rb = run(HOOK_A, ups(SID, b), b);
  assert.notEqual(rb.stdout, '', 'a folder with no plan\\: no byte');
  assert.deepEqual(treeOf(join(b.cwd, 'plan')), [`${ID8}/.gitignore`, `${ID8}/PLAN.md`], 'plan\\<id8>\\PLAN.md and .gitignore made in a folder that had no plan\\');
  assert.deepEqual(stateFiles(b), [`${SID}.jsonl`]);
  assert.equal(linesOf(rb)[0], line1Of(b, ID8, { plan: true }));
});

// T5 (hooks-on with `except <id8>`: no byte) is gone: the rule ends it; `no switch c1` to `c5` hold that the file and the line change nothing.

test('T6: A, payload with no cwd; stdin that is no JSON; stdin with a BOM before a good payload', async () => {
  // a process each: the case is what the script does with its stdin
  const w = mkWork();
  const noCwd = await runProcess(HOOK_A, ups(SID, w, { cwd: undefined }), w);
  assert.equal(noCwd.stdout, '');
  assert.deepEqual(planFolders(w), []);
  assert.ok(!existsSync(join(w.state, 'errors.log')), 'a payload with no cwd is no error');

  const noJson = await runProcess(HOOK_A, null, w, { raw: 'this is { not json' });
  assert.equal(noJson.stdout, '');
  const log = readFileSync(join(w.state, 'errors.log'), 'utf8').trim().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /^\d{4}-\d\d-\d\dT[\d:.]+Z plan-file\.mjs - .+/);

  const w2 = mkWork();
  makeFor(w2, SID);
  const bom = await runProcess(HOOK_A, ups(SID, w2), w2, { bom: true });
  assert.deepEqual(linesOf(bom).slice(0, 1), [line1Of(w2, ID8)]);
  assert.equal(readFileSync(planFile(w2, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)));
  assert.equal(records(w2, SID).length, 1);
});

// ---- hook A: what it prints about a plan file ----------------------------------------------------------------------

test('T7: A, the plan filled in (Steps): no Not filled in line for the lines filled; no last line, no last-changed line, no spec made and no record', () => {
  const w = mkWork();
  const text = planText({ known: [KNOWN_TEMPLATE_LINE] });
  writePlan(w, ID8, text);
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls, [
    line1Of(w, ID8),
    `Not filled in, PLAN.md: lines ${lineNo(text, KNOWN_TEMPLATE_LINE)}.`,
  ]);
  assert.deepEqual(readdirSync(planDir(w, ID8)), ['PLAN.md'], 'no spec file is made beside the plan');
  assert.deepEqual(records(w, SID), [], 'no spec record and no map record');
  // With no line unfilled there is no line 2.
  const w2 = mkWork();
  writePlan(w2, ID8, planText());
  assert.ok(!linesOf(run(HOOK_A, ups(SID, w2), w2)).some((l) => l.startsWith('Not filled in, PLAN.md')));
});

test('T7b: A, spec files beside the plan: line 1 names the spec files that stand in the order of their ids; a name that is no spec file is not named; no last line', () => {
  const w = mkWork();
  const body = [['1', 'x'], ['2', 'y'], ['8a', 'z'], ['9', 'w'], ['10', 'v']].map(([id, name]) => [id, name, 'B1', 'outline']);
  writePlan(w, ID8, planText({ steps: body }));
  // created in an order that is neither the order of the ids nor the order of the names
  for (const name of ['SPEC-9.md', 'SPEC-10.md', 'SPEC-1.md', 'SPEC-8a.md', 'SPEC-2.md']) writeFileSync(join(planDir(w, ID8), name), `# a thing for ${name}\n`);
  for (const name of ['SPEC.md', 'SPEC-a.md', 'spec-1.md', 'SPEC-1.txt', 'notes.md']) writeFileSync(join(planDir(w, ID8), name), '# not a spec file\n');
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.equal(ls[0], line1Of(w, ID8, { specs: ['SPEC-1.md', 'SPEC-2.md', 'SPEC-8a.md', 'SPEC-9.md', 'SPEC-10.md'] }));
  assert.ok(!ls.join('\n').includes('(it was there)'));
  assert.ok(!ls.join('\n').includes('SPEC.md') && !ls.join('\n').includes('SPEC-a.md') && !ls.join('\n').includes('spec-1.md'));
  noChangeLine(ls);
  assert.deepEqual(records(w, SID), [], 'no record');
});

test('T7d: A, the Not filled in lines: PLAN.md first, then the spec files in the order of line 1, with its own line numbers per file; a spec file with no placeholder line has no line', () => {
  const w = mkWork();
  const steps = ['1', '2', '10'].map((id) => [id, `step ${id}`, 'B1', 'outline']);
  const text = planText({ known: [KNOWN_TEMPLATE_LINE], steps });
  writePlan(w, ID8, text);
  writeFileSync(specPath(w, ID8, '10'), SPEC_TEMPLATE);
  writeFileSync(specPath(w, ID8, '2'), '# a thing\n\n## What it is\n\nA thing.\n\n- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]\n');
  writeFileSync(specPath(w, ID8, '1'), '# a filled thing\n\n## What it is\n\nA thing.\n');
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.equal(ls[0], line1Of(w, ID8, { specs: ['SPEC-1.md', 'SPEC-2.md', 'SPEC-10.md'] }));
  const notFilled = ls.filter((l) => l.startsWith('Not filled in'));
  assert.deepEqual(notFilled, [
    `Not filled in, PLAN.md: lines ${lineNo(text, KNOWN_TEMPLATE_LINE)}.`,
    'Not filled in, SPEC-2.md: lines 7.',
    'Not filled in, SPEC-10.md: lines 1, 9, 13, 19, 25, 29.',
  ]);
  assert.deepEqual(ls.slice(1, 4), notFilled, 'the Not filled in lines follow line 1');
});

test('T10: A, 15 lines not filled in: the Not filled in line with 12 numbers and `and 3 more`', () => {
  const w = mkWork();
  writePlan(w, ID8, `${Array(15).fill(KNOWN_TEMPLATE_LINE).join('\n')}\n`);
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.equal(ls[1], 'Not filled in, PLAN.md: lines 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 and 3 more.');
});

test('T10b: A, a spec file with 15 lines not filled in: its Not filled in line has 12 numbers and `and 3 more`', () => {
  const w = mkWork();
  writePlan(w, ID8, planText());
  writeFileSync(specPath(w, ID8, '1'), `${Array(15).fill(KNOWN_TEMPLATE_LINE).join('\n')}\n`);
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.ok(ls.includes('Not filled in, SPEC-1.md: lines 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 and 3 more.'), ls.join('\n'));
});

test('T10c: A, the counts line: the items of the check of a write per file, spec files first, then PLAN.md; K8 and P4 are not counted; the sample pair gives no item', () => {
  const counts = (files, steps) => {
    const w = mkWork();
    writePlan(w, ID8, files.plan ?? planText({ steps }));
    for (const [name, text] of Object.entries(files.specs ?? {})) writeFileSync(join(planDir(w, ID8), name), text);
    const ls = linesOf(run(HOOK_A, ups(SID, w), w));
    return ls.filter((l) => l.startsWith('The check of a write'));
  };
  const steps = ['1', '2'].map((id) => [id, `step ${id}`, 'B1', 'outline']);
  const dated = '# a thing\n\nIt stood at 10:53.\n\n## Later\n\n- x\n'; // K1 and K2
  assert.deepEqual(counts({ specs: { 'SPEC-1.md': dated, 'SPEC-2.md': '# a thing\n\n- R1. A want, because the thing fails without it. [1]\n' } }, steps),
    ['The check of a write finds 2 item(s) in SPEC-1.md and 1 in SPEC-2.md; the next write of a file prints them.'], 'K1, K2, and K10 for a want no method meets');
  assert.deepEqual(counts({ specs: { 'SPEC-1.md': dated } }, steps),
    ['The check of a write finds 2 item(s) in SPEC-1.md; the next write of the file prints them.']);
  assert.deepEqual(counts({ specs: { 'SPEC-1.md': '# a thing\n\n## What it is\n\nA thing.\n', 'SPEC-7.md': '# a thing\n' } }, steps),
    ['The check of a write finds 1 item(s) in SPEC-7.md; the next write of the file prints them.'], 'step 7 has no row: the K6 item is counted once, under its spec file');
  const withPlanItem = planText({ steps: [['1', 'x', 'B1', 'done']] });
  assert.deepEqual(counts({ plan: withPlanItem, specs: { 'SPEC-1.md': dated } }),
    ['The check of a write finds 2 item(s) in SPEC-1.md and 1 in PLAN.md; the next write of a file prints them.']);
  assert.deepEqual(counts({ plan: withPlanItem }),
    ['The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.']);
  const w = mkWork();
  writePlan(w, ID8, fixture('sample-plan.txt'));
  writeFileSync(specPath(w, ID8, '1'), fixture('sample-spec.txt'));
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls, [line1Of(w, ID8, { specs: ['SPEC-1.md'] })], 'the sample pair: line 1 alone');
  const done = [['1', 'x', 'B1', 'done']];
  assert.deepEqual(counts({ plan: planText({ steps: done, tail: stepBlock(1, ['helper']) }) }),
    ['The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.'], 'control: the state `done` is one item (K5)');
  assert.deepEqual(counts({ plan: planText({ steps: done, tail: stepBlock(1, ['3 helpers']) }) }),
    ['The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.'], 'a P4 item for 3 helpers is not counted');
});

test('T11: A, a step in work with 2 pieces for other sessions, no review file; then with the review file; then with an empty one: line 4; no line 4; line 4', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
  const line4 = line4Of(w, ID8, 1, 2);
  const four = (r) => linesOf(r).filter((l) => l.startsWith('Step '));
  assert.deepEqual(four(run(HOOK_A, ups(SID, w), w)), [line4]);
  writeFileSync(reviewPath(w, ID8, 1), 'Findings: no change to the plan.\n');
  assert.deepEqual(four(run(HOOK_A, ups(SID, w), w)), []);
  writeFileSync(reviewPath(w, ID8, 1), '');
  assert.deepEqual(four(run(HOOK_A, ups(SID, w), w)), [line4]);
});

test('T12: A, a step in work with 1 piece for another session and 2 of `Me`: no line 4', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ tail: stepBlock(1, ['implementer', 'Me', '`me`', '**ME**']) }));
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.ok(!ls.some((l) => l.startsWith('Step ')), ls.join('\n'));
});

test('T13: A, a step in work in step-3.md beside PLAN.md, 2 pieces for other sessions: line 4 for step 3', () => {
  const w = mkWork();
  writePlan(w, ID8, planText());
  writeFileSync(join(planDir(w, ID8), 'step-3.md'), `${stepBlock(3, ['implementer', 'investigator']).join('\n')}\n`);
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls.filter((l) => l.startsWith('Step ')), [
    line4Of(w, ID8, 3, 2),
  ]);
});

test('T14: A, the session removed its folder, state has made: line 1b, no folder made, no line 5', () => {
  const w = mkWork();
  mkdirSync(w.state, { recursive: true });
  const madeAt = at(NOW, -3);
  writeFileSync(join(w.state, `${SID}.jsonl`), `${JSON.stringify({ event: 'made', time: madeAt, local: SEED_LOCAL, cwd: w.cwd, hash: sha('x') })}\n`);
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls, [line1bOf(SEED_LOCAL)]);
  assert.deepEqual(planFolders(w), []);
  assert.equal(records(w, SID).length, 1);
});

// ---- hook A: clean up ----------------------------------------------------------------------------------------------

test('T15: clean up, a folder of another session, untouched, made 25 hours before now: the folder is gone; a cleaned record; the plan of the session of the run is made in the same run', () => {
  const w = mkWork();
  const id8 = seedPlan(w, OTHER, { ageHours: 25 });
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, id8)), 'the folder of the other session is gone');
  assert.ok(existsSync(planFile(w, ID8)), 'the plan of the session of the run is made');
  assert.deepEqual(planFolders(w), [ID8], 'the plan of the session of the run is the one folder left');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made']);
  const recs = records(w, OTHER);
  assert.equal(recs.length, 2);
  assert.deepEqual(recs[1], { event: 'cleaned', time: NOW });
});

test('T16: clean up, one case per condition that fails: the folder stays, 6 times; the control is a folder with no failed condition, which is removed', () => {
  const control = mkWork();
  const controlId = seedPlan(control, OTHER, { ageHours: 25 });
  run(HOOK_A, ups(SID, control), control);
  assert.ok(!existsSync(planDir(control, controlId)), 'control: the same folder with no condition failed is removed');
  const cases = {
    'made 23 hours before': (w) => ({ id8: seedPlan(w, OTHER, { ageHours: 23 }), run: SID }),
    'the file changed by a byte': (w) => ({ id8: seedPlan(w, OTHER, { change: true }), run: SID }),
    'a second file in the folder': (w) => ({ id8: seedPlan(w, OTHER, { extra: true }), run: SID }),
    "the record's cwd another folder": (w) => ({ id8: seedPlan(w, OTHER, { recordCwd: 'C:\\somewhere\\else' }), run: SID }),
    'no state file': (w) => ({ id8: seedPlan(w, OTHER, { noState: true }), run: SID }),
    'the folder is the one of the session of this run': (w) => ({ id8: seedPlan(w, SID, { ageHours: 25 }), run: SID }),
  };
  for (const [name, seed] of Object.entries(cases)) {
    const w = mkWork();
    const s = seed(w);
    const before = readFileSync(planFile(w, s.id8));
    run(HOOK_A, ups(s.run, w), w);
    assert.ok(existsSync(planDir(w, s.id8)), `the folder stays: ${name}`);
    assert.ok(readFileSync(planFile(w, s.id8)).equals(before), `PLAN.md as before: ${name}`);
    for (const sid of [SID, OTHER]) {
      assert.ok(!records(w, sid).some((r) => r.event === 'cleaned'), `no cleaned record: ${name}`);
    }
  }
});

test('T16b: clean up, a folder that holds PLAN.md and a spec file (SPEC-1.md, SPEC-2a.md, SPEC.md), or PLAN.md and a file of another name, stays; PLAN.md alone, untouched, goes', () => {
  const forms = {
    'SPEC-1.md': { files: { 'SPEC-1.md': '# a thing\n' } },
    'SPEC-2a.md and SPEC-10.md': { files: { 'SPEC-2a.md': '# a thing\n', 'SPEC-10.md': '# a thing\n' } },
    'SPEC.md': { files: { 'SPEC.md': '# an old spec\n' } },
    'an empty SPEC-3.md': { files: { 'SPEC-3.md': '' } },
    'step-3.md': { files: { 'step-3.md': '## Step 3, in work: x\n' } },
    'review-step-1.md': { files: { 'review-step-1.md': 'ok\n' } },
  };
  for (const [name, seed] of Object.entries(forms)) {
    const w = mkWork();
    const id8 = seedPlan(w, OTHER, { ageHours: 25, ...seed });
    run(HOOK_A, ups(SID, w), w);
    assert.ok(existsSync(planFile(w, id8)), `the folder stays: ${name}`);
    for (const file of Object.keys(seed.files)) assert.ok(existsSync(join(planDir(w, id8), file)), `${file} stays: ${name}`);
    assert.ok(!records(w, OTHER).some((r) => r.event === 'cleaned'), `no cleaned record: ${name}`);
  }
  // The pair of the install before this change: PLAN.md and SPEC.md, the made record holding the hash of each, both unchanged.
  // Under the spec (section 2) SPEC.md is a file beside PLAN.md, so the folder stays.
  const pair = mkWork();
  const pairId8 = seedPlan(pair, OTHER, { ageHours: 25, files: { 'SPEC.md': '# an old spec\n' } });
  const stateOf = join(pair.state, `${OTHER}.jsonl`);
  const recs = readFileSync(stateOf, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  recs[0].specHash = sha('# an old spec\n');
  writeFileSync(stateOf, `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`);
  run(HOOK_A, ups(SID, pair), pair);
  assert.ok(existsSync(planFile(pair, pairId8)) && existsSync(join(planDir(pair, pairId8), 'SPEC.md')), 'PLAN.md and SPEC.md, both hashes in the made record: the folder stays');
  assert.ok(!records(pair, OTHER).some((r) => r.event === 'cleaned'), 'no cleaned record for the old pair');
  const w = mkWork();
  const id8 = seedPlan(w, OTHER, { ageHours: 25 });
  assert.deepEqual(readdirSync(planDir(w, id8)), ['PLAN.md']);
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, id8)), 'control: PLAN.md alone, unchanged since its made record, made 25 hours before: the folder is removed');
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'cleaned']);
});

test('T16d: clean up, PLAN.md and the .gitignore the scripts make (the line `*`), both untouched: made 25 hours before the folder is gone, with a cleaned record; made 23 hours before it stays', () => {
  const w = mkWork();
  const id8 = seedPlan(w, OTHER, { ageHours: 25, files: { '.gitignore': '*\n' } });
  assert.deepEqual(readdirSync(planDir(w, id8)).sort(), ['.gitignore', 'PLAN.md']);
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, id8)), 'the folder is removed');
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'cleaned']);
  assert.ok(!existsSync(join(w.state, 'errors.log')), 'no error was logged');
  const young = mkWork();
  const youngId8 = seedPlan(young, OTHER, { ageHours: 23, files: { '.gitignore': '*\n' } });
  run(HOOK_A, ups(SID, young), young);
  assert.deepEqual(readdirSync(planDir(young, youngId8)).sort(), ['.gitignore', 'PLAN.md'], 'made 23 hours before: the folder stays');
  assert.deepEqual(records(young, OTHER).map((r) => r.event), ['made']);
});

test('T16e: clean up, PLAN.md untouched and a .gitignore that was changed (a line added, no line end, CRLF, empty, another text, a blank line before): the folder stays, both files as they were', () => {
  const bodies = {
    'a line added': '*\n!PLAN.md\n', 'no line end': '*', CRLF: '*\r\n', empty: '', 'another text': 'node_modules\n', 'a blank line before': '\n*\n',
  };
  for (const [name, body] of Object.entries(bodies)) {
    const w = mkWork();
    const id8 = seedPlan(w, OTHER, { ageHours: 25, files: { '.gitignore': body } });
    const plan = readFileSync(planFile(w, id8));
    run(HOOK_A, ups(SID, w), w);
    assert.deepEqual(readdirSync(planDir(w, id8)).sort(), ['.gitignore', 'PLAN.md'], `the folder stays: ${name}`);
    assert.equal(readFileSync(join(planDir(w, id8), '.gitignore'), 'utf8'), body, `the .gitignore is as it was: ${name}`);
    assert.ok(readFileSync(planFile(w, id8)).equals(plan), `PLAN.md is as it was: ${name}`);
    assert.ok(!records(w, OTHER).some((r) => r.event === 'cleaned'), `no cleaned record: ${name}`);
  }
});

test('T16f: clean up, an untouched .gitignore and a changed PLAN.md, or a spec file, or a file of another name, or a folder named .gitignore: the folder stays, and no error is logged', () => {
  const cases = {
    'PLAN.md changed by a byte': (w) => seedPlan(w, OTHER, { ageHours: 25, change: true, files: { '.gitignore': '*\n' } }),
    'a spec file': (w) => seedPlan(w, OTHER, { ageHours: 25, files: { '.gitignore': '*\n', 'SPEC-1.md': '# a thing\n' } }),
    'a file of another name': (w) => seedPlan(w, OTHER, { ageHours: 25, extra: true, files: { '.gitignore': '*\n' } }),
    'a folder named .gitignore': (w) => {
      const id8 = seedPlan(w, OTHER, { ageHours: 25 });
      mkdirSync(join(planDir(w, id8), '.gitignore'));
      return id8;
    },
  };
  for (const [name, seed] of Object.entries(cases)) {
    const w = mkWork();
    const id8 = seed(w);
    run(HOOK_A, ups(SID, w), w);
    assert.ok(existsSync(planFile(w, id8)), `the folder stays: ${name}`);
    assert.ok(!records(w, OTHER).some((r) => r.event === 'cleaned'), `no cleaned record: ${name}`);
    assert.ok(!existsSync(join(w.state, 'errors.log')), `no error logged: ${name}`);
  }
});

test('T16g: a plan a hook made (PLAN.md and .gitignore, not seeded) and a plan of the install before this change (PLAN.md alone), both untouched for 25 hours, are removed by the clean up of another session, each with a cleaned record', () => {
  const w = mkWork();
  const old = 'session-3a4b5c6d-0000-4000-8000-00000000cafe';
  const oldId8 = seedPlan(w, old, { ageHours: 25 });
  assert.deepEqual(readdirSync(planDir(w, oldId8)), ['PLAN.md']);
  run(HOOK_A, ups(OTHER, w), w, { now: at(NOW, -25) });
  const otherId8 = OTHER.slice('session-'.length, 'session-'.length + 8);
  assert.deepEqual(readdirSync(planDir(w, otherId8)).sort(), ['.gitignore', 'PLAN.md'], 'the hook made both files');
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, otherId8)), 'the folder the hook made is removed');
  assert.ok(!existsSync(planDir(w, oldId8)), 'the folder with PLAN.md alone is removed');
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'cleaned']);
  assert.deepEqual(records(w, old).map((r) => r.event), ['made', 'cleaned']);
  assert.deepEqual(planFolders(w), [ID8], 'the plan of the session of the run is the one folder left');
});

test('T17: A for a session whose last record is cleaned: the plan file is made again', () => {
  const w = mkWork();
  mkdirSync(w.state, { recursive: true });
  writeFileSync(join(w.state, `${SID}.jsonl`), [
    { event: 'made', time: at(NOW, -30), local: SEED_LOCAL, cwd: w.cwd, hash: sha('x') }, { event: 'cleaned', time: at(NOW, -5) },
  ].map((r) => `${JSON.stringify(r)}\n`).join(''));
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.notEqual(ls, null, 'hook A printed no byte for a session whose plan was cleaned up');
  assert.equal(ls[0], line1Of(w, ID8, { plan: true }));
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)));
  assert.deepEqual(records(w, SID).map((x) => x.event), ['made', 'cleaned', 'made']);
});

// ---- the bridge's command form, the time, two runs at once ---------------------------------------------------------

test('T27: A, one run, and B, one run, through the command form of the bridge: the same stdout as the direct run; exit 0', async () => {
  // Hook A: the plan made by the command, the same folder and clock for both runs.
  const w = mkWork();
  makeFor(w, SID);
  const [bridgeA, directA] = await Promise.all([viaBridge(HOOK_A, ups(SID, w), w), runProcess(HOOK_A, ups(SID, w), w)]);
  assert.equal(bridgeA.status, 0);
  assert.notEqual(directA.stdout, '');
  assert.equal(bridgeA.stdout, directA.stdout);
  assert.deepEqual(linesOf(bridgeA)[0], line1Of(w, ID8));
  // Hook B: a step held for review; the text of R2 has quotes, backslashes and line breaks to carry through pwsh.
  const wb = mkWork();
  writePlan(wb, ID8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
  const payload = pre(SID, wb, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' });
  const [bridgeB, directB] = await Promise.all([viaBridge(HOOK_B, payload, wb), runProcess(HOOK_B, payload, wb)]);
  assert.equal(denyOf(directB), expectedR2(wb, ID8, SID, 1, 2, planFile(wb, ID8)));
  assert.equal(bridgeB.stdout, directB.stdout);
});

test('T28: the time (section 9): the command through the command form with no PLAN_FILE_NOW: the Holder time is within one minute of Get-Date', async () => {
  // Cause: node's local time is one hour off Windows's on a PC whose zone node reads another way (see plan-lib.mjs, header).
  const getDate = async () => {
    const r = await spawnP('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', 'Get-Date -Format "yyyy-MM-dd HH:mm"']);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const minutes = (s) => {
    const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s);
    assert.ok(m, `not a yyyy-MM-dd HH:mm time: ${s}`);
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000;
  };
  const w = mkWork();
  const before = await getDate();
  const r = await makeViaBridge(w, SID);
  const after = await getDate();
  const holder = /^Holder: .+, since (\d{4}-\d\d-\d\d \d\d:\d\d)\./m.exec(readFileSync(planFile(w, ID8), 'utf8'));
  assert.ok(holder, 'the Holder line has a time');
  assert.ok(minutes(holder[1]) >= minutes(before) - 1 && minutes(holder[1]) <= minutes(after) + 1,
    `Holder time ${holder[1]} is not within one minute of Get-Date (${before} .. ${after})`);
  assert.equal(r.stdout, `Plan of this session: ${planFile(w, ID8)} (made now).\n`);
});

test('T29: two runs of the command for one session started at the same moment, no plan: one PLAN.md equal to the template filled, one .gitignore and no other file; the two runs exit 0; one says made now', async () => {
  const w = mkWork();
  const start = () => spawnP(process.execPath, [MAKE], { cwd: w.cwd, env: { ...envFor(w, { windows: true }), DSH_SESSION_ID: SID } });
  const runs = await Promise.all([start(), start()]);
  for (const r of runs) assert.equal(r.status, 0, r.stderr);
  assert.equal(runs.filter((r) => r.stdout.includes('(made now)')).length, 1, 'one run made it, the other found it');
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, winLocal(NOW)));
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.equal(records(w, SID).filter((r) => r.event === 'made').length, 1, 'one run made it, the other found it');
  assert.ok(!('specHash' in records(w, SID).filter((r) => r.event === 'made')[0]), 'the made record holds no hash of a spec');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made'], 'no spec record');
  assert.ok(!existsSync(join(w.state, 'errors.log')));
});

// ---- the plan folder in a git repository -----------------------------------------------------------------------------

const HAVE_GIT = spawnSync('git', ['--version']).status === 0;
/** `git <args>` in `dir` with no config of the user's (a global ignore file could hide `plan\`); asserts exit 0; the stdout (async). */
async function git(dir, ...args) {
  const home = dirname(dir);
  const config = join(home, 'gitconfig');
  if (!existsSync(config)) writeFileSync(config, '');
  const r = await spawnP('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir,
    env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, 'xdg'), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' },
  });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}
/** A folder per test that is a git repository with one commit (a README) and no `plan\` in it. */
async function mkRepo() {
  const w = mkBare();
  await git(w.cwd, 'init', '-q');
  writeFileSync(join(w.cwd, 'README.md'), 'x\n');
  await git(w.cwd, 'add', '-A');
  await git(w.cwd, 'commit', '-q', '-m', 'first');
  return w;
}

test('T60: in a fresh git repository `git status --porcelain` is empty after plan-make.mjs, after hook A and after hook B (a repository each), and the folder holds PLAN.md and .gitignore; control: PLAN.md alone, as the install before this change made it, is listed as untracked', { skip: !HAVE_GIT && 'git is not installed' }, async () => {
  const makers = {
    'plan-make.mjs': (w) => makeFor(w, SID),
    'hook A': (w) => run(HOOK_A, ups(SID, w), w),
    'hook B': (w) => run(HOOK_B, pre(SID, w, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' }), w),
  };
  await Promise.all(Object.entries(makers).map(async ([name, make]) => {
    const w = await mkRepo();
    make(w);
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md'], `the plan is made: ${name}`);
    assert.equal(await git(w.cwd, 'status', '--porcelain'), '', `git lists nothing: ${name}`);
    assert.equal((await git(w.cwd, 'status', '--porcelain', '--ignored')).trim(), '!! plan/', `git lists the folder as ignored: ${name}`);
  }));
  const old = await mkRepo();
  writePlan(old, ID8, filledTemplate(SID, '2026-12-02 07:00'));
  assert.equal((await git(old.cwd, 'status', '--porcelain')).trim(), '?? plan/', 'control: a plan folder with PLAN.md alone is untracked');
});

test('T61: a .gitignore of the user in plan\\ and one at the top of the repository keep their bytes when hook A makes a plan; plan\\ gets no .gitignore of ours, the plan folder gets one with the line `*`; git status is empty', { skip: !HAVE_GIT && 'git is not installed' }, async () => {
  const w = await mkRepo();
  const top = 'node_modules\n';
  const inPlan = 'keep-me\r\nthis\n';
  writeFileSync(join(w.cwd, '.gitignore'), top);
  mkdirSync(join(w.cwd, 'plan'));
  writeFileSync(join(w.cwd, 'plan', '.gitignore'), inPlan);
  await git(w.cwd, 'add', '-A');
  await git(w.cwd, 'commit', '-q', '-m', 'ignore files');
  run(HOOK_A, ups(SID, w), w);
  assert.equal(readFileSync(join(w.cwd, '.gitignore'), 'utf8'), top, 'the .gitignore at the top of the repository');
  assert.equal(readFileSync(join(w.cwd, 'plan', '.gitignore'), 'utf8'), inPlan, 'the .gitignore of the user in plan\\');
  assert.deepEqual(readdirSync(join(w.cwd, 'plan')).sort(), ['.gitignore', ID8], 'plan\\ holds the user\'s file and the plan folder');
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.equal(readFileSync(join(planDir(w, ID8), '.gitignore'), 'utf8'), '*\n');
  assert.equal(await git(w.cwd, 'status', '--porcelain'), '', 'git lists nothing');
});

// ---- section 12: the command, and the hooks on a subagent that made its plan with it ---------------------------------

test('T30: the command, DSH_SESSION_ID a bare uuid, no plan: PLAN.md and a .gitignore, the uuid in the Holder line, made now, a made record with no specHash in <uuid>.jsonl; then it was there, bytes as before', async () => {
  const w = mkWork();
  const first = await runMakeProcess(w, SUB, { windows: true });
  assert.equal(first.status, 0, first.stderr);
  const file = planFile(w, SUB8);
  assert.equal(first.stdout, `Plan of this session: ${file} (made now).\n`);
  const text = readFileSync(file, 'utf8');
  assert.equal(text, filledTemplate(SUB, winLocal(NOW)));
  assert.deepEqual(readdirSync(planDir(w, SUB8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.ok(text.includes(`Holder: ${SUB}, since`));
  assert.ok(text.includes(`written by ${SPEC_TEMPLATE_PATH}.`), 'the path of spec-template.md stands in the Holder line');
  assert.deepEqual(records(w, SUB), [{ event: 'made', time: NOW, local: winLocal(NOW), cwd: w.cwd, hash: sha(text) }]);
  assert.deepEqual(stateFiles(w), [`${SUB}.jsonl`]);
  const second = await runMakeProcess(w, SUB, { now: NOW2, windows: true });
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout, `Plan of this session: ${file} (it was there).\n`);
  assert.equal(readFileSync(file, 'utf8'), text);
  assert.equal(records(w, SUB).length, 1);
});

test('T31: the command with no DSH_SESSION_ID; with DSH_SESSION_ID=abc: exit 1, a line on stderr, no folder, both times', async () => {
  await Promise.all([undefined, 'abc'].map(async (id) => {
    const w = mkWork();
    const r = await runMakeProcess(w, id);
    assert.equal(r.status, 1, String(id));
    assert.equal(r.stdout, '', String(id));
    assert.equal(r.stderr.trim().split('\n').length, 1, `one line on stderr: ${r.stderr}`);
    assert.match(r.stderr, /session id/);
    assert.deepEqual(planFolders(w), [], String(id));
    assert.ok(!existsSync(join(w.state, 'errors.log')), 'no line in errors.log');
  }));
});

// T32 (the command with no hooks-on: the file is made and a second line says the plan hooks are off) is gone: the rule ends the
// second line; `no switch d1` and `d2` hold the one line the command prints.

test('T33: A, bare-uuid id, after the command made its plan: line 1 (no spec beside it) and the Not filled in line, no last line', () => {
  const w = mkWork();
  assert.equal(runMake(w, SUB).status, 0);
  const ls = linesOf(run(HOOK_A, ups(SUB, w), w));
  assert.deepEqual(ls, [
    line1Of(w, SUB8),
    NOT_FILLED_PLAN,
  ]);
  noChangeLine(ls);
});

test('T34: A, bare-uuid id, the folder exists and holds no PLAN.md: no byte of stdout; no file made', () => {
  const w = mkWork();
  mkdirSync(planDir(w, SUB8), { recursive: true });
  const r = run(HOOK_A, ups(SUB, w), w);
  assert.equal(r.stdout, '');
  assert.deepEqual(readdirSync(planDir(w, SUB8)), []);
  assert.deepEqual(stateFiles(w), []);
});

test('T35: B, bare-uuid id, after the command, the Steps table with no filled row; then the steps written and a step held for review: a deny with R1; then a deny with R2', () => {
  const w = mkWork();
  assert.equal(runMake(w, SUB).status, 0);
  const payload = pre(SUB, w, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' });
  assert.equal(denyOf(run(HOOK_B, payload, w)), `Blocked by plan-dispatch.mjs: ${planFile(w, SUB8)}: the Steps table has no filled row. Write the steps, then send this call again.`);
  writePlan(w, SUB8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
  assert.equal(denyOf(run(HOOK_B, payload, w)), expectedR2(w, SUB8, SUB, 1, 2, planFile(w, SUB8)));
});

test('T35b: B, a step held for review and the spec file of the step beside the plan: the reviewer line names the spec file as it stands on disk; a spec file of another step is not named', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
  const payload = pre(SID, w, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' });
  writeFileSync(specPath(w, ID8, '7'), '# another step\n');
  assert.equal(denyOf(run(HOOK_B, payload, w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), 'a spec file of step 7 alone');
  writeFileSync(specPath(w, ID8, '1'), '# the step\n');
  assert.equal(denyOf(run(HOOK_B, payload, w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8), 'SPEC-1.md'));
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['PLAN.md', 'SPEC-1.md', 'SPEC-7.md'], 'hook B makes no file');
});

test('T36: B, bare-uuid id, no plan folder: no stdout, no folder made', () => {
  const w = mkWork();
  const r = run(HOOK_B, pre(SUB, w, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' }), w);
  assert.equal(r.stdout, '');
  assert.deepEqual(planFolders(w), []);
  assert.deepEqual(stateFiles(w), []);
});

test('T37: clean up, the plan of a subagent, made by the command 25 hours before now, untouched: the folder is gone; a cleaned record in <uuid>.jsonl', () => {
  const w = mkWork();
  assert.equal(runMake(w, SUB, { now: at(NOW, -25) }).status, 0);
  assert.ok(existsSync(planFile(w, SUB8)));
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, SUB8)), 'the folder of the subagent is gone');
  const recs = records(w, SUB);
  assert.deepEqual(recs.map((r) => r.event), ['made', 'cleaned']);
  assert.equal(recs[1].time, NOW);
});

// ---- beyond the rows -----------------------------------------------------------------------------------------------

test('X1: a bare-uuid session with a plan folder is acted on by A', () => {
  const w2 = mkWork();
  assert.equal(runMake(w2, SUB).status, 0);
  writePlan(w2, SUB8, planText());
  const ls = linesOf(run(HOOK_A, ups(SUB, w2), w2));
  assert.deepEqual(ls, [line1Of(w2, SUB8)], 'line 1 names the plan and says no spec stands beside it; no last line');
});

// ---- later decisions: the last record skips `map`; a clean up error is logged; the `local` field ----------------

test('T38: A, a state file with a map record after made (as an earlier version wrote it), the session removes its folder, A runs: line 1b, no folder made', () => {
  const w = mkWork();
  makeFor(w, SID, at(NOW, -2));                                         // the command makes the plan: a made record
  writePlan(w, ID8, planText());                                        // the session fills it in
  writeFileSync(join(w.state, `${SID}.jsonl`), `${JSON.stringify({ event: 'map', time: at(NOW, -1), local: SEED_LOCAL, hash: 'x' })}\n`, { flag: 'a' });   // a map record after made
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made', 'map']);
  rmSync(planDir(w, ID8), { recursive: true, force: true });           // the session removes its folder
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls, [line1bOf(nodeLocal(at(NOW, -2)))]);
  assert.deepEqual(planFolders(w), [], 'no folder made');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made', 'map'], 'no record written');
});

test('T39: clean up leaves a folder whose state has made then map (the file was written in: the hash differs); a map record does not hide a made one', () => {
  // (a) The other session's command made the plan 26 hours before, the session filled it in, a map record (as an earlier version
  // wrote it) followed; now a run of this session's hook leaves the folder.
  const w = mkWork();
  makeFor(w, OTHER, at(NOW, -26));
  writePlan(w, '9c8d7e6f', planText());
  writeFileSync(join(w.state, `${OTHER}.jsonl`), `${JSON.stringify({ event: 'map', time: at(NOW, -25), local: SEED_LOCAL, hash: 'x' })}\n`, { flag: 'a' });
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'map']);
  run(HOOK_A, ups(SID, w), w);
  assert.ok(existsSync(planFile(w, '9c8d7e6f')), 'the folder stays');
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'map'], 'no cleaned record');
  // (b) The same state with the file untouched (a state no hook writes, shown to isolate condition 2): the map record is
  // passed over, the last of made and cleaned is made, and the folder is removed.
  const w2 = mkWork();
  const id8 = seedPlan(w2, OTHER, { ageHours: 25 });
  writeFileSync(join(w2.state, `${OTHER}.jsonl`), `${JSON.stringify({ event: 'map', time: at(NOW, -1), local: SEED_LOCAL, hash: 'x' })}\n`, { flag: 'a' });
  run(HOOK_A, ups(SID, w2), w2);
  assert.ok(!existsSync(planDir(w2, id8)), 'the folder is removed');
  assert.deepEqual(records(w2, OTHER).map((r) => r.event), ['made', 'map', 'cleaned']);
});

test('T40: an error inside the clean up (a state file that cannot be read; a folder that cannot be removed): line 1 and the Not filled in line still printed; a line in errors.log', async () => {
  const lines125 = (w) => [
    line1Of(w, ID8),
    NOT_FILLED_PLAN,
  ];
  // (a) The state file of a folder is a directory: reading it fails (EISDIR). A second folder, after it, is still cleaned.
  const w = mkWork();
  const THIRD = 'session-aaaa1111-0000-4000-8000-00000000cafe';
  makeFor(w, SID);
  seedPlan(w, OTHER, { ageHours: 25 });
  rmSync(join(w.state, `${OTHER}.jsonl`));
  mkdirSync(join(w.state, `${OTHER}.jsonl`));
  const third = seedPlan(w, THIRD, { ageHours: 25 });
  assert.deepEqual(linesOf(run(HOOK_A, ups(SID, w), w)), lines125(w));
  assert.ok(existsSync(planDir(w, '9c8d7e6f')), 'the folder with the unreadable state file stays');
  assert.ok(!existsSync(planDir(w, third)), 'the next folder is cleaned: the run went on');
  const log = readFileSync(join(w.state, 'errors.log'), 'utf8').trim().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /^\d{4}-\d\d-\d\dT[\d:.]+Z plan-file\.mjs session-1a2b3c4d\S* clean up of .*9c8d7e6f.*EISDIR/);
  // (b) A folder that cannot be removed: on Windows a process whose working folder it is holds it.
  if (process.platform !== 'win32') return;
  const w2 = mkWork();
  makeFor(w2, SID);
  const held = seedPlan(w2, OTHER, { ageHours: 25 });
  const holder = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { cwd: planDir(w2, held), stdio: ['pipe', 'ignore', 'ignore'] });
  try {
    await once(holder, 'spawn');
    assert.deepEqual(linesOf(run(HOOK_A, ups(SID, w2), w2)), lines125(w2));
  } finally {
    holder.kill();
    await once(holder, 'close');
  }
  assert.ok(!records(w2, OTHER).some((r) => r.event === 'cleaned'), 'no cleaned record: the folder was not removed');
  const log2 = readFileSync(join(w2.state, 'errors.log'), 'utf8').trim().split('\n');
  assert.equal(log2.length, 1);
  assert.match(log2[0], /plan-file\.mjs session-1a2b3c4d\S* clean up of .*9c8d7e6f.*\((EBUSY|EPERM|EACCES)\)/);
});

test('T41: A on a plan made by an earlier run, with no new record to write, starts no second process; the run that made it started one; no last-changed line', () => {
  // The count is the library's own counter of its starts of powershell.exe (powershellStarts), so the run is made in
  // this process: the hook's function with the env of a hook run. (A PATH with node's folder alone does not stop the
  // start: the library names powershell.exe by the full path under SystemRoot, and node itself will not start
  // without SystemRoot.)
  const withEnv = (w, now, fn) => {
    const saved = [process.env.PLAN_FILE_STATE_DIR, process.env.PLAN_FILE_NOW];
    process.env.PLAN_FILE_STATE_DIR = w.state;
    process.env.PLAN_FILE_NOW = now;
    try {
      return fn();
    } finally {
      for (const [name, value] of [['PLAN_FILE_STATE_DIR', saved[0]], ['PLAN_FILE_NOW', saved[1]]]) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  };
  const inProcess = (w, now, payload) => withEnv(w, now, () => {
    const out = planFileAnswer(payload);
    return out === null ? null : JSON.parse(out).hookSpecificOutput.additionalContext.split('\n');
  });
  const w = mkWork();
  // Control: the library's own making of the plan (the command's and hook B's call) writes a made record, with its local text,
  // and the counter counts the start of powershell.exe for it.
  const start = powershellStarts();
  const made = withEnv(w, NOW, () => makePlan(sessionPaths(SID, w.cwd), new Date(NOW)));
  assert.deepEqual(made, { plan: true });
  assert.equal(powershellStarts(), start + 1, 'the counter counts the start of the run that wrote a record');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made']);
  // Hook A on that plan has no record to write.
  const before = powershellStarts();
  const first = inProcess(w, NOW, ups(SID, w));
  assert.equal(first[0], line1Of(w, ID8));
  const again = inProcess(w, NOW2, ups(SID, w));
  assert.equal(powershellStarts(), before, 'a run that writes no record starts no powershell.exe');
  assert.ok(!again.some((l) => /last changed/.test(l)), again.join('\n'));
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made'], 'no record written');
  assert.ok(!existsSync(join(w.state, 'errors.log')));
});

// ---- after the review (section 13 of the spec): T42, T43 and T52 are in plan-dispatch.test.mjs -----------------------

const R1_TEMPLATE = (w, id8) => `Blocked by plan-dispatch.mjs: ${planFile(w, id8)}: the Steps table has no filled row. Write the steps, then send this call again.`;
/** A second work folder Q with no `plan\` in it, beside `w.cwd`: the same state folder. */
function movedTo(w, name = 'moved') {
  const q = join(w.root, name);
  mkdirSync(q, { recursive: true });
  return { ...w, cwd: q };
}
/** The lines of a state file, parsed line by line; null where a line is not JSON. */
const stateLines = (w, sid) => readFileSync(join(w.state, `${sid}.jsonl`), 'utf8').split('\n').filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } });

// T44 (hooks-on with the except line in 5 forms: no byte of stdout) is gone: the rule ends it; `no switch c1` to `c5` run the same 5 forms
// (and more) and hold that they change nothing.

test('T45: the command at folder P makes the plan; then A and B with cwd Q, a folder with no plan\\: line 1 names the file in P; no folder in Q; B answers from the plan in P', () => {
  const w = mkWork();                                                  // P = w.cwd
  const wq = movedTo(w);
  makeFor(w, SID, NOW);
  assert.ok(existsSync(planFile(w, ID8)));
  const ls = linesOf(run(HOOK_A, ups(SID, wq), wq, { now: NOW2 }));
  assert.equal(ls[0], line1Of(w, ID8));
  assert.ok(!ls.some((l) => l.startsWith('This session has no plan file')), ls.join('\n'));
  assert.ok(!existsSync(join(wq.cwd, 'plan')), 'no folder in Q');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made'], 'no second made record');
  // B at Q answers from the plan in P: first R1 for the template, then R2 for a step held in P.
  const payload = pre(SID, wq, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' });
  assert.equal(denyOf(run(HOOK_B, payload, wq)), R1_TEMPLATE(w, ID8));
  writePlan(w, ID8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
  assert.equal(denyOf(run(HOOK_B, payload, wq)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)));
  assert.ok(!existsSync(join(wq.cwd, 'plan')), 'still no folder in Q');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made'], 'still one made record');
});

test('T46: the plan made at P, then P (or the plan folder of P) removed, then A with cwd Q: the plan is made in Q, a second made record of Q, the next message finds it; in a run with no A, B with cwd Q makes the plan in Q', () => {
  for (const [name, remove] of [['P removed', (w) => rmSync(w.cwd, { recursive: true, force: true })],
    ['the plan folder of P removed', (w) => rmSync(planDir(w, ID8), { recursive: true, force: true })]]) {
    const w = mkWork();
    const wq = movedTo(w);
    makeFor(w, SID, NOW);
    remove(w);
    const ls = linesOf(run(HOOK_A, ups(SID, wq), wq, { now: NOW2 }));
    assert.notEqual(ls, null, `hook A printed no byte in Q: ${name}`);
    assert.deepEqual(ls.slice(0, 1), [line1Of(wq, ID8, { plan: true })], name);
    assert.ok(!ls.some((l) => l.startsWith('This session has no plan file')), `${name}: ${ls.join('\n')}`);
    assert.equal(readFileSync(planFile(wq, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW2)), name);
    assert.deepEqual(records(w, SID).map((x) => [x.event, x.cwd]), [['made', w.cwd], ['made', wq.cwd]], name);
    // the next message at Q finds the plan in Q: no third record
    assert.equal(linesOf(run(HOOK_A, ups(SID, wq), wq, { now: at(NOW2, 1) }))[0], line1Of(wq, ID8), name);
    assert.deepEqual(records(w, SID).map((x) => [x.event, x.cwd]), [['made', w.cwd], ['made', wq.cwd]], `no third record: ${name}`);
    // the same start with no A run: B with cwd Q makes the plan in Q and refuses with R1
    const w2 = mkWork();
    const wq2 = movedTo(w2);
    makeFor(w2, SID, NOW);
    remove(w2);
    const payload = pre(SID, wq2, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' });
    assert.equal(denyOf(run(HOOK_B, payload, wq2, { now: NOW2 })), R1_TEMPLATE(wq2, ID8), name);
    assert.equal(readFileSync(planFile(wq2, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW2)), name);
    assert.deepEqual(records(w2, SID).map((x) => [x.event, x.cwd]), [['made', w2.cwd], ['made', wq2.cwd]], name);
  }
});

test('T47: A, steps in work under `### Step 2 - in work`, `## Step 1 (in work)`, `## step 3, In Work: x`, the three have 2 pieces for other sessions: line 4 for the steps 1, 2 and 3', () => {
  const w = mkWork();
  const under = (heading, n) => [heading, ...stepBlock(n, ['implementer', 'reviewer']).slice(1)];
  writePlan(w, ID8, planText({ tail: [...under('### Step 2 - in work', 2), ...under('## Step 1 (in work)', 1), ...under('## step 3, In Work: x', 3)] }));
  const ls = linesOf(run(HOOK_A, ups(SID, w), w));
  assert.deepEqual(ls.filter((l) => l.startsWith('Step ')), [line4Of(w, ID8, 1, 2), line4Of(w, ID8, 2, 2), line4Of(w, ID8, 3, 2)]);
});

test('T48: a state file whose last line is cut (no line end), then a run that appends a made record: the made record is read by the next run', () => {
  const w = mkWork();
  mkdirSync(w.state, { recursive: true });
  const file = join(w.state, `${SID}.jsonl`);
  const cut = '{"event":"ma';
  writeFileSync(file, cut);
  assert.equal(makeFor(w, SID, NOW).stdout, `Plan of this session: ${planFile(w, ID8)} (made now).\n`);
  const raw = readFileSync(file, 'utf8').split('\n');
  assert.equal(raw.length, 3, `a line end before the record: the cut line and the record are two lines: ${JSON.stringify(raw)}`);
  assert.deepEqual([raw[0], JSON.parse(raw[1]).event, raw[2]], [cut, 'made', '']);
  // The next run: line 1 without `made now`.
  assert.equal(linesOf(run(HOOK_A, ups(SID, w), w, { now: NOW2 }))[0], line1Of(w, ID8));
  // The made record is read, not lost: the session removes its folder and is told so, no plan is made again.
  rmSync(planDir(w, ID8), { recursive: true, force: true });
  assert.deepEqual(linesOf(run(HOOK_A, ups(SID, w), w, { now: NOW2 })), [line1bOf(nodeLocal(NOW))]);
  assert.deepEqual(planFolders(w), [], 'no plan made again');
  // The same for a cleaned record: the state file of another session ends with a cut line; the clean up appends cleaned.
  const w2 = mkWork();
  const id8 = seedPlan(w2, OTHER, { ageHours: 25 });
  const otherFile = join(w2.state, `${OTHER}.jsonl`);
  writeFileSync(otherFile, `${cut}`, { flag: 'a' });
  run(HOOK_A, ups(SID, w2), w2);
  assert.ok(!existsSync(planDir(w2, id8)), 'the folder is cleaned');
  assert.deepEqual(stateLines(w2, OTHER).map((r) => r?.event ?? null), ['made', null, 'cleaned'], 'the cleaned record is a line of its own');
});

test('T49: hook B making a plan while powershell.exe fails, and while it runs 20 s: the Holder line ends its time with (clock of node); the run takes under 5 s; a line in errors.log; the command does the same with no line in errors.log', async () => {
  // powershell.exe is swapped, in the hook's process, by a --require file in the test's folder: node does not start
  // with SystemRoot moved, so the program the library starts is swapped, not the environment. The file also writes how long the run took
  // (from its start to its exit, `<file>.ms`): the test process may be busy with another test when the child ends, so its own clock is not read.
  const preload = (w) => {
    const file = join(w.root, 'ps-swap.cjs');
    writeFileSync(file, [
      'const t0 = Date.now();',
      "process.on('exit', () => require('node:fs').writeFileSync(__filename + '.ms', String(Date.now() - t0)));",
      "const cp = require('node:child_process');",
      'const real = cp.spawnSync;',
      "const code = process.env.PLAN_TEST_PS === 'slow' ? 'setTimeout(() => {}, 20000)' : 'process.exit(3)';",
      'cp.spawnSync = (f, a, o) => (/powershell\\.exe$/i.test(String(f)) ? real(process.execPath, ["-e", code], o) : real(f, a, o));',
      "require('node:module').syncBuiltinESMExports();",
    ].join('\n'));
    return file;
  };
  const d = new Date(NOW);
  const p2 = (n) => String(n).padStart(2, '0');
  const nodeText = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  // hook B makes the plan at the first `subagent` call and refuses the call with R1
  const hookCase = async (mode) => {
    const w = mkWork();
    const swap = preload(w);
    const r = await spawnP(process.execPath, ['--require', swap, HOOK_B], { input: JSON.stringify(pre(SID, w, { description: 'x', prompt: 'agent-swarm: implementer\nTask: x' })),
      env: envFor(w, { env: { PLAN_TEST_PS: mode }, windows: true }) });
    const ms = Number(readFileSync(`${swap}.ms`, 'utf8'));
    assert.equal(r.status, 0, `${mode}: ${r.stderr}`);
    assert.ok(ms < 5000, `${mode}: the run took ${ms} ms`);
    const text = readFileSync(planFile(w, ID8), 'utf8');
    assert.ok(text.includes(`Holder: ${SID}, since ${nodeText} (clock of node).`), `${mode}: ${text.split('\n')[2]}`);
    assert.equal(records(w, SID)[0].local, `${nodeText} (clock of node)`, mode);
    assert.equal(denyOf(r), R1_TEMPLATE(w, ID8), mode);
    const log = readFileSync(join(w.state, 'errors.log'), 'utf8').trim().split('\n');
    assert.equal(log.length, 1, mode);
    assert.match(log[0], /^\d{4}-\d\d-\d\dT[\d:.]+Z plan-dispatch\.mjs session-1a2b3c4d\S* the local time could not be read from Windows/, mode);
  };
  // the command makes it the same way
  const commandCase = async (mode) => {
    const w2 = mkWork();
    const swap2 = preload(w2);
    const c = await spawnP(process.execPath, ['--require', swap2, MAKE], { cwd: w2.cwd,
      env: { ...envFor(w2, { env: { PLAN_TEST_PS: mode }, windows: true }), DSH_SESSION_ID: SID } });
    const ms2 = Number(readFileSync(`${swap2}.ms`, 'utf8'));
    assert.equal(c.status, 0, `${mode}, command: ${c.stderr}`);
    assert.ok(ms2 < 5000, `${mode}, command: the run took ${ms2} ms`);
    assert.ok(readFileSync(planFile(w2, ID8), 'utf8').includes(`Holder: ${SID}, since ${nodeText} (clock of node).`), `${mode}, command`);
    assert.equal(records(w2, SID)[0].local, `${nodeText} (clock of node)`, `${mode}, command`);
    assert.equal(c.stdout, `Plan of this session: ${planFile(w2, ID8)} (made now).\n`, `${mode}, command`);
  };
  // the four runs start at the same time
  await Promise.all(['fails', 'slow'].flatMap((mode) => [hookCase(mode), commandCase(mode)]));
});

test('T50: clean up, two state files whose names start with the folder\'s 8 characters: the folder stays', () => {
  for (const [name, second] of [['two session- files', 'session-9c8d7e6f-aaaa-4000-8000-00000000ffff.jsonl'],
    ['a session- file and a bare-uuid file', '9c8d7e6f-1111-4222-8333-444455556666.jsonl']]) {
    const w = mkWork();
    const id8 = seedPlan(w, OTHER, { ageHours: 25 });                  // a folder that would be removed with one state file
    writeFileSync(join(w.state, second), readFileSync(join(w.state, `${OTHER}.jsonl`)));   // the same records under a second name
    run(HOOK_A, ups(SID, w), w);
    assert.ok(existsSync(planFile(w, id8)), `the folder stays: ${name}`);
    assert.ok(!records(w, OTHER).some((r) => r.event === 'cleaned'), `no cleaned record: ${name}`);
  }
  // Control: the same folder with one state file is removed by the same run.
  const c = mkWork();
  const cId8 = seedPlan(c, OTHER, { ageHours: 25 });
  run(HOOK_A, ups(SID, c), c);
  assert.ok(!existsSync(planDir(c, cId8)), 'control: with one state file the folder is removed');
});

test('T51: clean up, the record\'s cwd written with forward slashes and in another letter case: the folder is removed', () => {
  const flip = (p) => p.replace(/\\/g, '/').toUpperCase();
  // (a) the record's cwd in the other form
  const w = mkWork();
  const id8 = seedPlan(w, OTHER, { ageHours: 25, recordCwd: flip(w.cwd) });
  run(HOOK_A, ups(SID, w), w);
  assert.ok(!existsSync(planDir(w, id8)), 'the folder is removed: the record in the other form');
  assert.deepEqual(records(w, OTHER).map((r) => r.event), ['made', 'cleaned']);
  // (b) the cwd of the run in the other form
  const w2 = mkWork();
  const id82 = seedPlan(w2, OTHER, { ageHours: 25 });
  run(HOOK_A, ups(SID, w2, { cwd: flip(w2.cwd) }), w2);
  assert.ok(!existsSync(planDir(w2, id82)), 'the folder is removed: the cwd of the run in the other form');
  assert.deepEqual(records(w2, OTHER).map((r) => r.event), ['made', 'cleaned']);
});

// ---- the rule of spec M1: no plan hook reads `plan\hooks-on`; the command prints no line about the hooks ----------------------
// Each test below puts the file in each of its states (SWITCH_STATES) and expects the same answer in all of them: the answer hook A
// gives in a folder with no such file, which is the package's (hook A makes the plan of a session that has none, spec R1, R2).

const STATE_NAMES = Object.keys(SWITCH_STATES);
const SOME_STATES = ['no file', 'an empty file', 'except <id8>'];
const TOP_STATES = ['no file', 'an empty file'];
test('no switch c1: A makes the plan: a session the human talks to with no plan file and no record gets PLAN.md made, line 1 with made now and the Not filled in line, one made record, with `plan\\hooks-on` in each of its states (the `except <id8>` ones too), and in a folder with no `plan\\`', () => {
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    const r = run(HOOK_A, ups(SID, w), w);
    assert.notEqual(r.stdout, '', `no byte: ${state}`);
    assert.deepEqual(linesOf(r), [line1Of(w, ID8, { plan: true }), NOT_FILLED_PLAN], state);
    assert.deepEqual(planFolders(w), [ID8], `the plan folder is made: ${state}`);
    assert.deepEqual(treeOf(join(w.cwd, 'plan')), [`${ID8}/.gitignore`, `${ID8}/PLAN.md`], `PLAN.md and .gitignore are made: ${state}`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)), state);
    assert.deepEqual(stateFiles(w), [`${SID}.jsonl`], `the state file: ${state}`);
    assert.deepEqual(records(w, SID).map((x) => [x.event, x.cwd]), [['made', w.cwd]], `one made record: ${state}`);
    assert.ok(!existsSync(join(w.state, 'errors.log')), state);
  }
  const b = mkBare();
  const r = run(HOOK_A, ups(SID, b), b);
  assert.deepEqual(linesOf(r), [line1Of(b, ID8, { plan: true }), NOT_FILLED_PLAN], 'a folder with no plan\\');
  assert.deepEqual(treeOf(join(b.cwd, 'plan')), [`${ID8}/.gitignore`, `${ID8}/PLAN.md`], 'plan\\<id8>\\PLAN.md and .gitignore made in a folder that had no plan\\');
  assert.deepEqual(stateFiles(b), [`${SID}.jsonl`]);
});

test('no switch c2: A, the plan file of the session exists: the lines it prints today, with `plan\\hooks-on` in each of its states: line 1 with no made now, the Not filled in line, the spec files, line 4; no file made and no record written; a bare-uuid session and a plan made by the command too', () => {
  const lines = (w, sid) => linesOf(run(HOOK_A, ups(sid, w), w));
  for (const state of STATE_NAMES) {
    // (i) T7: a rule line not filled in
    const w1 = mkWork();
    setSwitch(w1, state, ID8);
    const text = planText({ known: [KNOWN_TEMPLATE_LINE] });
    writePlan(w1, ID8, text);
    assert.deepEqual(lines(w1, SID), [line1Of(w1, ID8), `Not filled in, PLAN.md: lines ${lineNo(text, KNOWN_TEMPLATE_LINE)}.`], `${state}: a rule line not filled in`);
    assert.deepEqual(treeOf(join(w1.cwd, 'plan')), [`${ID8}/PLAN.md`], `no file made: ${state}`);
    assert.deepEqual(stateFiles(w1), [], `no record written: ${state}`);
    // (ii) T10c: the sample pair gives line 1 alone, and it names the spec file
    const w2 = mkWork();
    setSwitch(w2, state, ID8);
    writePlan(w2, ID8, fixture('sample-plan.txt'));
    writeFileSync(specPath(w2, ID8, '1'), fixture('sample-spec.txt'));
    assert.deepEqual(lines(w2, SID), [line1Of(w2, ID8, { specs: ['SPEC-1.md'] })], `${state}: the sample pair`);
    // (iii) T11: a step in work with 2 pieces for other sessions and no review: line 4 after line 1
    const w3 = mkWork();
    setSwitch(w3, state, ID8);
    writePlan(w3, ID8, planText({ tail: stepBlock(1, ['implementer', 'reviewer']) }));
    const ls3 = lines(w3, SID);
    assert.equal(ls3[0], line1Of(w3, ID8), `${state}: line 1`);
    assert.deepEqual(ls3.filter((l) => l.startsWith('Step ')), [line4Of(w3, ID8, 1, 2)], `${state}: line 4`);
  }
  for (const state of SOME_STATES) {
    // (iv) T33: a bare-uuid session whose plan the command made
    const w4 = mkWork();
    setSwitch(w4, state, SUB8);
    makeFor(w4, SUB);
    assert.deepEqual(lines(w4, SUB), [line1Of(w4, SUB8), NOT_FILLED_PLAN], `${state}: bare-uuid session`);
    // (v) a session the human talks to whose plan the command made: one made record, the file as made
    const w5 = mkWork();
    setSwitch(w5, state, ID8);
    makeFor(w5, SID);
    const made = readFileSync(planFile(w5, ID8));
    assert.deepEqual(lines(w5, SID), [line1Of(w5, ID8), NOT_FILLED_PLAN], `${state}: plan made by the command`);
    assert.ok(readFileSync(planFile(w5, ID8)).equals(made), `the file is as made: ${state}`);
    assert.deepEqual(records(w5, SID).map((r) => r.event), ['made'], `no record written: ${state}`);
  }
});

test('no switch c3: A, a session the human talks to, its plan file gone, its last made or cleaned record a made in this folder: the line `This session has no plan file: ...` as today, with the local text of the made record; nothing made and nothing written; a map record after it does not hide it; with `plan\\hooks-on` in each of its states', () => {
  for (const state of STATE_NAMES) {
    for (const withMap of [false, true]) {
      const w = mkWork();
      setSwitch(w, state, ID8);
      mkdirSync(w.state, { recursive: true });
      const recs = [{ event: 'made', time: at(NOW, -3), local: SEED_LOCAL, cwd: w.cwd, hash: sha('x') }];
      if (withMap) recs.push({ event: 'map', time: at(NOW, -2), local: '2026-12-02 09:09', hash: 'y' });
      writeFileSync(join(w.state, `${SID}.jsonl`), recs.map((r) => `${JSON.stringify(r)}\n`).join(''));
      const ls = linesOf(run(HOOK_A, ups(SID, w), w));
      assert.deepEqual(ls, [line1bOf(SEED_LOCAL)], `${state}, map record: ${withMap}`);
      assert.deepEqual(planFolders(w), [], `no folder made: ${state}, map record: ${withMap}`);
      assert.equal(records(w, SID).length, recs.length, `no record written: ${state}, map record: ${withMap}`);
    }
  }
});

test('no switch c4: A, no plan file: a session the human talks to gets the plan made unless the last made or cleaned record is a made in this folder; (i) no record, (ii) the last record is cleaned, (iii) the made record is of a folder that is gone, (iv) the made record is of another folder that stands: PLAN.md made here, one made record appended; (v) a bare-uuid session whose last record is made: no byte, no file, no record written; control: a made record of this folder gets the line; with `plan\\hooks-on` in each of its states', () => {
  const seed = (w, sid, recs) => {
    mkdirSync(w.state, { recursive: true });
    writeFileSync(join(w.state, `${sid}.jsonl`), recs.map((r) => `${JSON.stringify(r)}\n`).join(''));
  };
  const madeAt = (cwd, hoursBefore = 3) => ({ event: 'made', time: at(NOW, -hoursBefore), local: SEED_LOCAL, cwd, hash: sha('x') });
  for (const state of STATE_NAMES) {
    const cases = {
      'no record': () => ({ sid: SID, id8: ID8, recs: [], makes: true }),
      'the last record is cleaned': (w) => ({ sid: SID, id8: ID8, recs: [madeAt(w.cwd, 30), { event: 'cleaned', time: at(NOW, -5) }], makes: true }),
      'the made record is of a folder that is gone': () => ({ sid: SID, id8: ID8, recs: [madeAt('C:\\somewhere\\else')], makes: true }),
      'the made record is of another folder that stands': (w) => {
        const p = join(w.root, 'other work');
        mkdirSync(join(p, 'plan'), { recursive: true });
        return { sid: SID, id8: ID8, recs: [madeAt(p)], makes: true };
      },
      'a bare-uuid session whose last record is made in this folder': (w) => ({ sid: SUB, id8: SUB8, recs: [madeAt(w.cwd)], makes: false }),
    };
    for (const [name, make] of Object.entries(cases)) {
      const w = mkWork();
      const c = make(w);
      setSwitch(w, state, c.id8);
      if (c.recs.length > 0) seed(w, c.sid, c.recs);
      const before = existsSync(w.state) ? readdirSync(w.state).sort() : [];
      const sizes = before.map((n) => readFileSync(join(w.state, n), 'utf8'));
      const r = run(HOOK_A, ups(c.sid, w), w);
      if (c.makes) {
        assert.deepEqual(linesOf(r), [line1Of(w, ID8, { plan: true }), NOT_FILLED_PLAN], `${state}: ${name}`);
        assert.deepEqual(planFolders(w), [ID8], `the plan folder is made: ${state}: ${name}`);
        assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)), `${state}: ${name}`);
        const recs = records(w, SID);
        assert.deepEqual(recs.slice(0, c.recs.length), c.recs, `the records before are as they were: ${state}: ${name}`);
        assert.deepEqual(recs.slice(c.recs.length).map((x) => [x.event, x.cwd]), [['made', w.cwd]], `one made record appended: ${state}: ${name}`);
      } else {
        assert.equal(r.stdout, '', `${state}: ${name}`);
        assert.deepEqual(planFolders(w), [], `no folder made: ${state}: ${name}`);
        const after = existsSync(w.state) ? readdirSync(w.state).sort() : [];
        assert.deepEqual(after, before, `no state file made: ${state}: ${name}`);
        assert.deepEqual(after.map((n) => readFileSync(join(w.state, n), 'utf8')), sizes, `no record written: ${state}: ${name}`);
      }
    }
    // Control: the same lookup with a made record of this folder finds the line and makes no file.
    const w = mkWork();
    setSwitch(w, state, ID8);
    seed(w, SID, [madeAt(w.cwd)]);
    assert.deepEqual(linesOf(run(HOOK_A, ups(SID, w), w)), [line1bOf(SEED_LOCAL)], `control: ${state}`);
    assert.deepEqual(planFolders(w), [], `control, no folder made: ${state}`);
  }
});

test('no switch c5: the clean up of other sessions\' untouched plan folders runs as the package\'s does in a folder that has plan\\, for a session with no plan of its own: the folder 25 hours old goes with a cleaned record, the one 23 hours old stays; the plan of the session of the run is made in the same run (line 1 with made now, one made record); with `plan\\hooks-on` in each of its states; in a folder with no plan\\ the plan is made', () => {
  const THIRD = 'session-aaaa1111-0000-4000-8000-00000000cafe';
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    const old = seedPlan(w, OTHER, { ageHours: 25 });
    const young = seedPlan(w, THIRD, { ageHours: 23 });
    const r = run(HOOK_A, ups(SID, w), w);
    assert.deepEqual(linesOf(r), [line1Of(w, ID8, { plan: true }), NOT_FILLED_PLAN], `${state}: the lines of the plan made now`);
    assert.ok(!existsSync(planDir(w, old)), `the 25 hour folder is gone: ${state}`);
    assert.ok(existsSync(planFile(w, young)), `the 23 hour folder stays: ${state}`);
    const recs = records(w, OTHER);
    assert.equal(recs.length, 2, state);
    assert.deepEqual(recs[1], { event: 'cleaned', time: NOW }, state);
    assert.ok(!records(w, THIRD).some((x) => x.event === 'cleaned'), `no cleaned record for the 23 hour folder: ${state}`);
    assert.ok(existsSync(planFile(w, ID8)), `the plan of the session of the run is made: ${state}`);
    assert.deepEqual(records(w, SID).map((x) => x.event), ['made'], `one made record for the session of the run: ${state}`);
    assert.ok(!existsSync(join(w.state, 'errors.log')), state);
  }
  const b = mkBare();
  const r = run(HOOK_A, ups(SID, b), b);
  assert.equal(linesOf(r)[0], line1Of(b, ID8, { plan: true }));
  assert.ok(existsSync(planFile(b, ID8)), 'a folder with no plan\\ gets the plan');
});

test('no switch d1: the command prints the one line of the plan and no line about the hooks being off: first run (made now), second run (it was there), nothing on stderr; with `plan\\hooks-on` in each of its states, in a folder with no `plan\\`, and with the id from --id', async () => {
  const lineOfRun = (w, sid, now) => {
    const r = runMake(w, sid, { now });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    return r.stdout;
  };
  // the id from --id: the script itself is started, for the arguments it passes on (process.argv)
  const lineOfIdRun = async (w, sid, now) => {
    const r = await spawnP(process.execPath, [MAKE, '--id', sid], { cwd: w.cwd, env: makeEnv(w, undefined, now) });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    return r.stdout;
  };
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    assert.equal(lineOfRun(w, SID, NOW), `Plan of this session: ${planFile(w, ID8)} (made now).\n`, `first run: ${state}`);
    assert.equal(lineOfRun(w, SID, NOW2), `Plan of this session: ${planFile(w, ID8)} (it was there).\n`, `second run: ${state}`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)), state);
  }
  const b = mkBare();
  assert.equal(lineOfRun(b, SID, NOW), `Plan of this session: ${planFile(b, ID8)} (made now).\n`, 'a folder with no plan\\');
  assert.equal(lineOfRun(b, SID, NOW2), `Plan of this session: ${planFile(b, ID8)} (it was there).\n`, 'a folder with no plan\\, second run');
  const w2 = mkWork();
  assert.equal(await lineOfIdRun(w2, SUB, NOW), `Plan of this session: ${planFile(w2, SUB8)} (made now).\n`, '--id, a bare uuid');
  assert.equal(await lineOfIdRun(w2, SUB, NOW2), `Plan of this session: ${planFile(w2, SUB8)} (it was there).\n`, '--id, second run');
});

test('no switch d2: makeOwnPlan called in this process returns code 0 and an out that names the plan and says nothing about the hooks, in a folder with no `plan\\hooks-on` and with an empty one; the second call says it was there', () => {
  const textOf = (v) => (Array.isArray(v) ? v.join('\n') : String(v ?? ''));
  for (const state of TOP_STATES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    const call = (now) => inEnv(w, now, () => makeOwnPlan({ ...process.env, DSH_SESSION_ID: SID }, w.cwd, []));
    const first = call(NOW);
    assert.equal(first.code, 0, state);
    assert.equal(textOf(first.out).trim(), `Plan of this session: ${planFile(w, ID8)} (made now).`, state);
    assert.equal(textOf(first.err), '', state);
    const second = call(NOW2);
    assert.equal(textOf(second.out).trim(), `Plan of this session: ${planFile(w, ID8)} (it was there).`, state);
    assert.doesNotMatch(`${textOf(first.out)}${textOf(second.out)}${textOf(first.err)}${textOf(second.err)}`, /hooks/i, state);
  }
});

// ---- spec M12: with PLAN_FILE_STATE_DIR unset the state folder is `~\.agent-swarm\state`, under both harnesses -------------------

/** stateDir() of plan-lib.mjs with PLAN_FILE_STATE_DIR unset and the variables of `extra` set; the env is put back after. */
async function stateDirWith(extra = {}) {
  const { stateDir } = await import('../plan-lib.mjs');
  const names = ['PLAN_FILE_STATE_DIR', ...Object.keys(extra)];
  const saved = names.map((name) => process.env[name]);
  delete process.env.PLAN_FILE_STATE_DIR;
  Object.assign(process.env, extra);
  try { return stateDir(); } finally {
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
}

test('M12: with PLAN_FILE_STATE_DIR unset, stateDir() ends with `.agent-swarm` and `state`, and is that folder in the home folder', async () => {
  const dir = await stateDirWith();
  assert.deepEqual(dir.split(/[\\/]+/).slice(-2), ['.agent-swarm', 'state'], dir);
  assert.equal(dir, join(homedir(), '.agent-swarm', 'state'));
});

test('M12: with PLAN_FILE_STATE_DIR unset and CLAUDE_PLUGIN_DATA set to another folder, stateDir() is the same folder: a hook run and a typed command reach one folder', async () => {
  const dir = await stateDirWith({ CLAUDE_PLUGIN_DATA: join(tmpdir(), 'a-plugin-data-folder') });
  assert.equal(dir, join(homedir(), '.agent-swarm', 'state'));
});

});
