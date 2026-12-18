// Tests for ../dispatch-guard.mjs: each test sends one PreToolUse payload, as the Claude Code hooks bridge sends it, and
// checks the hook's decision. Run: node --test tests\dispatch-guard.test.mjs
import { describe, test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dshHits } from './dsh-names.mjs';
import { readSettings } from '../settings.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'dispatch-guard.mjs');

// The guard is a script that reads its payload when it starts and ends the process, so a case starts a node process. The tests of the file run
// at the same time (`test` collects them, and the describe at the end of the file runs them with a concurrency), and so do the processes, at most
// SPAWN_LIMIT at once, so that a case waits for its own process only. A test that changes a folder, a file or a variable another one reads is
// written so that it does not: each has its own folder, and the environment of a run is the one built when the run is asked for.
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const SPAWN_LIMIT = 10;
let running = 0;
const waiting = [];
/** `node args` with `input` on stdin: { status, signal, stdout, stderr, error }; it starts when fewer than SPAWN_LIMIT of this file's runs are going. */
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

// The environment of each run of the guard (row HC): a copy of this process's, without a name that a settings reader or a
// harness check could read (AGENT_SWARM_*, CLAUDE*, DSH_*), and with USERPROFILE and HOME at an empty temp folder, so that
// no AGENT_SWARM_SETTINGS, CLAUDECODE or USERPROFILE of the machine reaches the guard. A test sets what it needs through `env`.
const SCRATCH = realpathSync.native(mkdtempSync(join(tmpdir(), 'dispatch-guard-test-')));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const EMPTY_HOME = join(SCRATCH, 'home');
mkdirSync(EMPTY_HOME);
function guardEnv(extra = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^(AGENT_SWARM|CLAUDE|DSH_|USERPROFILE$|HOME$)/i.test(name)) env[name] = value;
  }
  return { ...env, USERPROFILE: EMPTY_HOME, HOME: EMPTY_HOME, ...extra };
}

// `top` adds fields beside tool_input in the payload (harness, agent_id); `env` adds variables to the guard's environment; `unset` names
// variables deleted from the guard's process before it starts (on Windows a process started without USERPROFILE is given it back).
async function pre(tool, toolInput, { bom = false, event = 'PreToolUse', cwd, top = {}, env = {}, unset = [] } = {}) {
  const payload = JSON.stringify({
    session_id: 'test', hook_event_name: event, tool_name: tool, tool_input: toolInput, ...(cwd ? { cwd } : {}), ...top,
  });
  const preload = unset.length ? ['--import', `data:text/javascript,${encodeURIComponent(unset.map((name) => `delete process.env[${JSON.stringify(name)}];`).join(''))}`] : [];
  // The environment of the run is built here, before the run waits for its turn: a test that sets a variable of this process around the call (HC-E1) holds it for this line only.
  const r = await runNodeProcess([...preload, HOOK], { input: (bom ? '\uFEFF' : '') + payload, env: guardEnv(env), timeout: 60000 });
  assert.equal(r.status, 0, `hook exited ${r.status}${r.signal ? ` (signal ${r.signal})` : ''}: ${r.stderr}`);
  const out = r.stdout.trim();
  if (!out) return { decision: 'allow' };
  const parsed = JSON.parse(out);
  assert.equal(parsed.hookSpecificOutput?.permissionDecision, 'deny');
  return { decision: 'deny', reason: parsed.hookSpecificOutput.permissionDecisionReason };
}

const FULL = 'agent-swarm: implementer\nPiece: whole — test fixture\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';
const FULL_ARGS = { provider: 'anthropic', model: 'claude-sonnet-5-5', reasoning_effort: 'high' };
const OPUS = 'agent-swarm: reviewer\nPiece: whole — test fixture\nTask: review the diff';
const OPUS_ARGS = { provider: 'anthropic', model: 'claude-opus-5-5', reasoning_effort: 'xhigh' };

test('a subagent call in the form, with its three arguments, is allowed', async () => {
  assert.equal((await pre('subagent', { description: 'x', prompt: FULL, ...FULL_ARGS })).decision, 'allow');
  assert.equal((await pre('subagent', { description: 'x', prompt: OPUS, ...OPUS_ARGS })).decision, 'allow', 'R2 does not apply to a fresh subagent labelled reviewer');
});

test('R2: a fork labelled reviewer is denied; the same fork without that line is allowed', async () => {
  const r = await pre('subagent_fork', { description: 'x', prompt: 'agent-swarm: reviewer\nPiece: whole — test fixture\nTask: review the plan' });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /leave out the line/);
  const ok = await pre('subagent_fork', { description: 'x', prompt: 'Piece: whole — test fixture\nTask: re-read the plan' });
  assert.equal(ok.decision, 'allow');
});

const OLD_NAME = 'subagent-task-division'; // the skill's name before spec M11: no first line of a dispatch after the rename

test('M11: a fork whose first line has the old name is not the fork labelled reviewer of R2: it is allowed, and the same fork with the new name is denied', async () => {
  const rest = '\nPiece: whole — test fixture\nTask: review the plan';
  const old = await pre('subagent_fork', { description: 'x', prompt: `${OLD_NAME}: reviewer${rest}` });
  const control = await pre('subagent_fork', { description: 'x', prompt: `agent-swarm: reviewer${rest}` });
  assert.equal(old.decision, 'allow', `the old first line is denied: ${old.reason}`);
  assert.equal(control.decision, 'deny', 'control: the new first line is the fork labelled reviewer');
});

test('R3: the values of the three arguments are free', async () => {
  const cases = [
    { provider: 'anthropic', model: 'claude-fable-5-1', reasoning_effort: 'xhigh' },
    { provider: 'anthropic', model: 'claude-opus-5-6', reasoning_effort: 'medium' },
    { provider: 'anthropic', model: 'claude-haiku-10-12', reasoning_effort: 'max' },
  ];
  for (const args of cases) {
    assert.equal((await pre('subagent', { description: 'x', prompt: FULL, ...args })).decision, 'allow', JSON.stringify(args));
  }
});

test('R3: a subagent call without provider, model and reasoning_effort is denied, naming where the values come from', async () => {
  const r = await pre('subagent', { description: 'x', prompt: OPUS });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /leaves out provider, model, reasoning_effort\./);
  assert.match(r.reason, /the provider that list_subagent_models names/);
  assert.match(r.reason, /section 8 of the skill agent-swarm/);
  assert.match(r.reason, /list_subagent_models/);
  assert.match(r.reason, /section 9/);
});

test('R3: leaving out one of the three arguments, or setting it to "" or null, is denied', async () => {
  for (const k of ['provider', 'model', 'reasoning_effort']) {
    for (const v of [undefined, '', null]) {
      // JSON.stringify drops an undefined member, so `undefined` sends the call without the argument.
      const r = await pre('subagent', { description: 'x', prompt: OPUS, ...OPUS_ARGS, [k]: v });
      assert.equal(r.decision, 'deny', `${k} = ${JSON.stringify(v)}`);
      assert.match(r.reason, new RegExp(`leaves out ${k}\\.`), `${k} = ${JSON.stringify(v)}`);
    }
  }
});

test('R3: the prompt is not read for the model or the effort: Model: and Effort: lines in it change no decision', async () => {
  // A session that loaded the skill before these two lines left the form still writes them.
  const old = 'agent-swarm: reviewer\nModel: opus-5.5\nEffort: xhigh — not an H row\nPiece: whole — test fixture\nTask: x';
  assert.equal((await pre('subagent', { description: 'x', prompt: old, ...OPUS_ARGS })).decision, 'allow');
  // Arguments that differ from what the lines name pass too.
  assert.equal((await pre('subagent', { description: 'x', prompt: old, ...FULL_ARGS })).decision, 'allow');
  // The lines do not stand in for the arguments.
  const r = await pre('subagent', { description: 'x', prompt: old });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /leaves out provider, model, reasoning_effort\./);
});

test('R3 applies to subagent: the other subagent tools pass without the arguments or with other ones', async () => {
  const prompt = 'agent-swarm: implementer\nPiece: whole — test fixture\nTask: x';
  for (const tool of ['subagent_claude_code', 'subagent_fork', 'subagent_reader', 'subagent_opus', 'subagent_sonnet']) {
    assert.equal((await pre(tool, { description: 'x', prompt })).decision, 'allow', tool);
    assert.equal((await pre(tool, { description: 'x', prompt, provider: 'deepseek' })).decision, 'allow', tool);
  }
});

// R4 prompts: FULL's fields with the Piece line replaced by `pieceLine` (omitted when null) and Task text `task`.
const r4Prompt = (pieceLine, task = 'add the test') => 'agent-swarm: implementer\n'
  + (pieceLine === null ? '' : `${pieceLine}\n`)
  + `Task: ${task}\nContext: tests/test_x.py\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/`;

test('R4: a prompt without a Piece line is denied, naming the skill, before R3 is checked', async () => {
  const r = await pre('subagent', { description: 'x', prompt: 'Task: add the test\nAcceptance: pytest passes' });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /no "Piece:" line/);
  assert.match(r.reason, /Load the agent-swarm skill/);
  assert.doesNotMatch(r.reason, /reasoning_effort/, 'R4 is reported before R3');
});

test('R4: an empty or absent prompt is denied', async () => {
  assert.equal((await pre('subagent_reader', { description: 'x' })).decision, 'deny');
  assert.equal((await pre('subagent_reader', { description: 'x', prompt: '' })).decision, 'deny');
});

test('R4 applies to each subagent tool name', async () => {
  for (const tool of ['subagent', 'subagent_claude_code', 'subagent_fork', 'subagent_reader', 'subagent_opus', 'subagent_sonnet']) {
    assert.equal((await pre(tool, { description: 'x', prompt: 'Task: x' })).decision, 'deny', tool);
  }
});

test('R4: a prompt complete except for the Piece line is denied, naming "Piece:"', async () => {
  const r = await pre('subagent', { description: 'x', prompt: r4Prompt(null), ...FULL_ARGS });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /Piece:/);
});

test('R4: a Piece line with no value is denied', async () => {
  const r = await pre('subagent', { description: 'x', prompt: r4Prompt('Piece:'), ...FULL_ARGS });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /Piece:/);
});

