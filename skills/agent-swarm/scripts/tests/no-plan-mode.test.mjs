// Tests that the plugin holds no handling of Claude Code's plan mode: a payload whose `permission_mode` is `plan` gets, from the dispatch
// guard (dispatch-guard.mjs), from planFileAnswer and from planDispatchAnswer (plan-lib.mjs), what the same payload with `permission_mode`
// `default` gets. The tests hold the plan-mode result against the result of the same payload outside plan mode; they copy no refusal text.
//
// Test      Clause
//   NPM-G1  guard: an `Agent` call of Explore or Plan, prompt with no `Piece:` line, is answered in plan mode as in default mode (no output: cc-hook.mjs leaves these types alone)
//   NPM-G2  guard: the same with a prompt that has a `Piece:` line (the skill's form)
//   NPM-G3  guard: the same for a recorded Claude Code `Agent` payload (fixtures\cc-hook-payloads.jsonl, line `r1-agent-pre`)
//   NPM-G4  guard, keeps: a call of another subagent_type is answered in plan mode as in default mode
//   NPM-F1  planFileAnswer: the first prompt of a session in plan mode is answered, and writes the files, as in default mode
//   NPM-F2  planFileAnswer: a plan-mode prompt in a session that has a plan, or after one, is answered and writes as in default mode
//   NPM-D1  planDispatchAnswer: an `Agent` call of Explore or Plan in plan mode is answered, and writes the files, as in default mode
//   NPM-D2  planDispatchAnswer: the same for one of the seven agents, general-purpose and a call with no subagent_type
//   NPM-D3  planDispatchAnswer, keeps: a called agent's call is answered alike in both modes; a main session's call has an answer
//   NPM-H1  plan-file.mjs and plan-dispatch.mjs started through cc-hook.mjs: the same bytes and files in plan mode as in default mode
//   NPM-K1  keeps: a payload with no `harness` key and `permission_mode` plan gets, from the three scripts, what default gets
// A test works in a temp folder of its own, with an environment of its own, and the folders are removed at the end of the file's run.
// Run: node --test scripts\tests\no-plan-mode.test.mjs
import { describe, test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planFileAnswer, planDispatchAnswer } from '../plan-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const PLUGIN_ROOT = resolve(SCRIPTS, '..', '..', '..'); // the repository's root: `${CLAUDE_PLUGIN_ROOT}` of hooks\hooks.json
const FRONT = join(SCRIPTS, 'cc-hook.mjs');
const FIXTURE = join(HERE, 'fixtures', 'cc-hook-payloads.jsonl');
const NOW = '2026-12-03T16:53:00.000Z';

const SESSION = '3f6c1a90-5b2d-4e7a-9c84-0d1e2f3a4b5c';
const AGENT_ID = 'a9f2c41d7e3b05a68';
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const seven = (type) => `agent-swarm:agent-swarm-${type}`;
// A prompt with no `Piece:` line, and one in the skill's form.
const PLAIN = 'Find where the hook scripts are registered and report the file names.';
const SKILL_PROMPT = 'Piece: 2 of 3 — the others read docs\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';

