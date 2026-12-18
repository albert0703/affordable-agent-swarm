// Tests of the texts that the plan scripts print for a Claude Code session (spec R8, R3; the text design, row TS and part 1's
// terms T1, T3, T8, T21): the texts of plan-lib.mjs of hook A's line for a held step, hook B's refusal of a call at a held step, hook C's
// K7 item, the command plan-make.mjs, and the reviewer's call at a held step.
// The interface:
//   1. planFileAnswer, planDispatchAnswer and planWriteAnswer (hooks A, B, C) get the hook's payload in the shape cc-hook.mjs's
//      `translate` gives (tool_name `subagent` for an `Agent` call, session_id `session-<uuid>`).
//   2. A reviewer's call is one whose tool_input.subagent_type is `agent-swarm:agent-swarm-reviewer`; the first line of its prompt is
//      not read.
//   3. The command (makeOwnPlan(env, cwd, argv); plan-make.mjs) gets no payload: it takes the id from `--id`, else `session-` and
//      CLAUDE_CODE_SESSION_ID, and its two lines of err for an id are Claude Code's words.
// A case holds what part 1 fixes and no wording of its own: `foreignHits` (foreign-names.mjs) gives [] on the text; the text holds
// the Claude Code name that its row gives for the line (T1: an `Agent` call; T3: `subagent_type` and `agent-swarm:agent-swarm-reviewer`
// for the reviewer, and no first-line instruction; T8: `seq` stays; the text design col. 3 for the command's no-id line:
// `CLAUDE_CODE_SESSION_ID`); the text still says what the line is for.
// How the scripts are run: in a temp folder with a temp state folder (PLAN_FILE_STATE_DIR) and a fixed clock (PLAN_FILE_NOW), as
// plan-dispatch.test.mjs does. A case calls the function a script runs in this process (`hook`: planFileAnswer, planDispatchAnswer
// or planWriteAnswer with the payload; `make`: makeOwnPlan with the variables of the case as its environment); one case of hook C and
// one of the command (`hookProc`, `makeProc`) start the script as a process, for its stdin, its stdout and stderr, and its exit code;
// they are the tests at the end of the file, which run at the same time. The command plan-make.mjs is run with exactly the
// variables the test names (CLAUDE_CODE_SESSION_ID and CLAUDECODE are removed from the copy of the environment first: this file runs
// inside a Claude Code session, which has them set).
// Run: node --test tests\plan-lib-harness.test.mjs
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { foreignHits } from './foreign-names.mjs';
import { makeOwnPlan, planFileAnswer, planDispatchAnswer, planWriteAnswer, takeNotes } from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK_C = join(CH, 'plan-write.mjs');
const MAKE = join(CH, 'plan-make.mjs');
const SPEC_TEMPLATE_PATH = join(CH, 'spec-template.md');
const SID = 'session-1a2b3c4d-0000-4000-8000-00000000abcd';
const ID8 = '1a2b3c4d';
const NOW = '2026-12-03T16:53:00.000Z';
const REVIEWER_TYPE = 'agent-swarm:agent-swarm-reviewer';

// ---- helpers -------------------------------------------------------------------------------------------------------

const roots = [];
/** A folder per test: `cwd` with `plan\<id8>\` holding `files`, and the state folder. */
function mkWork(files) {
  const root = realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-lib-harness-')));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  mkdirSync(join(w.cwd, 'plan', ID8), { recursive: true });
  for (const [name, text] of Object.entries(files ?? {})) writeFileSync(join(w.cwd, 'plan', ID8, name), text);
  return w;
}
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

const planFile = (w) => join(w.cwd, 'plan', ID8, 'PLAN.md');
const reviewFile = (w, n = 1) => join(w.cwd, 'plan', ID8, `review-step-${n}.md`);
const planFolders = (w) => readdirSync(join(w.cwd, 'plan')).sort();

