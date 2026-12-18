// Tests of the `Opened:` rule of ../dispatch-guard.mjs, for the Claude Code branch (an `Agent` call, which reaches the guard as tool_name
// `subagent` with `harness: 'claude-code'` beside tool_input). The rule (SPEC-2.md R2, CHANGED-LINES.md "The check" and item 5 of "The
// build, file by file"): the prompt of a designer, a lead or an investigator has a line `Opened: <value>`, and the guard refuses one that has
// none, with BLOCK and the text below, the type named by its word with its article. The line is let through with any value on the line itself
// (a place and the part of the Reason as it stands there, or `no source — <why>`); the four other types are not asked for it. The refusal
// comes after the `Piece:` refusal and the type refusal of today. A called agent's call (a payload with `agent_id`) gets main's answer.
// The other harness (a payload with no `harness`) is out of this file (O1 of the spec is out).
// Written before the rule exists: on the guard of HEAD 25fca1e the refusal cases fail and the rest pass. Run: node --test tests\dispatch-guard-opened.test.mjs
// The helpers below are copies of the ones in dispatch-guard.test.mjs (runNodeProcess, guardEnv, pre, BLOCK, ccType, CC_PROMPT, cc, the type and
// Piece texts of today).
import { describe, test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'dispatch-guard.mjs');

// The guard is a script that reads its payload when it starts and ends the process, so a case starts a node process. The tests of the file run
// at the same time (`test` collects them, and the describe at the end of the file runs them with a concurrency), and so do the processes, at most
// SPAWN_LIMIT at once, so that a case waits for its own process only. No test of this file changes a folder, a file or a variable another one reads.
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

// The environment of each run of the guard: a copy of this process's, without a name that a settings reader or a harness check could read
// (AGENT_SWARM_*, CLAUDE*, DSH_*), and with USERPROFILE and HOME at an empty temp folder.
const SCRATCH = realpathSync.native(mkdtempSync(join(tmpdir(), 'dispatch-guard-opened-test-')));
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

// `top` adds fields beside tool_input in the payload (harness, agent_id).
async function pre(tool, toolInput, { top = {} } = {}) {
  const payload = JSON.stringify({ session_id: 'test', hook_event_name: 'PreToolUse', tool_name: tool, tool_input: toolInput, ...top });
  const r = await runNodeProcess([HOOK], { input: payload, env: guardEnv(), timeout: 60000 });
  assert.equal(r.status, 0, `hook exited ${r.status}${r.signal ? ` (signal ${r.signal})` : ''}: ${r.stderr}`);
  const out = r.stdout.trim();
  if (!out) return { decision: 'allow' };
  const parsed = JSON.parse(out);
  assert.equal(parsed.hookSpecificOutput?.permissionDecision, 'deny');
  return { decision: 'deny', reason: parsed.hookSpecificOutput.permissionDecisionReason };
}

const BLOCK = 'Blocked by dispatch-guard.mjs: ';
const ccType = (type) => `agent-swarm:agent-swarm-${type}`;
// The seven lines of a prompt, as in dispatch-guard.test.mjs, with no `Opened:` line.
const CC_PROMPT = 'Piece: 2 of 3 \u2014 the others read docs\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';
const CC_MAIN = { harness: 'claude-code' };
const CC_AGENT = { harness: 'claude-code', agent_id: 'a9f2c41d7e3b05a68' };
/** The tool_input of a translated `Agent` call that is right in every check; `over` changes fields (undefined drops one). */
const ccCall = (over = {}) => ({
  description: 'x', prompt: CC_PROMPT, subagent_type: ccType('implementer'), run_in_background: true, provider: 'anthropic', ...over,
});
async function cc(over = {}, { agent = false } = {}) {
  return await pre('subagent', ccCall(over), { top: agent ? CC_AGENT : CC_MAIN });
}

// Today's Piece text and type text of the Claude Code branch (dispatch-guard.test.mjs, PIECE_HEAD, TEMPLATE_LINES, typeHead, typeTail).
const CC_TEMPLATE = [
  'Piece: <n> of <N> \u2014 <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this one shares with them, the pieces that wait and why> | whole \u2014 <the plan\'s path, step and piece; what ties the work together>',
  'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; then what this piece gives him toward it>',
  'Task: ...', 'Context: ...', 'Acceptance: ...', 'Return: ...', 'Do not: ...',
].join('\n');
const PIECE_TEXT = `${BLOCK}the Agent prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces `
  + 'of the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which work stays with one agent. '
  + `Then dispatch in its format:\n${CC_TEMPLATE}`;
const typeText = (value) => `${BLOCK}the Agent call names subagent_type "${value}"`
  + '. With the plugin agent-swarm on, a call with no type, or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '
  + `(designer, lead, investigator, implementer, test-writer, reviewer, helper) and in the skill's form:\n${CC_TEMPLATE}`;

