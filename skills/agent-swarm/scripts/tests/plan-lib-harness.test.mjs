// Tests of the texts that the plan scripts print for a Claude Code session and for a DSH session (spec R8, R3; the text design,
// row TS and part 1's terms T1, T3, T8, T21): the six texts of plan-lib.mjs at :609 (hook A's line for a held step), :639 and :647
// (hook B's refusal of a call at a held step), :860 (hook C's K7 item), :1004 and :1006 (the command plan-make.mjs), and the
// reviewer's call at a held step (reviewerPrompt, :652; the refusal that uses it, :686).
// The interface (fixed by the caller of this piece and of the implementer):
//   1. planFileAnswer, planDispatchAnswer and planWriteAnswer (hooks A, B, C) get the hook's payload. A Claude Code payload has
//      `harness: 'claude-code'` (cc-hook.mjs's `translate` adds it); with that field the texts are Claude Code's, with no such field
//      they are today's (the texts at 3d1051a).
//   2. On a Claude Code payload a reviewer's call is one whose tool_input.subagent_type is `agent-swarm:agent-swarm-reviewer`; the
//      first-line rule (`agent-swarm: reviewer`) stays for a DSH payload.
//   3. The command (makeOwnPlan(env, cwd, argv); plan-make.mjs) gets no payload: its text is Claude Code's when env.DSH_SESSION_ID
//      is not set and env.CLAUDECODE is `1`, else today's.
// A Claude Code case holds what part 1 fixes and no wording of its own: `dshHits` (dsh-names.mjs) gives [] on the text; the text holds
// the Claude Code name that its row gives for the line (T1: an `Agent` call; T3: `subagent_type` and `agent-swarm:agent-swarm-reviewer`
// for the reviewer, and no first-line instruction; T8: `seq` stays; the text design col. 3 for :1004: `CLAUDE_CODE_SESSION_ID`); the text
// still says what the line is for (the parts of today's text that name nothing of DSH's, as the third column of the text design says).
// A DSH case holds the text of 3d1051a word for word.
// Cases that pass on 3d1051a, and why: the DSH cases (they keep today's text); the Claude Code cases of three rows whose text part 1
// changes in no word: :647 and :860 (T8: `seq` holds in both harnesses, and the text names nothing of DSH's) and :1006 (the text holds
// no name of DSH_NAMES); they keep what the line says and assert the absence of a DSH name, each with its control (the DSH cases of
// :609 and :1004 find a DSH name with the same lookup, `hitsOf`); and the refusal of a call of another type that has no first line
// at a held step (it separates a new rule that takes a near miss of the reviewer's type).
// How the scripts are run: in a temp folder with a temp state folder (PLAN_FILE_STATE_DIR) and a fixed clock (PLAN_FILE_NOW), as
// plan-dispatch.test.mjs does. A case calls the function a script runs in this process (`hook`: planFileAnswer, planDispatchAnswer
// or planWriteAnswer with the payload; `make`: makeOwnPlan with the variables of the case as its environment); one case per hook
// script (`hookProc`: :609, :647 and :860, each with the DSH payload) and two cases of the command (`makeProc`: :1004 Claude Code
// and DSH_SESSION_ID bad with CLAUDECODE=1) start the script as a process, for its stdin, its stdout and stderr, and its exit code;
// they are the tests at the end of the file, which run at the same time.
// A payload is run under the environment of the OTHER harness (a DSH payload with CLAUDECODE=1; a Claude Code payload with
// DSH_SESSION_ID set): the payload decides the text (interface 1), so a script that reads the environment of the hook run instead
// of the payload fails; in this process the variables are set around the call. The command plan-make.mjs is run with exactly the
// variables the test names (DSH_SESSION_ID, CLAUDE_CODE_SESSION_ID and CLAUDECODE are removed from the copy of the environment
// first: this file runs inside a DSH or a Claude Code session, which has them set).
// Run: node --test tests\plan-lib-harness.test.mjs
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dshHits } from './dsh-names.mjs';
import { makeOwnPlan, planFileAnswer, planDispatchAnswer, planWriteAnswer, takeNotes } from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK_A = join(CH, 'plan-file.mjs');
const HOOK_B = join(CH, 'plan-dispatch.mjs');
const HOOK_C = join(CH, 'plan-write.mjs');
const MAKE = join(CH, 'plan-make.mjs');
const SPEC_TEMPLATE_PATH = join(CH, 'spec-template.md');
const SID = 'session-1a2b3c4d-0000-4000-8000-00000000abcd';
const ID8 = '1a2b3c4d';
const NOW = '2026-12-03T16:53:00.000Z';
const REVIEWER_TYPE = 'agent-swarm:agent-swarm-reviewer';
const CC = { harness: 'claude-code' };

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
 * The names of DSH's in `text`, with two paths taken out first: the temp folder's and the skill's own folder (hook A's line `node "<plan-make.mjs>"` and hook C's
 * line of the template's path print it at run time; a checkout under a folder with `dsh` in its name would be a hit by the path alone, with no DSH word in the text).
 */