/** The plan of a session whose step 1 sends out two sessions (an implementer and a reviewer): the step is held for review. */
const HELD_PLAN = [
  '# The work', '',
  `Holder: ${SID}, since 2026-12-03 08:00. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`, '',
  '## How he wants the work done', '', '- A rule of his, because the work goes wrong without it. [2683]', '',
  '## Steps', '', '| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|', '| 1 | a call -> it goes through -> the session that sends it | Write the code | B1 | in work |', '',
  '## Step 1, in work: build it', '', 'Path: the goal > its part > the unit > the file', '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|',
  '| 1 | implementer | out1.txt | B1 | in work |', '| 2 | reviewer | out2.txt | B1 | in work |', '',
].join('\n');
/** A spec of step 1 whose one requirement line has no seq and no (mine): one K7 item and no other. */
const SPEC_K7 = [
  '# A thing', '', '## What it is', '', 'A thing.', '', '## Requirements', '', '- R1. A want with no seq, because the thing fails without it.', '',
  '## Methods', '', '| # | What it does | Why it holds | Where it stops | Meets |', '|---|---|---|---|---|', '| M1 | does | holds | stops | R1 |', '',
  '## Bars', '', '| # | Deliverable | Checked by | Passes when |', '|---|---|---|---|', '| B1 | a thing | a run | it passes |', '',
  '## Open', '', '- O1. A question. Settled by: him. Waits for it: M1.', '',
].join('\n');
const mkHeld = () => mkWork({ 'PLAN.md': HELD_PLAN });

/** The skill's own folder, as the scripts resolve it (`skills\agent-swarm`), in the forms a printed path can have: both slashes, and the real path. */
const SKILL = join(CH, '..');
const SKILL_PATHS = [...new Set([SKILL, realpathSync.native(SKILL)].flatMap((p) => [p, p.split('\\').join('/')]))].sort((a, b) => b.length - a.length);
/**
 * The names of foreign-names.mjs in `text`, with two paths taken out first: the temp folder's and the skill's own folder (hook A's line `node "<plan-make.mjs>"` and hook C's
 * line of the template's path print it at run time; a checkout under a folder with a name of the list in its name would be a hit by the path alone, with no such word in the text).
 */
function hitsOf(text, w) {
  let t = text.split(w.root).join('<root>');
  for (const p of SKILL_PATHS) t = t.split(p).join('<skill>');
  return foreignHits(t);
}

const HARNESS_VARS = ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE'];
/**
 * `fn()` with the two variables of Claude Code and the two of the plan scripts (PLAN_FILE_STATE_DIR, PLAN_FILE_NOW) set to
 * `set` (a variable `set` lacks is removed), and put back after.
 */