// ---- the tests run at the same time ---------------------------------------------------------------------------------------------
// `test` collects the tests, and the describe at the end of the file runs them with a concurrency. A case that starts a node process waits
// for that process only, and at most SPAWN_LIMIT of this file's processes go at once. A test keeps to its own work folder (mkWork); the cases
// of a test that start processes and compare files each have a work folder of their own, so that none reads what another one writes.
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const SPAWN_LIMIT = 4;
let running = 0;
const waiting = [];
/** `node file args` with `input` on stdin: { status, signal, stdout, stderr, error }; it starts when fewer than SPAWN_LIMIT of this file's runs are going. */
async function runNodeProcess(args, { input, env, cwd, timeout }) {
  if (running >= SPAWN_LIMIT) await new Promise((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await new Promise((resolve) => {
      const out = { stdout: '', stderr: '' };
      const child = spawn(process.execPath, args, { env, cwd, timeout, windowsHide: true });
      child.stdout.setEncoding('utf8').on('data', (chunk) => { out.stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { out.stderr += chunk; });
      child.stdin.on('error', () => {});
      child.on('error', (error) => resolve({ ...out, status: null, signal: null, error }));
      child.on('close', (status, signal) => resolve({ ...out, status, signal }));
      child.stdin.end(input);
    });
  } finally {
    const next = waiting.shift();
    if (next) next(); else running -= 1;
  }
}

// ---- the temp folders and the environment of a run ------------------------------------------------------------------------------
const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

/** A work folder per test: `cwd`, the state folder (PLAN_FILE_STATE_DIR), the plugin's data folder and the home folder, under one temp root. */
function mkWork() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'no-plan-mode-test-')));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state'), data: join(root, 'data'), home: join(root, 'home') };
  /** Empties the four folders and makes `cwd` and the home folder; `planFolder` also makes `cwd\plan\`. */
  w.reset = ({ planFolder = false } = {}) => {
    for (const dir of [w.cwd, w.state, w.data, w.home]) rmSync(dir, { recursive: true, force: true });
    mkdirSync(w.home, { recursive: true });
    mkdirSync(planFolder ? join(w.cwd, 'plan') : w.cwd, { recursive: true });
  };
  w.reset();
  return w;
}
/** The machine's DSH_*, CLAUDE*, AGENT_SWARM* and PLAN_FILE* variables stay out; USERPROFILE and HOME are the work folder's home folder. PLAN_FILE_CLOCK=node: plan-lib's local time is node's own, so that no case starts powershell.exe (no case here checks Windows's time). */
function hookEnv(w) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^(DSH_|CLAUDE|AGENT_SWARM|PLAN_FILE|USERPROFILE$|HOME$)/i.test(name)) env[name] = value;
  }
  return {
    ...env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, CLAUDE_PLUGIN_DATA: w.data, CLAUDE_PROJECT_DIR: w.cwd, PLAN_FILE_STATE_DIR: w.state,
    PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node', USERPROFILE: w.home, HOME: w.home,
  };
}
async function exec(file, args, payload, w) {
  const r = await runNodeProcess([file, ...args], { input: JSON.stringify(payload), env: hookEnv(w), cwd: w.cwd, timeout: 120000 });
  assert.equal(r.error, undefined, `could not run ${file}: ${r.error}`);
  assert.equal(r.status, 0, `${args.join(' ') || file} exited ${r.status}${r.signal ? ` (signal ${r.signal})` : ''}: ${r.stderr}`);
  return { stdout: r.stdout, stderr: r.stderr };
}
/** `node cc-hook.mjs <script>` with a Claude Code payload on stdin. */
const front = (script, payload, w) => exec(FRONT, [script], payload, w);
/** A hook script started directly with a payload of DSH's form. */
const direct = (script, payload, w) => exec(join(SCRIPTS, script), [], payload, w);

