// Tests for ../plan-dispatch.mjs (hook B, PreToolUse on `subagent`), rows T18-T26, T42, T43 and T52 of
// the spec of the plan hooks (the rows of hook A, the command and the pwsh command form are in plan-file.test.mjs).
// A payload is the one cc-hook.mjs's translate gives a Claude Code call (a reviewer is named by its `subagent_type`), in a folder under the temp folder made per test: `cwd`, and the
// state folder PLAN_FILE_STATE_DIR. The clock is PLAN_FILE_NOW. `run` calls planDispatchAnswer, the function the hook script
// runs, in this process with the variables set around the call, PLAN_FILE_CLOCK=node among them: the local time written into a
// made plan and a `made` record is node's (`nodeLocal`), and no powershell.exe starts. Two tests start plan-dispatch.mjs as a
// process (`runProc`): T18, for the payload on stdin, the deny on stdout, exit 0 and Windows's local time (PLAN_FILE_CLOCK is
// not set; `winLocal` reads the time from powershell.exe), and T26, for stdin that is no JSON.
// Changed for the rule of spec M1 (no plan hook reads `<cwd>\plan\hooks-on`): the folders the
// tests work in carry no `plan\hooks-on`; the tests named `no switch` hold the rule: the file, and a line `except <id8>` in it, change nothing.
// Run: node --test tests\plan-dispatch.test.mjs
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planDispatchAnswer, takeNotes } from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK_B = join(CH, 'plan-dispatch.mjs');
const TEMPLATE = readFileSync(join(CH, 'plan-template.md'), 'utf8');
const SPEC_TEMPLATE_PATH = join(CH, 'spec-template.md');
const SID = 'session-1a2b3c4d-0000-4000-8000-00000000abcd';
const ID8 = '1a2b3c4d';
const SUB = '5e6f7a8b-1111-4222-8333-444455556666';
const NOW = '2026-12-03T16:53:00.000Z';
const sha = (data) => createHash('sha256').update(data).digest('hex');

// ---- helpers (the same as in plan-file.test.mjs) ---------------------------------------------------------------------

const roots = [];
/** A folder per test: `cwd` with an empty `plan\` folder, and the state folder. No file `plan\hooks-on`: no plan hook reads it. */
function mkWork() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-dispatch-test-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  mkdirSync(join(w.cwd, 'plan'), { recursive: true });
  return w;
}
/** A folder per test with no `plan\` at all, and the state folder. */
function mkBare() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-dispatch-test-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work dir 桌面'), state: join(root, 'state') };
  mkdirSync(w.cwd, { recursive: true });
  return w;
}
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

/** The states of the file `plan\hooks-on` a test puts in a folder: no plan hook reads it, so the answer is the same in each. */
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
const STATE_NAMES = Object.keys(SWITCH_STATES);
/** Puts `plan\hooks-on` in the state `state` for the session whose id8 is `id8`; `w.cwd` must have its `plan\` folder. */
function setSwitch(w, state, id8) {
  const body = SWITCH_STATES[state](id8);
  if (body !== null) writeFileSync(join(w.cwd, 'plan', 'hooks-on'), body);
}