function withEnv(set, fn) {
  const names = [...HARNESS_VARS, 'PLAN_FILE_STATE_DIR', 'PLAN_FILE_NOW'];
  const saved = names.map((k) => process.env[k]);
  for (const k of names) { if (set[k] === undefined) delete process.env[k]; else process.env[k] = set[k]; }
  try { return fn(); } finally {
    takeNotes();
    names.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
  }
}
/** `node file ...args` started with `input` on stdin, in `cwd` when given: a promise of `{ status, stdout, stderr }`, so that processes run at the same time. */
function spawnAsync(file, args, { input, env, cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { env, cwd, windowsHide: true });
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
/** A hook script started with `payload` on stdin: exit 0 asserted. */
async function hookProc(file, payload, w) {
  const env = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  for (const name of HARNESS_VARS) delete env[name];
  const r = await spawnAsync(file, [], { input: JSON.stringify(payload), env });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r;
}
/**
 * The answer of a hook for `payload`, as `{ stdout }` (the text the script prints, '' for no byte): `answer` (planFileAnswer,
 * planDispatchAnswer or planWriteAnswer) called in this process under the environment of hookProc. The payload goes through JSON as
 * it does on stdin. An error is thrown here, where a script logs it and prints no byte.
 */
function hook(answer, payload, w) {
  const set = { PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  return { stdout: withEnv(set, () => answer(JSON.parse(JSON.stringify(payload)))) ?? '' };
}
const upsA = (w) => ({ session_id: SID, hook_event_name: 'UserPromptSubmit', prompt: 'go', cwd: w.cwd });
/** hook B's payload as `translate` gives it for an `Agent` call: tool_name `subagent`. */
const preB = (w, toolInput) => ({
  session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: toolInput, tool_use_id: 'call-1', cwd: w.cwd,
});
const postC = (w, file) => ({
  session_id: SID, hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: file, content: 'x' }, cwd: w.cwd,
});
/** The additionalContext of a hook A or C answer. */
function contextOf(r) {
  assert.notEqual(r.stdout, '', 'the hook printed nothing');
  return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
}
/** The reason of hook B's deny. */
function denyOf(r) {
  assert.notEqual(r.stdout, '', 'the hook printed no deny');
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  return out.permissionDecisionReason;
}
const passes = (r, label) => assert.equal(r.stdout, '', `${label}: the call passes (no byte)`);

// A call of hook B: `prompt` and the field `subagent_type` (when given).
const call = (prompt, subagentType) => ({ description: 'x', prompt, ...(subagentType === undefined ? {} : { subagent_type: subagentType }) });
const IMPLEMENTER_FIRST = 'agent-swarm: implementer\nPiece: 1 of 1 - test\nTask: x';
const REVIEWER_FIRST = 'agent-swarm: reviewer\nPiece: 1 of 1 - test\nTask: review';
const NO_FIRST_LINE = 'Piece: 1 of 1 - test\nTask: x';

// ---- the text of hook C that the process test compares word for word ----------------------------------------------------

/** :860: hook C's context for the write of SPEC-1.md. */
const C_TEXT = 'plan-write.mjs (the write went as written):\nSPEC-1.md: R1 name no message of his ([seq]) and are not marked (mine).';

// ---- the command's runs ----------------------------------------------------------------------------------------------

/** plan-make.mjs started as a process in `w.cwd` with `args` and exactly the variables of `vars` among CLAUDE_CODE_SESSION_ID and CLAUDECODE. */
function makeProc(w, { args = [], vars = {} } = {}) {
  const env = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  for (const name of HARNESS_VARS) delete env[name];
  Object.assign(env, vars);
  return spawnAsync(MAKE, args, { cwd: w.cwd, env });
}
/**
 * What plan-make.mjs prints for `args` and `vars`, as `{ status, stdout, stderr }`: makeOwnPlan called in this process with `vars` as
 * its environment and `w.cwd` as its folder, its lines printed the way the script prints them (the lines of out, each with a line end;
 * the line of err with a line end; the exit code).
 */
function make(w, { args = [], vars = {} } = {}) {
  const r = withEnv({ PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW }, () => makeOwnPlan(vars, w.cwd, args));
  return { status: r.code, stdout: r.out.length > 0 ? `${r.out.join('\n')}\n` : '', stderr: r.err ? `${r.err}\n` : '' };
}
/** The run made no plan and failed: exit 1, nothing on stdout, one line on stderr, no plan folder. */
function assertFailed(w, r, label) {
  assert.equal(r.status, 1, `${label}: exit ${r.status}, stdout ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr)}`);
  assert.equal(r.stdout, '', label);
  assert.equal(r.stderr.trim().split('\n').length, 1, `${label}: one line on stderr: ${r.stderr}`);
  assert.deepEqual(planFolders(w), [], `${label}: no plan folder made`);
}
const emptyWork = () => { const w = mkWork(); rmSync(join(w.cwd, 'plan', ID8), { recursive: true }); return w; };

// ---- control: the lookup that the Claude Code cases rely on ---------------------------------------------------------

test('control: hitsOf finds a foreign name in a text that holds one, also with the temp folder in the text, and counts no name in the folder\'s path', () => {
  const w = mkHeld();
  assert.deepEqual(hitsOf('a subagent call is refused', w).map((h) => h.names), [['subagent']]);
  assert.deepEqual(hitsOf(`write ${join(w.root, 'x')} and set reasoning_effort`, w).map((h) => h.names), [['reasoning_effort']], 'a name beside the path is found');
  const inList = { root: 'C:\\Users\\x\\workflow\\tmp\\plan-lib-harness-abc' };
  assert.equal(foreignHits(`written to ${inList.root}\\work\\plan`).length, 1, 'a temp folder under a folder named workflow is a hit before it is taken out');
  assert.deepEqual(hitsOf(`written to ${inList.root}\\work\\plan`, inList), [], 'and none after');
  for (const p of [join(SKILL, 'scripts', 'plan-make.mjs'), join(SKILL, 'scripts', 'spec-template.md').split('\\').join('/')]) {
    assert.deepEqual(hitsOf(`node "${p}"`, w), [], `the skill's own folder is taken out, in both slash forms: ${p}`);
    assert.deepEqual(hitsOf(`node "${p}" and set reasoning_effort`, w).map((h) => h.names), [['reasoning_effort']], 'a name beside the skill\'s path is found');
  }
});

// ---- :609, hook A's line for a held step -----------------------------------------------------------------------------

test(':609 Claude Code payload: hook A\'s line for a held step names an `Agent` call (T1), holds no foreign name, and keeps what the line is for', () => {
  const w = mkHeld();
  const context = contextOf(hook(planFileAnswer, upsA(w), w));
  assert.deepEqual(hitsOf(context, w), [], 'no foreign name in the context');
  const lines = context.split('\n').filter((l) => l.startsWith('Step '));
  assert.equal(lines.length, 1, `one line for the held step: ${context}`);
  const [step] = lines;
  assert.ok(step.startsWith('Step 1 has 2 pieces for other sessions and no review: '), step);
  assert.match(step, /`?Agent`? call/, 'T1: an `Agent` call');
  assert.ok(step.includes(`refused until ${reviewFile(w)} has text`), `the hold lifts when the review file has text: ${step}`);
  assert.ok(step.includes(`write his words and their seq into ${reviewFile(w)}`), `T8: seq stays: ${step}`);
});

// ---- :639 and :647, hook B's refusal at a held step -----------------------------------------------------------------

test(':639 Claude Code payload: the refusal tells to start the reviewer by `subagent_type` `agent-swarm:agent-swarm-reviewer` (T3), with no first-line instruction, and its OK is quoted with its seq', () => {
  const w = mkHeld();
  const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, 'agent-swarm:agent-swarm-implementer')), w));
  assert.deepEqual(hitsOf(reason, w), [], 'no foreign name in the refusal');
  assert.ok(reason.includes('subagent_type'), `T3: the field's name: ${reason}`);
  assert.ok(reason.includes(REVIEWER_TYPE), `T3: the reviewer's type: ${reason}`);
  assert.ok(!/first line/i.test(reason), 'T3: the prompt has no first line for the type');
  assert.ok(!/agent-swarm:\s/.test(reason), 'T3: no `agent-swarm: <type>` line');
  const lines = reason.split('\n');
  assert.ok(lines.slice(0, -1).some((l) => /\bhis OK\b/.test(l) && /\bseq\b/.test(l)), `the reviewer's prompt quotes his OK with its seq (T8): ${reason}`);
  assert.ok(reason.includes(planFile(w)) && reason.includes(reviewFile(w)), 'the refusal names the plan and the review file it waits for');
  assert.ok(reason.includes('2 pieces for other sessions'), 'it says why: the step has 2 pieces for other sessions');
});