/** `fn` in this process with the environment of a hook run: the work folder's state folder and clock, its home folder; the machine's DSH and Claude Code variables out. */
function inEnv(w, fn) {
  const names = ['PLAN_FILE_STATE_DIR', 'PLAN_FILE_NOW', 'PLAN_FILE_CLOCK', 'USERPROFILE', 'HOME', 'DSH_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_PROJECT_DIR'];
  const saved = names.map((name) => [name, process.env[name]]);
  for (const name of names) delete process.env[name];
  Object.assign(process.env, { PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node', USERPROFILE: w.home, HOME: w.home });
  try { return fn(); } finally {
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
}

/** The files under `root` as `relative/path` -> its text; the test's picture of what a run wrote. */
function filesOf(root, rel = '') {
  const out = {};
  const dir = rel === '' ? root : join(root, rel);
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(out, filesOf(root, name));
    else out[name] = readFileSync(join(root, name), 'utf8');
  }
  return out;
}
const hasPlan = (files) => Object.keys(files).some((name) => name.endsWith('/PLAN.md'));

// ---- Claude Code payloads -----------------------------------------------------------------------------------------------------
// As Claude Code sends them, for a script started through `cc-hook.mjs`. `mode` undefined leaves the key out (JSON drops an undefined value).
const base = (w, mode, event) => ({
  session_id: SESSION, transcript_path: join(w.root, 'transcript.jsonl'), cwd: w.cwd, permission_mode: mode, hook_event_name: event,
});
const rawPrompt = (w, mode) => ({ ...base(w, mode, 'UserPromptSubmit'), prompt: 'tidy the notes folder' });
/** An Agent call: `type` is the subagent_type (undefined: no key); `over` replaces fields of tool_input; `agent` makes it a called agent's call. */
function rawCall(w, mode, type, over = {}, { agent = false } = {}) {
  return {
    ...base(w, mode, 'PreToolUse'),
    ...(agent ? { agent_id: AGENT_ID, agent_type: seven('lead') } : {}),
    tool_name: 'Agent',
    tool_use_id: 'toolu_01NPMtest',
    tool_input: { description: 'survey the hook scripts', prompt: SKILL_PROMPT, subagent_type: type, run_in_background: true, ...over },
  };
}
// The same events as the hook scripts receive them from `cc-hook.mjs`, for the two functions of plan-lib.mjs called in this process:
// `harness` is `claude-code`, the tool is `subagent`, the session id is `session-<uuid>` (a called agent's: its own id).
const SID = `session-${SESSION}`;
const ccPrompt = (w, mode) => ({
  session_id: SID, hook_event_name: 'UserPromptSubmit', prompt: 'tidy the notes folder', cwd: w.cwd, permission_mode: mode, harness: 'claude-code',
});
function ccCall(w, mode, type, over = {}, { agent = false } = {}) {
  return {
    session_id: agent ? AGENT_ID : SID, ...(agent ? { agent_id: AGENT_ID, agent_type: seven('lead') } : {}),
    hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_use_id: 'toolu_01NPMtest', cwd: w.cwd, permission_mode: mode, harness: 'claude-code',
    tool_input: { description: 'survey the hook scripts', prompt: SKILL_PROMPT, provider: 'anthropic', subagent_type: type, run_in_background: true, ...over },
  };
}
// DSH's form of the same events: no `harness` key, the tool `subagent`, a prompt that starts with `agent-swarm: <type>`.
const dshPrompt = (w, mode) => ({
  session_id: `session-${SESSION}`, transcript_path: '', cwd: w.cwd, permission_mode: mode, hook_event_name: 'UserPromptSubmit', prompt: 'tidy the notes folder',
});
const dshCall = (w, mode, input) => ({
  session_id: `session-${SESSION}`, transcript_path: '', cwd: w.cwd, permission_mode: mode, hook_event_name: 'PreToolUse', tool_name: 'subagent',
  tool_use_id: 'call-1', tool_input: { description: 'x', provider: 'anthropic', model: 'sonnet', reasoning_effort: 'high', ...input },
});
const DSH_FORM = 'agent-swarm: implementer\nPiece: 1 of 1 — test fixture\nTask: check the file';

// ---- the comparison -------------------------------------------------------------------------------------------------------------
/** Runs a check; when it throws, the first line of its message goes into `problems` and the test goes on, so that one run shows the checks that fail. */
function soft(problems, fn) {
  try { fn(); } catch (e) { problems.push(String(e.message).split('\n')[0].slice(0, 500)); }
}
const assertNoProblems = (problems) => assert.equal(problems.length, 0, `${problems.length} check(s) failed:\n${problems.join('\n')}`);
const show = (text) => JSON.stringify(text === null || text === undefined ? text : String(text).slice(0, 160));

/** True when the run printed the refusal of a PreToolUse hook (a `deny` decision), whatever its text. */
function isDeny(stdout) {
  if (stdout === '') return false;
  const out = JSON.parse(stdout).hookSpecificOutput;
  return out.hookEventName === 'PreToolUse' && out.permissionDecision === 'deny';
}
/** The permission-mode check that matters: what the plan-mode run printed is what the default-mode run printed. */
function sameBytes(problems, label, plan, def) {
  soft(problems, () => assert.equal(plan.stdout, def.stdout, `${label}: plan mode printed ${show(plan.stdout)}, default mode printed ${show(def.stdout)}`));
}

/** A guard run of `makeCall(mode)` in plan mode and in default mode: `{ plan, default }`, with the output of each run. */
async function guardPair(w, makeCall, run = front) {
  const [plan, def] = await Promise.all([run('dispatch-guard.mjs', makeCall('plan'), w), run('dispatch-guard.mjs', makeCall('default'), w)]);
  return { plan, default: def };
}

/**
 * The answer and the files a function call left, for `modes` in turn in one reset work folder (a session's prompts, one after the other):
 * one { answer, files } per mode. `call(mode)` is the call, made in this process with the environment of a hook run.
 */
function runModes(w, modes, call, { planFolder = false, setup } = {}) {
  w.reset({ planFolder });
  if (setup) setup(w);
  return modes.map((mode) => {
    const answer = inEnv(w, () => call(mode));
    return { answer, files: filesOf(w.root) };
  });
}
/** The plan-mode steps and the default-mode steps of `call` hold the same answers and the same files, step by step. */
function sameSteps(problems, label, plan, def) {
  assert.equal(plan.length, def.length, label);
  plan.forEach((step, i) => {
    soft(problems, () => assert.equal(step.answer, def[i].answer, `${label}, step ${i + 1}: plan mode answered ${show(step.answer)}, default mode answered ${show(def[i].answer)}`));
    soft(problems, () => assert.deepEqual(Object.keys(step.files).sort(), Object.keys(def[i].files).sort(), `${label}, step ${i + 1}: the files of plan mode and of default mode`));
    soft(problems, () => assert.deepEqual(step.files, def[i].files, `${label}, step ${i + 1}: the text of the files`));
  });
}

// ============================== (a) the dispatch guard ====================================================================================

test('NPM-G1 dispatch guard: an Agent call of Explore or Plan with no Piece: line is answered in plan mode as in default mode (no output), whatever its run_in_background, in a main session and in a called agent', async () => {
  const w = mkWork();
  const problems = [];
  const rows = [['no background key', undefined], ['run_in_background false', false], ['run_in_background true', true]];
  const cases = [];
  for (const type of ['Explore', 'Plan']) {
    for (const agent of [false, true]) {
      for (const [what, background] of rows) cases.push({ type, agent, background, label: `${type}, ${agent ? 'called agent' : 'main session'}, ${what}` });
    }
  }
  const pairs = await Promise.all(cases.map(({ type, agent, background }) => guardPair(w, (mode) => rawCall(w, mode, type, { prompt: PLAIN, run_in_background: background }, { agent }))));
  cases.forEach(({ label }, i) => {
    const pair = pairs[i];
    soft(problems, () => assert.equal(pair.default.stdout, '', `control, ${label}: default mode prints ${show(pair.default.stdout)}`));
    sameBytes(problems, label, pair.plan, pair.default);
  });
  assertNoProblems(problems);
});

test('NPM-G2 dispatch guard: an Agent call of Explore or Plan with a Piece: line (the skill\'s form) is answered in plan mode as in default mode (no output), whatever its run_in_background', async () => {
  const w = mkWork();
  const problems = [];
  const rows = [['no background key', undefined], ['run_in_background false', false], ['run_in_background true', true]];
  const cases = [];
  for (const type of ['Explore', 'Plan']) {
    for (const agent of [false, true]) {
      for (const [what, background] of rows) cases.push({ type, agent, background, label: `${type}, ${agent ? 'called agent' : 'main session'}, ${what}` });
    }
  }
  const pairs = await Promise.all(cases.map(({ type, agent, background }) => guardPair(w, (mode) => rawCall(w, mode, type, { run_in_background: background }, { agent }))));
  cases.forEach(({ label }, i) => {
    const pair = pairs[i];
    soft(problems, () => assert.equal(pair.default.stdout, '', `control, ${label}: default mode prints ${show(pair.default.stdout)}`));
    sameBytes(problems, label, pair.plan, pair.default);
  });
  assertNoProblems(problems);
});

test('NPM-G3 dispatch guard: the recorded Claude Code Agent payload, with subagent_type Explore or Plan, is answered in plan mode as in default mode (no output)', async () => {
  const w = mkWork();
  const recorded = readFileSync(FIXTURE, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)).find((record) => record.name === 'r1-agent-pre');
  assert.ok(recorded, 'the fixture has the line r1-agent-pre');
  assert.equal(recorded.payload.tool_name, 'Agent');
  const problems = [];
  const cases = [];
  for (const type of ['Explore', 'Plan']) {
    for (const extra of [{}, { prompt: SKILL_PROMPT }]) {
      const label = `${type}, ${extra.prompt ? 'prompt with a Piece: line' : 'the recorded prompt'}`;
      const makeCall = (mode) => ({
        ...recorded.payload, cwd: w.cwd, permission_mode: mode,
        tool_input: { ...recorded.payload.tool_input, subagent_type: type, ...extra },
      });
      cases.push({ label, pair: guardPair(w, makeCall) });
    }
  }
  const pairs = await Promise.all(cases.map(({ pair }) => pair));
  for (const [i, { label }] of cases.entries()) {
    const pair = pairs[i];
    soft(problems, () => assert.equal(pair.default.stdout, '', `control, ${label}: default mode prints ${show(pair.default.stdout)}`));
    sameBytes(problems, label, pair.plan, pair.default);
  }
  assertNoProblems(problems);
});

test('NPM-G4 dispatch guard, keeps: in plan mode a call of another subagent_type (general-purpose, explore, Explorer, no subagent_type, the seven with and with no Piece: line) is answered as in default mode', async () => {
  const w = mkWork();
  const problems = [];
  const answers = { refused: 0, passed: 0 };
  const cases = [];
  for (const type of ['general-purpose', 'explore', 'EXPLORE', 'Explorer', 'Planner', 'plan', undefined]) {
    cases.push([`type ${show(type)}`, (mode) => rawCall(w, mode, type)]);
    cases.push([`type ${show(type)}, no Piece: line`, (mode) => rawCall(w, mode, type, { prompt: PLAIN })]);
  }
  for (const type of TYPES) {
    cases.push([`${type} in the skill's form`, (mode) => rawCall(w, mode, seven(type))]);
    cases.push([`${type} with no Piece: line`, (mode) => rawCall(w, mode, seven(type), { prompt: PLAIN })]);
    cases.push([`${type}, run_in_background false`, (mode) => rawCall(w, mode, seven(type), { run_in_background: false })]);
  }
  const pairs = await Promise.all(cases.map(([, makeCall]) => guardPair(w, makeCall)));
  for (const [i, [label]] of cases.entries()) {
    const pair = pairs[i];
    if (isDeny(pair.default.stdout)) answers.refused += 1; else answers.passed += 1;
    sameBytes(problems, label, pair.plan, pair.default);
  }
  assert.ok(answers.refused > 0 && answers.passed > 0, `control: the cases hold a refusal and a pass in default mode (${JSON.stringify(answers)})`);
  assertNoProblems(problems);
});

// ============================== (b) planFileAnswer ========================================================================================

test('NPM-F1 planFileAnswer: the first prompt of a session in plan mode is answered, and writes the files (the plan and its record), as the prompt in default mode, with no plan\\ folder and with one', () => {
  const w = mkWork();
  const problems = [];
  for (const planFolder of [false, true]) {
    const label = `plan\\ folder ${planFolder}`;
    const plan = runModes(w, ['plan'], (mode) => planFileAnswer(ccPrompt(w, mode)), { planFolder });
    const def = runModes(w, ['default'], (mode) => planFileAnswer(ccPrompt(w, mode)), { planFolder });
    soft(problems, () => assert.notEqual(def[0].answer, null, `control, ${label}: default mode answers`));
    soft(problems, () => assert.ok(hasPlan(def[0].files), `control, ${label}: default mode writes the plan: ${Object.keys(def[0].files).join(', ')}`));
    sameSteps(problems, label, plan, def);
  }
  assertNoProblems(problems);
});

test('NPM-F2 planFileAnswer: in a session that has a plan, a prompt in plan mode (alone, first, or in the middle) is answered, and writes the files, as the same prompt in default mode', () => {
  const w = mkWork();
  const problems = [];
  const sequences = [['default', 'plan'], ['plan', 'default'], ['plan', 'plan'], ['default', 'plan', 'default'], ['default', 'default', 'plan']];
  for (const modes of sequences) {
    const label = `prompts ${modes.join(', ')}`;
    const plan = runModes(w, modes, (mode) => planFileAnswer(ccPrompt(w, mode)));
    const def = runModes(w, modes.map(() => 'default'), (mode) => planFileAnswer(ccPrompt(w, mode)));
    soft(problems, () => assert.notEqual(def[0].answer, null, `control, ${label}: the first default prompt answers`));
    sameSteps(problems, label, plan, def);
  }
  assertNoProblems(problems);
});

// ============================== (c) planDispatchAnswer ====================================================================================

/** The layouts of the work folder before an Agent call: no PLAN.md, and a PLAN.md made at a prompt (its Steps table has no filled row). */
const LAYOUTS = [
  ['no PLAN.md', undefined],
  ['a PLAN.md with no filled Steps row', (w) => { inEnv(w, () => planFileAnswer(ccPrompt(w, 'default'))); }],
];
/** A call of planDispatchAnswer in plan mode and in default mode in the two layouts: the answers and files must be alike. `makeCall(mode)` gives the payload. */
function checkDispatch(problems, w, label, makeCall, { control = true } = {}) {
  for (const [layout, setup] of LAYOUTS) {
    const run = (mode) => runModes(w, [mode], (m) => planDispatchAnswer(makeCall(m)), { setup });
    const plan = run('plan');
    const def = run('default');
    if (control) soft(problems, () => assert.notEqual(def[0].answer, null, `control, ${label}, ${layout}: default mode answers`));
    sameSteps(problems, `${label}, ${layout}`, plan, def);
  }
}

test('NPM-D1 planDispatchAnswer: an Agent call of Explore or Plan in plan mode is answered, and writes the files, as the same call in default mode, with no PLAN.md and with a PLAN.md that has no filled Steps row', () => {
  const w = mkWork();
  const problems = [];
  for (const type of ['Explore', 'Plan']) {
    checkDispatch(problems, w, `${type}, skill's form`, (mode) => ccCall(w, mode, type));
    checkDispatch(problems, w, `${type}, plain prompt`, (mode) => ccCall(w, mode, type, { prompt: PLAIN }));
  }
  assertNoProblems(problems);
});

test('NPM-D2 planDispatchAnswer: an Agent call of one of the seven agents, of general-purpose, of explore and with no subagent_type in plan mode is answered, and writes the files, as in default mode', () => {
  const w = mkWork();
  const problems = [];
  for (const type of TYPES) checkDispatch(problems, w, type, (mode) => ccCall(w, mode, seven(type)));
  for (const [what, type] of [['general-purpose', 'general-purpose'], ['explore', 'explore'], ['no subagent_type', undefined]]) {
    checkDispatch(problems, w, what, (mode) => ccCall(w, mode, type));
  }
  assertNoProblems(problems);
});

test('NPM-D3 planDispatchAnswer, keeps: a called agent\'s Agent call is answered alike in plan mode and in default mode; the main session\'s call of the same type has an answer in default mode', () => {
  const w = mkWork();
  const problems = [];
  for (const type of ['Explore', 'Plan', seven('implementer'), 'general-purpose']) {
    const label = `type ${type}`;
    checkDispatch(problems, w, `${label}, called agent`, (mode) => ccCall(w, mode, type, {}, { agent: true }), { control: false });
    const main = runModes(w, ['default'], (mode) => planDispatchAnswer(ccCall(w, mode, type)));
    soft(problems, () => assert.notEqual(main[0].answer, null, `control, ${label}: the main session's call has an answer in default mode`));
  }
  assertNoProblems(problems);
});

// ============================== the hook scripts through cc-hook.mjs ======================================================================

test('NPM-H1 plan-file.mjs and plan-dispatch.mjs started through cc-hook.mjs print the same bytes and write the same files in plan mode as in default mode', async () => {
  const problems = [];
  // A case has a work folder of its own (its plan-mode run and its default-mode run go one after the other in it); the cases run at the same time.
  const both = async (script, makeInput) => {
    const w = mkWork();
    const out = {};
    for (const mode of ['plan', 'default']) {
      w.reset();
      out[mode] = { r: await front(script, makeInput(w, mode), w), files: filesOf(w.root) };
    }
    return out;
  };
  // `prints`: whether default mode prints an answer; for Explore and Plan it prints none, as cc-hook.mjs ends plan-dispatch.mjs for them at once.
  const cases = [
    ['plan-file.mjs, a prompt', 'plan-file.mjs', (w, mode) => rawPrompt(w, mode), true],
    ['plan-dispatch.mjs, Explore', 'plan-dispatch.mjs', (w, mode) => rawCall(w, mode, 'Explore'), false],
    ['plan-dispatch.mjs, Plan', 'plan-dispatch.mjs', (w, mode) => rawCall(w, mode, 'Plan'), false],
    ['plan-dispatch.mjs, the implementer', 'plan-dispatch.mjs', (w, mode) => rawCall(w, mode, seven('implementer')), true],
  ];
  const pairs = await Promise.all(cases.map(([, script, makeInput]) => both(script, makeInput)));
  for (const [i, [label, , , prints]] of cases.entries()) {
    const pair = pairs[i];
    soft(problems, () => assert.equal(pair.default.r.stdout !== '', prints, `control, ${label}: default mode ${prints ? 'prints' : 'prints nothing'}, got ${show(pair.default.r.stdout)}`));
    soft(problems, () => assert.equal(pair.plan.r.stdout, pair.default.r.stdout, `${label}: plan mode printed ${show(pair.plan.r.stdout)}, default mode printed ${show(pair.default.r.stdout)}`));
    soft(problems, () => assert.deepEqual(pair.plan.files, pair.default.files, `${label}: the files of plan mode and of default mode`));
  }
  assertNoProblems(problems);
});

// ============================== a payload with no harness key =============================================================================

test('NPM-K1 keeps: a payload of DSH\'s form (no harness key) with permission_mode plan gets, from the three scripts, the bytes and files it gets with default', async () => {
  const problems = [];
  const both = async (script, makeInput) => {
    const w = mkWork();
    const out = {};
    for (const mode of ['plan', 'default']) {
      w.reset();
      out[mode] = { r: await direct(script, makeInput(w, mode), w), files: filesOf(w.root) };
    }
    return out;
  };
  const cases = [
    ['plan-file.mjs', 'plan-file.mjs', (w, mode) => dshPrompt(w, mode)],
    ['dispatch-guard.mjs, Explore, no Piece: line', 'dispatch-guard.mjs', (w, mode) => dshCall(w, mode, { subagent_type: 'Explore', prompt: PLAIN })],
    ['dispatch-guard.mjs, Plan, no Piece: line', 'dispatch-guard.mjs', (w, mode) => dshCall(w, mode, { subagent_type: 'Plan', prompt: PLAIN })],
    ['dispatch-guard.mjs, Explore, with a Piece: line', 'dispatch-guard.mjs', (w, mode) => dshCall(w, mode, { subagent_type: 'Explore', prompt: DSH_FORM })],
    ['plan-dispatch.mjs, Explore', 'plan-dispatch.mjs', (w, mode) => dshCall(w, mode, { subagent_type: 'Explore', prompt: DSH_FORM })],
    ['plan-dispatch.mjs, no subagent_type', 'plan-dispatch.mjs', (w, mode) => dshCall(w, mode, { prompt: DSH_FORM })],
  ];
  let printed = 0;
  const pairs = await Promise.all(cases.map(([, script, makeInput]) => both(script, makeInput)));
  for (const [i, [label]] of cases.entries()) {
    const pair = pairs[i];
    if (pair.default.r.stdout !== '') printed += 1;
    soft(problems, () => assert.equal(pair.plan.r.stdout, pair.default.r.stdout, `${label}: plan mode printed ${show(pair.plan.r.stdout)}, default mode printed ${show(pair.default.r.stdout)}`));
    soft(problems, () => assert.deepEqual(pair.plan.files, pair.default.files, `${label}: the files of plan mode and of default mode`));
  }
  assert.ok(printed > 0, 'control: default mode printed an answer for at least one of the cases');
  assertNoProblems(problems);
});

describe('no-plan-mode', { concurrency: 16 }, () => { for (const [name, fn] of tests) nodeTest(name, fn); });