const planDir = (w, id8) => join(w.cwd, 'plan', id8);
const planFile = (w, id8) => join(planDir(w, id8), 'PLAN.md');
const planFolders = (w) => readdirSync(join(w.cwd, 'plan')).filter((n) => n !== 'hooks-on');
const stateFiles = (w) => (existsSync(w.state) ? readdirSync(w.state) : []);
const records = (w, sid) => {
  const f = join(w.state, `${sid}.jsonl`);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
/** `file` started with `args` and `input` on stdin: a promise of `{ status, stdout, stderr }`, so that processes run at the same time. */
function spawnAsync(file, args, { input, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}
const localCache = new Map();
/** A promise of Windows's local time of the ISO time `iso` as `yyyy-mm-dd hh:mm`, read from powershell.exe (the text plan-dispatch.mjs writes when PLAN_FILE_CLOCK is not set). */
function winLocal(iso) {
  if (!localCache.has(iso)) {
    localCache.set(iso, spawnAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `[DateTime]::Parse('${iso}', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)`
      + ".ToLocalTime().ToString('yyyy-MM-dd HH:mm')"]).then((r) => { assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); }));
  }
  return localCache.get(iso);
}
const p2 = (n) => String(n).padStart(2, '0');
/** Node's own local time of the ISO time `iso` as `yyyy-mm-dd hh:mm`: the text a plan and a `made` record hold when PLAN_FILE_CLOCK is `node`. */
function nodeLocal(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const filledTemplate = (sid, time) => TEMPLATE.replace('{session}', sid).replace('{time}', time).replace('{spec-template}', SPEC_TEMPLATE_PATH);

const pre = (sid, w, toolInput = {}, extra = {}) => ({
  session_id: sid, transcript_path: '', hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: toolInput,
  tool_use_id: 'call-1', cwd: w.cwd, ...extra,
});
/** plan-dispatch.mjs started as a process with `payload` (or the text `raw`) on stdin: exit 0 asserted. Windows's local time: PLAN_FILE_CLOCK is removed. */
async function runProc(payload, w, { raw } = {}) {
  const e = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  delete e.PLAN_FILE_CLOCK;
  const r = await spawnAsync(process.execPath, [HOOK_B], { input: raw !== undefined ? raw : JSON.stringify(payload), env: e });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r;
}
/**
 * The answer of hook B for `payload`, as `{ stdout }` (the text the script prints, '' for no byte): planDispatchAnswer called in this
 * process, with PLAN_FILE_STATE_DIR, PLAN_FILE_NOW and PLAN_FILE_CLOCK=node set for the call and put back after it. The payload goes
 * through JSON as it does on stdin. An error is thrown here, where the script logs it and prints no byte.
 */
function run(payload, w) {
  const keys = ['PLAN_FILE_STATE_DIR', 'PLAN_FILE_NOW', 'PLAN_FILE_CLOCK'];
  const saved = keys.map((k) => process.env[k]);
  process.env.PLAN_FILE_STATE_DIR = w.state;
  process.env.PLAN_FILE_NOW = NOW;
  process.env.PLAN_FILE_CLOCK = 'node';
  try {
    return { stdout: planDispatchAnswer(JSON.parse(JSON.stringify(payload))) ?? '' };
  } finally {
    takeNotes();
    keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
  }
}
const denyOf = (r) => {
  assert.notEqual(r.stdout, '', 'the hook printed no deny');
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput']);
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  return out.hookSpecificOutput.permissionDecisionReason;
};

// The plan form of plan-template.md: a Steps table with the columns Reason, Step and Proved by, a section of his rules, a pieces table of five columns.
// A row of `steps` is `[#, step, proved by, state]`; planText puts the same filled Reason cell after the `#`.
const REASON = 'a call -> it goes through -> the session that sends it';
function planText({ known = ['- A rule of his, because the work goes wrong without it. [2683]'], steps = [['1', 'Write the code', 'B1', 'outline']], tail = [], withSteps = true } = {}) {
  return ['# The work', '', `Holder: ${SID}, since 2026-12-03 08:00. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`, '',
    '## How he wants the work done', '', ...known, '',
    ...(withSteps ? ['## Steps', '', '| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|', ...steps.map(([id, ...rest]) => `| ${[id, REASON, ...rest].join(' | ')} |`), ''] : []),
    ...tail].join('\n');
}
const stepBlock = (n, whos) => [`## Step ${n}, in work: build it`, '', 'The text of the step.', '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|',
  ...whos.map((who, i) => `| ${i + 1} | ${who} | out${i + 1}.txt | B1 | in work |`), ''];
function writePlan(w, id8, text) {
  mkdirSync(planDir(w, id8), { recursive: true });
  writeFileSync(planFile(w, id8), text);
}
const specPath = (w, id8, id) => join(planDir(w, id8), `SPEC-${id}.md`);
const lineNo = (text, line) => text.split('\n').indexOf(line) + 1;
const reviewPath = (w, id8, n) => join(planDir(w, id8), `review-step-${n}.md`);

const expectedR1 = (w, id8) => `Blocked by plan-dispatch.mjs: ${planFile(w, id8)}: the Steps table has no filled row. Write the steps, then send this call again.`;
// `specName`: the name on disk of the spec file of the refused step, or null when no such file stands (section 8 of the install spec).
const expectedR2 = (w, id8, sid, n, k, file, specName = null) => [
  `Blocked by plan-dispatch.mjs: step ${n} of ${file} has ${k} pieces for other sessions and no ${reviewPath(w, id8, n)}.`,
  `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: its \`subagent_type\` is \`agent-swarm:agent-swarm-reviewer\`, and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). It reads ${planFile(w, id8)} ${specName === null ? '' : `and the spec of the step, ${join(planDir(w, id8), specName)}, `}and writes ${reviewPath(w, id8, n)}. Its task:`,
  '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.',
  `2. What it would have to ask before it could do the first piece of step ${n} from these files.`,
  '3. A wrong result of a piece that its Shown done by passes.',
  '4. A row that stands for the work of several sessions.',
  '5. A line that stands because the template has a place for it and gives no act.',
  '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.',
  'A finding names its case. Change the plan for the findings, then send this call again.',
  `He asked to pass the review: write his words and their seq into ${reviewPath(w, id8, n)}, then send this call again.`,
].join('\n');

const IMPLEMENTER_TYPE = 'agent-swarm:agent-swarm-implementer';
const REVIEWER_TYPE = 'agent-swarm:agent-swarm-reviewer';
const IMPLEMENTER = { description: 'x', subagent_type: IMPLEMENTER_TYPE, prompt: 'agent-swarm: implementer\nModel: sonnet-5.5\nEffort: high\nPiece: 1 of 1 - test\nTask: x' };
const REVIEWER = { description: 'x', subagent_type: REVIEWER_TYPE, prompt: 'agent-swarm: reviewer\nModel: opus-5.5\nEffort: xhigh\nPiece: 1 of 1 - test\nTask: review' };
/** A plan whose step 1 sends out two sessions. */
const heldPlan = () => planText({ tail: stepBlock(1, ['implementer', 'reviewer']) });

// ---- R1 ------------------------------------------------------------------------------------------------------------

// T18 and T26 start plan-dispatch.mjs as a process (stdin, stdout, exit code, Windows's local time); they share no folder and set no
// variable of this process, so they run at the same time. (T26, the row of the errors, stands here for that.)
describe('plan-dispatch.mjs as a process', { concurrency: true }, () => {
  test('T18: B, tool_name subagent, no plan: a deny with R1; PLAN.md is made, with the path of spec-template.md in its header, beside a .gitignore and no spec file; a made record with no specHash', async () => {
    const w = mkWork();
    const [r, local] = await Promise.all([runProc(pre(SID, w, IMPLEMENTER), w), winLocal(NOW)]);
    const reason = denyOf(r);
    assert.equal(reason, expectedR1(w, ID8));
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, local));
    assert.ok(readFileSync(planFile(w, ID8), 'utf8').includes(`written by ${SPEC_TEMPLATE_PATH}.`));
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md'], 'no spec file is made');
    const recs = records(w, SID);
    assert.equal(recs.length, 1);
    assert.deepEqual(recs[0], {
      event: 'made', time: NOW, local, cwd: w.cwd, hash: sha(readFileSync(planFile(w, ID8))),
    });
  });

  test('T26: B, stdin that is no JSON: exit 0, no stdout, a line in errors.log', async () => {
    const w = mkWork();
    const r = await runProc(null, w, { raw: '{"session_id": nope' });
    assert.equal(r.stdout, '');
    const log = readFileSync(join(w.state, 'errors.log'), 'utf8').trim().split('\n');
    assert.equal(log.length, 1);
    assert.match(log[0], /^\d{4}-\d\d-\d\dT[\d:.]+Z plan-dispatch\.mjs - .+/);
  });
});