function hitsOf(text, w) {
  let t = text.split(w.root).join('<root>');
  for (const p of SKILL_PATHS) t = t.split(p).join('<skill>');
  return dshHits(t);
}

const HARNESS_VARS = ['DSH_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDECODE'];
/** The variables of the OTHER harness than a payload's (`cc`: a Claude Code payload): see the head. */
const otherHarness = (cc) => (cc ? { DSH_SESSION_ID: SID } : { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: SID.slice('session-'.length) });
/** The environment of the hook run for a payload of `harness`: the OTHER harness's variables are set (see the head). */
const hookEnv = (cc) => {
  const env = { ...process.env };
  for (const name of HARNESS_VARS) delete env[name];
  return { ...env, ...otherHarness(cc) };
};
/**
 * `fn()` with the three variables of the two harnesses and the two of the plan scripts (PLAN_FILE_STATE_DIR, PLAN_FILE_NOW) set to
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
  const env = { ...hookEnv(payload.harness === 'claude-code'), PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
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
  const set = { ...otherHarness(payload.harness === 'claude-code'), PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  return { stdout: withEnv(set, () => answer(JSON.parse(JSON.stringify(payload)))) ?? '' };
}
const extra = (cc) => (cc ? CC : {});
const upsA = (w, cc) => ({ session_id: SID, hook_event_name: 'UserPromptSubmit', prompt: 'go', cwd: w.cwd, ...extra(cc) });
/** hook B's payload as `translate` gives it for an `Agent` call: tool_name `subagent`. */
const preB = (w, toolInput, cc) => ({
  session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: toolInput, tool_use_id: 'call-1', cwd: w.cwd, ...extra(cc),
});
const postC = (w, file, cc) => ({
  session_id: SID, hook_event_name: 'PostToolUse', tool_name: cc ? 'Write' : 'write', tool_input: { file_path: file, content: 'x' }, cwd: w.cwd, ...extra(cc),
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

// ---- the texts of 3d1051a, word for word ----------------------------------------------------------------------------

/** :609, DSH: hook A's whole context for the held plan with no spec file. */
const A_DSH = (w) => [
  `Plan of this session: ${planFile(w)}. No spec beside it.`,
  `Step 1 has 2 pieces for other sessions and no review: a subagent call is refused until ${reviewFile(w)} has text. Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first; after his OK, send one reviewer, which writes its findings there. He asked to pass the review: write his words and their seq into ${reviewFile(w)}.`,
].join('\n');
/** :639 and :647, DSH: the refusal of a call at the held step (the lines `from` to `to` of it). */
const R2_DSH = (w) => [
  `Blocked by plan-dispatch.mjs: step 1 of ${planFile(w)} has 2 pieces for other sessions and no ${reviewFile(w)}.`,
  `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: its prompt's first line is "agent-swarm: reviewer", and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). It reads ${planFile(w)} and writes ${reviewFile(w)}. Its task:`,
  '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.',
  '2. What it would have to ask before it could do the first piece of step 1 from these files.',
  '3. A wrong result of a piece that its Shown done by passes.',
  '4. A row that stands for the work of several sessions.',
  '5. A line that stands because the template has a place for it and gives no act.',
  '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.',
  'A finding names its case. Change the plan for the findings, then send this call again.',
  `He asked to pass the review: write his words and their seq into ${reviewFile(w)}, then send this call again.`,
];
/** :860, DSH: hook C's context for the write of SPEC-1.md. */
const C_DSH = 'plan-write.mjs (the write went as written):\nSPEC-1.md: R1 name no message of his ([seq]) and are not marked (mine).';
/** :1004 and :1006, DSH: the line on stderr of plan-make.mjs. */
const NO_ID_DSH = 'plan-make.mjs: no session id: pass --id <id>, or set DSH_SESSION_ID. CLAUDE_CODE_SESSION_ID is read when DSH_SESSION_ID is not set.\n';
const BAD_ID_DSH = (id) => `plan-make.mjs: the session id "${id}" does not match ^(session-)?([0-9a-f]{8}).\n`;

// ---- the command's runs ----------------------------------------------------------------------------------------------

/** plan-make.mjs started as a process in `w.cwd` with `args` and exactly the variables of `vars` among DSH_SESSION_ID, CLAUDE_CODE_SESSION_ID and CLAUDECODE. */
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

test('control: hitsOf finds a DSH name in a text that holds one, also with the temp folder in the text, and counts no name in the folder\'s path', () => {
  const w = mkHeld();
  assert.deepEqual(hitsOf('a subagent call is refused', w).map((h) => h.names), [['subagent']]);
  assert.deepEqual(hitsOf(`write ${join(w.root, 'x')} and set DSH_SESSION_ID`, w).map((h) => h.names), [['DSH_']], 'a name beside the path is found');
  const inDsh = { root: 'C:\\Users\\x\\.dsh\\tmp\\plan-lib-harness-abc' };
  assert.equal(dshHits(`written to ${inDsh.root}\\work\\plan`).length, 1, 'a temp folder under a folder named dsh is a hit before it is taken out');
  assert.deepEqual(hitsOf(`written to ${inDsh.root}\\work\\plan`, inDsh), [], 'and none after');
  for (const p of [join(SKILL, 'scripts', 'plan-make.mjs'), join(SKILL, 'scripts', 'spec-template.md').split('\\').join('/')]) {
    assert.deepEqual(hitsOf(`node "${p}"`, w), [], `the skill's own folder is taken out, in both slash forms: ${p}`);
    assert.deepEqual(hitsOf(`node "${p}" and set DSH_SESSION_ID`, w).map((h) => h.names), [['DSH_']], 'a name beside the skill\'s path is found');
  }
});

// ---- :609, hook A's line for a held step -----------------------------------------------------------------------------

test(':609 Claude Code payload: hook A\'s line for a held step names an `Agent` call (T1), holds no name of DSH\'s, and keeps what the line is for', () => {
  const w = mkHeld();
  const context = contextOf(hook(planFileAnswer, upsA(w, true), w));
  assert.deepEqual(hitsOf(context, w), [], 'no DSH name in the context');
  const lines = context.split('\n').filter((l) => l.startsWith('Step '));
  assert.equal(lines.length, 1, `one line for the held step: ${context}`);
  const [step] = lines;
  assert.ok(step.startsWith('Step 1 has 2 pieces for other sessions and no review: '), step);
  assert.match(step, /`?Agent`? call/, 'T1: an `Agent` call');
  assert.ok(step.includes(`refused until ${reviewFile(w)} has text`), `the hold lifts when the review file has text: ${step}`);
  assert.ok(step.includes(`write his words and their seq into ${reviewFile(w)}`), `T8: seq stays: ${step}`);
});

// The tests ':609 DSH payload', ':647 DSH payload' and ':860 DSH payload' start the script as a process: they stand at the end of the file.

// ---- :639 and :647, hook B's refusal at a held step -----------------------------------------------------------------

test(':639 Claude Code payload: the refusal tells to start the reviewer by `subagent_type` `agent-swarm:agent-swarm-reviewer` (T3), with no first-line instruction, and its OK is quoted with its seq', () => {
  const w = mkHeld();
  const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, 'agent-swarm:agent-swarm-implementer'), true), w));
  assert.deepEqual(hitsOf(reason, w), [], 'no DSH name in the refusal');
  assert.ok(reason.includes('subagent_type'), `T3: the field's name: ${reason}`);
  assert.ok(reason.includes(REVIEWER_TYPE), `T3: the reviewer's type: ${reason}`);
  assert.ok(!/first line/i.test(reason), 'T3: the prompt has no first line for the type');
  assert.ok(!/agent-swarm:\s/.test(reason), 'T3: no `agent-swarm: <type>` line');
  const lines = reason.split('\n');
  assert.ok(lines.slice(0, -1).some((l) => /\bhis OK\b/.test(l) && /\bseq\b/.test(l)), `the reviewer's prompt quotes his OK with its seq (T8): ${reason}`);
  assert.ok(reason.includes(planFile(w)) && reason.includes(reviewFile(w)), 'the refusal names the plan and the review file it waits for');
  assert.ok(reason.includes('2 pieces for other sessions'), 'it says why: the step has 2 pieces for other sessions');
});