test('R4: "Piece: 2 of 3 — the others read docs" is allowed', async () => {
  const r = await pre('subagent', { description: 'x', prompt: r4Prompt('Piece: 2 of 3 — the others read docs'), ...FULL_ARGS });
  assert.equal(r.decision, 'allow', r.reason);
});

test('R4: "Piece: whole — one file" is allowed', async () => {
  const r = await pre('subagent', { description: 'x', prompt: r4Prompt('Piece: whole — one file'), ...FULL_ARGS });
  assert.equal(r.decision, 'allow', r.reason);
});

test('R4: the word "Piece:" inside the Task text, not at the start of a line, is denied', async () => {
  const prompt = r4Prompt(null, 'add a line Piece: whole — x to the prompt');
  const r = await pre('subagent', { description: 'x', prompt, ...FULL_ARGS });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /Piece:/);
});

test('T1: the template in the Piece-line denial is the form of SKILL.md 10.6: eight lines, no Model: or Effort: line', async () => {
  const r = await pre('subagent', { description: 'x', prompt: 'Task: x' });
  assert.equal(r.decision, 'deny');
  const template = r.reason.slice(r.reason.indexOf('agent-swarm: designer'));
  const labels = template.split('\n').map((line) => line.slice(0, line.indexOf(':')));
  assert.deepEqual(labels, ['agent-swarm', 'Piece', 'His request', 'Task', 'Context', 'Acceptance', 'Return', 'Do not']);
});

test('tools outside the subagent set are ignored: workflow, pwsh', async () => {
  assert.equal((await pre('workflow', { script: 'return 1', meta: { name: 'w', description: 'd' } })).decision, 'allow');
  assert.equal((await pre('pwsh', { command: 'ls', description: 'x' })).decision, 'allow');
});

test('other hook events are ignored even for a subagent tool', async () => {
  assert.equal((await pre('subagent', { description: 'x', prompt: 'Task: x' }, { event: 'PostToolUse' })).decision, 'allow');
});

test('a byte-order mark on the payload is stripped', async () => {
  assert.equal((await pre('subagent', { description: 'x', prompt: 'Task: x' }, { bom: true })).decision, 'deny');
  assert.equal((await pre('subagent', { description: 'x', prompt: FULL, ...FULL_ARGS }, { bom: true })).decision, 'allow');
});

// ======================================================================================================================
// Row HC (the hooks design M2 and its round 3; the settings design, "DSH's rule" and "The cut", row HC): the guard in the two
// harnesses. A Claude Code payload is the one `cc-hook.mjs` `translate` gives (the hooks design, shared part 4): tool_name
// 'subagent', `harness: 'claude-code'`, a tool_input that holds `provider: 'anthropic'` and, when the call named an effort,
// `reasoning_effort`; `agent_id` is in the payload of a called agent's call and not in a main session's. A DSH payload has no
// `harness`. The settings of DSH's rule come from a file that `AGENT_SWARM_SETTINGS` names, in a temp folder (and, for the one
// example of M2, from `%USERPROFILE%\.agent-swarm\settings.json` under a temp USERPROFILE).
// A test whose name starts `HC-C` is for the Claude Code branch, `HC-D` for DSH's branch.
// ======================================================================================================================

const BLOCK = 'Blocked by dispatch-guard.mjs: ';
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

