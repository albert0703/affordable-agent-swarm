// Tests for ../dispatch-guard.mjs: each test sends one PreToolUse payload, in the shape cc-hook.mjs translates Claude Code's `Agent` call to
// (tool_name `subagent`), and checks the hook's decision. Run: node --test tests\dispatch-guard.test.mjs
import { describe, test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { foreignHits } from './foreign-names.mjs';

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

// The environment of each run of the guard: a copy of this process's, without a name that a settings reader or a hook could read
// (AGENT_SWARM*, CLAUDE*), and with USERPROFILE and HOME at an empty temp folder, so that no CLAUDECODE or USERPROFILE of the machine
// reaches the guard. A test sets what it needs through `env`.
const SCRATCH = realpathSync.native(mkdtempSync(join(tmpdir(), 'dispatch-guard-test-')));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const EMPTY_HOME = join(SCRATCH, 'home');
mkdirSync(EMPTY_HOME);
function guardEnv(extra = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^(AGENT_SWARM|CLAUDE|USERPROFILE$|HOME$)/i.test(name)) env[name] = value;
  }
  return { ...env, USERPROFILE: EMPTY_HOME, HOME: EMPTY_HOME, ...extra };
}

// `top` adds fields beside tool_input in the payload (agent_id); `env` adds variables to the guard's environment; `unset` names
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

// The Agent call of a Claude Code session as the guard reads it: tool_name 'subagent', `agent_id` in the payload of a called agent's call and
// not in a main session's, and a tool_input that holds `provider: 'anthropic'` (the translate writes it; no rule of the guard reads it).

const BLOCK = 'Blocked by dispatch-guard.mjs: ';
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];