test(':639 DSH payload: the refusal is the text of 3d1051a up to its last line, word for word, with the reviewer named by the prompt\'s first line', () => {
  const w = mkHeld();
  const reason = denyOf(hook(planDispatchAnswer, preB(w, call(IMPLEMENTER_FIRST), false), w));
  assert.deepEqual(reason.split('\n').slice(0, -1), R2_DSH(w).slice(0, -1));
  assert.ok(reason.includes('its prompt\'s first line is "agent-swarm: reviewer", and it quotes his OK with its seq'));
});

test(':647 Claude Code payload: the last line of the refusal passes the review by his words with their seq, into the review file (T8: seq stays)', () => {
  const w = mkHeld();
  const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, 'agent-swarm:agent-swarm-implementer'), true), w));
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
  passes(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, REVIEWER_TYPE), true), w), 'subagent_type of the reviewer, no first line');
  passes(hook(planDispatchAnswer, preB(w, call(IMPLEMENTER_FIRST, REVIEWER_TYPE), true), w), 'subagent_type of the reviewer, the first line of the implementer');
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
    const reason = denyOf(hook(planDispatchAnswer, preB(w, call(NO_FIRST_LINE, type), true), w));
    assert.ok(reason.includes('2 pieces for other sessions'), `subagent_type ${JSON.stringify(type)}`);
  }
});