let dirCount = 0;
function tempDir(label) {
  const dir = join(SCRATCH, `${label}-${++dirCount}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}
/** A DSH settings file in a temp folder: `content` an object (written as JSON) or a string (written as it is). Returns its path. */
function dshFile(content) {
  const file = join(tempDir('settings'), 'settings.json');
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
}
/** `%USERPROFILE%\.agent-swarm\settings.json` of a fresh temp user folder; returns the env that points USERPROFILE and HOME there. */
function userFolderWith(content) {
  const home = tempDir('user');
  mkdirSync(join(home, '.agent-swarm'));
  writeFileSync(join(home, '.agent-swarm', 'settings.json'), JSON.stringify(content));
  return { USERPROFILE: home, HOME: home };
}

// Today's Piece text of DSH, copied from the output of `main`'s guard (1e4f4d1) for `{ tool_name: 'subagent', prompt: 'Task: x' }`:
// the head, and TEMPLATE, whose first line is `agent-swarm: designer | lead | ...` (the tests of today's texts below hold it).
// M2: CC_TEMPLATE = TEMPLATE without its first line, and the Piece text of a Claude Code call is today's with `Agent` in place
// of the tool's name and CC_TEMPLATE in place of TEMPLATE.
const PIECE_HEAD = 'Blocked by dispatch-guard.mjs: the subagent prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces '
  + 'of the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which work stays with one agent. '
  + 'Then dispatch in its format:\n';
const TEMPLATE_LINES = [
  'agent-swarm: designer | lead | investigator | implementer | test-writer | reviewer | helper',
  'Piece: <n> of <N> — <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this one shares with them, the pieces that wait and why> | whole — <the plan\'s path, step and piece; what ties the work together>',
  'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; then what this piece gives him toward it>',
  'Task: ...', 'Context: ...', 'Acceptance: ...', 'Return: ...', 'Do not: ...',
];
const TODAY = {
  template: TEMPLATE_LINES.join('\n'),
  ccTemplate: TEMPLATE_LINES.slice(1).join('\n'),
  dshPiece: PIECE_HEAD + TEMPLATE_LINES.join('\n'),
  ccPiece: PIECE_HEAD.replace('the subagent prompt', 'the Agent prompt') + TEMPLATE_LINES.slice(1).join('\n'),
};
const today = () => TODAY;

test('HC-D0 DSH, today\'s Piece text: a call with no Piece line is refused with the text above, word for word, for the tool subagent', async () => {
  const r = await pre('subagent', { description: 'x', prompt: 'Task: x' });
  assert.equal(r.decision, 'deny');
  assert.equal(r.reason, TODAY.dshPiece);
});

// ---- the Claude Code branch --------------------------------------------------------------------------------------------
const ccType = (type) => `agent-swarm:agent-swarm-${type}`;
const CC_PROMPT = 'Piece: 2 of 3 — the others read docs\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nOpened: tests/test_x.py — test_x\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';
const CC_MAIN = { harness: 'claude-code' };
const CC_AGENT = { harness: 'claude-code', agent_id: 'a9f2c41d7e3b05a68' };
/** The tool_input of a translated `Agent` call that is right in every check; `over` changes fields (undefined drops one). */
const ccCall = (over = {}) => ({
  description: 'x', prompt: CC_PROMPT, subagent_type: ccType('implementer'), run_in_background: true, provider: 'anthropic', ...over,
});
async function cc(over = {}, { agent = false, top = {}, ...opts } = {}) {
  return await pre('subagent', ccCall(over), { top: { ...(agent ? CC_AGENT : CC_MAIN), ...top }, ...opts });
}

const typeHead = (value) => `${BLOCK}the Agent call names subagent_type "${value}"`;
const typeTail = () => '. With the plugin agent-swarm on, a call with no type, or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '
  + `(designer, lead, investigator, implementer, test-writer, reviewer, helper) and in the skill's form:\n${today().ccTemplate}`;

test('HC-C1 Claude Code, Piece: a call with no Piece: line is refused with today\'s Piece text, Agent for the tool\'s name and CC_TEMPLATE for TEMPLATE', async () => {
  const { ccPiece } = today();
  assert.ok(ccPiece.startsWith(`${BLOCK}the Agent prompt has no "Piece:" line. Load the agent-swarm skill`), ccPiece);
  for (const agent of [false, true]) {
    for (const prompt of ['Task: add the test\nAcceptance: pytest passes', '', undefined]) {
      const r = await cc({ prompt }, { agent });
      assert.equal(r.decision, 'deny', `agent ${agent}, prompt ${JSON.stringify(prompt)}`);
      assert.equal(r.reason, ccPiece, `agent ${agent}, prompt ${JSON.stringify(prompt)}`);
    }
  }
  assert.equal((await cc({})).decision, 'allow', 'control: the same call with a Piece line is not refused');
});

test('HC-C2 Claude Code, Piece: a Piece: line with no value, or the word inside the Task text, is refused with the same text', async () => {
  const { ccPiece } = today();
  for (const prompt of ['Piece:\nTask: add the test', 'Task: add a line Piece: whole — x to the prompt']) {
    const r = await cc({ prompt });
    assert.equal(r.decision, 'deny', JSON.stringify(prompt));
    assert.equal(r.reason, ccPiece, JSON.stringify(prompt));
  }
  assert.equal((await cc({ prompt: 'Piece: whole — one file\nTask: add the test' })).decision, 'allow', 'control: "Piece: whole — one file"');
});

test('HC-C3 Claude Code, CC_TEMPLATE: the Piece text and the type text end with TEMPLATE\'s lines after the first, and no line of either begins agent-swarm:', async () => {
  const { template, ccTemplate, ccPiece } = today();
  assert.deepEqual(template.split('\n').map((line) => line.slice(0, line.indexOf(':'))),
    ['agent-swarm', 'Piece', 'His request', 'Task', 'Context', 'Acceptance', 'Return', 'Do not'], 'TEMPLATE as today');
  assert.deepEqual(ccTemplate.split('\n').map((line) => line.slice(0, line.indexOf(':'))),
    ['Piece', 'His request', 'Task', 'Context', 'Acceptance', 'Return', 'Do not'], 'CC_TEMPLATE is the seven lines after the first');
  const refusals = [
    ['Piece', (await cc({ prompt: 'Task: x' })).reason],
    ['type', (await cc({ subagent_type: 'general-purpose' })).reason],
    ['type, agent', (await cc({ subagent_type: 'general-purpose' }, { agent: true })).reason],
  ];
  for (const [what, reason] of refusals) {
    assert.ok(reason.endsWith(`\n${ccTemplate}`), `${what}: the text does not end with CC_TEMPLATE: ${reason}`);
    assert.equal(reason.split('\n').filter((line) => line.startsWith('agent-swarm:')).length, 0, `${what}: a line begins agent-swarm:`);
    assert.ok(!reason.includes('agent-swarm: designer'), `${what}: the first line of TEMPLATE is in the text`);
  }
  assert.equal(refusals[0][1], ccPiece);
});

test('HC-C4 Claude Code, type: a subagent_type outside the seven is refused with the type text, word for word, for a main session and for a called agent', async () => {
  const values = [
    'general-purpose', 'Explore', 'p33:p33-kid', 'p38:p38-lead', // Claude Code's own agents (spec R11), and the <plugin>:<agent> form of other plugins
    'agent-swarm:agent-swarm-leader', 'agent-swarm:agent-swarm-lead-2', 'xagent-swarm:agent-swarm-lead', // a prefix, a suffix and a longer plugin name
    'agent-swarm:agent-swarm-Lead', 'agent-swarm-lead', 'agent-swarm:agent-swarm-test_writer', 'agent-swarm:agent-swarm-',
  ];
  for (const value of values) {
    for (const agent of [false, true]) {
      const r = await cc({ subagent_type: value }, { agent });
      assert.equal(r.decision, 'deny', `${value}, agent ${agent}`);
      assert.equal(r.reason, typeHead(value) + typeTail(), `${value}, agent ${agent}`);
    }
  }
});

test('HC-C5 Claude Code, type: a subagent_type that is absent, empty or null is refused with the type text from its ". With the plugin agent-swarm on" to the end (M2 does not give what stands for <value> then)', async () => {
  for (const value of [undefined, '', null]) {
    for (const agent of [false, true]) {
      const r = await cc({ subagent_type: value }, { agent });
      assert.equal(r.decision, 'deny', `${JSON.stringify(value)}, agent ${agent}`);
      assert.ok(r.reason.startsWith(BLOCK), `${JSON.stringify(value)}, agent ${agent}: ${r.reason}`);
      assert.ok(r.reason.endsWith(typeTail()), `${JSON.stringify(value)}, agent ${agent}: ${r.reason}`);
    }
  }
});

test('HC-C6 Claude Code, type: each of the seven agents agent-swarm:agent-swarm-<type> is not refused, in a main session and in a called agent', async () => {
  for (const type of TYPES) {
    assert.equal((await cc({ subagent_type: ccType(type), run_in_background: true })).decision, 'allow', `${type}, main, true`);
    assert.equal((await cc({ subagent_type: ccType(type), run_in_background: undefined })).decision, 'allow', `${type}, main, no key`);
    assert.equal((await cc({ subagent_type: ccType(type), run_in_background: true }, { agent: true })).decision, 'allow', `${type}, agent, true`);
  }
});

test('HC-C7 Claude Code, order: Piece, then type; the first refusal is the one given, and run_in_background false adds none', async () => {
  const { ccPiece } = today();
  // no Piece line, a type outside the seven, run_in_background false: two refusals, Piece first
  assert.equal((await cc({ prompt: 'Task: x', subagent_type: 'general-purpose', run_in_background: false })).reason, ccPiece, 'Piece before type');
  // a Piece line, a type outside the seven, run_in_background false: the type text, for main and for an agent
  assert.equal((await cc({ subagent_type: 'general-purpose', run_in_background: false })).reason, typeHead('general-purpose') + typeTail(), 'type, main');
  assert.equal((await cc({ subagent_type: 'general-purpose', run_in_background: false }, { agent: true })).reason, typeHead('general-purpose') + typeTail(), 'type, agent');
  // no Piece line and run_in_background false: the Piece text
  assert.equal((await cc({ prompt: 'Task: x', run_in_background: false })).reason, ccPiece, 'Piece, background false');
  // a right call with run_in_background false: no refusal
  assert.equal((await cc({ run_in_background: false })).decision, 'allow', 'a right call, background false');
});

test('HC-C10 Claude Code, background: a payload with agent_type and no agent_id (a main session\'s) and the same payload with agent_id (a called agent\'s) get the same answer: allowed, whatever run_in_background is', async () => {
  const top = { agent_type: 'agent-swarm:agent-swarm-lead' };
  for (const [who, payloadTop] of [['no agent_id', top], ['agent_id set', { ...top, agent_id: 'a9f2c41d7e3b05a68' }]]) {
    assert.equal((await cc({ run_in_background: false }, { top: payloadTop })).decision, 'allow', `${who}, false`);
    assert.equal((await cc({ run_in_background: undefined }, { top: payloadTop })).decision, 'allow', `${who}, no key`);
  }
});

test('HC-C11 Claude Code, background: for a main session and for a called agent alike, no value of run_in_background is refused: false, the text "false", true, the text "true", absent and other values (the former HC-C8 and HC-C9)', async () => {
  const cases = [false, true].flatMap((agent) => [false, 'false', true, 'true', undefined, 1, 0, null, '', 'False', 'FALSE', ' false'].map((value) => ({ agent, value })));
  const answers = await Promise.all(cases.map(({ agent, value }) => cc({ run_in_background: value }, { agent })));
  cases.forEach(({ agent, value }, i) => assert.equal(answers[i].decision, 'allow', `agent ${agent}, run_in_background ${JSON.stringify(value)}`));
});

test('HC-C19 Claude Code, background, a lead and a designer start an agent: for a main session and for a called agent, a missing value, true, the text "true", false and the text "false" all pass', async () => {
  for (const type of ['lead', 'designer']) {
    for (const agent of [false, true]) {
      for (const [what, value] of [['missing', undefined], ['true', true], ['"true"', 'true'], ['false', false], ['"false"', 'false']]) {
        const label = `${type}, ${agent ? 'called agent' : 'main session'}, ${what}`;
        assert.equal((await cc({ subagent_type: ccType(type), run_in_background: value }, { agent })).decision, 'allow', label);
      }
    }
  }
});

test('HC-C20 Claude Code, type: the refusal of a wrong type speaks of a call with no type, or of type general-purpose, claude or fork, and no longer says that an Agent call names one of the seven', async () => {
  const reasons = [(await cc({ subagent_type: 'general-purpose' })).reason, (await cc({ subagent_type: undefined }, { agent: true })).reason];
  for (const reason of reasons) {
    assert.ok(reason.includes('a call with no type, or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '), reason);
    assert.doesNotMatch(reason, /an Agent call names one of/, 'the text of all Agent calls');
    assert.doesNotMatch(reason, /is written in the skill/, 'the text of all Agent calls');
  }
});

test('HC-C12 Claude Code, no model/effort check: a call with no provider, model or reasoning_effort, or with any value in them, is not refused', async () => {
  const variants = {
    'no provider, model or effort': { provider: undefined },
    'provider only (what translate adds)': {},
    'model only': { model: 'opus' },
    'effort only (translate copies it to reasoning_effort)': { effort: 'max', reasoning_effort: 'max' },
    'a value no list holds': { provider: 'nowhere', model: 'gpt-4', effort: 'huge', reasoning_effort: 'huge' },
    'empty and null': { provider: '', model: null, reasoning_effort: '' },
  };
  for (const [what, over] of Object.entries(variants)) {
    for (const agent of [false, true]) assert.equal((await cc(over, { agent })).decision, 'allow', `${what}, agent ${agent}`);
  }
});

test('HC-C13 Claude Code reads no setting: a settings file with set values, the plugin options and a type line do not refuse a call; the same call of DSH is refused', async () => {
  const env = {
    AGENT_SWARM_SETTINGS: dshFile({ helper_model: 'sonnet', helper_effort: 'high' }),
    CLAUDE_PLUGIN_OPTION_HELPER_MODEL: 'sonnet', CLAUDE_PLUGIN_OPTION_HELPER_EFFORT: 'high',
  };
  const prompt = `agent-swarm: helper\n${CC_PROMPT}`;
  const call = { prompt, subagent_type: ccType('helper'), model: 'opus', provider: 'anthropic', reasoning_effort: 'max' };
  assert.equal((await cc(call, { env })).decision, 'allow', 'Claude Code, main');
  assert.equal((await cc(call, { env, agent: true })).decision, 'allow', 'Claude Code, agent');
  const bad = { env: { AGENT_SWARM_SETTINGS: dshFile({ helper_model: 'gpt-4' }) } };
  assert.equal((await cc({ prompt, subagent_type: ccType('helper') }, bad)).decision, 'allow', 'a file with a problem, Claude Code');
  const dshRefusal = await pre('subagent', { description: 'x', prompt, provider: 'anthropic', model: 'opus', reasoning_effort: 'max' }, { env });
  assert.equal(dshRefusal.decision, 'deny', 'control: the call of DSH, with no harness');
  assert.match(dshRefusal.reason, /the user's setting helper_model is sonnet/, 'control');
});

test('HC-C14 Claude Code, commands: a tool that is not an Agent call is not refused for run_in_background false, from a main session or a called agent', async () => {
  for (const [tool, input] of [['Bash', { command: 'ls', run_in_background: false }], ['PowerShell', { command: 'ls', run_in_background: false }],
    ['SendMessage', { to: 'a9f2c41d7e3b05a68', message: 'go on', run_in_background: false }], ['TaskStop', { task_id: 't1' }]]) {
    for (const agent of [false, true]) {
      assert.equal((await pre(tool, input, { top: agent ? CC_AGENT : CC_MAIN })).decision, 'allow', `${tool}, agent ${agent}`);
    }
  }
  assert.equal((await cc({ run_in_background: false, subagent_type: 'general-purpose' })).reason, typeHead('general-purpose') + typeTail(), 'control: an Agent call with the same key is read by the guard, and refused for its type');
});

test('HC-C15 Claude Code: another hook event is not refused, for the call that PreToolUse refuses', async () => {
  const call = { run_in_background: false, prompt: 'Task: x', subagent_type: 'general-purpose' };
  assert.equal((await cc(call, { event: 'PostToolUse' })).decision, 'allow');
  assert.equal((await cc(call)).reason, today().ccPiece, 'control: PreToolUse');
});

test('HC-C16 Claude Code: dshHits gives [] on each refusal text (Piece, type named and absent); on today\'s DSH texts it gives hits', async () => {
  const texts = {
    Piece: (await cc({ prompt: 'Task: x' })).reason,
    'type, named': (await cc({ subagent_type: 'general-purpose' })).reason,
    'type, absent': (await cc({ subagent_type: undefined }, { agent: true })).reason,
  };
  for (const [what, text] of Object.entries(texts)) {
    assert.ok(text.startsWith(BLOCK), `${what}: not a refusal of the guard: ${text}`);
    assert.deepEqual(dshHits(text), [], what);
  }
  const dshR3 = (await pre('subagent', { description: 'x', prompt: 'Piece: whole — x\nTask: x' })).reason;
  assert.notDeepEqual(dshHits(today().dshPiece), [], 'control: today\'s Piece text of DSH names DSH\'s tool');
  assert.notDeepEqual(dshHits(dshR3), [], 'control: today\'s R3 text of DSH names DSH\'s tools');
});

test('HC-C17 keeps: a payload with no harness, or a harness that is not "claude-code" (dsh, claude, Claude-Code, null), gets DSH\'s checks and texts, with CLAUDECODE in the environment or not', async () => {
  const call = { description: 'x', prompt: CC_PROMPT, subagent_type: 'general-purpose', run_in_background: false };
  for (const top of [{}, { harness: 'dsh' }, { harness: 'claude' }, { harness: 'Claude-Code' }, { harness: null }]) {
    for (const env of [{}, { CLAUDECODE: '1' }]) {
      const r = await pre('subagent', call, { top, env });
      assert.equal(r.decision, 'deny', JSON.stringify({ top, env }));
      assert.match(r.reason, /leaves out provider, model, reasoning_effort\./, JSON.stringify({ top, env }));
    }
    const noPiece = await pre('subagent', { description: 'x', prompt: 'Task: x' }, { top, env: { CLAUDECODE: '1' } });
    assert.equal(noPiece.reason, today().dshPiece, `a Piece refusal is DSH's: ${JSON.stringify(top)}`);
  }
});

test('HC-C18 a payload with harness "claude-code" gets the Claude Code checks and texts, with CLAUDECODE in the environment or not', async () => {
  const call = { description: 'x', prompt: CC_PROMPT, subagent_type: 'general-purpose', run_in_background: false };
  assert.equal((await pre('subagent', call, { top: CC_MAIN })).reason, typeHead('general-purpose') + typeTail(), 'no CLAUDECODE');
  assert.equal((await pre('subagent', call, { top: CC_MAIN, env: { CLAUDECODE: '1' } })).reason, typeHead('general-purpose') + typeTail(), 'CLAUDECODE set');
  assert.equal((await pre('subagent', { description: 'x', prompt: 'Task: x' }, { top: CC_MAIN })).reason, today().ccPiece, 'a Piece refusal is the Claude Code text');
});

// ---- DSH's branch: its cases as today, and DSH's rule ----------------------------------------------------------------------
const dshPrompt = (type = 'helper') => `agent-swarm: ${type}\nPiece: whole — test fixture\nTask: check the file`;
/** The `subagent` call of a type, with the model sonnet and the effort high, and the provider anthropic. */
const dshCall = (over = {}, type = 'helper') => ({ description: 'x', prompt: dshPrompt(type), provider: 'anthropic', model: 'sonnet', reasoning_effort: 'high', ...over });
/** One call to the guard in DSH: `settings` an object or a string written to a file that AGENT_SWARM_SETTINGS names; undefined: no file. `file` of the result is that file's path (G2: the model refusal names it). */
async function dsh(over = {}, settings = undefined, { type = 'helper', env = {}, ...opts } = {}) {
  const file = settings === undefined ? undefined : dshFile(settings);
  const named = file === undefined ? {} : { AGENT_SWARM_SETTINGS: file };
  return { ...(await pre('subagent', dshCall(over, type), { env: { ...named, ...env }, ...opts })), file };
}
/** The end of the model refusal: `name` is the settings file that the user changes (G2: the file's name as the reader's fix line gives it for the environment of the call). */
const MODEL_END = (key, name) => `the user changes ${key} in ${name} (TUNING.md).`;
const USERPROFILE_NAME = '%USERPROFILE%\\.agent-swarm\\settings.json';
const R3_TODAY = `${BLOCK}a subagent call sets provider, model and reasoning_effort, but the call leaves out provider, model, reasoning_effort. `
  + 'Set the provider that list_subagent_models names, the model by section 8 of the skill agent-swarm (list_subagent_models shows the models this session may pick) and the effort by its section 9.';

test('HC-D1 DSH, the model refusal: helper_model sonnet and a call that names opus is refused with the text of M2, word for word; the set model is not refused', async () => {
  const r = await dsh({ model: 'opus' }, { helper_model: 'sonnet' });
  assert.equal(r.decision, 'deny');
  assert.equal(r.reason, `${BLOCK}the user's setting helper_model is sonnet, and this call names opus. Call again with model sonnet. To run helper agents on another model, ${MODEL_END('helper_model', r.file)}`);
  assert.equal((await dsh({ model: 'sonnet' }, { helper_model: 'sonnet' })).decision, 'allow', 'the set model');
});

test('HC-D2 DSH, the model refusal for a set value that names a provider: a call on another provider, or on another model of that provider, is refused with the text of the UA ruling; the set provider and model are not', async () => {
  const file = { helper_model: 'claude-plan/sonnet' };
  const tail = (name) => `Call again with provider claude-plan and model sonnet. To run helper agents on another model, ${MODEL_END('helper_model', name)}`;
  const otherProvider = await dsh({ provider: 'anthropic', model: 'sonnet' }, file);
  assert.equal(otherProvider.reason, `${BLOCK}the user's setting helper_model is claude-plan/sonnet, and this call names anthropic/sonnet. ${tail(otherProvider.file)}`, 'the provider differs, the model is the set one');
  const otherModel = await dsh({ provider: 'claude-plan', model: 'opus' }, file);
  assert.equal(otherModel.reason, `${BLOCK}the user's setting helper_model is claude-plan/sonnet, and this call names claude-plan/opus. ${tail(otherModel.file)}`, 'the provider is the set one, the model differs');
  assert.equal((await dsh({ provider: 'claude-plan', model: 'sonnet' }, file)).decision, 'allow', 'the set provider and model');
});

test('HC-D3 DSH, the model refusal: a set alias holds the model alone, and the call\'s provider is free; another model is refused', async () => {
  const file = { helper_model: 'sonnet' };
  assert.equal((await dsh({ provider: 'claude-plan', model: 'sonnet' }, file)).decision, 'allow', 'provider claude-plan');
  assert.equal((await dsh({ provider: 'deepseek', model: 'sonnet' }, file)).decision, 'allow', 'provider deepseek');
  const control = await dsh({ provider: 'deepseek', model: 'opus' }, file);
  assert.equal(control.decision, 'deny', 'control: another model on the same provider');
  assert.match(control.reason, /this call names opus\. Call again with model sonnet\./, 'control');
});

test('HC-D4 DSH, the effort refusal: helper_effort high and a call with xhigh is refused with the text of M2, word for word; so is max, naming max', async () => {
  const r = await dsh({ reasoning_effort: 'xhigh' }, { helper_effort: 'high' });
  assert.equal(r.decision, 'deny');
  assert.equal(r.reason, `${BLOCK}the user's setting helper_effort is high, the most a helper call uses, and this call names xhigh. Call again with high or a lower effort.`);
  assert.equal((await dsh({ reasoning_effort: 'max' }, { helper_effort: 'high' })).reason,
    `${BLOCK}the user's setting helper_effort is high, the most a helper call uses, and this call names max. Call again with high or a lower effort.`);
});

test('HC-D5 DSH, the effort refusal over the order low < medium < high < xhigh < max: of the 25 pairs (set, named) a call is refused when the named effort is above the set one, and passes when it is the set one or below', async () => {
  const pairs = EFFORTS.flatMap((set, setAt) => {
    const file = dshFile({ helper_effort: set });
    return EFFORTS.map((named, namedAt) => ({ set, setAt, named, namedAt, run: pre('subagent', dshCall({ reasoning_effort: named }), { env: { AGENT_SWARM_SETTINGS: file } }) }));
  });
  const runs = await Promise.all(pairs.map((pair) => pair.run));
  pairs.forEach(({ set, setAt, named, namedAt }, i) => {
    const r = runs[i];
    if (namedAt > setAt) {
      assert.equal(r.decision, 'deny', `set ${set}, named ${named}`);
      assert.equal(r.reason, `${BLOCK}the user's setting helper_effort is ${set}, the most a helper call uses, and this call names ${named}. Call again with ${set} or a lower effort.`, `set ${set}, named ${named}`);
    } else {
      assert.equal(r.decision, 'allow', `set ${set}, named ${named}: ${r.reason}`);
    }
  });
});

test('HC-D6 DSH, the none refusal: helper_effort none and a call that names a reasoning_effort, any of the five, is refused with the text of M2, word for word', async () => {
  for (const named of EFFORTS) {
    const r = await dsh({ reasoning_effort: named }, { helper_effort: 'none' });
    assert.equal(r.decision, 'deny', named);
    assert.equal(r.reason, `${BLOCK}the user's setting helper_effort is none: a helper call leaves out reasoning_effort.`, named);
  }
});

test('HC-D7 DSH, none: a call with a provider and a model and no reasoning_effort is not refused for a type whose set effort is none; with the effort unset, or set for another type, R3 refuses it', async () => {
  const none = { helper_effort: 'none' };
  assert.equal((await dsh({ reasoning_effort: undefined }, none)).decision, 'allow', 'none, no reasoning_effort');
  assert.equal((await dsh({ reasoning_effort: undefined, model: 'opus' }, { ...none, helper_model: 'opus' })).decision, 'allow', 'none, with a set model that the call names');
  const unset = await dsh({ reasoning_effort: undefined }, { helper_model: 'sonnet' });
  assert.equal(unset.decision, 'deny', 'control: the effort unset');
  assert.match(unset.reason, /leaves out reasoning_effort\./, 'control');
  const other = await dsh({ reasoning_effort: undefined }, none, { type: 'reviewer' });
  assert.equal(other.decision, 'deny', 'control: helper_effort none, a reviewer\'s call');
  assert.match(other.reason, /leaves out reasoning_effort\./, 'control');
});

test('HC-D8 DSH, none: R3 still asks for the provider and the model of a type whose set effort is none (M2 gives the refusal, not its list of what is left out)', async () => {
  const none = { helper_effort: 'none' };
  const noModel = await dsh({ reasoning_effort: undefined, model: undefined }, none);
  assert.equal(noModel.decision, 'deny', 'no model');
  assert.match(noModel.reason, /^Blocked by dispatch-guard\.mjs: a subagent call sets provider, model and reasoning_effort, but the call leaves out [^.]*\bmodel\b/, 'no model');
  const noProvider = await dsh({ reasoning_effort: undefined, provider: undefined }, none);
  assert.equal(noProvider.decision, 'deny', 'no provider');
  assert.match(noProvider.reason, /^Blocked by dispatch-guard\.mjs: a subagent call sets provider, model and reasoning_effort, but the call leaves out [^.]*\bprovider\b/, 'no provider');
  assert.equal((await dsh({ reasoning_effort: undefined, provider: undefined, model: undefined }, none)).decision, 'deny', 'neither');
});

test('HC-D9 DSH, the problem refusal: helper_model gpt-4 refuses a helper call with the line of the settings design (3), the file\'s path in the fix (AGENT_SWARM_SETTINGS set)', async () => {
  const file = dshFile({ helper_model: 'gpt-4' });
  const r = await pre('subagent', dshCall(), { env: { AGENT_SWARM_SETTINGS: file } });
  assert.equal(r.decision, 'deny');
  assert.equal(r.reason, `${BLOCK}agent-swarm settings: helper_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints. Fix: edit ${file}; see TUNING.md`);
});

test('HC-D10 DSH, the problem refusal: the example line of M2, word for word, with the file at %USERPROFILE%\\.agent-swarm\\settings.json and no AGENT_SWARM_SETTINGS', async () => {
  const r = await pre('subagent', dshCall(), { env: userFolderWith({ helper_model: 'gpt-4' }) });
  assert.equal(r.decision, 'deny');
  assert.equal(r.reason, `${BLOCK}agent-swarm settings: helper_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints. Fix: edit %USERPROFILE%\\.agent-swarm\\settings.json; see TUNING.md`);
});

test('HC-D11 DSH, the problem refusal: a helper_effort that is no effort, and a helper_model that holds an effort, are refused with their lines of (3)', async () => {
  const effortFile = dshFile({ helper_effort: 'huge' });
  assert.equal((await pre('subagent', dshCall(), { env: { AGENT_SWARM_SETTINGS: effortFile } })).reason,
    `${BLOCK}agent-swarm settings: helper_effort = "huge" is not low, medium, high, xhigh, max or none. Fix: edit ${effortFile}; see TUNING.md`);
  const colonFile = dshFile({ helper_model: 'claude-plan/sonnet:high' });
  assert.equal((await pre('subagent', dshCall(), { env: { AGENT_SWARM_SETTINGS: colonFile } })).reason,
    `${BLOCK}agent-swarm settings: helper_model = "claude-plan/sonnet:high" holds an effort: put claude-plan/sonnet in helper_model and high in helper_effort. Fix: edit ${colonFile}; see TUNING.md`);
});

test('HC-D12 DSH, the problem refusal is for the call\'s own type: a problem on another type\'s key, on a mark, an unknown key, or a file that is not JSON refuses no helper call', async () => {
  assert.equal((await dsh({}, { helper_model: 'gpt-4' })).decision, 'deny', 'control: helper_model gpt-4 refuses a helper call');
  for (const [what, settings] of [
    ['a lead_model problem', { lead_model: 'gpt-4' }],
    ['a reviewer_effort problem', { reviewer_effort: 'huge' }],
    ['a mark problem', { close_minutes: 'ten' }],
    ['an unknown key', { helper_modle: 'sonnet' }],
    ['a file that is not JSON', '{"helper_model": "gpt-4"'],
  ]) {
    const r = await dsh({}, settings);
    assert.equal(r.decision, 'allow', `${what}: ${r.reason}`);
  }
  assert.equal((await dsh({}, { helper_model: 'gpt-4' }, { type: 'reviewer' })).decision, 'allow', 'a reviewer\'s call, helper_model gpt-4');
});

test('HC-D13 DSH, a key with a problem is at its default and not set: the refusal is the problem\'s line, before the model and the effort refusals', async () => {
  const file = dshFile({ helper_model: 'gpt-4', helper_effort: 'high' });
  const r = await pre('subagent', dshCall({ model: 'opus', reasoning_effort: 'max' }), { env: { AGENT_SWARM_SETTINGS: file } });
  assert.equal(r.decision, 'deny');
  assert.match(r.reason, /^Blocked by dispatch-guard\.mjs: agent-swarm settings: helper_model = "gpt-4" is not opus/, 'the model key\'s problem, before the effort refusal');
  const effortFile = dshFile({ helper_effort: 'huge', helper_model: 'sonnet' });
  const e = await pre('subagent', dshCall({ model: 'opus' }), { env: { AGENT_SWARM_SETTINGS: effortFile } });
  assert.match(e.reason, /^Blocked by dispatch-guard\.mjs: agent-swarm settings: helper_effort = "huge" is not low/, 'the effort key\'s problem, before the model refusal');
});

test('HC-D14 DSH, the order: Piece, then the problem, then the model, then the effort, then none, then R3; the first refusal is the one given', async () => {
  const settings = { helper_model: 'sonnet', helper_effort: 'low' };
  assert.equal((await dsh({ prompt: 'agent-swarm: helper\nTask: x', model: 'opus' }, settings)).reason, today().dshPiece, 'Piece before the model refusal');
  assert.match((await dsh({ model: 'opus', reasoning_effort: 'max' }, settings)).reason, /the user's setting helper_model is sonnet, and this call names opus\./, 'model before effort');
  assert.match((await dsh({ model: 'opus', reasoning_effort: 'max' }, { helper_model: 'sonnet', helper_effort: 'none' })).reason, /the user's setting helper_model is sonnet, and this call names opus\./, 'model before none');
  assert.match((await dsh({ model: 'opus', reasoning_effort: undefined }, { helper_model: 'sonnet' })).reason, /the user's setting helper_model is sonnet, and this call names opus\./, 'model before R3');
  assert.match((await dsh({ reasoning_effort: 'max', provider: undefined }, { helper_effort: 'low' })).reason, /the user's setting helper_effort is low, the most a helper call uses, and this call names max\./, 'effort before R3');
  assert.match((await dsh({ reasoning_effort: 'low', model: undefined }, { helper_effort: 'none' })).reason, /the user's setting helper_effort is none: a helper call leaves out reasoning_effort\./, 'none before R3');
  assert.match((await dsh({ reasoning_effort: undefined }, { helper_effort: 'high' })).reason, /leaves out reasoning_effort\./, 'R3 when no setting refuses');
});

test('HC-D15 DSH, R3 stays: with the keys set, a call that leaves out provider, model and reasoning_effort is refused with today\'s text, word for word; a call that leaves out one of them is refused naming it', async () => {
  const noValues = { provider: undefined, model: undefined, reasoning_effort: undefined };
  assert.equal((await dsh(noValues)).reason, R3_TODAY, 'control: no settings, today\'s text');
  assert.equal((await dsh(noValues, { helper_effort: 'high' })).reason, R3_TODAY, 'helper_effort set'); // helper_model set with a call that leaves out its model: M2 does not say, no test
  for (const key of ['provider', 'model', 'reasoning_effort']) {
    const r = await dsh({ [key]: undefined }, { helper_effort: 'xhigh' });
    assert.equal(r.decision, 'deny', key);
    assert.match(r.reason, new RegExp(`leaves out ${key}\\.`), key);
  }
});

// The calls of HC-D16 and HC-D16c: the same inputs; HC-D16 leaves the keys unset, HC-D16c sets them.
const D16_CALLS = [{ model: 'opus', reasoning_effort: 'max' }, { model: 'haiku', reasoning_effort: 'low' }, { provider: 'deepseek', model: 'gpt-4', reasoning_effort: 'xhigh' }];

test('HC-D16 keeps: DSH, an unset key is no check: with no file, an empty file, an empty value, or the other key alone set, a helper call is not refused (today\'s answer)', async () => {
  for (const [what, settings] of [['no file', undefined], ['{}', {}], ['empty strings', { helper_model: '', helper_effort: '' }]]) {
    for (const over of D16_CALLS) assert.equal((await dsh(over, settings)).decision, 'allow', `${what}, ${JSON.stringify(over)}`);
  }
  assert.equal((await dsh({ model: 'opus', reasoning_effort: 'low' }, { helper_model: 'opus' })).decision, 'allow', 'only helper_model set: the effort is free');
  assert.equal((await dsh({ model: 'haiku' }, { helper_effort: 'max' })).decision, 'allow', 'only helper_effort set: the model is free');
  assert.equal((await dsh({ model: 'sonnet', reasoning_effort: 'max' }, { helper_model: 'sonnet' })).decision, 'allow', 'the model set: the default effort xhigh is no limit');
  assert.equal((await dsh({ model: 'haiku', reasoning_effort: 'low' }, { helper_effort: 'low' })).decision, 'allow', 'the effort set: the default model sonnet is no limit');
});

test('HC-D16c control of HC-D16: the same calls, with the key set, are refused with the text of the key', async () => {
  for (const over of D16_CALLS) {
    const r = await dsh(over, { helper_model: 'sonnet', helper_effort: 'low' });
    assert.equal(r.decision, 'deny', JSON.stringify(over));
    assert.ok(r.reason.startsWith(`${BLOCK}the user's setting helper_model is sonnet, and this call names ${over.model}. Call again with model sonnet. `), `${JSON.stringify(over)}: ${r.reason}`);
  }
  const model = await dsh({ model: 'haiku' }, { helper_model: 'opus', helper_effort: 'max' });
  assert.equal(model.decision, 'deny', 'only helper_effort set in HC-D16, helper_model set here');
  assert.match(model.reason, /^Blocked by dispatch-guard\.mjs: the user's setting helper_model is opus, and this call names haiku\./);
  const effort = await dsh({ model: 'sonnet', reasoning_effort: 'max' }, { helper_model: 'sonnet', helper_effort: 'xhigh' });
  assert.equal(effort.decision, 'deny', 'the model set in HC-D16, the effort set to the default value here');
  assert.equal(effort.reason, `${BLOCK}the user's setting helper_effort is xhigh, the most a helper call uses, and this call names max. Call again with xhigh or a lower effort.`);
  const defaultModel = await dsh({ model: 'haiku', reasoning_effort: 'low' }, { helper_model: 'sonnet', helper_effort: 'low' });
  assert.equal(defaultModel.decision, 'deny', 'the effort set in HC-D16, the model set to the default value here');
  assert.match(defaultModel.reason, /^Blocked by dispatch-guard\.mjs: the user's setting helper_model is sonnet, and this call names haiku\./);
});

// The prompts of HC-D17 and HC-D17c: the three prompts that HC-D17 sends with no type line on the first line, and the same three with it there.
const D17_FILE = { helper_model: 'sonnet', helper_effort: 'low', reviewer_model: 'sonnet', reviewer_effort: 'low', lead_model: 'sonnet' };
const D17_CALL = { model: 'opus', reasoning_effort: 'max' };
const D17_PROMPTS = {
  'no type line': ['Piece: whole — test fixture\nTask: check the file', 'agent-swarm: helper\nPiece: whole — test fixture\nTask: check the file'],
  'the type line is not the first line': ['Piece: whole — test fixture\nagent-swarm: helper\nTask: check the file', 'agent-swarm: helper\nPiece: whole — test fixture\nTask: check the file'],
  'the type line inside the Task text': ['Piece: whole — test fixture\nTask: write the line agent-swarm: helper into the prompt', 'agent-swarm: helper\nPiece: whole — test fixture\nTask: write the line agent-swarm: helper into the prompt'],
};

test('HC-D17 keeps: DSH, a prompt whose first line is no type line is held by no key (a call that breaks the keys is not refused) and keeps today\'s R3', async () => {
  for (const [what, [prompt]] of Object.entries(D17_PROMPTS)) assert.equal((await dsh({ prompt, ...D17_CALL }, D17_FILE)).decision, 'allow', what);
  const noValues = { provider: undefined, model: undefined, reasoning_effort: undefined };
  assert.equal((await dsh({ prompt: D17_PROMPTS['no type line'][0], ...noValues }, D17_FILE)).reason, R3_TODAY, 'no type line: today\'s R3 text');
});

test('HC-D17c control of HC-D17: the same call and file, with the type line on the first line of each prompt, is refused with the text of helper_model', async () => {
  for (const [what, [, prompt]] of Object.entries(D17_PROMPTS)) {
    const r = await dsh({ prompt, ...D17_CALL }, D17_FILE);
    assert.equal(r.decision, 'deny', what);
    assert.ok(r.reason.startsWith(`${BLOCK}the user's setting helper_model is sonnet, and this call names opus. Call again with model sonnet. `), `${what}: ${r.reason}`);
  }
});

test('HC-D18 DSH, each type is held by its own keys: the seven types, each with a model and an effort set, pass their set values and are refused a model and a higher effort with the text of their key', async () => {
  const setModel = { designer: 'fable', lead: 'opus', investigator: 'haiku', implementer: 'sonnet', 'test-writer': 'haiku', reviewer: 'opus', helper: 'fable' };
  const setEffort = { designer: 'low', lead: 'medium', investigator: 'high', implementer: 'xhigh', 'test-writer': 'low', reviewer: 'medium', helper: 'high' };
  const higher = { low: 'medium', medium: 'high', high: 'xhigh', xhigh: 'max' };
  const key = (type, what) => `${type.replace('-', '_')}_${what}`;
  const file = dshFile(Object.fromEntries(TYPES.flatMap((type) => [[key(type, 'model'), setModel[type]], [key(type, 'effort'), setEffort[type]]])));
  const env = { AGENT_SWARM_SETTINGS: file };
  for (const type of TYPES) {
    const own = { model: setModel[type], reasoning_effort: setEffort[type] };
    assert.equal((await pre('subagent', dshCall(own, type), { env })).decision, 'allow', `${type}: its own values`);
    const otherModel = setModel[type] === 'sonnet' ? 'opus' : 'sonnet';
    const m = await pre('subagent', dshCall({ ...own, model: otherModel }, type), { env });
    assert.equal(m.decision, 'deny', `${type}: another model`);
    const modelStart = `${BLOCK}the user's setting ${key(type, 'model')} is ${setModel[type]}, and this call names ${otherModel}. Call again with model ${setModel[type]}. To run `;
    assert.ok(m.reason.startsWith(modelStart), `${type}: ${m.reason}`);
    assert.ok(m.reason.endsWith(` agents on another model, ${MODEL_END(key(type, 'model'), file)}`), `${type}: ${m.reason}`);
    const named = higher[setEffort[type]];
    const e = await pre('subagent', dshCall({ ...own, reasoning_effort: named }, type), { env });
    assert.equal(e.decision, 'deny', `${type}: a higher effort`);
    const effortStart = `${BLOCK}the user's setting ${key(type, 'effort')} is ${setEffort[type]}, the most a `;
    const effortEnd = ` call uses, and this call names ${named}. Call again with ${setEffort[type]} or a lower effort.`;
    assert.ok(e.reason.startsWith(effortStart), `${type}: ${e.reason}`);
    assert.ok(e.reason.endsWith(effortEnd), `${type}: ${e.reason}`);
    if (type !== 'test-writer') { // the spelling of a type with a hyphen in the text is not given by the files
      assert.equal(m.reason, `${modelStart}${type} agents on another model, ${MODEL_END(key(type, 'model'), file)}`, `${type}: the model text`);
      assert.equal(e.reason, `${effortStart}${type}${effortEnd}`, `${type}: the effort text`);
    }
  }
});

test('HC-D19 DSH, a problem on test_writer_model refuses the calls of test-writer with its line, and no other type\'s', async () => {
  const file = dshFile({ test_writer_model: 'gpt-4' });
  const r = await pre('subagent', dshCall({}, 'test-writer'), { env: { AGENT_SWARM_SETTINGS: file } });
  assert.equal(r.reason, `${BLOCK}agent-swarm settings: test_writer_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints. Fix: edit ${file}; see TUNING.md`);
  assert.equal((await pre('subagent', dshCall({}, 'implementer'), { env: { AGENT_SWARM_SETTINGS: file } })).decision, 'allow', 'an implementer\'s call');
});

test('HC-D20 keeps: DSH, with only helper keys set, the calls of two types with no key set, a fork labelled reviewer, a reviewer call with no arguments and a call with no Piece line answer as before', async () => {
  const settings = { helper_model: 'sonnet', helper_effort: 'high' };
  const env = { AGENT_SWARM_SETTINGS: dshFile(settings) };
  assert.equal((await pre('subagent', { description: 'x', prompt: FULL, ...FULL_ARGS }, { env })).decision, 'allow', 'an implementer\'s call, only helper keys set');
  assert.equal((await pre('subagent', { description: 'x', prompt: OPUS, ...OPUS_ARGS }, { env })).decision, 'allow', 'a reviewer\'s call, only helper keys set');
  const fork = await pre('subagent_fork', { description: 'x', prompt: 'agent-swarm: reviewer\nPiece: whole — test fixture\nTask: review the plan' }, { env });
  assert.equal(fork.decision, 'deny', 'a fork labelled reviewer');
  assert.match(fork.reason, /leave out the line/);
  assert.equal((await pre('subagent', { description: 'x', prompt: OPUS }, { env })).decision, 'deny', 'a reviewer\'s call with no arguments');
  assert.equal((await dsh({ prompt: 'Task: x' }, settings)).reason, today().dshPiece, 'a call with no Piece line');
});

test('HC-D20c control of HC-D20: the same calls, with a key of their own type set, are refused with the text of the key; a helper call that breaks a helper key is refused', async () => {
  const env = { AGENT_SWARM_SETTINGS: dshFile({ helper_model: 'sonnet', helper_effort: 'high', implementer_model: 'opus', reviewer_effort: 'high' }) };
  const implementer = await pre('subagent', { description: 'x', prompt: FULL, ...FULL_ARGS }, { env });
  assert.equal(implementer.decision, 'deny', 'an implementer\'s call, implementer_model opus, the call names claude-sonnet-5-5');
  assert.ok(implementer.reason.startsWith(`${BLOCK}the user's setting implementer_model is opus, and this call names claude-sonnet-5-5. Call again with model opus. To run implementer agents on another model, `), implementer.reason);
  const reviewer = await pre('subagent', { description: 'x', prompt: OPUS, ...OPUS_ARGS }, { env });
  assert.equal(reviewer.decision, 'deny', 'a reviewer\'s call, reviewer_effort high, the call names xhigh');
  assert.equal(reviewer.reason, `${BLOCK}the user's setting reviewer_effort is high, the most a reviewer call uses, and this call names xhigh. Call again with high or a lower effort.`);
  const helper = await pre('subagent', dshCall({ model: 'opus' }), { env });
  assert.equal(helper.decision, 'deny', 'a helper call that names opus, helper_model sonnet');
  assert.ok(helper.reason.startsWith(`${BLOCK}the user's setting helper_model is sonnet, and this call names opus. Call again with model sonnet. `), helper.reason);
});

test('HC-E1 the guard runs in the test\'s own environment: AGENT_SWARM_SETTINGS, CLAUDECODE, and USERPROFILE with HOME, each set in this process on its own, reach no run of the guard; the settings and the home through `env` do, and a payload with harness claude-code gets another text than DSH\'s', async () => {
  const names = ['AGENT_SWARM_SETTINGS', 'CLAUDECODE', 'USERPROFILE', 'HOME'];
  /** Runs `fn` with `values` set in this process's environment and the process's other values of `names` as they were, except that AGENT_SWARM_SETTINGS and CLAUDECODE are unset unless `values` holds them. */
  const withProcessEnv = (values, fn) => {
    const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    delete process.env.AGENT_SWARM_SETTINGS;
    delete process.env.CLAUDECODE;
    Object.assign(process.env, values);
    try { return fn(); } finally { for (const name of names) { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; } }
  };
  const sonnetFile = dshFile({ helper_model: 'sonnet' });
  const gpt4Home = userFolderWith({ helper_model: 'gpt-4' });
  const noValues = { description: 'x', prompt: dshPrompt() }; // no harness, no provider, model or effort: R3 of DSH
  const r3 = /leaves out provider, model, reasoning_effort\./;
  // AGENT_SWARM_SETTINGS of the process holds helper_model sonnet: a call that names opus is not held by it
  const settings = await withProcessEnv({ AGENT_SWARM_SETTINGS: sonnetFile }, () => pre('subagent', dshCall({ model: 'opus' })));
  assert.equal(settings.decision, 'allow', `AGENT_SWARM_SETTINGS of the process reached the guard: ${settings.reason}`);
  // CLAUDECODE of the process is set: a payload with no harness still gets DSH's R3
  const claudecode = await withProcessEnv({ CLAUDECODE: '1' }, () => pre('subagent', noValues));
  assert.match(claudecode.reason ?? '', r3, 'CLAUDECODE of the process reached the guard');
  // USERPROFILE and HOME of the process hold a settings file with a problem in helper_model: a helper call is not refused for it
  const home = await withProcessEnv(gpt4Home, () => pre('subagent', dshCall()));
  assert.equal(home.decision, 'allow', `USERPROFILE or HOME of the process reached the guard: ${home.reason}`);
  // controls: the same file and home through `env` reach the guard, and DSH's rule holds the calls; a payload with harness claude-code gets another text than R3
  assert.equal((await pre('subagent', dshCall({ model: 'opus' }), { env: { AGENT_SWARM_SETTINGS: sonnetFile } })).decision, 'deny', 'control: AGENT_SWARM_SETTINGS through env');
  assert.equal((await pre('subagent', dshCall(), { env: gpt4Home })).decision, 'deny', 'control: USERPROFILE and HOME through env');
  assert.doesNotMatch((await pre('subagent', noValues, { top: CC_MAIN })).reason ?? '', r3, 'control: a payload with harness claude-code');
});

// ======================================================================================================================
// The fix round, rulings G1 and G2 (the fix round, section G). A test whose name starts `HC-G1` is for G1, `HC-G2` for G2.
// G1: the guard loads settings.mjs where its DSH branch calls the reader, and a Claude Code payload is answered with no load of that
//     file. The tests run the guard of a copy of the scripts folder (`cc-hook.mjs dispatch-guard.mjs` for a Claude Code payload, the
//     guard alone for a DSH payload): the full copy, a copy without settings.mjs, and a copy whose settings.mjs writes a marker file when
//     it is loaded.
// G2: the guard's model refusal names the DSH settings file as the reader's fix line names it for the same environment: the path in
//     AGENT_SWARM_SETTINGS when it is set; else the text %USERPROFILE%\.agent-swarm\settings.json when USERPROFILE is set; else the
//     path of the file under HOME.
// ======================================================================================================================
const SCRIPTS_DIR = dirname(HOOK);
const copies = {};
/** A copy of the files of the scripts folder (not its folders) under SCRATCH, kept for the run; `skip` names files left out, `write` adds or replaces files ({ name: contents }). */
function scriptsCopy(kind, { skip = [], write = {} } = {}) {
  if (copies[kind]) return copies[kind];
  const dir = tempDir(`scripts-${kind}`);
  for (const entry of readdirSync(SCRIPTS_DIR, { withFileTypes: true })) {
    if (entry.isFile() && !skip.includes(entry.name)) copyFileSync(join(SCRIPTS_DIR, entry.name), join(dir, entry.name));
  }
  for (const [name, contents] of Object.entries(write)) writeFileSync(join(dir, name), contents);
  return (copies[kind] = dir);
}
const fullCopy = () => {
  const dir = scriptsCopy('full');
  assert.ok(existsSync(join(dir, 'settings.mjs')), 'control: the full copy has settings.mjs');
  return dir;
};
const leanCopy = () => {
  const dir = scriptsCopy('lean', { skip: ['settings.mjs'] });
  assert.ok(!existsSync(join(dir, 'settings.mjs')), 'control: the copy lacks settings.mjs');
  return dir;
};
/** A copy whose settings.mjs is a wrapper: it appends a line to the file that the variable SETTINGS_LOADED_MARKER names when it is loaded (one file per run, so that runs at the same time do not share one), and gives the names of the real file (settings-real.mjs). */
const markedCopy = () => scriptsCopy('marked', {
  skip: ['settings.mjs'],
  write: {
    'settings-real.mjs': readFileSync(join(SCRIPTS_DIR, 'settings.mjs')),
    'settings.mjs': `import { appendFileSync } from 'node:fs';\nif (process.env.SETTINGS_LOADED_MARKER) appendFileSync(process.env.SETTINGS_LOADED_MARKER, 'loaded\\n');\nexport * from './settings-real.mjs';\n`,
  },
});

/** The environment of a run in a copy: the guard's, with the state folder of the hooks in a temp folder and none of this PC's PLAN_FILE_* names. */
function copyEnv() {
  const env = guardEnv();
  for (const name of Object.keys(env)) if (/^PLAN_FILE/i.test(name)) delete env[name];
  return { ...env, PLAN_FILE_STATE_DIR: tempDir('state') };
}
const WORK = tempDir('work');
async function runNode(file, args, payload, extraEnv = {}) {
  const r = await runNodeProcess([file, ...args], { input: JSON.stringify(payload), env: { ...copyEnv(), ...extraEnv }, cwd: WORK, timeout: 60000 });
  const stdout = r.stdout ?? '';
  let hook;
  try { hook = stdout.trim() ? JSON.parse(stdout).hookSpecificOutput : undefined; } catch { hook = { permissionDecision: 'not JSON' }; }
  return { status: r.status, stdout, stderr: r.stderr ?? '', decision: hook ? hook.permissionDecision : 'allow', reason: hook?.permissionDecisionReason };
}
/** A Claude Code payload through the hooks front of a copy. */
const viaFront = (dir, payload, extraEnv) => runNode(join(dir, 'cc-hook.mjs'), ['dispatch-guard.mjs'], payload, extraEnv);
/** A DSH payload (no harness) to the guard of a copy. */
const guardIn = (dir, payload, extraEnv) => runNode(join(dir, 'dispatch-guard.mjs'), [], payload, extraEnv);
const firstError = (stderr) => stderr.split('\n').find((line) => /Error/.test(line)) ?? stderr;

/** The payload Claude Code sends for an Agent call (the front translates it); `over` changes tool_input fields (undefined drops one), `top` adds fields beside it. */
const g1Call = (over = {}, top = {}) => ({
  session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: 'Agent',
  tool_input: { description: 'x', prompt: CC_PROMPT, subagent_type: ccType('lead'), run_in_background: true, ...over }, ...top,
});
const G1_THREE = {
  generalPurpose: g1Call({ subagent_type: 'general-purpose', run_in_background: false }),
  lead: g1Call(),
  noType: g1Call({ subagent_type: undefined }),
};
const CALLED = { agent_id: 'a9f2c41d7e3b05a68' };
const G1_OTHER = {
  'a call with no Piece line': [g1Call({ prompt: 'Task: add the test' }), today().ccPiece],
  'a lead with run_in_background false': [g1Call({ run_in_background: false }), undefined],
  'a called agent\'s call with run_in_background "false"': [g1Call({ run_in_background: 'false' }, CALLED), undefined],
  'a called agent\'s call with run_in_background true': [g1Call({}, CALLED), undefined],
  'a Bash command': [{ session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }, undefined],
  'the PostToolUse event of a call that PreToolUse refuses': [{ ...g1Call({ subagent_type: 'general-purpose' }), hook_event_name: 'PostToolUse' }, undefined],
};
/** The answer of the full copy to `payload` (`expect`: undefined, no byte; a string, that refusal; a function, a check of the refusal), and the copy without settings.mjs giving the same status, bytes and stderr. */
async function sameAsFull(name, payload, expect) {
  const full = await viaFront(fullCopy(), payload);
  assert.equal(full.status, 0, `${name}: the full copy exited ${full.status}: ${firstError(full.stderr)}`);
  if (expect === undefined) assert.equal(full.stdout, '', `${name}: the full copy gives no byte`);
  else {
    assert.equal(full.decision, 'deny', `${name}: the full copy denies`);
    if (typeof expect === 'string') assert.equal(full.reason, expect, `${name}: the full copy's text`);
    else expect(full.reason);
  }
  const lean = await viaFront(leanCopy(), payload);
  assert.equal(lean.status, 0, `${name}: the copy without settings.mjs exited ${lean.status}: ${firstError(lean.stderr)}`);
  assert.equal(lean.stderr, '', `${name}: the copy without settings.mjs wrote to stderr`);
  assert.equal(lean.stdout, full.stdout, `${name}: the copy without settings.mjs gives the full copy's answer`);
}

test('HC-G1 control: the copy without settings.mjs lacks that file alone, and holds the front and the guard', () => {
  const full = readdirSync(fullCopy());
  const lean = readdirSync(leanCopy());
  assert.ok(full.includes('cc-hook.mjs') && full.includes('dispatch-guard.mjs'), 'the full copy holds the front and the guard');
  assert.deepEqual(lean, full.filter((name) => name !== 'settings.mjs'));
});

test('HC-G1a Claude Code, no load of settings.mjs: general-purpose with run_in_background false, on the copy without settings.mjs, is denied with the full copy\'s text', async () => {
  await sameAsFull('general-purpose, run_in_background false', G1_THREE.generalPurpose, `${typeHead('general-purpose')}${typeTail()}`);
});

test('HC-G1b Claude Code, no load of settings.mjs: a lead in the skill\'s form, on the copy without settings.mjs, gets no byte and exit 0', async () => {
  await sameAsFull('a lead in the skill\'s form', G1_THREE.lead, undefined);
});

test('HC-G1c Claude Code, no load of settings.mjs: a call with no subagent_type, on the copy without settings.mjs, is denied with the full copy\'s text', async () => {
  await sameAsFull('no subagent_type', G1_THREE.noType, (reason) => {
    assert.ok(reason.startsWith(`${BLOCK}the Agent call names subagent_type`), reason);
    assert.ok(reason.endsWith(typeTail()), reason);
  });
});

test('HC-G1d Claude Code, no load of settings.mjs: a call with no Piece line, a lead with run_in_background false, a called agent\'s calls, a Bash command and a PostToolUse event get the full copy\'s answers on the copy without settings.mjs', async () => {
  for (const [name, [payload, expect]] of Object.entries(G1_OTHER)) await sameAsFull(name, payload, expect);
});

test('HC-G1e Claude Code, no load of settings.mjs: a copy whose settings.mjs writes a marker when it is loaded gets no marker for the nine Claude Code payloads, and a DSH payload that reaches the settings check writes it', async () => {
  const dir = markedCopy();
  const claudeCode = { ...G1_THREE, ...Object.fromEntries(Object.entries(G1_OTHER).map(([name, [payload]]) => [name, payload])) };
  let markers = 0;
  const marker = () => join(SCRATCH, `settings-loaded-${++markers}.txt`);
  const runs = Object.entries(claudeCode).map(([name, payload]) => {
    const file = marker();
    return viaFront(dir, payload, { SETTINGS_LOADED_MARKER: file }).then((r) => ({ name, file, r }));
  });
  const controlFile = marker();
  const controlRun = guardIn(dir, { session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: dshCall() }, { SETTINGS_LOADED_MARKER: controlFile });
  for (const { name, file, r } of await Promise.all(runs)) {
    assert.equal(r.status, 0, `${name}: exit ${r.status}: ${firstError(r.stderr)}`);
    assert.ok(!existsSync(file), `${name}: settings.mjs was loaded`);
  }
  const control = await controlRun;
  assert.equal(control.status, 0, `control: exit ${control.status}: ${firstError(control.stderr)}`);
  assert.equal(control.stdout, '', 'control: the DSH call is allowed');
  assert.ok(existsSync(controlFile), 'control: a DSH payload that reaches the settings check loads settings.mjs, which writes the marker');
});

test('HC-G1f keeps: a DSH payload that reaches the settings check fails on the copy without settings.mjs as today (exit 1, ERR_MODULE_NOT_FOUND, no answer); the full copy allows the same payload', async () => {
  const payload = { session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: dshCall() };
  const full = await guardIn(fullCopy(), payload);
  assert.equal(full.status, 0, `control, the full copy: exit ${full.status}: ${firstError(full.stderr)}`);
  assert.equal(full.stdout, '', 'control: the full copy allows the call');
  const lean = await guardIn(leanCopy(), payload);
  assert.equal(lean.status, 1, `the copy without settings.mjs: exit ${lean.status}`);
  assert.equal(lean.stdout, '', 'no answer on stdout');
  assert.match(lean.stderr, /ERR_MODULE_NOT_FOUND/);
  assert.match(lean.stderr, /settings\.mjs/);
});

// ---- G1, the DSH payloads that stop before the settings check (the fix round, the finding G1-a of the second review) ---------
// "On a copy without settings.mjs, a DSH payload that stops before the settings check (no Piece: line, a fork, a call with no type
// line, a Bash command) gets the full copy's answer." The payload goes to the guard of each copy (no front, no harness field): the
// two answer alike in status, stdout and stderr. HC-G1f above is the control: a payload that reaches the settings check fails on the
// copy without the file.
const dshPayload = (tool, toolInput) => ({ session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: tool, tool_input: toolInput });
const NO_TYPE_PROMPT = 'Piece: whole — test fixture\nTask: check the file';
/** `payload` to the guard of the full copy and of the copy without settings.mjs; the full copy's answer is `expect` (undefined: no byte; a string: that refusal; a function: a check of the refusal), and the other copy's status, stdout and stderr equal it. */
async function dshSameAsFull(name, payload, expect) {
  const full = await guardIn(fullCopy(), payload);
  assert.equal(full.status, 0, `${name}: the full copy exited ${full.status}: ${firstError(full.stderr)}`);
  assert.equal(full.stderr, '', `${name}: the full copy wrote to stderr`);
  if (expect === undefined) assert.equal(full.stdout, '', `${name}: the full copy gives no byte`);
  else {
    assert.equal(full.decision, 'deny', `${name}: the full copy denies`);
    if (typeof expect === 'string') assert.equal(full.reason, expect, `${name}: the full copy's text`);
    else expect(full.reason);
  }
  const lean = await guardIn(leanCopy(), payload);
  assert.equal(lean.status, full.status, `${name}: the copy without settings.mjs exited ${lean.status}: ${firstError(lean.stderr)}`);
  assert.equal(lean.stderr, full.stderr, `${name}: the copy without settings.mjs wrote to stderr: ${firstError(lean.stderr)}`);
  assert.equal(lean.stdout, full.stdout, `${name}: the copy without settings.mjs gives the full copy's answer`);
}

test('HC-G1g DSH, no load of settings.mjs before the check: a subagent call with no Piece line, on the copy without settings.mjs, gets the full copy\'s answer (the Piece text, exit 0, stderr empty)', async () => {
  await dshSameAsFull('no Piece line', dshPayload('subagent', { description: 'x', prompt: 'Task: x' }), today().dshPiece);
  await dshSameAsFull('a typed prompt with no Piece line', dshPayload('subagent', { ...dshCall(), prompt: 'agent-swarm: helper\nTask: check the file' }), today().dshPiece);
});

test('HC-G1h DSH, no load of settings.mjs before the check: a fork labelled reviewer, on the copy without settings.mjs, gets the full copy\'s answer (the refusal of R2, exit 0, stderr empty)', async () => {
  const fork = dshPayload('subagent_fork', { description: 'x', prompt: 'agent-swarm: reviewer\nPiece: whole — test fixture\nTask: review the plan' });
  await dshSameAsFull('a fork labelled reviewer', fork, (reason) => {
    assert.ok(reason.startsWith(BLOCK), reason);
    assert.match(reason, /leave out the line/);
  });
});

test('HC-G1i DSH, no load of settings.mjs before the check: a subagent call with no type line, on the copy without settings.mjs, gets the full copy\'s answer: R3\'s refusal with no arguments, no byte with the three', async () => {
  await dshSameAsFull('no type line, no arguments', dshPayload('subagent', { description: 'x', prompt: NO_TYPE_PROMPT }), R3_TODAY);
  await dshSameAsFull('no type line, no reasoning_effort', dshPayload('subagent', { description: 'x', prompt: NO_TYPE_PROMPT, provider: 'anthropic', model: 'sonnet' }),
    (reason) => assert.match(reason, /leaves out reasoning_effort\./));
  await dshSameAsFull('no type line, the three arguments', dshPayload('subagent', { description: 'x', prompt: NO_TYPE_PROMPT, provider: 'anthropic', model: 'opus', reasoning_effort: 'max' }), undefined);
});

test('HC-G1j DSH, no load of settings.mjs before the check: a Bash command, on the copy without settings.mjs, gets the full copy\'s answer (no byte, exit 0, stderr empty)', async () => {
  await dshSameAsFull('a Bash command', dshPayload('bash', { command: 'ls' }), undefined);
});

// ---- G2: the name of the settings file in the model refusal ----------------------------------------------------------------
// The settings file of the three tests holds a helper_model that is fine and a reviewer_effort with a problem, so that the reader gives
// one problem line, with its fix line, and a helper call that names another model gets the model refusal.
const G2_FILE = { helper_model: 'sonnet', reviewer_effort: 'huge' };
/** The name in the fix line of the reader's problem line for `extra` (variables added to the guard's environment): the line ends `. Fix: edit <name>; see TUNING.md`. */
async function readerName(extra) {
  const env = Object.fromEntries(Object.entries(guardEnv(extra)).filter(([, value]) => value !== undefined));
  const { problems } = await readSettings({ harness: 'dsh', env });
  const lines = problems.map((problem) => problem.line);
  assert.equal(lines.length, 1, `the reader gives the one problem line: ${JSON.stringify(lines)}`);
  const match = /\. Fix: edit (.+); see TUNING\.md$/.exec(lines[0]);
  assert.ok(match, `the line ends with a fix line: ${lines[0]}`);
  return match[1];
}
/** The guard in the environment `extra`: the name in the fix line of the reader is `expected`; the model refusal of a helper call names that file; a reviewer call is refused with the problem line that names it. Returns the model refusal. */
async function g2(extra, expected, { unset = [] } = {}) {
  const name = await readerName(extra);
  assert.equal(name, expected, 'the name in the fix line of the reader');
  const model = await pre('subagent', dshCall({ model: 'opus' }), { env: extra, unset });
  assert.equal(model.decision, 'deny');
  assert.equal(model.reason, `${BLOCK}the user's setting helper_model is sonnet, and this call names opus. Call again with model sonnet. To run helper agents on another model, ${MODEL_END('helper_model', name)}`);
  const problem = await pre('subagent', dshCall({}, 'reviewer'), { env: extra, unset });
  assert.equal(problem.decision, 'deny', 'control: the guard reads the file that the environment leads to');
  assert.ok(problem.reason.endsWith(`. Fix: edit ${name}; see TUNING.md`), problem.reason);
  return model;
}

test('HC-G2a DSH, the model refusal names the file of AGENT_SWARM_SETTINGS as the reader\'s fix line does (USERPROFILE and HOME are set too), the path as it was typed', async () => {
  const dir = tempDir('settings');
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(G2_FILE));
  const typed = `${dir}${sep}.${sep}settings.json`;
  await g2({ AGENT_SWARM_SETTINGS: typed }, typed);
});

test('HC-G2b DSH, the model refusal names the file under HOME as the reader\'s fix line does, with HOME set and no USERPROFILE', async () => {
  const { HOME } = userFolderWith(G2_FILE);
  await g2({ HOME, USERPROFILE: undefined }, join(HOME, '.agent-swarm', 'settings.json'), { unset: ['USERPROFILE'] });
});

test('HC-G2c keeps: DSH, with USERPROFILE set and no AGENT_SWARM_SETTINGS the model refusal names %USERPROFILE%\\.agent-swarm\\settings.json, in today\'s bytes, as the reader\'s fix line does', async () => {
  const model = await g2(userFolderWith(G2_FILE), USERPROFILE_NAME);
  assert.equal(model.reason, 'Blocked by dispatch-guard.mjs: the user\'s setting helper_model is sonnet, and this call names opus. Call again with model sonnet. '
    + 'To run helper agents on another model, the user changes helper_model in %USERPROFILE%\\.agent-swarm\\settings.json (TUNING.md).');
});

describe('dispatch-guard', { concurrency: 16 }, () => { for (const [name, fn] of tests) nodeTest(name, fn); });