let dirCount = 0;
function tempDir(label) {
  const dir = join(SCRATCH, `${label}-${++dirCount}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// The Piece text of the guard for a call with no Piece line: the head, and the seven lines of the form (TEMPLATE of the guard; its type
// text ends with the same lines).
const PIECE_HEAD = 'Blocked by dispatch-guard.mjs: the Agent prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces '
  + 'of the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which work stays with one agent. '
  + 'Then dispatch in its format:\n';
const TEMPLATE_LINES = [
  'Piece: <n> of <N> — <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this one shares with them, the pieces that wait and why> | whole — <the plan\'s path, step and piece; what ties the work together>',
  'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; then what this piece gives him toward it>',
  'Task: ...', 'Context: ...', 'Acceptance: ...', 'Return: ...', 'Do not: ...',
];
const TODAY = {
  ccTemplate: TEMPLATE_LINES.join('\n'),
  ccPiece: PIECE_HEAD + TEMPLATE_LINES.join('\n'),
};
const today = () => TODAY;

// ---- a call as Claude Code sends it ----------------------------------------------------------------------------------------
const ccType = (type) => `agent-swarm:agent-swarm-${type}`;
const CC_PROMPT = 'Piece: 2 of 3 — the others read docs\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nOpened: tests/test_x.py — test_x\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';
const CC_AGENT = { agent_id: 'a9f2c41d7e3b05a68' };
/** The tool_input of a translated `Agent` call that is right in every check; `over` changes fields (undefined drops one). */
const ccCall = (over = {}) => ({
  description: 'x', prompt: CC_PROMPT, subagent_type: ccType('implementer'), run_in_background: true, provider: 'anthropic', ...over,
});
async function cc(over = {}, { agent = false, top = {}, ...opts } = {}) {
  return await pre('subagent', ccCall(over), { top: { ...(agent ? CC_AGENT : {}), ...top }, ...opts });
}

const typeHead = (value) => `${BLOCK}the Agent call names subagent_type "${value}"`;
const typeTail = () => '. With the plugin agent-swarm on, a call with no type, or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '
  + `(designer, lead, investigator, implementer, test-writer, reviewer, helper) and in the skill's form:\n${today().ccTemplate}`;

test('a byte-order mark on the payload is stripped: a call with no Piece line is refused, a right call is not', async () => {
  assert.equal((await cc({ prompt: 'Task: x' }, { bom: true })).reason, today().ccPiece);
  assert.equal((await cc({}, { bom: true })).decision, 'allow');
});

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

test('HC-C3 Claude Code, TEMPLATE: the Piece text and the type text end with the seven lines of the form, and no line of either begins agent-swarm:', async () => {
  const { ccTemplate, ccPiece } = today();
  assert.deepEqual(ccTemplate.split('\n').map((line) => line.slice(0, line.indexOf(':'))),
    ['Piece', 'His request', 'Task', 'Context', 'Acceptance', 'Return', 'Do not'], 'TEMPLATE is the seven lines of the form');
  const refusals = [
    ['Piece', (await cc({ prompt: 'Task: x' })).reason],
    ['type', (await cc({ subagent_type: 'general-purpose' })).reason],
    ['type, agent', (await cc({ subagent_type: 'general-purpose' }, { agent: true })).reason],
  ];
  for (const [what, reason] of refusals) {
    assert.ok(reason.endsWith(`\n${ccTemplate}`), `${what}: the text does not end with TEMPLATE: ${reason}`);
    assert.equal(reason.split('\n').filter((line) => line.startsWith('agent-swarm:')).length, 0, `${what}: a line begins agent-swarm:`);
    assert.ok(!reason.includes('agent-swarm: designer'), `${what}: the first line of the old template is in the text`);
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

test('HC-C13 Claude Code reads no setting: the plugin options of the environment, set or with a problem, and a type line in the prompt do not refuse a call', async () => {
  const env = { CLAUDE_PLUGIN_OPTION_HELPER_MODEL: 'sonnet', CLAUDE_PLUGIN_OPTION_HELPER_EFFORT: 'high' };
  const prompt = `agent-swarm: helper\n${CC_PROMPT}`;
  const call = { prompt, subagent_type: ccType('helper'), model: 'opus', provider: 'anthropic', reasoning_effort: 'max' };
  assert.equal((await cc(call, { env })).decision, 'allow', 'Claude Code, main');
  assert.equal((await cc(call, { env, agent: true })).decision, 'allow', 'Claude Code, agent');
  const bad = { env: { CLAUDE_PLUGIN_OPTION_HELPER_MODEL: 'gpt-4' } };
  assert.equal((await cc({ prompt, subagent_type: ccType('helper') }, bad)).decision, 'allow', 'an option with a problem, Claude Code');
});

test('HC-C14 Claude Code, commands: a tool that is not an Agent call is not refused for run_in_background false, from a main session or a called agent', async () => {
  for (const [tool, input] of [['Bash', { command: 'ls', run_in_background: false }], ['PowerShell', { command: 'ls', run_in_background: false }],
    ['SendMessage', { to: 'a9f2c41d7e3b05a68', message: 'go on', run_in_background: false }], ['TaskStop', { task_id: 't1' }]]) {
    for (const agent of [false, true]) {
      assert.equal((await pre(tool, input, { top: agent ? CC_AGENT : {} })).decision, 'allow', `${tool}, agent ${agent}`);
    }
  }
  assert.equal((await cc({ run_in_background: false, subagent_type: 'general-purpose' })).reason, typeHead('general-purpose') + typeTail(), 'control: an Agent call with the same key is read by the guard, and refused for its type');
});

test('HC-C15 Claude Code: another hook event is not refused, for the call that PreToolUse refuses', async () => {
  const call = { run_in_background: false, prompt: 'Task: x', subagent_type: 'general-purpose' };
  assert.equal((await cc(call, { event: 'PostToolUse' })).decision, 'allow');
  assert.equal((await cc(call)).reason, today().ccPiece, 'control: PreToolUse');
});

test('HC-C16 Claude Code: foreignHits gives [] on each refusal text (Piece, type named and absent); on the Piece text that names the tool `subagent`, the name the scripts read the call by, it gives hits', async () => {
  const texts = {
    Piece: (await cc({ prompt: 'Task: x' })).reason,
    'type, named': (await cc({ subagent_type: 'general-purpose' })).reason,
    'type, absent': (await cc({ subagent_type: undefined }, { agent: true })).reason,
  };
  for (const [what, text] of Object.entries(texts)) {
    assert.ok(text.startsWith(BLOCK), `${what}: not a refusal of the guard: ${text}`);
    assert.deepEqual(foreignHits(text), [], what);
  }
  const named = today().ccPiece.replace('the Agent prompt', 'the subagent prompt');
  assert.notDeepEqual(foreignHits(named), [], 'control: a Piece text that names the tool subagent');
});

test('HC-C18 a call gets the same refusal texts with CLAUDECODE in the environment or not', async () => {
  const call = { description: 'x', prompt: CC_PROMPT, subagent_type: 'general-purpose', run_in_background: false };
  assert.equal((await pre('subagent', call)).reason, typeHead('general-purpose') + typeTail(), 'no CLAUDECODE');
  assert.equal((await pre('subagent', call, { env: { CLAUDECODE: '1' } })).reason, typeHead('general-purpose') + typeTail(), 'CLAUDECODE set');
  assert.equal((await pre('subagent', { description: 'x', prompt: 'Task: x' })).reason, today().ccPiece, 'a Piece refusal is the Claude Code text');
});

// ======================================================================================================================
// The guard loads no settings.mjs: a payload is answered with no load of that file. The tests run the guard of a copy of the scripts
// folder (`cc-hook.mjs dispatch-guard.mjs` for an Agent call, the guard alone for a payload sent to it): the full copy, a copy without
// settings.mjs, and a copy whose settings.mjs writes a marker file when it is loaded. A test whose name starts `HC-G1` is for this.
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
/** A payload sent to the guard of a copy, with no front. */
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

test('HC-G1e Claude Code, no load of settings.mjs: a copy whose settings.mjs writes a marker when it is loaded gets no marker for the nine Claude Code payloads', async () => {
  const dir = markedCopy();
  const claudeCode = { ...G1_THREE, ...Object.fromEntries(Object.entries(G1_OTHER).map(([name, [payload]]) => [name, payload])) };
  let markers = 0;
  const marker = () => join(SCRATCH, `settings-loaded-${++markers}.txt`);
  const runs = Object.entries(claudeCode).map(([name, payload]) => {
    const file = marker();
    return viaFront(dir, payload, { SETTINGS_LOADED_MARKER: file }).then((r) => ({ name, file, r }));
  });
  const controlFile = marker();
  const controlRun = runNodeProcess(['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(dir, 'settings.mjs')).href)});`], {
    env: { ...copyEnv(), SETTINGS_LOADED_MARKER: controlFile }, cwd: WORK, timeout: 60000,
  });
  for (const { name, file, r } of await Promise.all(runs)) {
    assert.equal(r.status, 0, `${name}: exit ${r.status}: ${firstError(r.stderr)}`);
    assert.ok(!existsSync(file), `${name}: settings.mjs was loaded`);
  }
  const control = await controlRun;
  assert.equal(control.status, 0, `control: exit ${control.status}: ${control.stderr}`);
  assert.ok(existsSync(controlFile), 'control: loading the settings.mjs of the copy writes the marker');
});

test('HC-G1j no load of settings.mjs: a Bash command sent to the guard itself, on the copy without settings.mjs, gets the full copy\'s answer (no byte, exit 0, stderr empty)', async () => {
  const payload = { session_id: 'g1', hook_event_name: 'PreToolUse', tool_name: 'bash', tool_input: { command: 'ls' } };
  const full = await guardIn(fullCopy(), payload);
  assert.equal(full.status, 0, `the full copy exited ${full.status}: ${firstError(full.stderr)}`);
  assert.equal(full.stderr, '', 'the full copy wrote to stderr');
  assert.equal(full.stdout, '', 'the full copy gives no byte');
  const lean = await guardIn(leanCopy(), payload);
  assert.equal(lean.status, full.status, `the copy without settings.mjs exited ${lean.status}: ${firstError(lean.stderr)}`);
  assert.equal(lean.stderr, full.stderr, `the copy without settings.mjs wrote to stderr: ${firstError(lean.stderr)}`);
  assert.equal(lean.stdout, full.stdout, 'the copy without settings.mjs gives the full copy\'s answer');
});

describe('dispatch-guard', { concurrency: 16 }, () => { for (const [name, fn] of tests) nodeTest(name, fn); });