test(':647 Claude Code payload: the last line of the refusal passes the review by his words with their seq, into the review file (T8: seq stays)', () => {
  const w = mkHeld();
  const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, 'agent-swarm:agent-swarm-implementer')), w));
  assert.deepEqual(hitsOf(reason, w), []);
  const lines = reason.split('\n');
  const passLines = lines.filter((l) => /\bhis words\b/.test(l));
  assert.equal(passLines.length, 1, `one line passes the review by his words: ${reason}`);
  assert.match(passLines[0], /\bseq\b/);
  assert.ok(passLines[0].includes(reviewFile(w)), passLines[0]);
});

// ---- :652 and :686, the reviewer's call at a held step ----------------------------------------------------------------

test(':652, :686 Claude Code payload: a call whose subagent_type is agent-swarm:agent-swarm-reviewer passes a held step, with no first line and with another type\'s first line', () => {
  const w = mkHeld();
  passes(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, REVIEWER_TYPE)), w), 'subagent_type of the reviewer, no first line');
  passes(hook(planDispatchAnswer, preB(w, call(IMPLEMENTER_FIRST, REVIEWER_TYPE)), w), 'subagent_type of the reviewer, the first line of the implementer');
});

// The types a refused call names: another role's, near misses of the reviewer's (a longer name, a name with something after it, no plugin
// prefix, the role alone), a type of Claude Code's own, and none.
const OTHER_TYPES = [
  'agent-swarm:agent-swarm-implementer', 'agent-swarm:agent-swarm-lead', 'agent-swarm:agent-swarm-test-writer',
  'agent-swarm:agent-swarm-reviewers', `${REVIEWER_TYPE}-x`, 'agent-swarm-reviewer', 'reviewer', 'general-purpose', undefined,
];