test('T19: B, no plan, the state\'s last record is made (the session removed its plan): the same as T18', () => {
  const w = mkWork();
  mkdirSync(w.state, { recursive: true });
  const old = { event: 'made', time: '2026-12-03T10:00:00.000Z', local: '2026-12-03 02:00', cwd: w.cwd, hash: sha('x') };
  writeFileSync(join(w.state, `${SID}.jsonl`), `${JSON.stringify(old)}\n`);
  const reason = denyOf(run(pre(SID, w, IMPLEMENTER), w));
  assert.equal(reason, expectedR1(w, ID8));
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filledTemplate(SID, nodeLocal(NOW)));
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made', 'made']);
});

test('T20: B, the Steps table has no filled row, one case per way: a deny with R1, 7 times; the plan is not changed', () => {
  const cases = [
    ['the template row alone', planText({ steps: [['1', '<the unit (the item, what reads it, what uses it) in its target state>', '<the run that shows it>', 'outline']] })],
    ['no section Steps', planText({ withSteps: false })],
    ['Steps table with no row', planText({ steps: [] })],
    ['a row with an empty Step cell', planText({ steps: [['1', '', 'B1', 'outline']] })],
    ['Steps in a bullet list', planText({ withSteps: false, tail: ['## Steps', '', '- 1. Write the code', ''] })],
    ['a Deliver section filled and no Steps', '# The work\n\n## Deliver\n\n- Ship the thing.\n\nDone when: the human sees it.\n'],
    ['the plan template as it stands', TEMPLATE],
  ];
  for (const [name, text] of cases) {
    const w = mkWork();
    writePlan(w, ID8, text);
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR1(w, ID8), name);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), text, `the plan is not changed: ${name}`);
  }
});