// The new refusal: BLOCK and this text, for type T with its article A ("a designer", "a lead", "an investigator"). It is written out here, with the
// em dash U+2014 of the two `Opened:` forms, and is the string `noOpened` of item 3 of CHANGED-LINES.md for the Claude Code call.
const OPEN_TYPES = { designer: 'a designer', lead: 'a lead', investigator: 'an investigator' };
const OTHER_TYPES = ['implementer', 'test-writer', 'reviewer', 'helper'];
const NO_OPENED = (type) => `${BLOCK}the Agent prompt for ${OPEN_TYPES[type]} has no "Opened:" line in its Context. `
  + 'A question or an open piece goes out with the step\'s Reason, how the thing runs now (input -> current behavior -> reader or caller), its parts named as they stand where they live, seen by you. '
  + 'His words for the thing are not its Reason. Open the places until you have seen the parts, and stop there: past the Reason the work is the agent\'s. '
  + 'Then, per part of the Reason, a line in Context:\n'
  + 'Opened: <its place: a path with its lines, an address, or the command that shows it> \u2014 <the part as it stands there>\n'
  + 'When you opened no source for this piece:\n'
  + 'Opened: no source \u2014 <why>';

// The prompts: CC_PROMPT's seven lines, with a line put after its `Context:` line, or with text put at the end of one of its lines.
const LINES = CC_PROMPT.split('\n');
assert.equal(LINES.length, 7, 'the fixture is the seven lines');
assert.ok(!CC_PROMPT.includes('Opened'), 'the fixture has no Opened line');
const CONTEXT_AT = LINES.findIndex((line) => line.startsWith('Context:'));
const withLine = (line) => [...LINES.slice(0, CONTEXT_AT + 1), line, ...LINES.slice(CONTEXT_AT + 1)].join('\n');
const withText = (key, text) => LINES.map((line) => (line.startsWith(`${key}:`) ? line + text : line)).join('\n');

const PATH_LINE = 'Opened: src/x.py:10-40 \u2014 load_rows';
const NO_SOURCE_LINE = 'Opened: no source \u2014 he said to send it unread';

async function refused(type, prompt, { agent = false, label = '' } = {}) {
  const r = await cc({ subagent_type: ccType(type), prompt }, { agent });
  const where = `${type}, agent ${agent}${label ? `, ${label}` : ''}`;
  assert.equal(r.decision, 'deny', `${where}: the call is let through, prompt ${JSON.stringify(prompt)}`);
  assert.equal(r.reason, NO_OPENED(type), where);
}
async function letThrough(type, prompt, { agent = false, label = '' } = {}) {
  const r = await cc({ subagent_type: ccType(type), prompt }, { agent });
  assert.equal(r.decision, 'allow', `${type}, agent ${agent}${label ? `, ${label}` : ''}: refused with ${r.reason}`);
}

// ---- the refusal: each of the three types, with its seven lines and no `Opened:` line ----------------------------------------
for (const type of Object.keys(OPEN_TYPES)) {
  test(`OP-1 ${type}: a prompt with its seven lines and no Opened: line is refused with BLOCK and the text of the rule, word for word, for ${OPEN_TYPES[type]}`, async () => {
    await refused(type, CC_PROMPT);
  });
}

test('OP-2 a called agent\'s call (a payload with agent_id) of each of the three types is refused with the same text as main\'s', async () => {
  for (const type of Object.keys(OPEN_TYPES)) await refused(type, CC_PROMPT, { agent: true });
});

// ---- what counts as the line -------------------------------------------------------------------------------------------------
test('OP-3 a line `Opened:` with nothing after it, or only spaces or a tab, is refused, in the middle of the prompt and at its end', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    for (const bare of ['Opened:', 'Opened:   ', 'Opened:\t']) {
      await refused(type, withLine(bare), { label: `${JSON.stringify(bare)} in the middle` });
      await refused(type, `${CC_PROMPT}\n${bare}`, { label: `${JSON.stringify(bare)} at the end` });
    }
  }
});

test('OP-4 a value on the line after `Opened:` does not count: it is refused', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    await refused(type, withLine('Opened:\nsrc/x.py:10-40 \u2014 load_rows'), { label: 'value on the next line' });
    await refused(type, withLine('Opened:\n  src/x.py:10-40 \u2014 load_rows'), { label: 'indented value on the next line' });
    await refused(type, withLine('Opened:\r\nsrc/x.py:10-40 \u2014 load_rows'), { label: 'value on the next line, CRLF' });
  }
});