test(':652, :686 Claude Code payload: a call that names another subagent_type than the reviewer\'s is refused at a held step also when its prompt\'s first line is `agent-swarm: reviewer`: on a Claude Code payload the reviewer\'s call is the one by subagent_type, and the first line is not read (interface 2)', () => {
  const w = mkHeld();
  for (const type of OTHER_TYPES) {
    const reason = denyOf(hook(planDispatchAnswer, preB(w, call(REVIEWER_FIRST, type), true), w));
    assert.ok(reason.includes('2 pieces for other sessions'), `subagent_type ${JSON.stringify(type)}`);
  }
});

test(':652, :686 DSH payload: the first line decides: `agent-swarm: reviewer` (also after empty lines, in another letter case) passes a held step; another first line is refused, also with the reviewer\'s subagent_type', () => {
  const w = mkHeld();
  passes(hook(planDispatchAnswer, preB(w, call(REVIEWER_FIRST), false), w), 'first line agent-swarm: reviewer');
  passes(hook(planDispatchAnswer, preB(w, call('\n\nAgent-Swarm: Reviewer\nPiece: 1 of 1 - test\nTask: review'), false), w), 'two empty lines, another letter case');
  for (const [first, type] of [['agent-swarm: implementer', REVIEWER_TYPE], ['agent-swarm: reviewers', undefined], ['Role: reviewer', undefined], ['Piece: 1 of 1', REVIEWER_TYPE]]) {
    const reason = denyOf(hook(planDispatchAnswer, preB(w, call(`${first}\nTask: x`, type), false), w));
    assert.equal(reason, R2_DSH(w).join('\n'), `first line ${first}, subagent_type ${JSON.stringify(type)}: the DSH refusal`);
  }
});

// ---- :860, hook C's K7 item ------------------------------------------------------------------------------------------