test('T21: B, lines not filled in in the step block and in the rules section alone, a filled Steps row: no stdout', () => {
  const w = mkWork();
  const known = '- <a rule for how the session works>, because <input> -> <current behavior> -> <reader or caller> [<seq>]';
  // The step block of the template itself: the lines of it with a <...> are not filled in; they do not count.
  const lines = TEMPLATE.split('\n');
  const block = lines.slice(lines.indexOf('## Step <n>, in work: <name>'), lines.indexOf('## How he wants the work done'));
  writePlan(w, ID8, planText({ known: [known], tail: [...block, ''] }));
  assert.ok(readFileSync(planFile(w, ID8), 'utf8').includes('<a bar id, or the check>'));
  assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '');
});

// ---- R2 ------------------------------------------------------------------------------------------------------------

test('T22: B, a step held for review, prompt agent-swarm: implementer: a deny with R2 naming the step, the count, the review path', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  const reason = denyOf(run(pre(SID, w, IMPLEMENTER), w));
  assert.equal(reason, expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)));
  assert.ok(reason.includes('step 1 of') && reason.includes('has 2 pieces for other sessions') && reason.includes(reviewPath(w, ID8, 1)));
});

test('T23: B, the same, subagent_type the reviewer\'s; and a prompt with two empty lines before `Agent-Swarm: Reviewer`: no stdout, both times', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  assert.equal(run(pre(SID, w, REVIEWER), w).stdout, '');
  assert.equal(run(pre(SID, w, { description: 'x', subagent_type: REVIEWER_TYPE, prompt: '\n\nAgent-Swarm: Reviewer\nModel: opus-5.5\nTask: review' }), w).stdout, '');
});

// Added with design 1's rows :88-:91 (design-1-lines.md): the old first line passes no more, and a type that only
// starts with `reviewer` is no reviewer.
test('T23b: B, a step held for review, subagent_type `reviewer` (the old role name), `agent-swarm:agent-swarm-reviewers` or the implementer\'s: a deny with R2, which names the reviewer\'s subagent_type', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  for (const [first, subagent_type] of [['Role: reviewer', 'reviewer'], ['agent-swarm: reviewers', 'agent-swarm:agent-swarm-reviewers'], ['agent-swarm: implementer', IMPLEMENTER_TYPE]]) {
    const prompt = `${first}\nModel: opus-5.5\nEffort: xhigh\nPiece: 1 of 1 - test\nTask: review`;
    const reason = denyOf(run(pre(SID, w, { description: 'x', subagent_type, prompt }), w));
    assert.equal(reason, expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), first);
    assert.ok(reason.includes('its `subagent_type` is `agent-swarm:agent-swarm-reviewer`'), first);
  }
});

test('T24: B, the same, the review file present with text: no stdout', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  writeFileSync(reviewPath(w, ID8, 1), 'Findings: no change to the plan.\n');
  assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '');
});

// ---- when B does not act, and errors -------------------------------------------------------------------------------