test(':652, :686 Claude Code payload: a call that names another subagent_type than the reviewer\'s, with a prompt that has no first line, is refused at a held step (a `keeps` of the refusal; separates a new rule that takes a near miss of the reviewer\'s type)', () => {
  const w = mkHeld();
  for (const type of OTHER_TYPES) {
    const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, type)), w));
    assert.ok(reason.includes('2 pieces for other sessions'), `subagent_type ${JSON.stringify(type)}`);
  }
});

test(':652, :686 Claude Code payload: a call that names another subagent_type than the reviewer\'s is refused at a held step also when its prompt\'s first line is `agent-swarm: reviewer`: on a Claude Code payload the reviewer\'s call is the one by subagent_type, and the first line is not read (interface 2)', () => {
  const w = mkHeld();
  for (const type of OTHER_TYPES) {
    const reason = denyOf(hook(planDispatchAnswer, preB(w, call(REVIEWER_FIRST, type)), w));
    assert.ok(reason.includes('2 pieces for other sessions'), `subagent_type ${JSON.stringify(type)}`);
  }
});

// ---- :860, hook C's K7 item ------------------------------------------------------------------------------------------

test(':860 Claude Code payload: the K7 item of a spec write names the lines with no message of his ([seq]) and not marked (mine), and holds no foreign name (T8: seq stays)', () => {
  const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': SPEC_K7 });
  const context = contextOf(hook(planWriteAnswer, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md')), w));
  assert.deepEqual(hitsOf(context, w), []);
  const k7 = context.split('\n').filter((l) => l.startsWith('SPEC-1.md:'));
  assert.equal(k7.length, 1, `one item: ${context}`);
  assert.ok(k7[0].includes('R1') && k7[0].includes('[seq]') && k7[0].includes('(mine)'), k7[0]);
});

// ---- the two complete texts that print a path of the skill's own folder -----------------------------------------------------

test('Claude Code payload: hook A\'s line for a removed plan (`node "<plan-make.mjs>"`) holds no foreign name once the skill\'s own folder is taken out; the line does name the command\'s path (control: the path is in the text that is searched)', () => {
  const w = emptyWork();
  mkdirSync(w.state, { recursive: true });
  const made = { event: 'made', time: '2026-12-03T10:00:00.000Z', local: '2026-12-03 02:00', cwd: w.cwd, hash: 'x' };
  writeFileSync(join(w.state, `${SID}.jsonl`), `${JSON.stringify(made)}\n`);
  const context = contextOf(hook(planFileAnswer, upsA(w), w));
  assert.ok(context.includes(`node "${MAKE}"`), `the command's path is in the text: ${context}`);
  assert.deepEqual(hitsOf(context, w), [], context);
});

test('Claude Code payload: hook C\'s last line (`The fields and the tables of <name>: <the template\'s path>.`) holds no foreign name once the skill\'s own folder is taken out; the line does name the template\'s path (control as above)', () => {
  const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': `${SPEC_K7}\n## Later\n\n- x\n` });
  const context = contextOf(hook(planWriteAnswer, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md')), w));
  const last = context.split('\n').at(-1);
  assert.ok(last.startsWith('The fields and the tables of ') && last.endsWith(`: ${SPEC_TEMPLATE_PATH}.`), `the template line is the last line: ${context}`);
  assert.deepEqual(hitsOf(context, w), [], context);
});

// ---- :1004, plan-make.mjs with no id ---------------------------------------------------------------------------------

/** `fn` with PLAN_FILE_STATE_DIR set to the test's state folder (the export reads it from the process), then restored. */
const inState = (w, fn) => withEnv({ PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW }, fn);

test(':1004 makeOwnPlan(env, cwd, argv), the export, Claude Code: env {CLAUDECODE: \'1\'} gives code 1, no output and the Claude Code line (no foreign name; `--id`; `CLAUDE_CODE_SESSION_ID`)', () => {
  const w = emptyWork();
  const cc = inState(w, () => makeOwnPlan({ CLAUDECODE: '1' }, w.cwd, []));
  assert.equal(cc.code, 1);
  assert.deepEqual(cc.out, []);
  assert.deepEqual(hitsOf(cc.err, w), [], cc.err);
  assert.ok(cc.err.includes('--id') && cc.err.includes('CLAUDE_CODE_SESSION_ID'), cc.err);
});

// ---- :1006, plan-make.mjs with an id of another form -----------------------------------------------------------------

test(':1006 Claude Code (CLAUDECODE=1): an id of another form, by `--id` or by CLAUDE_CODE_SESSION_ID: the line names the id, holds no foreign name, and the command makes no plan', () => {
  for (const [label, args, vars, id] of [
    ['--id', ['--id', 'zz-bad'], { CLAUDECODE: '1' }, 'zz-bad'],
    ['CLAUDE_CODE_SESSION_ID', [], { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'zq-bad-uuid' }, 'zq-bad-uuid'],
  ]) {
    const w = emptyWork();
    const r = make(w, { args, vars });
    assertFailed(w, r, label);
    assert.deepEqual(hitsOf(r.stderr, w), [], `${label}: ${r.stderr}`);
    assert.ok(r.stderr.includes(id), `${label}: the line names the id: ${r.stderr}`);
  }
});

// ---- the scripts as processes -----------------------------------------------------------------------------------------------
// One case of hook C and one of the command start the script as a process, for its stdin, its stdout and stderr, and its exit
// code (the tests above call the function the script runs). They share no folder and set no variable of this process, so they run
// at the same time.

describe('the scripts as processes', { concurrency: true }, () => {
  test(':860 hook C\'s whole context for the K7 item is the text of C_TEXT, word for word, from a Claude Code payload', async () => {
    const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': SPEC_K7 });
    assert.equal(contextOf(await hookProc(HOOK_C, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md')), w)), C_TEXT);
  });

  test(':1004 Claude Code (CLAUDECODE=1): the line for no id holds no foreign name, names `--id` and `CLAUDE_CODE_SESSION_ID`, and the command makes no plan', async () => {
    const w = emptyWork();
    const r = await makeProc(w, { vars: { CLAUDECODE: '1' } });
    assertFailed(w, r, 'CLAUDECODE=1');
    assert.deepEqual(hitsOf(r.stderr, w), [], r.stderr);
    assert.ok(r.stderr.includes('--id'), `how to give an id: ${r.stderr}`);
    assert.ok(r.stderr.includes('CLAUDE_CODE_SESSION_ID'), `the Claude Code name: ${r.stderr}`);
  });
});