test(':860 Claude Code payload: the K7 item of a spec write names the lines with no message of his ([seq]) and not marked (mine), and holds no DSH name (T8: seq stays)', () => {
  const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': SPEC_K7 });
  const context = contextOf(hook(planWriteAnswer, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md'), true), w));
  assert.deepEqual(hitsOf(context, w), []);
  const k7 = context.split('\n').filter((l) => l.startsWith('SPEC-1.md:'));
  assert.equal(k7.length, 1, `one item: ${context}`);
  assert.ok(k7[0].includes('R1') && k7[0].includes('[seq]') && k7[0].includes('(mine)'), k7[0]);
});

// ---- the two complete texts that print a path of the skill's own folder -----------------------------------------------------

test('Claude Code payload: hook A\'s line for a removed plan (`node "<plan-make.mjs>"`) holds no DSH name once the skill\'s own folder is taken out; the line does name the command\'s path (control: the path is in the text that is searched)', () => {
  const w = emptyWork();
  mkdirSync(w.state, { recursive: true });
  const made = { event: 'made', time: '2026-12-03T10:00:00.000Z', local: '2026-12-03 02:00', cwd: w.cwd, hash: 'x' };
  writeFileSync(join(w.state, `${SID}.jsonl`), `${JSON.stringify(made)}\n`);
  const context = contextOf(hook(planFileAnswer, upsA(w, true), w));
  assert.ok(context.includes(`node "${MAKE}"`), `the command's path is in the text: ${context}`);
  assert.deepEqual(hitsOf(context, w), [], context);
});

test('Claude Code payload: hook C\'s last line (`The fields and the tables of <name>: <the template\'s path>.`) holds no DSH name once the skill\'s own folder is taken out; the line does name the template\'s path (control as above)', () => {
  const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': `${SPEC_K7}\n## Later\n\n- x\n` });
  const context = contextOf(hook(planWriteAnswer, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md'), true), w));
  const last = context.split('\n').at(-1);
  assert.ok(last.startsWith('The fields and the tables of ') && last.endsWith(`: ${SPEC_TEMPLATE_PATH}.`), `the template line is the last line: ${context}`);
  assert.deepEqual(hitsOf(context, w), [], context);
});

// ---- :1004, plan-make.mjs with no id ---------------------------------------------------------------------------------

test(':1004 DSH (no CLAUDECODE, no DSH_SESSION_ID), and CLAUDECODE not `1` (`0`, `true`): the line is the text of 3d1051a, word for word; control: it holds the DSH name `DSH_SESSION_ID`', () => {
  for (const [label, vars] of [['no variable', {}], ['CLAUDECODE=0', { CLAUDECODE: '0' }], ['CLAUDECODE=true', { CLAUDECODE: 'true' }]]) {
    const w = emptyWork();
    const r = make(w, { vars });
    assertFailed(w, r, label);
    assert.equal(r.stderr, NO_ID_DSH, label);
  }
  const w = emptyWork();
  assert.ok(hitsOf(make(w).stderr, w).some((h) => h.names.includes('DSH_')), 'control: the lookup finds the name');
});

/** `fn` with PLAN_FILE_STATE_DIR set to the test's state folder (the export reads it from the process), then restored. */
const inState = (w, fn) => withEnv({ PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW }, fn);

test(':1004 makeOwnPlan(env, cwd, argv), the export, Claude Code: env {CLAUDECODE: \'1\'} gives code 1, no output and the Claude Code line (no DSH name; `--id`; `CLAUDE_CODE_SESSION_ID`)', () => {
  const w = emptyWork();
  const cc = inState(w, () => makeOwnPlan({ CLAUDECODE: '1' }, w.cwd, []));
  assert.equal(cc.code, 1);
  assert.deepEqual(cc.out, []);
  assert.deepEqual(hitsOf(cc.err, w), [], cc.err);
  assert.ok(cc.err.includes('--id') && cc.err.includes('CLAUDE_CODE_SESSION_ID'), cc.err);
});

test(':1004, :1006 makeOwnPlan(env, cwd, argv), the export, DSH: env {} gives the DSH line of no id; env {DSH_SESSION_ID: \'zz-bad\', CLAUDECODE: \'1\'} gives the DSH line of an id of another form; code 1 and no output for both', () => {
  const w = emptyWork();
  const none = inState(w, () => makeOwnPlan({}, w.cwd, []));
  assert.equal(none.code, 1);
  assert.deepEqual(none.out, []);
  assert.equal(none.err, NO_ID_DSH.trimEnd());
  const bad = inState(w, () => makeOwnPlan({ DSH_SESSION_ID: 'zz-bad', CLAUDECODE: '1' }, w.cwd, []));
  assert.equal(bad.code, 1);
  assert.deepEqual(bad.out, []);
  assert.equal(bad.err, BAD_ID_DSH('zz-bad').trimEnd());
});

// ---- :1006, plan-make.mjs with an id of another form -----------------------------------------------------------------

test(':1006 Claude Code (CLAUDECODE=1, DSH_SESSION_ID not set): an id of another form, by `--id` or by CLAUDE_CODE_SESSION_ID: the line names the id, holds no DSH name, and the command makes no plan', () => {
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

test(':1006 DSH (no CLAUDECODE): an id of another form, by `--id` or by DSH_SESSION_ID: the line is the text of 3d1051a, word for word', () => {
  for (const [label, args, vars] of [['--id', ['--id', 'zz-bad'], {}], ['DSH_SESSION_ID', [], { DSH_SESSION_ID: 'zz-bad' }]]) {
    const w = emptyWork();
    const r = make(w, { args, vars });
    assertFailed(w, r, label);
    assert.equal(r.stderr, BAD_ID_DSH('zz-bad'), label);
  }
});

// ---- DSH_SESSION_ID set, CLAUDECODE=1 --------------------------------------------------------------------------------

test('DSH_SESSION_ID set and CLAUDECODE=1: the DSH text, for an id of another form in DSH_SESSION_ID and for `--id` with DSH_SESSION_ID set; the text of `CLAUDECODE=1` alone is not used', () => {
  for (const [label, args, vars] of [
    ['DSH_SESSION_ID bad', [], { DSH_SESSION_ID: 'zz-bad', CLAUDECODE: '1' }],
    ['--id bad, DSH_SESSION_ID a session id', ['--id', 'zz-bad'], { DSH_SESSION_ID: SID, CLAUDECODE: '1' }],
    ['DSH_SESSION_ID bad, CLAUDE_CODE_SESSION_ID set', [], { DSH_SESSION_ID: 'zz-bad', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: '7c3f9e12-5b4a-4d8e-9a61-2f0c8d3b5e47' }],
  ]) {
    const w = emptyWork();
    const r = make(w, { args, vars });
    assertFailed(w, r, label);
    assert.equal(r.stderr, BAD_ID_DSH('zz-bad'), label);
  }
});

// ---- the scripts as processes -----------------------------------------------------------------------------------------------
// One case per hook script and two of the command start the script as a process, for its stdin, its stdout and stderr, and its exit
// code (the tests above call the function the script runs). They share no folder and set no variable of this process, so they run
// at the same time.

describe('the scripts as processes', { concurrency: true }, () => {
  test(':609 DSH payload (no harness field): hook A\'s whole context is the text of 3d1051a, word for word; control: it holds the DSH name `subagent`', async () => {
    const w = mkHeld();
    const context = contextOf(await hookProc(HOOK_A, upsA(w, false), w));
    assert.equal(context, A_DSH(w));
    assert.deepEqual(hitsOf(context, w).map((h) => h.names), [['subagent']], 'control: the lookup finds the name');
  });

  test(':647 DSH payload: the last line of the refusal is the text of 3d1051a, word for word', async () => {
    const w = mkHeld();
    const reason = denyOf(await hookProc(HOOK_B, preB(w, call(IMPLEMENTER_FIRST), false), w));
    assert.equal(reason.split('\n').at(-1), R2_DSH(w).at(-1));
    assert.equal(reason, R2_DSH(w).join('\n'), 'and the whole refusal');
  });

  test(':860 DSH payload: hook C\'s whole context for the K7 item is the text of 3d1051a, word for word', async () => {
    const w = mkWork({ 'PLAN.md': HELD_PLAN, 'SPEC-1.md': SPEC_K7 });
    assert.equal(contextOf(await hookProc(HOOK_C, postC(w, join(w.cwd, 'plan', ID8, 'SPEC-1.md'), false), w)), C_DSH);
  });

  test(':1004 Claude Code (CLAUDECODE=1, DSH_SESSION_ID not set): the line for no id holds no DSH name, names `--id` and `CLAUDE_CODE_SESSION_ID`, and the command makes no plan', async () => {
    const w = emptyWork();
    const r = await makeProc(w, { vars: { CLAUDECODE: '1' } });
    assertFailed(w, r, 'CLAUDECODE=1');
    assert.deepEqual(hitsOf(r.stderr, w), [], r.stderr);
    assert.ok(r.stderr.includes('--id'), `how to give an id: ${r.stderr}`);
    assert.ok(r.stderr.includes('CLAUDE_CODE_SESSION_ID'), `the Claude Code name: ${r.stderr}`);
  });

  // The first case of the test `DSH_SESSION_ID set and CLAUDECODE=1` above: both variables are in the environment the script reads.
  test('DSH_SESSION_ID set and CLAUDECODE=1, the command as a process: the DSH text, for an id of another form in DSH_SESSION_ID', async () => {
    const w = emptyWork();
    const r = await makeProc(w, { vars: { DSH_SESSION_ID: 'zz-bad', CLAUDECODE: '1' } });
    assertFailed(w, r, 'DSH_SESSION_ID bad');
    assert.equal(r.stderr, BAD_ID_DSH('zz-bad'));
  });
});