// The two cases of T25 that were the old switch (no hooks-on; an `except` line: no stdout) are gone: the rule ends them; `no switch b1` to `b4` hold the rule.
test('T25: B, tool_name PowerShell; bare-uuid id with no plan folder: no stdout, 2 times', () => {
  const cases = {
    'tool_name PowerShell': (w) => pre(SID, w, { command: 'ls' }, { tool_name: 'PowerShell' }),
    'bare-uuid id': (w) => pre(SUB, w, IMPLEMENTER),
  };
  for (const [name, make] of Object.entries(cases)) {
    const w = mkWork();
    const r = run(make(w), w);
    assert.equal(r.stdout, '', name);
    assert.deepEqual(planFolders(w), [], `no folder made: ${name}`);
    assert.deepEqual(stateFiles(w), [], `no state file: ${name}`);
  }
  // Control: the same session in the same kind of folder, calling the tool `subagent`, is refused (and its plan made).
  const c = mkWork();
  assert.equal(denyOf(run(pre(SID, c, IMPLEMENTER), c)), expectedR1(c, ID8), 'control: tool_name subagent');
});

// ---- beyond the rows -----------------------------------------------------------------------------------------------

test('X1: a reviewer line that is not the first line with text does not pass; a call with no prompt is refused; a call of the tool subagent_fork gets no byte', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  const second = { description: 'x', subagent_type: IMPLEMENTER_TYPE, prompt: 'Task: review the plan\nagent-swarm: reviewer\nModel: opus-5.5' };
  assert.equal(denyOf(run(pre(SID, w, second), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)));
  assert.equal(denyOf(run(pre(SID, w, {}), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), 'a call with no prompt');
  // The same session, plan and call under a tool name that only begins with `subagent`: hook B acts on the tool `subagent` alone.
  assert.equal(run(pre(SID, w, second, { tool_name: 'subagent_fork' }), w).stdout, '', 'the tool subagent_fork');
});

test('X2: with several steps held the lowest number is named; a reviewed step is passed over; one piece of Me does not count', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ tail: [...stepBlock(4, ['implementer', 'reviewer']), ...stepBlock(2, ['implementer', 'Me', 'helper']),
    ...stepBlock(3, ['me', 'Me', 'implementer']), ...stepBlock(1, ['investigator', 'helper'])] }));
  writeFileSync(reviewPath(w, ID8, 1), 'reviewed\n');
  assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR2(w, ID8, SID, 2, 2, planFile(w, ID8)));
});

// Added for a run in which 15 calls for a reviewed step 3 were refused for step 2's review.
test('X4: a Piece line that names a step in work is held by that step\'s review alone; a step not in work, or none, by the held steps', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ tail: [...stepBlock(2, ['implementer', 'reviewer']), ...stepBlock(3, ['implementer', 'helper'])] }));
  writeFileSync(reviewPath(w, ID8, 3), 'reviewed\n');
  const call = (piece) => ({ description: 'x', subagent_type: IMPLEMENTER_TYPE, prompt: `agent-swarm: implementer\nModel: sonnet-5.5\nEffort: high\nPiece: ${piece}\nTask: x` });
  assert.equal(run(pre(SID, w, call('1 of 6 — PLAN.md, step 3, piece 3a')), w).stdout, '', 'step 3, reviewed');
  assert.equal(denyOf(run(pre(SID, w, call('1 of 2 — PLAN.md, Step 2, piece 2c')), w)), expectedR2(w, ID8, SID, 2, 2, planFile(w, ID8)), 'step 2');
  assert.equal(denyOf(run(pre(SID, w, call('1 of 1 — step 9, piece 9a')), w)), expectedR2(w, ID8, SID, 2, 2, planFile(w, ID8)), 'step 9, not in work');
  assert.equal(denyOf(run(pre(SID, w, call('whole — one trial')), w)), expectedR2(w, ID8, SID, 2, 2, planFile(w, ID8)), 'no step');
  const late = { description: 'x', subagent_type: IMPLEMENTER_TYPE, prompt: 'agent-swarm: implementer\nTask: x\nstep 3 is named here, not on a Piece line' };
  assert.equal(denyOf(run(pre(SID, w, late), w)), expectedR2(w, ID8, SID, 2, 2, planFile(w, ID8)), 'step outside the Piece line');
});

// ---- after the review (section 13 of the spec): T42, T43, T52 here; T44-T51 are in plan-file.test.mjs ----------------