test('OP-5 the word `Opened:` inside another line is not the line: it is refused', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    await refused(type, withText('Task', ' and write Opened: src/x.py:10-40 \u2014 load_rows'), { label: 'after the Task text' });
    await refused(type, withText('Context', ', Opened: tests/test_x.py:1-9 \u2014 test_x'), { label: 'after the Context text' });
    await refused(type, withText('Do not', ' skip Opened: no source \u2014 x'), { label: 'in the Do not line' });
    await refused(type, withLine('See Opened: src/x.py:10-40 \u2014 load_rows'), { label: 'on a line of its own, after other words' });
  }
});

test('OP-6 keeps (SPEC-2.md R2, CHANGED-LINES.md item 5): a line `Opened: <path and lines> \u2014 <part>` or `Opened: no source \u2014 <why>` lets each of the three types through (control: OP-1, the same call with the line taken out)', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    await letThrough(type, withLine(PATH_LINE), { label: 'path and lines' });
    await letThrough(type, withLine(NO_SOURCE_LINE), { label: 'no source' });
  }
});

test('OP-7 keeps: the value is free, and the line stands where it likes: an address, a command, an indented line, the first line, the last line with no line break after it, several lines (control: OP-3, OP-4, OP-5)', async () => {
  const address = 'Opened: https://example.org/docs/a?x=1 \u2014 the retry limit is 3';
  const command = 'Opened: git log -3 --oneline \u2014 the three commits that touch the guard';
  for (const type of Object.keys(OPEN_TYPES)) {
    await letThrough(type, withLine(address), { label: 'an address' });
    await letThrough(type, withLine(command), { label: 'a command' });
    await letThrough(type, withLine('  Opened: x'), { label: 'an indented line' });
    await letThrough(type, `${PATH_LINE}\n${CC_PROMPT}`, { label: 'the first line' });
    await letThrough(type, `${CC_PROMPT}\n${PATH_LINE}`, { label: 'the last line, no line break after it' });
    await letThrough(type, withLine('Opened: x'), { label: 'a one-character value' });
    // One line per part of the Reason: more than one Opened: line is the usual prompt, and one line with a value is enough.
    await letThrough(type, withLine(`${PATH_LINE}\nOpened: tests/test_x.py:3-9 \u2014 test_x`), { label: 'two lines with a value' });
    await letThrough(type, withLine(`Opened:\n${PATH_LINE}`), { label: 'a bare line, then a line with a value' });
    await letThrough(type, withLine(`${PATH_LINE}\nOpened:`), { label: 'a line with a value, then a bare line' });
  }
});

test('OP-8 keeps (SPEC-2.md R2): an implementer, a test writer, a reviewer and a helper with no Opened: line are let through, in a main session and in a called agent', async () => {
  for (const type of OTHER_TYPES) {
    for (const agent of [false, true]) await letThrough(type, CC_PROMPT, { agent });
  }
});

test('OP-9 keeps: a called agent\'s call of each of the three types with an Opened: line is let through, as main\'s is (control: OP-2)', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    await letThrough(type, withLine(PATH_LINE), { agent: true, label: 'path and lines' });
    await letThrough(type, withLine(NO_SOURCE_LINE), { agent: true, label: 'no source' });
  }
});

// ---- the order of the rules --------------------------------------------------------------------------------------------------
test('OP-10 keeps (CHANGED-LINES.md item 5): a prompt of each of the three types with no Piece: line and no Opened: line gets the Piece: refusal of today, for main and a called agent', async () => {
  for (const type of Object.keys(OPEN_TYPES)) {
    for (const agent of [false, true]) {
      for (const prompt of ['Task: add the test\nAcceptance: pytest passes', '']) {
        const r = await cc({ subagent_type: ccType(type), prompt }, { agent });
        assert.equal(r.decision, 'deny', `${type}, agent ${agent}, prompt ${JSON.stringify(prompt)}`);
        assert.equal(r.reason, PIECE_TEXT, `${type}, agent ${agent}, prompt ${JSON.stringify(prompt)}`);
      }
    }
  }
});

test('OP-11 keeps (CHANGED-LINES.md item 5): a prompt with a Piece: line and no Opened: line, of type general-purpose or of a type that only looks like one of the three, gets the type refusal of today', async () => {
  const values = [
    'general-purpose', 'agent-swarm:agent-swarm-lead-2', 'agent-swarm:agent-swarm-leader', 'xagent-swarm:agent-swarm-lead',
    'agent-swarm:agent-swarm-Designer', 'agent-swarm:agent-swarm-investigator-2', 'agent-swarm-designer',
  ];
  for (const value of values) {
    for (const agent of [false, true]) {
      const r = await cc({ subagent_type: value }, { agent });
      assert.equal(r.decision, 'deny', `${value}, agent ${agent}`);
      assert.equal(r.reason, typeText(value), `${value}, agent ${agent}`);
    }
  }
});

describe('dispatch-guard-opened', { concurrency: 16 }, () => { for (const [name, fn] of tests) nodeTest(name, fn); });