test('T42: B, the headings `## Steps` with a tab after, `## 2. The steps` and `## Steps ` with a space after, a filled row: no stdout; the template row there: R1', () => {
  const w = mkWork();
  for (const heading of ['## Steps\t', '## 2. The steps', '## Steps ']) {
    const text = planText().replace('## Steps\n', `${heading}\n`);
    assert.ok(text.includes(`${heading}\n`), heading);
    writePlan(w, ID8, text);
    assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '', heading);
  }
  const unfilled = planText({ steps: [['1', '<the unit (the item, what reads it, what uses it) in its target state>', '<the run that shows it>', 'outline']] }).replace('## Steps\n', '## Steps\t\n');
  writePlan(w, ID8, unfilled);
  assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR1(w, ID8));
});

test('T43: B, a step in work whose pieces have the Who cells `Me (holder)`, `me.`, `I`, `this session`, an empty cell, and one `Investigator (Opus)`: no stdout', () => {
  const w = mkWork();
  const whos = ['Me (holder)', 'me.', 'I', 'this session', '', 'Investigator (Opus)'];
  const block = stepBlock(1, whos);
  assert.ok(block.some((l) => l.startsWith('| 5 |  |')), 'the fifth piece has an empty Who cell');
  writePlan(w, ID8, planText({ tail: block }));
  assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '', 'one piece for another session: the step is not held');
  // Controls: a word counts when the Who cell is one of them or starts with one and then a non-letter.
  const held = (cells) => { writePlan(w, ID8, planText({ tail: stepBlock(1, cells) })); return run(pre(SID, w, IMPLEMENTER), w); };
  assert.equal(denyOf(held(['Me (holder)', 'Meister', 'Investigator (Opus)'])), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), 'Meister and Investigator are pieces for other sessions');
  assert.equal(denyOf(held(['`myself`', '**Holder**', 'Reviewer', 'Implementer', '', ''])), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), 'myself and holder are the session; two others count; empty cells do not');
});

test('T52: B, a step held for review, subagent_type the implementer\'s, the prompt with `agent-swarm: reviewer` on its third line of text: a deny with R2', () => {
  const w = mkWork();
  writePlan(w, ID8, heldPlan());
  const prompts = [
    'Task: review the plan\nModel: opus-5.5\nagent-swarm: reviewer\nEffort: xhigh',
    '\nTask: review the plan\n\n\nModel: opus-5.5\n\nagent-swarm: Reviewer\nEffort: xhigh',
  ];
  for (const prompt of prompts) {
    assert.equal(denyOf(run(pre(SID, w, { description: 'x', subagent_type: IMPLEMENTER_TYPE, prompt }), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), JSON.stringify(prompt));
  }
});

test('X3: a subagent with its plan folder is acted on by B: the plan not filled in is refused with R1, PLAN.md is not made by the hook, no spec file is made beside the plan', () => {
  const w = mkWork();
  mkdirSync(planDir(w, '5e6f7a8b'), { recursive: true });
  assert.equal(run(pre(SUB, w, IMPLEMENTER), w).stdout, '', 'a folder with no PLAN.md: no byte');
  assert.deepEqual(readdirSync(planDir(w, '5e6f7a8b')), [], 'no file made');
  writePlan(w, '5e6f7a8b', filledTemplate(SUB, '2026-12-03 08:00'));
  assert.equal(denyOf(run(pre(SUB, w, IMPLEMENTER), w)), expectedR1(w, '5e6f7a8b'));
  assert.deepEqual(readdirSync(planDir(w, '5e6f7a8b')), ['PLAN.md'], 'no spec file is made beside the plan');
  assert.deepEqual(records(w, SUB), [], 'no spec record');
});

// Section 8 of the install spec: the spec of the step is the spec file whose id is the same step as the block's id, by the rule of K6
// (a `.` at the end cut, letter case set aside); its path is printed with the name the file has on disk.
test('X5: the reviewer line names the spec file of the refused step with the name it has on disk: `Step 2A` and SPEC-2a.md, `Step 2a` and SPEC-2A.md; a spec file of another step is not named', () => {
  const refusal = (blockHeading, files) => {
    const w = mkWork();
    const block = [blockHeading, ...stepBlock(1, ['implementer', 'reviewer']).slice(1)];
    writePlan(w, ID8, planText({ steps: [['2a', 'two', 'B1', 'in work']], tail: block }));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(planDir(w, ID8), name), text);
    const reason = denyOf(run(pre(SID, w, IMPLEMENTER), w));
    const lines = reason.split('\n');
    return { w, lines, reason, review: lines[0].match(/ and no (.+)\.$/)[1] };
  };
  const reads = (r, specName) => `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: its \`subagent_type\` is \`agent-swarm:agent-swarm-reviewer\`, and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). It reads ${planFile(r.w, ID8)} ${specName === null ? '' : `and the spec of the step, ${join(planDir(r.w, ID8), specName)}, `}and writes ${r.review}. Its task:`;
  let r = refusal('## Step 2A, in work: x', { 'SPEC-2a.md': '# a thing\n' });
  assert.match(r.lines[0], /^Blocked by plan-dispatch\.mjs: step 2[aA] of /);
  assert.equal(r.lines[1], reads(r, 'SPEC-2a.md'), 'a block 2A, a file SPEC-2a.md');
  r = refusal('## Step 2a, in work: x', { 'SPEC-2A.md': '# a thing\n' });
  assert.equal(r.lines[1], reads(r, 'SPEC-2A.md'), 'a block 2a, a file SPEC-2A.md');
  r = refusal('## Step 2a, in work: x', { 'SPEC-2a.md': '# a thing\n', 'SPEC-2.md': '# step 2\n', 'SPEC-12a.md': '# step 12a\n', 'SPEC-2a.1.md': '# step 2a.1\n', 'SPEC.md': '# old\n' });
  assert.equal(r.lines[1], reads(r, 'SPEC-2a.md'), 'the file of the step among files of other steps');
  r = refusal('## Step 2a, in work: x', { 'SPEC-2.md': '# step 2\n', 'SPEC-12a.md': '# step 12a\n', 'SPEC-2a.1.md': '# step 2a.1\n', 'SPEC.md': '# old\n', 'SPEC-a.md': '# no id\n' });
  assert.equal(r.lines[1], reads(r, null), 'no file of the step: the plan alone');
  r = refusal('## Step 2a, in work: x', {});
  assert.equal(r.lines[1], reads(r, null), 'no spec file');
  assert.ok(!r.reason.includes('SPEC.md'), r.reason);
});

test('X6: R1 and R2 read the plan alone: a spec file that is wrong in its text, or a spec file of the step, changes no decision; hook B makes no file', () => {
  const w = mkWork();
  writePlan(w, ID8, planText({ steps: [['1', 'one', 'B1', 'in work']] }));
  writeFileSync(specPath(w, ID8, '1'), `# a thing\n\n## Later\n\nat 10:53\n\n- R1. no seq\n${'x'.repeat(7000)}\n`);
  assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '', 'a filled Steps row and a bad spec file: no byte');
  writePlan(w, ID8, heldPlan().replace('| 1 | Write the code | B1 | outline |', '| 1 | Write the code | B1 | in work |'));
  assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8), 'SPEC-1.md'));
  writeFileSync(reviewPath(w, ID8, 1), 'Findings: no change to the plan.\n');
  assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '', 'the review file lifts it, the spec file is no part of the decision');
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['PLAN.md', 'SPEC-1.md', 'review-step-1.md']);
  assert.deepEqual(records(w, SID), []);
});

// ---- the rule of spec M1: no plan hook reads `plan\hooks-on` ---------------------------------------------------------
// Each test below puts the file in each of its states (SWITCH_STATES) and expects the same answer in all of them: the answer hook B
// gave before this rule in a folder with an empty file.

const SUB8 = SUB.slice(0, 8);

test('no switch b1: B, a session the human talks to with no plan file: PLAN.md is made from the template in <cwd>\\plan\\<id8>\\, a made record is written, the call is refused with R1; with `plan\\hooks-on` in each of its states, and in a folder with no `plan\\`; the same call again is refused again with no second made record', () => {
  const check = (w, label) => {
    const reason = denyOf(run(pre(SID, w, IMPLEMENTER), w));
    assert.equal(reason, expectedR1(w, ID8), label);
    const made = readFileSync(planFile(w, ID8), 'utf8');
    assert.equal(made, filledTemplate(SID, nodeLocal(NOW)), `PLAN.md is the template with its fields filled: ${label}`);
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md'], `PLAN.md and its .gitignore: ${label}`);
    assert.deepEqual(planFolders(w), [ID8], `one plan folder: ${label}`);
    assert.deepEqual(records(w, SID), [{ event: 'made', time: NOW, local: nodeLocal(NOW), cwd: w.cwd, hash: sha(made) }], label);
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR1(w, ID8), `again: ${label}`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), made, `the file is as made: ${label}`);
    assert.equal(records(w, SID).length, 1, `no second made record: ${label}`);
  };
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    check(w, state);
  }
  const b = mkBare();
  check(b, 'a folder with no plan\\');
  assert.ok(existsSync(join(b.cwd, 'plan', ID8, 'PLAN.md')), 'the plan\\ folder was made with the plan');
});

test('no switch b2: B, a plan stands for the session: R1 while the Steps table has no filled row, R2 while a step that sends out two sessions has no review; a reviewer\'s call and a review file pass; the answers are the same with `plan\\hooks-on` in each of its states', () => {
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    writePlan(w, ID8, TEMPLATE);
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR1(w, ID8), `R1: ${state}`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), TEMPLATE, `the plan is not changed: ${state}`);
    writePlan(w, ID8, heldPlan());
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8)), `R2: ${state}`);
    assert.equal(run(pre(SID, w, REVIEWER), w).stdout, '', `the reviewer passes: ${state}`);
    writeFileSync(specPath(w, ID8, '1'), '# the step\n');
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR2(w, ID8, SID, 1, 2, planFile(w, ID8), 'SPEC-1.md'), `R2 names the spec file: ${state}`);
    writeFileSync(reviewPath(w, ID8, 1), 'Findings: no change to the plan.\n');
    assert.equal(run(pre(SID, w, IMPLEMENTER), w).stdout, '', `the review file lifts R2: ${state}`);
    assert.deepEqual(records(w, SID), [], `no record: ${state}`);
  }
});

test('no switch b3: B, a bare-uuid session: acted on when its plan folder exists (R1 for a plan not filled in, R2 for a held step); with no plan folder, or a folder with no PLAN.md, no byte and no file; with `plan\\hooks-on` in each of its states', () => {
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, SUB8);
    assert.equal(run(pre(SUB, w, IMPLEMENTER), w).stdout, '', `no folder: ${state}`);
    assert.deepEqual(planFolders(w), [], `no folder made: ${state}`);
    assert.deepEqual(stateFiles(w), [], `no state file: ${state}`);
    mkdirSync(planDir(w, SUB8), { recursive: true });
    assert.equal(run(pre(SUB, w, IMPLEMENTER), w).stdout, '', `a folder with no PLAN.md: ${state}`);
    assert.deepEqual(readdirSync(planDir(w, SUB8)), [], `no file made: ${state}`);
    writePlan(w, SUB8, filledTemplate(SUB, '2026-12-03 08:00'));
    assert.equal(denyOf(run(pre(SUB, w, IMPLEMENTER), w)), expectedR1(w, SUB8), `R1: ${state}`);
    writePlan(w, SUB8, heldPlan());
    assert.equal(denyOf(run(pre(SUB, w, IMPLEMENTER), w)), expectedR2(w, SUB8, SUB, 1, 2, planFile(w, SUB8)), `R2: ${state}`);
    assert.deepEqual(readdirSync(planDir(w, SUB8)), ['PLAN.md'], `no file made beside the plan: ${state}`);
    assert.deepEqual(records(w, SUB), [], `no record: ${state}`);
  }
});

test('no switch b4: B acts on the tool `subagent` only: the same session, folder and plan state get no byte and no file for the tool PowerShell and a refusal for the tool `subagent`; with `plan\\hooks-on` in each of its states', () => {
  for (const state of STATE_NAMES) {
    const w = mkWork();
    setSwitch(w, state, ID8);
    const r = run(pre(SID, w, { command: 'ls' }, { tool_name: 'PowerShell' }), w);
    assert.equal(r.stdout, '', `PowerShell: ${state}`);
    assert.deepEqual(planFolders(w), [], `no folder made for PowerShell: ${state}`);
    assert.deepEqual(stateFiles(w), [], `no state file for PowerShell: ${state}`);
    assert.equal(denyOf(run(pre(SID, w, IMPLEMENTER), w)), expectedR1(w, ID8), `control, the tool subagent: ${state}`);
  }
});
