// Tests of the plan and spec files of a session (a spec file SPEC-<id>.md per step beside PLAN.md; R1 by the Steps table; the
// checks of plan-write.mjs, K1 to K10 and P4 (K11 to K15 have their tests in plan-reason.test.mjs); the making of PLAN.md by hook A, hook B and the command), written from
// the install spec of the plan hooks and ported from the tests of the install before it. The
// cases read the library in this process (the dispatch decisions with planDispatchAnswer, the writes with writeItems, the hook runs
// with planFileAnswer, planDispatchAnswer and planWriteAnswer, the functions the three scripts run, through runEntry); the cases of the
// last suite spawn the entry files and the command as processes, as a hook run does, for what only a process shows. A run that makes a
// plan takes the local time of its made record from node (PLAN_FILE_CLOCK=node, no powershell.exe start); the one case that checks
// Windows's time (hook A makes the plan, in the last suite) runs with no such setting.
// The catch tests are named `R1 catch`, `R2 catch`, `R2 catch (count)`, `K1 catch` to `K10 catch`, `P4 catch`,
// `placeholder catch`, `fixture catch`, `hook A file making catch` and `hook B file making catch`: each guards one condition
// of plan-lib.mjs, and fails on a copy of this folder where that condition is removed or flipped.
// The fixtures in tests\fixtures\ are copies of five files of an earlier audit, of the spec
// file bad-steps-in-one-spec-f1f1f1f1.txt (a real SPEC.md of the form before this change) and the sample pair written for
// the new form.
// A test of a behaviour that stays checks the items of its key (ofKey) and leaves the file name of an item out (bare), so that
// it passes on the code before the change too; a test of a changed or new behaviour asserts the item with its file name.
// Changed for the rule of spec M1 (no plan hook reads `<cwd>\plan\hooks-on`): the folders the tests
// work in carry no `plan\hooks-on`, a plan a test needs from the making is made with the command, and the tests named `no switch` hold the
// rule: the file, and a line `except <id8>` in it, change nothing.
// Changed for spec R1 to R5: hook A makes the plan of a session the human talks to that has none, as
// the package's hook A does (the test `hook A file making catch, the made file` is back from the package's tests, with no `plan\hooks-on`);
// hook A makes no plan for a subagent session (bare uuid).
// Changed for the spec (the K9 texts of the plan and of a spec as the draft print of the warnings
// has them, and the later plan PLAN-LATER.md): K9_SPEC and K9_PLAN quote the warnings, K9_LATER the warning of the later plan, and the tests
// of the later plan (writtenKind, writeItems, hook C and hook A's line 1) stand at the end of this file.
// Changed for the plan folder's own `.gitignore` (the line `*`, which keeps the folder out of git's list of untracked files): the folder
// that hook A, hook B, the command or makePlan makes holds PLAN.md and `.gitignore`, so those tests list both; a plan a test puts in with `put`
// is a folder of the install before this change and holds PLAN.md alone. The tests named `makePlan .gitignore catch` guard the making.
// Run: node --test tests\plan-design2.test.mjs
import { test, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, realpathSync, statSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname, isAbsolute, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  p4Items, writeItems, writtenKind, specIds, stepRowsOf, pieceIds, whoCount, unfilledSet,
  planDispatchAnswer, planFileAnswer, planWriteAnswer, makeOwnPlan, fillTemplate, makePlan, sessionPaths, actContext, takeNotes,
} from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOOK_A = join(CH, 'plan-file.mjs');
const HOOK_B = join(CH, 'plan-dispatch.mjs');
const HOOK_C = join(CH, 'plan-write.mjs');
const MAKE = join(CH, 'plan-make.mjs');
const TEMPLATE_PATH = join(CH, 'plan-template.md');
const SPEC_TEMPLATE_PATH = join(CH, 'spec-template.md');
const TEMPLATE = readFileSync(TEMPLATE_PATH, 'utf8');
const SPEC_TEMPLATE = readFileSync(SPEC_TEMPLATE_PATH, 'utf8');
// Stored as .txt: they are test data, and the skill check reads a .md file of the skill's folder as text of the skill.
const FIXTURES = join(CH, 'tests', 'fixtures');
const fixture = (name) => readFileSync(join(FIXTURES, name), 'utf8');
const SID = 'session-aaaa0001-0000-4000-8000-0000000000aa';
const ID8 = 'aaaa0001';
const SUB = 'bbbb0002-1111-4222-8333-444455556666';
const SUB8 = 'bbbb0002';
const NOW = '2026-12-03T16:53:00.000Z';
const R1_WHY = 'the Steps table has no filled row';
// T1 to T4, the texts of the hooks, word for word; `${...}` of a text is the argument given here.
/** T1: the reviewer line of R2; `reads` is the sentence the code has at `${reads}`. */
const R2_T1 = (reads) => `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: its \`subagent_type\` is \`agent-swarm:agent-swarm-reviewer\`, and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). ${reads} Its task:`;
/** T2: the new last line of R2. */
const R2_T2 = (review) => `He asked to pass the review: write his words and their seq into ${review}, then send this call again.`;
/** T3: hook A's line for a held step. */
const HOLD_T3 = (n, k, review) => `Step ${n} has ${k} pieces for other sessions and no review: an \`Agent\` call is refused until ${review} has text. Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first; after his OK, send one reviewer, which writes its findings there. He asked to pass the review: write his words and their seq into ${review}.`;
/** T4: K9 of a spec file; `len` is text.length. */
const K9_SPEC = (len) => `${len} chars (bound 10000). ` + "A file passes the bound by three things: a line that changes no reader's act stays, work that is not for now stays, and a new line goes in after the last one. Shorter wording is no mend for them.\nAsk, per step, piece and line of the plan, and per requirement of the spec of the step the work is on, whether it is important now: whether what he asks for now, or the work in hand, needs it. What is not important now is one of two, handled in this order.\nFirst, a line that changes no reader's act, now or at a later turn. Handle it here, before a line moves: it leaves. Find these lines, in this order, and mend them:\n1. A requirement made from what he said for one act, one answer, one condition or one question: it goes, or what of it holds for the thing stays.\n2. A line that says again what the skill or a template says, other than the template's own lines: it goes.\n3. A line that is not the spec's. The spec holds what the thing is, its requirements, methods and bars. How you work with him, who does what, the order of the work, and the material you read and what it holds go to the plan. A line both files hold stays in the file it belongs to and goes from the other; a line on how you work with him belongs to the plan. The story of what was done goes.\n4. A reason in What it is or in a requirement that gives no act, such as what happened or who said it: it goes, the act stays. A reason that says what breaks without its line stays.\n5. His words copied in place of a requirement, or a line under his seq that says more than his message: after 1 to 4, what holds for the thing goes in your words: the line is yours, his seq points to his message, and what his message does not hold is marked (mine).\n6. A line that no longer holds: the methods and bars of a dropped approach, an Open line already settled, a line he said to replace. It goes, or what of it still holds stays.\nMerge requirements that say one thing into one, keeping the seqs of each. An id these mends delete stays out when the next check names it gone.\nThen, work whose turn has not come. It is written in the later plan, `PLAN-LATER.md` beside `PLAN.md`: a step's block, a piece's row or a line moves there as the mends left it, under the heading of its step, and moves back when its turn comes. The later plan takes work still to do, and no line the mends above name: that line is mended here. A line you are not sure of is checked first, at the file or the run it names, and is not moved to spare the judgment. A step that moves keeps its row in the Steps table, with the state `waits for its turn`. A requirement stays in its spec, and the pieces that serve it move.\nThen put what stays in the order the work goes, not the order its lines came in. First stands what he needs soonest and what other lines wait for; a thing that waits stands after what it waits for. This holds for the rows of the Steps table, the blocks of the steps, the rows of a pieces table and the lines of a block. A new line goes in at its place in that order, not at the end; new work that is not for now goes into the later plan.\nA line that changes a reader's act stays, also when the file is still over the bound. Then go on with the work the spec plans.";
/** K9 of a plan file; `len` is text.length. */
const K9_PLAN = (len) => `${len} chars (bound 10000). ` + "A file passes the bound by three things: a line that changes no reader's act stays, work that is not for now stays, and a new line goes in after the last one. Shorter wording is no mend for them.\nAsk, per step, piece and line of the plan, and per requirement of the spec of the step the work is on, whether it is important now: whether what he asks for now, or the work in hand, needs it. What is not important now is one of two, handled in this order.\nFirst, a line that changes no reader's act, now or at a later turn. Handle it here, before a line moves: it leaves. Find these lines, in this order, and mend them:\n1. A rule made from what he said for one act, one answer or one condition: it goes, or stays with its act or condition.\n2. A line that says again what the skill or a template says, other than the template's own lines: it goes.\n3. A line that is not the plan's. The plan holds the steps, the pieces, the order of the work, its material, and how you work with him within this plan. What the thing is, its requirements, methods and bars go to the spec of their step. A line both files hold stays in the file it belongs to and goes from the other; a line on how you work with him belongs here, also when a spec holds it. A passed step, the list lines of a RETURN once their marks are carried out, and the story of what was done go.\n4. A reason that gives no act, such as what happened or who said it: it goes, the act stays. A reason that says what breaks without its line stays.\n5. His words copied in place of your line, or a line under his seq that says more than his message: after 1 to 4, what stands goes in your words: the line is yours, his seq points to his message, and what his message does not hold is marked (mine).\nThen, work whose turn has not come. It is written in the later plan, `PLAN-LATER.md` beside `PLAN.md`: a step's block, a piece's row or a line moves there as the mends left it, under the heading of its step, and moves back when its turn comes. The later plan takes work still to do, and no line the mends above name: that line is mended here. A line you are not sure of is checked first, at the file or the run it names, and is not moved to spare the judgment. A step that moves keeps its row in the Steps table, with the state `waits for its turn`. A requirement stays in its spec, and the pieces that serve it move.\nThen put what stays in the order the work goes, not the order its lines came in. First stands what he needs soonest and what other lines wait for; a thing that waits stands after what it waits for. This holds for the rows of the Steps table, the blocks of the steps, the rows of a pieces table and the lines of a block. A new line goes in at its place in that order, not at the end; new work that is not for now goes into the later plan.\nA line that changes a reader's act stays, also when the file is still over the bound. Then go on with the work, at what stands first.";
/** K9 of the later plan, PLAN-LATER.md; `len` is text.length. */
const K9_LATER = (len) => `${len} chars (bound 10000). ` + "The later plan holds work whose turn has not come. First handle what is no such work: a line that is done, that he withdrew, that the plan or a spec also holds, or that tells what happened, leaves. Then a line whose turn has come moves to the plan, at its place in the order of the work. Then, of his wants that still wait here, your next reply asks him which still hold, and one he withdraws leaves. A line that waits for its turn stays, also when the file is still over the bound.";

// The two templates as section 1 of the install spec gives them (LF line ends, one line end at the end of the file).
const SPEC_TEMPLATE_WANTED = [
  '# <the thing the step produces, in one line>',
  '',
  'Read by the one who builds or checks the thing and has not read the conversation. A line is true of the thing when it is built.',
  'A requirement is his, with the seq of his messages in [ ], or it is marked (mine).',
  'A later message of his extends a requirement or sets another target, unless his words say it replaces the requirement.',
  '',
  '## What it is',
  '',
  '<The thing that exists after the step: who uses it, for what.>',
  '',
  '## Requirements',
  '',
  '- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]',
  '',
  '## Methods',
  '',
  '| # | What it does | Why it holds | Where it stops | Meets |',
  '|---|---|---|---|---|',
  '| M1 | <how the thing works> | <the cause it removes> | <what it does not cover> | R1 |',
  '',
  '## Bars',
  '',
  '| # | Deliverable | Checked by | Passes when |',
  '|---|---|---|---|',
  '| B1 | <what is delivered, and where> | <the command, run or reader> | <the result that passes> |',
  '',
  '## Open',
  '',
  '- O1. <what is not settled>. Settled by: <him, or the fact to find>. Waits for it: <M1, B1>.',
].join('\n') + '\n';
const PLAN_TEMPLATE_WANTED = [
  '# <the work, in one line>',
  '',
  'Holder: {session}, since {time}. The spec of step N is SPEC-N.md beside this file, written by {spec-template}.',
  'Asked: <his words> [<seq>]',
  '',
  '## Steps',
  '',
  '| # | Reason | Step | Proved by | State |',
  '|---|---|---|---|---|',
  '| 1 | <input> -> <current behavior> -> <reader or caller> | <the unit (the item, what reads it, what uses it) in its target state> | <the run that shows it> | outline |',
  '',
  '## Step <n>, in work: <name>',
  '',
  'Path: <the goal> > <its part> > <the unit of this step> > <the file in hand>',
  '<The order of the work. Material: <path>, <what it holds>.>',
  'To think through: <what he asked the session to work out for this step> [<seq>]',
  '',
  '| Piece | Who | Produces | Shown done by | State |',
  '|---|---|---|---|---|',
  '| 1 | <me, or the role of one session> | <path> | <a bar id, or the check> | waits for <what> |',
  '',
  '## How he wants the work done',
  '',
  '- <a rule for how the session works>, because <input> -> <current behavior> -> <reader or caller> [<seq>]',
].join('\n') + '\n';

// ---- helpers ---------------------------------------------------------------------------------------------------------

const roots = [];
/** A folder per test: `cwd` with an empty `plan\` folder, and the state folder. No file `plan\hooks-on`: no plan hook reads it. */
function mkRoot() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-design2-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  mkdirSync(join(w.cwd, 'plan'), { recursive: true });
  return w;
}
/** A folder per test at a path of its own choice (a space, Chinese characters, two levels) with no `plan\` at all, and the state folder. */
function mkBareRoot() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-design2-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'a folder', '桌面 work'), state: join(root, 'state') };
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
const specFileOf = (w, id8, id) => join(planDir(w, id8), `SPEC-${id}.md`);
const records = (w, sid) => {
  const f = join(w.state, `${sid}.jsonl`);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
/** Writes the files of a case in `<cwd>\plan\<id8>\`; null: no folder. */
function put(w, files, id8 = ID8) {
  if (files === null) return;
  mkdirSync(planDir(w, id8), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(planDir(w, id8), name), text);
}
const localCache = new Map();
/** The local time of the ISO time `iso` as Windows shows it, as a promise: one powershell.exe start per time. */
function winLocal(iso) {
  if (!localCache.has(iso)) {
    localCache.set(iso, spawnProc('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `[DateTime]::Parse('${iso}', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)`
      + ".ToLocalTime().ToString('yyyy-MM-dd HH:mm')"]).then((r) => {
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    }));
  }
  return localCache.get(iso);
}
const p2 = (n) => String(n).padStart(2, '0');
/** The local time of the ISO time `iso` as node shows it: the text a run with PLAN_FILE_CLOCK=node writes. */
const nodeClock = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
/** PLAN.md as a hook makes it: the template with its session, time (`local`: node's time of NOW, or the text of a run that read Windows's) and spec-template fields filled. */
const filled = (text, sid, local = nodeClock(NOW)) => text.replace('{session}', sid).replace('{time}', local).replace('{spec-template}', SPEC_TEMPLATE_PATH);

/** Runs `fn` with the env of a hook run, and with PLAN_FILE_CLOCK=node: a run that writes a made record starts no powershell.exe. */
function inEnv(w, fn) {
  const saved = [process.env.PLAN_FILE_STATE_DIR, process.env.PLAN_FILE_NOW, process.env.PLAN_FILE_CLOCK];
  process.env.PLAN_FILE_STATE_DIR = w.state;
  process.env.PLAN_FILE_NOW = NOW;
  process.env.PLAN_FILE_CLOCK = 'node';
  try { return fn(); } finally {
    for (const [name, value] of [['PLAN_FILE_STATE_DIR', saved[0]], ['PLAN_FILE_NOW', saved[1]], ['PLAN_FILE_CLOCK', saved[2]]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
}
/** Hook B in this process: the deny reason, or null. */
function dispatch(w, prompt, sid = SID, subagentType = undefined) {
  const input = { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt, ...(subagentType === undefined ? {} : { subagent_type: subagentType }) }, cwd: w.cwd };
  const out = inEnv(w, () => planDispatchAnswer(input));
  return out === null ? null : JSON.parse(out).hookSpecificOutput.permissionDecisionReason;
}
/** The function each hook script runs through runHook (plan-file.mjs, plan-dispatch.mjs, plan-write.mjs). */
const ANSWER_OF = new Map([[HOOK_A, planFileAnswer], [HOOK_B, planDispatchAnswer], [HOOK_C, planWriteAnswer]]);
/**
 * A hook run in this process: `{ status, stdout, stderr }` as the script gives them for a payload that runs (it prints the
 * function's answer, nothing for null, and exits 0). A run that meets an error throws here: the log line of a script's error is for spawnEntry.
 */
function runEntry(file, payload, w) {
  const out = inEnv(w, () => ANSWER_OF.get(file)(payload));
  takeNotes();
  return { status: 0, stdout: out ?? '', stderr: '' };
}
/** A process run, async: `{ status, stdout, stderr }`; `input` is written to its stdin. */
function spawnProc(exe, args, { cwd, env, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {}); // a child that exits before it reads its stdin
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input);
  });
}
const spawnNode = (args, opts) => spawnProc(process.execPath, args, opts);
/**
 * A hook script run as a process (the payload on stdin): `{ status, stdout, stderr }`; asserts exit 0.
 * The run takes node's local time (PLAN_FILE_CLOCK=node), or Windows's with `windowsClock`.
 */
async function spawnEntry(file, payload, w, { windowsClock = false } = {}) {
  const env = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node' };
  if (windowsClock) delete env.PLAN_FILE_CLOCK;
  const r = await spawnNode([file], { env, input: JSON.stringify(payload) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r;
}
/** The plan of the session `sid` made with the function the command runs, for a test that needs a plan hook A did not make: asserts exit 0. */
function makeByCommand(w, sid) {
  const r = inEnv(w, () => makeOwnPlan({}, w.cwd, ['--id', sid]));
  takeNotes();
  assert.equal(r.code, 0, r.err);
  return r;
}
const upsA = (sid, w) => ({ session_id: sid, hook_event_name: 'UserPromptSubmit', prompt: 'go', cwd: w.cwd });
const linesOf = (r) => (r.stdout === '' ? [] : JSON.parse(r.stdout).hookSpecificOutput.additionalContext.split('\n'));
const postC = (sid, w, file, { tool = 'write' } = {}) => ({
  session_id: sid, hook_event_name: 'PostToolUse', tool_name: tool, tool_input: { file_path: file, content: 'x' }, cwd: w.cwd,
});

// ---- builders --------------------------------------------------------------------------------------------------------

const METHODS_HEAD = '| # | What it does | Why it holds | Where it stops | Meets |\n|---|---|---|---|---|';
const BARS_HEAD = '| # | Deliverable | Checked by | Passes when |\n|---|---|---|---|';
/** A spec file of one step in the new form; `reqs` are the ids of its requirement lines, `meets` the last cells of its Methods rows. */
const specOf = ({ reqs = ['R1'], meets = ['R1'], head = METHODS_HEAD, tail = '' } = {}) =>
  `# A thing\n\n## What it is\n\nA thing.\n\n## Requirements\n\n${reqs.map((r) => `- ${r}. A want, because the thing fails without it. [101]`).join('\n')}\n\n## Methods\n\n${head}\n${meets.map((m, i) => `| M${i + 1} | does | holds | stops | ${m} |`).join('\n')}\n\n## Bars\n\n${BARS_HEAD}\n| B1 | a thing | a run | it passes |\n\n## Open\n\n- O1. A question. Settled by: him. Waits for it: M1.\n${tail}`;
const PIECE_HEAD = '| Piece | Who | Produces | Shown done by | State |\n|---|---|---|---|---|';
const pieceRow = (id, who) => `| ${id} | ${who} | f${String(id).replace(/\W+/g, '')}.md | B1 | in work |`;
/** The pieces table of a plan written before the change: six columns, with `Passes wrongly if`. */
const OLD_PIECE_HEAD = '| Piece | Who | Produces | Shown done by | Passes wrongly if | State |\n|---|---|---|---|---|---|';
const oldPieceRow = (id, who) => `| ${id} | ${who} | f${String(id).replace(/\W+/g, '')}.md | B1 | a wrong pass; the diff catches it | waiting |`;
const blockOf = (step, rows, head = PIECE_HEAD) => `## Step ${step}, in work: n\n\nPath: the goal > its part > the unit > the file\n\n${head}\n${rows.join('\n')}\n`;
const STEPS = [['8a', 'two', 'B1, B2', 'in work'], ['9', 'three', 'B3a', 'outline']];
/** The Reason cell of a Steps row that planOf writes (a row of its `steps` is `[#, step, proved by, state]`). */
const REASON = 'a call -> it goes through -> the session that sends it';
const PLAN_HEADER = `Holder: s, since 11:20. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`;
const planOf = ({ header = PLAN_HEADER, steps = STEPS, blocks = [], extra = '' } = {}) =>
  `# Work\n\n${header}\n\n## Steps\n\n| # | Reason | Step | Proved by | State |\n|---|---|---|---|---|\n${steps.map(([id, ...rest]) => `| ${[id, REASON, ...rest].join(' | ')} |`).join('\n')}\n\n${blocks.join('\n')}${extra}`;
/** A PLAN.md as the installed hooks make it: a `## Deliver` section and a 3-column Steps table. */
const deliverPlanOf = ({ blocks = [] } = {}) =>
  `# Work\n\nHolder: s, since 11:20.\n\n## Deliver\n\n- a thing\n\n## Steps\n\n| # | Step | State |\n|---|---|---|\n| 7 | one | in work |\n\n${blocks.join('\n')}`;
/** A spec that writes its Bars header another way, as an earlier spec did. */
const BAR_SPEC = '# Old\n\n## 3. Deliverables\n\n| # | Deliverable |\n|---|---|\n| D5 | x |\n\n## 4. The bar\n\n| # | Bar | Shown by | Passes when |\n|---|---|---|---|\n| B1 | x | y | z |\n';
const TEMPLATE_ROW = '| 1 | <input> -> <current behavior> -> <reader or caller> | <the unit (the item, what reads it, what uses it) in its target state> | <the run that shows it> | outline |';
const FILLED_ROW = '| 1 | a plan -> it has no step -> the session that sends a call | build the check | B1 | outline |';
const templatePlanOf = ({ withFilled = false, deliver = false } = {}) => {
  const base = TEMPLATE.replace('{session}', 's').replace('{time}', '11:20').replace('{spec-template}', SPEC_TEMPLATE_PATH);
  const text = withFilled ? base.replace(/^\| 1 \| <input> ->.*$/m, FILLED_ROW) : base;
  return deliver ? `${text}\n## Deliver\n\n- the check, run on a plan\n` : text;
};
const PLAN_OK = '# t. The spec of step N is SPEC-N.md\n\n## Steps\n\n| # | Reason | Step | Proved by | State |\n|---|---|---|---|---|\n| 1 | a -> b -> c | x | B1 | outline |\n';
const pieces = (id, whos) => [
  PLAN_OK, `## Step ${id}, in work: n`, '', PIECE_HEAD, ...whos.map((w, i) => `| ${i + 1} | ${w} | p${i} | b${i} | w${i} | waiting |`), '',
].join('\n');

const call = (piece, step, { plan = ID8, role = 'implementer', first = null } = {}) =>
  `${first === null ? `Role: ${role}` : first}\nModel: sonnet\nEffort: high\nPiece: ${piece} of step ${step}, plan\\${plan}\\PLAN.md - what it carries\nTask: x\nAcceptance: B1\nReturn: x\n`;
const REVIEWER_TYPE = 'agent-swarm:agent-swarm-reviewer';
const reviewerCall = (first = 'agent-swarm: reviewer') =>
  `${first}\nModel: opus\nEffort: high\nPiece: whole - reads step 8a, plan\\${ID8}\\PLAN.md\nTask: x\nReturn: x\n`;
const PLAIN = 'agent-swarm: implementer\nModel: sonnet\nEffort: high\nTask: x\nReturn: x\n';
const three = (who) => [pieceRow(1, who), pieceRow(2, who), pieceRow(3, who)];
const base = (blocks, steps = STEPS) => ({ 'PLAN.md': planOf({ blocks, steps }), 'SPEC-8a.md': specOf() });
const deliverBase = (rows) => ({ 'PLAN.md': deliverPlanOf({ blocks: [`## Step 7, in work: n\n\nWhat.\n\n${PIECE_HEAD}\n${rows.join('\n')}\n`] }) });

/** The decision a deny reason is: `R1`, `R2` or `pass` (null). */
const decisionOf = (reason) => (reason === null ? 'pass' : (reason.includes(R1_WHY) ? 'R1' : (reason.includes(' pieces for other sessions and no ') ? 'R2' : `other: ${reason}`)));
/** Runs a dispatch case in a root of its own. */
function runCase(c, sid = SID) {
  const w = mkRoot();
  put(w, c.files, sid.replace(/^session-/, '').slice(0, 8));
  const reason = dispatch(w, c.prompt ?? PLAIN, sid, c.type);
  return { w, reason, decision: decisionOf(reason) };
}
const caseOk = (c) => {
  const r = runCase(c);
  assert.equal(r.decision, c.expect.decision, `${c.n} ${c.label}: ${r.reason}`);
  if (c.expect.gap !== undefined) assert.ok(r.reason.includes(c.expect.gap), `${c.n}: ${r.reason}`);
};

// ---- the dispatch cases (R1 by the Steps table, R2) ------------------------------------------------------------------

const CASES = [
  { n: 'r1a', label: 'a plan with Deliver and a filled Steps row, no spec file: pass', files: { 'PLAN.md': deliverPlanOf() }, expect: { decision: 'pass' } },
  { n: 'r1b', label: 'a plan with Deliver and a Steps table with the template row only: R1', files: { 'PLAN.md': '# t\n\nHolder: s.\n\n## Deliver\n\n- a thing\n\n## Steps\n\n| # | Step | State |\n|---|---|---|\n| 1 | <what the step produces> | outline |\n' }, expect: { decision: 'R1' } },
  { n: 'r1c', label: 'a filled Steps row, SPEC-8a.md with the Bars header `| # | Bar | Shown by | Passes when |`: pass', files: { 'PLAN.md': planOf(), 'SPEC-8a.md': BAR_SPEC }, expect: { decision: 'pass' } },
  { n: 'r1d', label: 'plan-template.md with a filled Steps row and a `## Deliver` section, SPEC-8a.md with that header: pass', files: { 'PLAN.md': templatePlanOf({ withFilled: true, deliver: true }), 'SPEC-8a.md': BAR_SPEC }, expect: { decision: 'pass' } },
  { n: 'r1e', label: 'plan-template.md with its Steps row alone, the same spec file: R1', files: { 'PLAN.md': templatePlanOf(), 'SPEC-8a.md': BAR_SPEC }, expect: { decision: 'R1' } },
  { n: 's0a', label: 'a Steps table with the template row as its single row, the template\'s Bars table: R1', files: { 'PLAN.md': planOf({ steps: [['1', '<the unit (the item, what reads it, what uses it) in its target state>', '<the run that shows it>', 'outline']] }), 'SPEC-8a.md': specOf() }, expect: { decision: 'R1' } },
  { n: 's0b', label: 'a Steps row and no Deliver section, a Bars table: pass', files: base([]), expect: { decision: 'pass' } },
  { n: 's0c', label: 'a Deliver section and no Steps section: R1', files: { 'PLAN.md': '# t\n\nHolder: s.\n\n## Deliver\n\n- a thing\n' }, expect: { decision: 'R1' } },
  { n: 'r2a', label: 'step 8a, 3 pieces Who designer, no review', files: base([blockOf('8a', three('designer'))]), prompt: call(1, '8a'), expect: { decision: 'R2', gap: 'review-step-8a.md' } },
  { n: 'r2b', label: 'same, review-step-8a.md with a waiver line', files: { ...base([blockOf('8a', three('designer'))]), 'review-step-8a.md': 'waived: the human read it.\n' }, prompt: call(1, '8a'), expect: { decision: 'pass' } },
  { n: 'r2c', label: 'same, subagent_type `agent-swarm:agent-swarm-reviewer`', files: base([blockOf('8a', three('designer'))]), prompt: reviewerCall(), type: REVIEWER_TYPE, expect: { decision: 'pass' } },
  { n: 'r2d', label: 'same, no reviewer type, prompt first line `Role: reviewer` (design 3\'s trigger is not built: it is refused)', files: base([blockOf('8a', three('designer'))]), prompt: reviewerCall('Role: reviewer'), expect: { decision: 'R2', gap: 'review-step-8a.md' } },
  { n: 'r2e', label: 'two pieces Who me, one designer: one piece for another session', files: base([blockOf('8a', [pieceRow(1, 'me'), pieceRow(2, 'me'), pieceRow(3, 'designer')])]), prompt: call(3, '8a'), expect: { decision: 'pass' } },
  { n: 'r2f', label: 'row `| 4, 5, 6 | reviewer |`: one row, 3 pieces', files: base([blockOf('8a', [pieceRow('4, 5, 6', 'reviewer')])]), prompt: call(5, '8a'), expect: { decision: 'R2', gap: '3 pieces' } },
  { n: 'r2g', label: 'row `4`, Who impl: one piece', files: base([blockOf('8a', [pieceRow(4, 'impl')])]), prompt: call(4, '8a'), expect: { decision: 'pass' } },
  { n: 'r2h', label: 'one row, Who `helper x 5, as piece 2`: 5 pieces', files: base([blockOf('8a', [pieceRow(1, 'helper x 5, as piece 2')])]), prompt: call(1, '8a'), expect: { decision: 'R2', gap: '5 pieces' } },
  { n: 'r2i', label: 'Who `helper × 3` and `2 x reviewer` in two rows count 3 and 2', files: base([blockOf('8a', [pieceRow(1, 'helper × 3'), pieceRow(2, '2 x reviewer')])]), expect: { decision: 'R2', gap: '5 pieces' } },
  { n: 'r2j', label: 'one row, Who `helper`, one piece', files: base([blockOf('8a', [pieceRow(1, 'helper')])]), prompt: call(1, '8a'), expect: { decision: 'pass' } },
  { n: 'r2k', label: 'three rows with an empty Who: no piece for another session', files: base([blockOf('8a', three(''))]), expect: { decision: 'pass' } },
  { n: 'r2l', label: 'no reviewer type, `Role: reviewer` is not the first line with text: not a reviewer', files: base([blockOf('8a', three('designer'))]), prompt: call(1, '8a', { first: 'Please\nRole: reviewer' }), expect: { decision: 'R2', gap: 'review-step-8a.md' } },
  { n: 'r2m', label: 'the block of step 8a is in step-8a.md, not in PLAN.md', files: { ...base([]), 'step-8a.md': blockOf('8a', three('impl')) }, expect: { decision: 'R2', gap: '3 pieces' } },
  { n: 'r2n', label: 'a plan with Deliver and a step 7 in work, no spec file: R2 reads it too', files: deliverBase(three('impl')), expect: { decision: 'R2', gap: '3 pieces' } },
  { n: 'r2o', label: 'the call\'s Piece line names step 9, in work with one piece (change 3, today\'s code): the call waits for step 9 alone and passes', files: base([blockOf('8a', three('designer')), blockOf('9', [pieceRow(1, 'designer')])]), prompt: call(1, '9'), expect: { decision: 'pass' } },
  { n: 'r2o2', label: 'the same plan, the call names step 8a: refused for step 8a', files: base([blockOf('8a', three('designer')), blockOf('9', [pieceRow(1, 'designer')])]), prompt: call(1, '8a'), expect: { decision: 'R2', gap: 'step 8a of' } },
  { n: 'r2p', label: 'review-step-8a.md with no text does not lift it', files: { ...base([blockOf('8a', three('designer'))]), 'review-step-8a.md': ' \n' }, expect: { decision: 'R2', gap: 'review-step-8a.md' } },
];
const byId = (n) => CASES.find((c) => c.n === n);

test('R1 catch: the Steps table of the plan has no filled row: the call is refused with the Steps text; a filled row passes it, with a spec file of either Bars header, or with no spec file', () => {
  for (const n of ['r1a', 'r1b', 'r1c', 'r1d', 'r1e', 's0a', 's0b', 's0c']) caseOk(byId(n));
  const r = runCase(byId('r1e'));
  assert.equal(r.reason, `Blocked by plan-dispatch.mjs: ${planFile(r.w, ID8)}: ${R1_WHY}. Write the steps, then send this call again.`);
});

test('R1 catch: the decision on a plan is the same with no spec file, an empty one, one with no Bars table, and either Bars header', () => {
  const specs = [null, '', '# no bars\n', BAR_SPEC, specOf()];
  const plans = [['a filled Steps row', PLAN_OK, 'pass'], ['a Deliver section and a filled Steps row', deliverPlanOf(), 'pass'],
    ['the template\'s Steps row', templatePlanOf(), 'R1'], ['Deliver and no Steps', '# t\n\n## Deliver\n\n- x\n', 'R1']];
  for (const [what, planText, want] of plans) {
    for (const spec of specs) {
      const r = runCase({ files: spec === null ? { 'PLAN.md': planText } : { 'PLAN.md': planText, 'SPEC-1.md': spec } });
      assert.equal(r.decision, want, `${what}, SPEC-1.md ${JSON.stringify(spec)?.slice(0, 30)}: ${r.reason}`);
    }
  }
});

test('R1 catch: the Steps rules on the plan text: no section, no table, no data row, the template row, an empty step cell, a header-only first table, a 2-column table', () => {
  // each plan is read by stepRowsOf (a filled row or none) and by the dispatch decision of hook B (R1 or no R1)
  const refused = (planText) => {
    assert.equal(stepRowsOf(planText.split('\n')).rows.length, 0, planText);
    assert.equal(runCase({ files: { 'PLAN.md': planText } }).decision, 'R1', planText);
  };
  const ok = (planText) => {
    assert.ok(stepRowsOf(planText.split('\n')).rows.length > 0, planText);
    assert.equal(runCase({ files: { 'PLAN.md': planText } }).decision, 'pass', planText);
  };
  refused('# t\n\n## Deliver\n\n- x\n');
  ok(PLAN_OK);
  refused('# t\n\n## Steps\n\nsome words\n');
  refused('## Steps\n\n| # | Step | State |\n|---|---|---|\n');
  refused('## Steps\n\n| # | Step | State |\n|---|---|---|\n| 1 | <what the step produces> | outline |\n');
  refused('## Steps\n\n| # | Step | State |\n|---|---|---|\n| 1 | | outline |\n| 2 | **<y>** | outline |\n');
  refused('## Steps\n\n| # | Step | Note | State |\n|---|---|---|---|\n| 1 | | n | outline |\n');
  refused('## Steps\n\n| # | Step | State |\n|---|---|---|\n\n| # | Step | State |\n|---|---|---|\n| 1 | x | outline |\n');
  refused('## Steps\n\n| Step | State |\n|---|---|\n| Build it | done |\n');
  ok('## 3. The steps\n| Id | Steps | State |\n|---|---|---|\n| 1 | x | s |\n');
  ok('## Steps\n| a | b | c |\n|---|---|---|\n| 1 | x | s |\n');
  ok('## Steps\n| Step | b | c |\n|---|---|---|\n| x | n | s |\n');
  const crlf = `\uFEFF${PLAN_OK.replace(/\n/g, '\r\n')}`;
  assert.equal(runCase({ files: { 'PLAN.md': crlf } }).decision, 'pass', 'a BOM and CRLF line ends');
  assert.equal(runCase({ files: { 'PLAN.md': templatePlanOf() } }).decision, 'R1', 'the unfilled plan template');
});

test('R1 catch: no plan and no folder: a human session gets PLAN.md made and R1, and no spec file; a subagent session with no folder passes with no file made', () => {
  const w = mkRoot();
  const reason = dispatch(w, PLAIN, SID);
  assert.equal(decisionOf(reason), 'R1');
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  const w2 = mkRoot();
  assert.equal(dispatch(w2, PLAIN, SUB), null);
  assert.ok(!existsSync(planDir(w2, SUB8)), 'no folder made for a subagent');
});

test('R2 catch: a step in work with 2 pieces for other sessions and no review is refused, with the step id 8a and the review path', () => {
  const r = runCase({ files: { 'PLAN.md': pieces('8a', ['impl', 'review']) } });
  assert.equal(r.decision, 'R2');
  assert.ok(r.reason.startsWith(`Blocked by plan-dispatch.mjs: step 8a of ${planFile(r.w, ID8)} has 2 pieces for other sessions and no ${join(planDir(r.w, ID8), 'review-step-8a.md')}.`), r.reason);
  for (const n of ['r2a', 'r2n', 'r2o2']) caseOk(byId(n));
});

test('R2 catch (count): a Piece cell `4, 5, 6` counts 3, a Who `helper x 5` counts 5, `helper × 3` and `2 x reviewer` count 3 and 2', () => {
  assert.deepEqual(pieceIds('4, 5, 6'), ['4', '5', '6']);
  assert.deepEqual(pieceIds('**4,5  6**'), ['4', '5', '6']);
  assert.deepEqual(pieceIds('F5-F'), ['F5-F']);
  assert.equal(whoCount('helper x 5'), 5);
  assert.equal(whoCount('helper'), 0);
  assert.equal(whoCount('max 3 retries'), 0);
  assert.equal(whoCount('helper x5'), 5);
  for (const n of ['r2f', 'r2h', 'r2i']) caseOk(byId(n));
  assert.ok(runCase(byId('r2f')).reason.includes('step 8a of') && runCase(byId('r2f')).reason.includes('has 3 pieces for other sessions'));
  assert.ok(runCase(byId('r2h')).reason.includes('has 5 pieces for other sessions'));
});

test('R2 catch: the reviewer exemption is the subagent_type `agent-swarm:agent-swarm-reviewer` only; the prompt\'s first line, `Role: reviewer` and a later line do not lift it', () => {
  for (const n of ['r2c', 'r2d', 'r2l']) caseOk(byId(n));
  const pass = (prompt) => assert.equal(runCase({ files: { 'PLAN.md': pieces('8a', ['impl', 'review']) }, prompt, type: REVIEWER_TYPE }).decision, 'pass', prompt);
  const held = (prompt) => assert.equal(runCase({ files: { 'PLAN.md': pieces('8a', ['impl', 'review']) }, prompt }).decision, 'R2', prompt);
  pass('agent-swarm: reviewer\nPiece: whole\n');
  pass('\n\nagent-swarm: Reviewer (opus)\nPiece: whole\n');
  held('agent-swarm: reviewer\nPiece: whole\n');
  held('Role: reviewer\nPiece: whole\n');
  held('agent-swarm: implementer\nagent-swarm: reviewer\n');
  held('Please\nagent-swarm: reviewer\n');
  held('agent-swarm: reviewerx\n');
});

test('R2 catch: a review file review-step-8a.md with text lifts it; an empty one, or another step\'s, does not; ids compare lower case', () => {
  const planText = pieces('8a', ['impl', 'review']);
  const dec = (name, text) => runCase({ files: { 'PLAN.md': planText, ...(name ? { [name]: text } : {}) } }).decision;
  assert.equal(dec('review-step-8a.md', 'verdict: ok'), 'pass');
  assert.equal(dec('review-step-8a.md', ''), 'R2');
  assert.equal(dec('review-step-8a.md', ' \n\t\r\n '), 'R2');
  assert.equal(dec('review-step-8.md', 'x'), 'R2');
  assert.equal(dec('review-step-8A.md', 'x'), 'pass');
  for (const n of ['r2b', 'r2p']) caseOk(byId(n));
});

test('R2 catch: one piece for another session, the session\'s own pieces (me and its forms), an empty or template Who, no piece table', () => {
  const dec = (planText) => runCase({ files: { 'PLAN.md': planText } }).decision;
  assert.equal(dec(pieces('8a', ['impl', 'me'])), 'pass');
  assert.equal(dec(pieces('8a', ['me', '**Me**', 'I, the lead', '`holder`', 'this session', 'myself (sonnet)', '<me, or the role of a session>', ''])), 'pass');
  assert.equal(dec(pieces('8a', ['mentor', 'impl'])), 'R2');
  assert.equal(dec(pieces('8a', ['implementer', 'impl'])), 'R2');
  assert.equal(dec(pieces('8a', ['me, or a reviewer', 'impl', 'review'])), 'R2');
  assert.equal(dec(`${PLAN_OK}\n## Step 8a, in work: n\n\nwords\n`), 'pass');
  assert.equal(dec(pieces('8a', ['<me, or the role of a session>', '<me, or the role of a session>'])), 'pass');
  for (const n of ['r2e', 'r2g', 'r2j', 'r2k']) caseOk(byId(n));
});

test('R2 catch: the step ids `8a`, `3.1`, `12.` and a `###` heading are read; the block of step-8a.md counts; the first held step by natural order is named', () => {
  const id = (heading) => {
    const planText = `${PLAN_OK}\n${heading}\n\n${PIECE_HEAD}\n${pieceRow(1, 'impl')}\n${pieceRow(2, 'review')}\n`;
    const r = runCase({ files: { 'PLAN.md': planText } });
    return r.decision === 'R2' ? /step (\S+) of /.exec(r.reason)[1] : r.decision;
  };
  assert.equal(id('## Step 8a, in work: the three edits'), '8a');
  assert.equal(id('### Step 3.1 in work'), '3.1');
  assert.equal(id('## Step 12. in work'), '12');
  assert.equal(id('#### Step 3 in work'), 'pass');
  assert.equal(id('## Step three in work'), 'pass');
  assert.equal(id('## Step 3, done'), 'pass');
  caseOk(byId('r2m'));
  const two = ['impl', 'review'];
  const files = (reviews = []) => ({
    'PLAN.md': `${PLAN_OK}\n${blockOf('10', [pieceRow(1, two[0]), pieceRow(2, two[1])])}`,
    'step-9.md': blockOf('9', [pieceRow(1, two[0]), pieceRow(2, two[1])]),
    'step-8a.md': blockOf('8a', [pieceRow(1, two[0]), pieceRow(2, two[1])]),
    ...Object.fromEntries(reviews.map((n) => [`review-step-${n}.md`, 'ok'])),
  });
  const first = (reviews) => { const r = runCase({ files: files(reviews) }); return r.decision === 'R2' ? /step (\S+) of /.exec(r.reason)[1] : r.decision; };
  assert.equal(first([]), '8a');
  assert.equal(first(['8a']), '9');
  assert.equal(first(['8a', '9']), '10');
  assert.equal(first(['8a', '9', '10']), 'pass');
});

test('the decision order is R1, then R2: a plan with no filled Steps row is refused with R1 whatever its blocks; a filled one with a held step with R2', () => {
  assert.equal(runCase({ files: { 'PLAN.md': '# nothing' } }).decision, 'R1');
  assert.equal(runCase({ files: { 'PLAN.md': pieces('8a', ['impl', 'review']) } }).decision, 'R2');
  assert.equal(runCase({ files: { 'PLAN.md': `# nothing\n\n## Steps\n\nwords\n\n${blockOf('8a', three('impl'))}` } }).decision, 'R1');
  assert.equal(runCase({ files: { 'PLAN.md': deliverPlanOf({ blocks: [blockOf('7', [pieceRow(1, 'a'), pieceRow(2, 'b')])] }) } }).decision, 'R2');
});

// ---- the templates (section 1) and the placeholder lines ---------------------------------------------------------------

test('the two templates of this folder are the two files of section 1 of the install spec, byte for byte, with LF line ends', () => {
  assert.equal(SPEC_TEMPLATE, SPEC_TEMPLATE_WANTED);
  assert.equal(TEMPLATE, PLAN_TEMPLATE_WANTED);
  assert.ok(!TEMPLATE.includes('\r') && !SPEC_TEMPLATE.includes('\r'));
});

test('the placeholder lines are the lines with < and > of the two templates (spec lines 1, 9, 13, 19, 25, 29; plan lines 1, 4, 10, 12, 14, 15, 16, 20, 24); the Holder lines are not', () => {
  const set = unfilledSet();
  for (const l of [
    '# <the work, in one line>', '## Step <n>, in work: <name>', '# <the thing the step produces, in one line>',
    '| 1 | <input> -> <current behavior> -> <reader or caller> | <the unit (the item, what reads it, what uses it) in its target state> | <the run that shows it> | outline |',
    'Asked: <his words> [<seq>]',
    '| B1 | <what is delivered, and where> | <the command, run or reader> | <the result that passes> |',
    '- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]',
    'To think through: <what he asked the session to work out for this step> [<seq>]',
    '<The order of the work. Material: <path>, <what it holds>.>',
    'Path: <the goal> > <its part> > <the unit of this step> > <the file in hand>',
    '| 1 | <me, or the role of one session> | <path> | <a bar id, or the check> | waits for <what> |',
  ]) assert.ok(set.has(l), l);
  assert.ok(![...set].some((l) => l.startsWith('Holder:')));
  const numbers = (t) => t.split('\n').flatMap((l, i) => (l.includes('<') && l.includes('>') ? [i + 1] : []));
  assert.deepEqual(numbers(SPEC_TEMPLATE), [1, 9, 13, 19, 25, 29]);
  assert.deepEqual(numbers(TEMPLATE), [1, 4, 10, 12, 14, 15, 16, 20, 24]);
  const expected = [TEMPLATE, SPEC_TEMPLATE].flatMap((t) => t.split('\n')).filter((l) => l.includes('<') && l.includes('>')).map((l) => l.trim());
  assert.deepEqual([...set].sort(), [...new Set(expected)].sort());
});

test('a cell is filled when it has text that is not <...>, after * and backticks are removed (through the Steps rows)', () => {
  const row = (cell) => stepRowsOf(`## Steps\n\n| # | Reason | Step | Proved by | State |\n|---|---|---|---|---|\n| 1 | a -> b -> c | ${cell} | B1 | outline |\n`.split('\n')).rows.length;
  for (const c of ['x', '**x**', '`x`', 'a <b> c', '<a', 'a>']) assert.equal(row(c), 1, c);
  for (const c of ['', '  ', '<x>', '**<x y>**', '`<x>`', '**', '``']) assert.equal(row(c), 0, c);
});

// ---- the checks of a write: K1 to K10 and P4 (writeItems) --------------------------------------------------------------

const SAMPLE_SPEC = fixture('sample-spec.txt');
const SAMPLE_PLAN = fixture('sample-plan.txt');
const specItems = (text, opts) => writeItems('spec', text, opts);
const planItems = (text, opts) => writeItems('plan', text, opts);
const codeOf = (g) => g.key;
const ofKey = (items, key) => items.filter((g) => g.key === key);
/** The items without their `file` field: a test of a behaviour that stays leaves the name of the spec file out. */
const bare = (items) => items.map(({ file, ...rest }) => rest);
const specKey = (text, key, opts) => bare(ofKey(specItems(text, opts), key));
/** `text` with the lines `add` inserted after its first line that starts with `prefix`. */
function addAfter(text, prefix, ...add) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.startsWith(prefix));
  assert.ok(i >= 0, `no line starts with ${prefix}`);
  lines.splice(i + 1, 0, ...add);
  return lines.join('\n');
}
/** The 1-based number of the first line of `text` that includes `part`. */
function lineOf(text, part) {
  const i = text.split('\n').findIndex((l) => l.includes(part));
  assert.ok(i >= 0, `no line includes ${part}`);
  return i + 1;
}
/** The 1-based number of the last line of `text` that is `line` or starts with it: the line a test appended. */
function lastLineOf(text, line) {
  const i = text.split('\n').findLastIndex((l) => l.startsWith(line));
  assert.ok(i >= 0, `no line starts with ${line}`);
  return i + 1;
}
const IN_SPEC = '## What it is'; // the line of SAMPLE_SPEC after which a test adds a line of text
const IN_PLAN = 'The command first'; // the line of SAMPLE_PLAN after which a test adds a line of text
const NOT_A_FIELD = (h) => `"${h}" is not a field. Its lines go into a field, or leave.`;
const NO_ROW = (id) => `step ${id} has no row in PLAN.md. The spec of a finished step is deleted.`;

const ALL_SERVED = [['8a', 'two', 'B1, B2', 'outline'], ['9', 'three', 'B3a', 'outline']];
const planWith = (steps, blocks = []) => planOf({ steps, blocks });
const WHO_TEXT = 'Who stands for several sessions: one row per session.';

const WRITES = [
  { n: 'p4a', kind: 'plan', text: planWith(STEPS, [blockOf('8a', [pieceRow(1, '3 helpers')])]), codes: ['P4'], texts: [WHO_TEXT] },
  { n: 'p4b', kind: 'plan', text: planWith(STEPS, [blockOf('8a', [pieceRow(1, 'helpers'), pieceRow(2, 'test writers'), pieceRow(3, '2 reviewers'), pieceRow(4, 'leads')])]), codes: ['P4', 'P4', 'P4', 'P4'] },
  { n: 'p4c', kind: 'plan', text: planWith(STEPS, [blockOf('8a', [pieceRow(1, 'helper'), pieceRow(2, 'lead'), pieceRow(3, 'reviewer-1'), pieceRow(4, 'implementer (sonnet)')])]), codes: [] },
  { n: 'p4d', kind: 'plan', text: planWith(STEPS, [blockOf('8a', ['helper x 5', 'helper × 3', '4 x implementer', 'helper x2', 'helper 2', 'xhigh', 'implementer, xhigh'].map((w, i) => pieceRow(i + 1, w)))]), codes: ['P4', 'P4', 'P4', 'P4'] },
  { n: 'p4f', kind: 'step', text: blockOf('7', [pieceRow(1, '3 helpers')]), codes: ['P4'] },
  { n: 'p4g', kind: 'step', text: blockOf('7', [pieceRow(1, 'helper'), pieceRow(2, 'reviewer')]), codes: [] },
];
const writeById = (n) => WRITES.find((x) => x.n === n);
const itemsOf = (n) => writeItems(writeById(n).kind, writeById(n).text);
const codesOf = (n) => itemsOf(n).map(codeOf);
const who = (w) => p4Items(blockOf('8a', [pieceRow(1, w)]).split('\n')).map(codeOf);

test('the write cases of P4 (plan and step files) give their keys and texts, and the builders of this file give no K item', () => {
  const failed = [];
  for (const x of WRITES) {
    const items = writeItems(x.kind, x.text);
    const ok = JSON.stringify(items.map(codeOf)) === JSON.stringify(x.codes) && (x.texts ?? []).every((t) => items.some((g) => g.text === t));
    if (!ok) failed.push(`${x.n}: ${JSON.stringify(items.map((g) => g.text))}`);
  }
  assert.deepEqual(failed, []);
  assert.equal(WRITES.length, 6);
});

test('form, not content: a plan with | 1 | x | B1 | outline |, the unfilled templates and a spec of one line give no item; an unknown kind throws', () => {
  assert.deepEqual(writeItems('plan', PLAN_OK), []);
  assert.deepEqual(writeItems('plan', TEMPLATE), []);
  assert.deepEqual(writeItems('spec', SPEC_TEMPLATE), []);
  assert.deepEqual(writeItems('spec', '# s\n'), []);
  assert.throws(() => writeItems('review', ''), /unknown kind/);
});

test('the sample pair (one step, the fields at level 2, the plan header of the new template) gives no item, read as the spec file SPEC-1.md beside the plan and as the plan with its spec file', () => {
  assert.deepEqual(specItems(SAMPLE_SPEC), []);
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '1', other: SAMPLE_PLAN }), []);
  assert.deepEqual(planItems(SAMPLE_PLAN), []);
  assert.deepEqual(planItems(SAMPLE_PLAN, { specs: ['1'] }), []);
});

test('K1 catch: a time or a date in a line of the spec or of the plan is one item with the line number; the 13th line is a count', () => {
  const text = (lines) => `a date or a time in ${lines.length} line(s): ${lines.join(', ')}. A line says what holds now, not when it was said or done.`;
  for (const when of ['10:53', '9:05', '09:5x', '2026-12-10', '12-10']) {
    const spec = addAfter(SAMPLE_SPEC, IN_SPEC, `It stood at ${when} and held.`);
    assert.deepEqual(specKey(spec, 'K1'), [{ key: 'K1', text: text([lineOf(spec, when)]) }], `spec ${when}`);
    const plan = addAfter(SAMPLE_PLAN, IN_PLAN, `It stood at ${when} and held.`);
    assert.deepEqual(planItems(plan), [{ file: 'PLAN.md', key: 'K1', text: text([lineOf(plan, when)]) }], `plan ${when}`);
  }
  const many = addAfter(SAMPLE_SPEC, IN_SPEC, ...Array.from({ length: 13 }, (_, i) => `at 10:5${i % 10}`));
  const first = lineOf(many, 'at 10:50');
  const twelve = Array.from({ length: 12 }, (_, i) => first + i).join(', ');
  assert.deepEqual(specKey(many, 'K1'), [{ key: 'K1', text: `a date or a time in 13 line(s): ${twelve} and 1 more. A line says what holds now, not when it was said or done.` }]);
});

test('K1 catch: a time in backticks, the Holder: line, a fenced line, [10143, 10326], B1.2 and 1ca2a89 give no K1 item', () => {
  const quiet = ['A run took `10:53` and `2026-12-10`.', 'Holder: s, since 10:53, 2026-12-10.', '```', 'at 10:53 on 2026-12-10', '```', '[10143, 10326]', 'B1.2', '1ca2a89', '~~~', '9:05', '~~~'];
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, IN_SPEC, ...quiet), 'K1'), []);
  assert.deepEqual(planItems(addAfter(SAMPLE_PLAN, IN_PLAN, ...quiet)), []);
  // a line that starts `Holder:` is the exception: the same words in a line that does not start so are caught
  assert.deepEqual(ofKey(specItems(addAfter(SAMPLE_SPEC, IN_SPEC, ' Holder: s, since 10:53.')), 'K1').map(codeOf), ['K1']);
});

test('K2 catch, the fields: the five names at level 2, in another order and repeated, give no K2 item; the same names at level 3 are items with today\'s text', () => {
  const fields = ['What it is', 'Requirements', 'Methods', 'Bars', 'Open'];
  const shuffled = `# t\n\n${[...fields].reverse().map((f) => `## ${f}\n\nx\n`).join('\n')}\n## Bars\n\nx\n`;
  assert.deepEqual(specKey(shuffled, 'K2'), []);
  for (const f of fields) {
    const s = `# t\n\n### ${f}\n\nx\n`;
    assert.deepEqual(specKey(s, 'K2'), [{ key: 'K2', line: 3, text: NOT_A_FIELD(`### ${f}`) }], f);
  }
  assert.deepEqual(specKey(SAMPLE_SPEC, 'K2'), []);
});

test('K2 catch: a heading of level 2 to 6 that is not a field, `## Across steps` and a step heading with no id or no name included, is one item with its line and today\'s text', () => {
  const spec = (head) => `${SAMPLE_SPEC}\n${head}\n\n- x\n`;
  for (const head of ['## Done, in use', '### Requirement', '#### Notes', '##### Deep', '###### Deeper', '## Across steps', '### Across steps', '## Step one', '## Step 3:', '## Step 3:x', '### Step 3: x', '## What it is not', '## Requirements and more']) {
    const s = spec(head);
    assert.deepEqual(specKey(s, 'K2'), [{ key: 'K2', line: lastLineOf(s, head), text: NOT_A_FIELD(head) }], head);
  }
  // The line under the heading is no list line: under a heading of level 3 it stands in the rules section, where a list line is a rule (K13).
  const plan = (head) => `${SAMPLE_PLAN}\n${head}\n\nx\n`;
  for (const head of ['## Later', '### Notes', '### Step 1, in work: a block at level 3', '## Step 4, done', '## Deliver', '#### Waits for you']) {
    const p = plan(head);
    assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K2', line: lastLineOf(p, head), text: NOT_A_FIELD(head) }], head);
  }
});

test('K2 catch, a step heading: `## Step <id>: <name>` gives the text of a spec that holds one step, with the id of the heading, the marks, one space and the trimmed text', () => {
  const stepText = (h, id) => `"${h}": a spec holds one step. The lines of another step go into its own SPEC-${id}.md.`;
  const spec = (head) => `${SAMPLE_SPEC}\n${head}\n\n- x\n`;
  for (const [head, id] of [['## Step 2: another step', '2'], ['## Step 2a: x', '2a'], ['## Step 3.1: x', '3.1'], ['## Step 12: Name, with a comma', '12']]) {
    const s = spec(head);
    assert.deepEqual(specKey(s, 'K2'), [{ key: 'K2', line: lastLineOf(s, head), text: stepText(head, id) }], head);
  }
  for (const head of ['## Step 2: x  ', '##  Step 2: x', '##\tStep 2: x ']) {
    const s = spec(head);
    assert.deepEqual(specKey(s, 'K2'), [{ key: 'K2', line: lastLineOf(s, head), text: stepText('## Step 2: x', '2') }], JSON.stringify(head));
  }
});

test('K2 catch, the id of the file: a step heading with the file\'s own id (compared as K6 compares) gets today\'s text; another id gets the text of a step heading', () => {
  const spec = `${SAMPLE_SPEC}\n## Step 1: x\n\n- x\n`;
  const own = [{ key: 'K2', line: lastLineOf(spec, '## Step 1: x'), text: NOT_A_FIELD('## Step 1: x') }];
  assert.deepEqual(specKey(spec, 'K2', { id: '1' }), own);
  assert.deepEqual(specKey(spec, 'K2', { id: '2' }), [{ key: 'K2', line: lastLineOf(spec, '## Step 1: x'), text: '"## Step 1: x": a spec holds one step. The lines of another step go into its own SPEC-1.md.' }]);
  const upper = `${SAMPLE_SPEC}\n## Step 2A: x\n\n- x\n`;
  assert.deepEqual(specKey(upper, 'K2', { id: '2a' }), [{ key: 'K2', line: lastLineOf(upper, '## Step 2A: x'), text: NOT_A_FIELD('## Step 2A: x') }], 'letter case is set aside');
  const dotted = `${SAMPLE_SPEC}\n## Step 2.: x\n\n- x\n`;
  assert.deepEqual(specKey(dotted, 'K2', { id: '2' }), [{ key: 'K2', line: lastLineOf(dotted, '## Step 2.: x'), text: NOT_A_FIELD('## Step 2.: x') }], 'one dot at the end is cut');
  const prefix = `${SAMPLE_SPEC}\n## Step 10: x\n\n- x\n`;
  assert.deepEqual(specKey(prefix, 'K2', { id: '1' }).map((g) => g.text), ['"## Step 10: x": a spec holds one step. The lines of another step go into its own SPEC-10.md.'], 'Step 10 is not step 1');
});

test('K2 catch, quiet: a level-1 heading, a second level-1 title, a heading in a fence and the placeholder headings of the template give no K2 item', () => {
  const quiet = `${SAMPLE_SPEC}\n# Another title\n\n\`\`\`\n## Later\n### Notes\n## Step 2: x\n\`\`\`\n\n~~~\n## Later\n~~~\n`;
  assert.deepEqual(specKey(quiet, 'K2'), []);
  assert.deepEqual(specKey(SPEC_TEMPLATE, 'K2'), []);
  assert.deepEqual(specKey('# One\n\nx\n\n# Two\n\n## Open\n\nx\n', 'K2'), []);
  const planQuiet = `${SAMPLE_PLAN}\n## Step 2, in work\n\nPath: the goal > its part > the unit > the file\n\n## Step 3, in work: x\n\nPath: the goal > its part > the unit > the file\n\n# Another title\n\n~~~\n## Later\n### Notes\n~~~\n`;
  // The plan's own K6 item is read with no other file (section 8a): the blocks of steps 2 and 3 have no row, so K6 is the item of the plan here.
  assert.deepEqual(planItems(planQuiet).map(codeOf).filter((k) => k !== 'K6'), [], 'no K2 and no other item on a plan with such headings');
  assert.ok(planItems(planQuiet).map(codeOf).includes('K6'), 'control: a block with no row is the plan\'s own K6 item, read with no other file');
});

test('K3 catch: a table whose header is not one of the file\'s template headers is one item at the header\'s line, with the columns no template table of the file has', () => {
  const lead = 'a table that is not the template\'s';
  const spec = (table) => `${SAMPLE_SPEC}\n${table}\n`;
  const withState = '| # | Deliverable | Checked by | Passes when | State |\n|---|---|---|---|---|\n| B3 | x | y | z | done |';
  let s = spec(withState);
  assert.deepEqual(specKey(s, 'K3'), [{ key: 'K3', line: lineOf(s, '| Passes when | State |'), text: `${lead}; its columns: state.` }]);
  const installed = '| what is installed | since | it is wrong when |\n|---|---|---|\n| a | b | c |';
  s = spec(installed);
  assert.deepEqual(specKey(s, 'K3'), [{ key: 'K3', line: lineOf(s, '| what is installed |'), text: `${lead}; its columns: what is installed, since, it is wrong when.` }]);
  const fewer = '| # | Deliverable | Checked by |\n|---|---|---|\n| B3 | x | y |';
  s = spec(fewer);
  assert.deepEqual(specKey(s, 'K3'), [{ key: 'K3', line: lastLineOf(s, '| # | Deliverable | Checked by |'), text: `${lead}.` }], 'the cells are cells of a template table: no columns part');
  const plan = (table) => `${SAMPLE_PLAN}\n${table}\n`;
  let p = plan('| # | Reason | Step | Proved by | Note | State |\n|---|---|---|---|---|---|\n| 4 | a -> b -> c | x | y | n | outline |');
  assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K3', line: lineOf(p, '| Proved by | Note | State |'), text: `${lead}; its columns: note.` }]);
  p = plan('| # | Deliverable | State |\n|---|---|---|\n| B1 | x | y |');
  assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K3', line: lineOf(p, '| # | Deliverable | State |'), text: `${lead}; its columns: deliverable.` }], 'Deliverable is a cell of the spec\'s template, not of the plan\'s');
  p = plan('| Piece | Who | Produces | Shown done by | Passes wrongly if | State |\n|---|---|---|---|---|---|\n| 1 | me | f | B1 | x | waiting |');
  assert.deepEqual(planItems(p).map(codeOf), ['K3'], 'a six-column pieces table is not the template\'s, and its rows are not read for K5');
  assert.match(planItems(p)[0].text, /its columns: passes wrongly if\.$/);
});

test('K3 catch: the four template headers in other case and spacing give no K3 item', () => {
  const spec = SAMPLE_SPEC
    .replace('| # | What it does | Why it holds | Where it stops | Meets |', '|#|WHAT IT DOES|Why it holds|  Where it stops  |meets|')
    .replace('| # | Deliverable | Checked by | Passes when |', '|  #  |deliverable|CHECKED BY|passes when|');
  const plan = SAMPLE_PLAN
    .replace('| # | Reason | Step | Proved by | State |', '|#|REASON|Step|PROVED BY|STATE|')
    .replace('| Piece | Who | Produces | Shown done by | State |', '|PIECE|who|PRODUCES|shown DONE by|state|');
  assert.notEqual(spec, SAMPLE_SPEC);
  assert.notEqual(plan, SAMPLE_PLAN);
  assert.deepEqual(specKey(spec, 'K3'), []);
  assert.deepEqual(planItems(plan), []);
});

test('K4 catch: a table cell of 201 chars is an item that lists its line and length, 8 at most; a cell of 200 chars is not', () => {
  const lead = (n, list) => `${n} cell(s) over 200 chars: ${list}. One statement per cell.`;
  const cellOf = (n) => `| M3 | ${'a'.repeat(n)} | b | c | R1 |`;
  const at200 = addAfter(SAMPLE_SPEC, '| M2 ', cellOf(200));
  assert.deepEqual(specKey(at200, 'K4'), []);
  const at201 = addAfter(SAMPLE_SPEC, '| M2 ', cellOf(201));
  assert.deepEqual(specKey(at201, 'K4'), [{ key: 'K4', text: lead(1, `line ${lineOf(at201, 'M3')} (201)`) }]);
  const rows = Array.from({ length: 10 }, (_, i) => `| B${i + 3} | x | y | ${'z'.repeat(201 + i)} |`);
  const ten = addAfter(SAMPLE_SPEC, '| B2 ', ...rows);
  const first = lineOf(ten, '| B3 |');
  const shown = Array.from({ length: 8 }, (_, i) => `line ${first + i} (${201 + i})`).join(', ');
  assert.deepEqual(specKey(ten, 'K4'), [{ key: 'K4', text: lead(10, `${shown} and 2 more`) }]);
  const plan = addAfter(SAMPLE_PLAN, '| 3 |', `| 4 | a -> b -> c | ${'s'.repeat(201)} | y | outline |`);
  assert.deepEqual(planItems(plan), [{ file: 'PLAN.md', key: 'K4', text: lead(1, `line ${lineOf(plan, '| 4 |')} (201)`) }], 'a plan cell of 201 chars');
});

const STATE_OF_STEP = (s) => `the state "${s}" is not \`outline\`, \`in work\` or \`waits for <what>\`. A finished step has no row: delete its row, its block and its spec.`;
const withStepState = (s) => SAMPLE_PLAN.replace('| The tests, run | outline |', `| The tests, run | ${s} |`);

test('K5 catch, Steps: a State cell that is not outline, in work or waits for <text> is an item with its row\'s line; its text names the state, cut at 40 chars, and ends `its block and its spec.`', () => {
  for (const s of ['done', 'outline. (mine) no failure named', '', 'Outline', 'waits for', 'x'.repeat(45)]) {
    const p = withStepState(s);
    assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K5', line: lineOf(p, '| 3 |'), text: STATE_OF_STEP(s.slice(0, 40)) }], JSON.stringify(s));
  }
  const exact = withStepState('y'.repeat(40));
  assert.equal(planItems(exact)[0].text, STATE_OF_STEP('y'.repeat(40)), 'a state of 40 chars is not cut');
  const dated = withStepState('done, in use since 12-10');
  assert.deepEqual(planItems(dated).map(codeOf), ['K1', 'K5'], 'the date is a K1 item too');
  for (const s of ['outline', 'in work', 'waits for a reason he has seen']) assert.deepEqual(planItems(withStepState(s)), [], s);
});

test('K5 catch, pieces: a State cell that is not waits for <text>, in work, runs: <id> or passed is an item; a Steps table that is not the template\'s is not read', () => {
  const pieceText = (s) => `the state "${s}" is not \`waits for <what>\`, \`in work\`, \`runs: <agent id>\` or \`passed\`.`;
  const withState = (s) => SAMPLE_PLAN.replace('| B2 | waits for piece 1 |', `| B2 | ${s} |`);
  for (const s of ['waiting', 'returned', 'done', 'passed.', 'runs:']) {
    const p = withState(s);
    assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K5', line: lineOf(p, '| 2 | me |'), text: pieceText(s) }], s);
  }
  for (const s of ['waits for piece 1', 'in work', 'runs: agent-1a2b', 'passed']) assert.deepEqual(planItems(withState(s)), [], s);
  const other = SAMPLE_PLAN.replace('| # | Reason | Step | Proved by | State |', '| # | Reason | Step | Proved by | Note | State |').replace('| outline |', '| n | done |');
  assert.deepEqual(planItems(other).map(codeOf).filter((k) => k !== 'K6'), ['K3'], 'the table with another header is a K3 item and its rows are not read for K5 (the plan\'s own K6 item is no part of this test)');
  assert.deepEqual(specKey(SAMPLE_SPEC, 'K5'), [], 'K5 reads the plan: the last cells of the spec\'s tables (R1, B1, ...) are no states');
});

test('K5 catch, pieces: the State of a piece is cut at 40 chars in the text of the item; a state of 40 chars is not cut', () => {
  const pieceText = (s) => `the state "${s}" is not \`waits for <what>\`, \`in work\`, \`runs: <agent id>\` or \`passed\`.`;
  const withState = (s) => SAMPLE_PLAN.replace('| B2 | waits for piece 1 |', `| B2 | ${s} |`);
  for (const s of ['p'.repeat(40), 'p'.repeat(41), `${'q'.repeat(39)}r${'s'.repeat(10)}`]) {
    const p = withState(s);
    assert.deepEqual(planItems(p), [{ file: 'PLAN.md', key: 'K5', line: lineOf(p, '| 2 | me |'), text: pieceText(s.slice(0, 40)) }], `${s.length} chars`);
  }
});

test('a step file that holds a time, a heading that is not a field, a wide table, a long text and a want with no seq gives no item; a clean block gives no item; the step file is read for P4', () => {
  const junk = `# t\n\nat 10:53 on 2026-12-10\n\n## Later\n\n| a | b |\n|---|---|\n| ${'c'.repeat(300)} | d |\n\n- R1. a want with no seq\n\n${'x'.repeat(11000)}\n\n${blockOf('7', [pieceRow(1, 'helper'), pieceRow(2, 'reviewer')])}`;
  assert.deepEqual(writeItems('step', junk), []);
  assert.deepEqual(writeItems('step', blockOf('8a', [pieceRow(1, 'helper'), pieceRow(2, 'reviewer')])), []);
  assert.deepEqual(writeItems('step', blockOf('7', [pieceRow(1, '3 helpers')])).map(codeOf), ['P4'], 'control: a Who that stands for several sessions is an item');
});

test('K6 catch, a spec file: a spec file whose id has no row in the Steps table of the plan is one item with the file and no line; a row of the Steps table is a row whatever its state, in upper or lower case', () => {
  const item = (id) => [{ file: `SPEC-${id}.md`, key: 'K6', text: NO_ROW(id) }];
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '4', other: SAMPLE_PLAN }), item('4'));
  assert.ok(!('line' in specItems(SAMPLE_SPEC, { id: '4', other: SAMPLE_PLAN })[0]));
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '1', other: SAMPLE_PLAN }), [], 'row 1 stands');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '3', other: SAMPLE_PLAN }), [], 'row 3 is outline: it stands');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '10', other: SAMPLE_PLAN }), item('10'), 'step 10 is not step 1');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '1.5', other: SAMPLE_PLAN }), item('1.5'), 'step 1.5 is not step 1');
  const lettered = planWith([['2a', 'x', 'B1', 'outline'], ['3.', 'y', 'B1', 'outline'], ['4', 'z', 'B1', 'outline']]);
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '2A', other: lettered }), [], 'SPEC-2A.md beside a row 2a: the same step');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '2a', other: lettered }), []);
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '3', other: lettered }), [], 'a row `3.` is step 3');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '4.', other: lettered }), [], 'SPEC-4..md: one dot at the end is cut');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '2', other: lettered }), item('2'), 'the row 2a is not step 2');
});

test('K6 catch, what is read: with no other file, no id or no plan text no K6 item is given; a write of a spec file gives its own K6 item alone, not the plan\'s', () => {
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '4' }), []);
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '4', other: null }), []);
  assert.deepEqual(specItems(SAMPLE_SPEC, { other: SAMPLE_PLAN }), [], 'no id');
  const noRow3 = SAMPLE_PLAN.replace(/^\| 3 \| .*\n/m, '');
  const block3 = `${noRow3}\n## Step 3, in work: x\n`;
  assert.ok(planItems(block3).some((g) => g.key === 'K6'), 'control: the plan itself gives the item of the block with no row');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '1', other: block3 }), [], 'a block of the plan with no row is the plan\'s item, given at a write of the plan');
  const outline = SAMPLE_PLAN.replace('| A test on a spec and a plan with two steps | in work |', '| A test on a spec and a plan with two steps | outline |');
  assert.deepEqual(specItems(SAMPLE_SPEC, { id: '1', other: outline }), [], 'the plan\'s item of a block whose row is outline is given at a write of the plan');
});

test('K6 catch, the plan: its own K6 items are read with no other file; the K6 items of the spec files beside it follow, in the order of their ids, with the file and no line', () => {
  const noRow3 = SAMPLE_PLAN.replace(/^\| 3 \| .*\n/m, '');
  const block3 = `${noRow3}\n## Step 3, in work: x\n\nPath: the goal > its part > the unit > the file\n`;
  const own = { file: 'PLAN.md', key: 'K6', line: lastLineOf(block3, '## Step 3, in work'), text: 'the block of step 3 stands, and the Steps table has no row 3.' };
  assert.deepEqual(planItems(block3), [own], 'with no specs given: the plan\'s own item');
  assert.deepEqual(planItems(block3, { specs: [] }), [own]);
  const specItem = (id) => ({ file: `SPEC-${id}.md`, key: 'K6', text: NO_ROW(id) });
  assert.deepEqual(planItems(block3, { specs: ['10', '1', '4', '2'] }), [own, specItem('4'), specItem('10')], 'step 4 before step 10; rows 1 and 2 stand');
  assert.deepEqual(planItems(SAMPLE_PLAN, { specs: ['9', '3a', '1'] }), [specItem('3a'), specItem('9')]);
  const outline = SAMPLE_PLAN.replace('| A test on a spec and a plan with two steps | in work |', '| A test on a spec and a plan with two steps | outline |');
  const b = { file: 'PLAN.md', key: 'K6', line: lineOf(outline, '## Step 1, in work'), text: 'the block of step 1 stands, and its row is `outline`.' };
  assert.deepEqual(planItems(outline), [b]);
  assert.deepEqual(planItems(SAMPLE_PLAN.replace(/^\| 1 \| .*\n/m, '')).map((g) => [g.file, g.key, g.text]), [['PLAN.md', 'K6', 'the block of step 1 stands, and the Steps table has no row 1.']]);
  const states = (s) => SAMPLE_PLAN.replace('| A test on a spec and a plan with two steps | in work |', `| A test on a spec and a plan with two steps | ${s} |`);
  for (const s of ['waits for a reason', 'done']) assert.deepEqual(planItems(states(s)).map(codeOf).filter((k) => k === 'K6'), [], s);
  assert.deepEqual(planItems(states('done')).map(codeOf), ['K5']);
  const level3 = SAMPLE_PLAN.replace('## Step 1, in work:', '### Step 1, in work:').replace('| A test on a spec and a plan with two steps | in work |', '| A test on a spec and a plan with two steps | outline |');
  assert.deepEqual(planItems(level3).map(codeOf).filter((k) => k === 'K6'), [], 'a block at level 3 is not a block of K6');
});

test('K7 catch: a - R<n>. line that ends with no [seq] list and holds no (mine is one item with the first 12 ids', () => {
  const text = (ids) => `${ids} name no message of his ([seq]) and are not marked (mine).`;
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, '- R4.', '- R3. A want, because the thing fails without it.'), 'K7'), [{ key: 'K7', text: text('R3') }]);
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, '- R4.', '- R5. A want [10143] and more.'), 'K7'), [{ key: 'K7', text: text('R5') }], 'a seq list that is not at the end');
  const many = addAfter(SAMPLE_SPEC, '- R4.', ...Array.from({ length: 13 }, (_, i) => `- R${i + 10}. A want, because the thing fails without it.`));
  assert.deepEqual(specKey(many, 'K7').map((g) => g.text), [text('R10, R11, R12, R13, R14, R15, R16, R17, R18, R19, R20, R21 and 1 more')]);
});

test('K7 catch: a - A<n>. line is no longer read: with no seq and no (mine) it gives no K7 item and no id', () => {
  const spec = addAfter(SAMPLE_SPEC, '- R4.', '- A3. A want about a few steps.', '- A4. Another want. [10143');
  assert.deepEqual(specKey(spec, 'K7'), []);
  assert.deepEqual(specIds(spec), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, '- R4.', '- R5. A want, because the thing fails without it.'), 'K7').map((g) => g.key), ['K7'], 'control: the same line as an R line is an item');
});

test('K7 catch: a want that ends [10143] or [10143, 10326], or holds (mine) or (mine, from his words on the checks), a fenced line, and the lines O<n> and M<n> give no K7 item', () => {
  const quiet = ['- R5. A want, because the thing fails without it. [10143]', '- R6. A want, because the thing fails without it. [10143, 10326]', '- R7. A want, because the thing fails without it. (mine)', '- R8. A want, because the thing fails without it. (mine, from his words on the checks)', '- R9. A want, because the thing fails without it. [10143,10326]  ', '```', '- R10. In a fence.', '```', '- O2. Not settled. Settled by: him.'];
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, '- R4.', ...quiet), 'K7'), []);
  assert.deepEqual(planItems(addAfter(SAMPLE_PLAN, IN_PLAN, '- R3. A want, because the thing fails without it.')), [], 'K7 reads the spec file, not the plan');
});

test('K8 catch: an id that stood in the last record of the file and is gone is one item; an added id, an id of another kind and no record are not', () => {
  const ids = specIds(SAMPLE_SPEC);
  assert.deepEqual(ids, ['R1', 'R2', 'R3', 'R4']);
  const without = (text, ...gone) => text.split('\n').filter((l) => !gone.some((id) => l.startsWith(`- ${id}.`))).join('\n');
  const text = (list) => `gone since the last write: ${list}. Put back what he did not withdraw and you did not merge.`;
  assert.deepEqual(specKey(without(SAMPLE_SPEC, 'R2'), 'K8', { ids }), [{ key: 'K8', text: text('R2') }]);
  assert.deepEqual(specItems(without(SAMPLE_SPEC, 'R2'), { id: '1', ids }).filter((g) => g.key === 'K8'), [{ file: 'SPEC-1.md', key: 'K8', text: text('R2') }], 'the item names its file');
  assert.deepEqual(specKey(without(SAMPLE_SPEC, 'R4', 'R1'), 'K8', { ids }), [{ key: 'K8', text: text('R1, R4') }], 'the ids in the order of the record');
  assert.deepEqual(specKey(SAMPLE_SPEC, 'K8', { ids }), [], 'no id gone');
  assert.deepEqual(specKey(without(SAMPLE_SPEC, 'R2'), 'K8'), [], 'no record: no K8');
  assert.deepEqual(specKey(without(SAMPLE_SPEC, 'R2'), 'K8', { ids: null }), []);
  assert.deepEqual(specKey(addAfter(SAMPLE_SPEC, '- R4.', '- R5. A new want. [10143]'), 'K8', { ids }), [], 'an id added');
  assert.deepEqual(specKey(without(SAMPLE_SPEC, 'O1'), 'K8', { ids }), [], 'O1 is not an id of K8');
  assert.deepEqual(specKey(SAMPLE_SPEC.split('\n').filter((l) => !l.startsWith('| M2 ')).join('\n'), 'K8', { ids }), [], 'M2 is not an id of K8');
  assert.deepEqual(planItems(SAMPLE_PLAN, { ids }), [], 'K8 reads the spec file, not the plan');
});

test('K9 catch: a spec file over 10,000 chars is one item with no line, with the text of T4; 10,000 is not, nor is anything between 6,001 and 10,000; the sections of a file are counted as one text', () => {
  const sized = (n) => SAMPLE_SPEC + 'a'.repeat(n - SAMPLE_SPEC.length);
  assert.equal(sized(10000).length, 10000);
  assert.deepEqual(specKey(sized(10000), 'K9'), []);
  for (const n of [6001, 8000, 9646]) assert.deepEqual(specKey(sized(n), 'K9'), [], `${n} chars: under the bound of 10,000`);
  const k9 = specItems(sized(10001)).filter((g) => g.key === 'K9');
  assert.deepEqual(k9, [{ key: 'K9', text: K9_SPEC(10001) }]);
  assert.ok(!('line' in k9[0]));
  const two = `# t\n\n## What it is\n\n${'a'.repeat(5500)}\n\n## Open\n\n${'b'.repeat(5500)}\n`;
  assert.deepEqual(specKey(two, 'K9').map((g) => g.text), [K9_SPEC(two.length)], 'two halves of 5,500 chars: the file is over the bound');
  assert.deepEqual(specKey(`# t\n\n## Step 1: x\n\n${'a'.repeat(7000)}\n## Step 2: y\n\n${'b'.repeat(3500)}\n`, 'K9').length, 1, 'no section is over the bound, the file is');
  assert.deepEqual(specItems(sized(10001), { id: '1' }).filter((g) => g.key === 'K9').map((g) => g.file), ['SPEC-1.md']);
});

test('K9 catch: the size is text.length, in UTF-16 units: 10,000 chars of two bytes are not over the bound, 10,001 units are, a pair of units counts as two', () => {
  const pad = (unit, n) => SAMPLE_SPEC + unit.repeat(n);
  const twoByte = pad('é', 10000 - SAMPLE_SPEC.length);
  assert.equal(twoByte.length, 10000);
  assert.ok(Buffer.byteLength(twoByte) > 10000);
  assert.deepEqual(specKey(twoByte, 'K9'), [], 'over 10,000 bytes, not over 10,000 chars');
  assert.deepEqual(specKey(`${twoByte}é`, 'K9').map((g) => g.text), [K9_SPEC(10001)]);
  const emoji = SAMPLE_SPEC + '😀'.repeat(Math.floor((10001 - SAMPLE_SPEC.length) / 2)) + 'a'.repeat((10001 - SAMPLE_SPEC.length) % 2);
  assert.equal(emoji.length, 10001);
  assert.deepEqual(specKey(emoji, 'K9').map((g) => g.text), [K9_SPEC(10001)], 'a count by code points would stay under the bound');
});

test('K9 catch: the plan over 10,000 chars is an item; 10,000 and 6,001 are not', () => {
  const sized = (n) => SAMPLE_PLAN + 'a'.repeat(n - SAMPLE_PLAN.length);
  assert.equal(sized(10000).length, 10000);
  assert.deepEqual(planItems(sized(10000)), []);
  assert.deepEqual(planItems(sized(10001)), [{ file: 'PLAN.md', key: 'K9', text: K9_PLAN(10001) }]);
  assert.deepEqual(planItems(sized(6001)), [], 'the bound of the plan is 10,000, not 6,000');
});

const K10_TEXT = (list) => `no method meets ${list}.`;
const k10 = (text, opts) => specKey(text, 'K10', opts);

test('K10 catch: the requirement ids that no row of a Methods table meets are one item with no line, in the order of the file', () => {
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2', 'R3'], meets: ['R1'] })), [{ key: 'K10', text: K10_TEXT('R2, R3') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R3', 'R1', 'R2'], meets: [] })), [{ key: 'K10', text: K10_TEXT('R3, R1, R2') }], 'file order, not number order');
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2'], meets: ['R1, R2'] })), []);
  const item = specItems(specOf({ reqs: ['R1', 'R2'], meets: ['R1'] }), { id: '1' }).filter((g) => g.key === 'K10');
  assert.deepEqual(item, [{ file: 'SPEC-1.md', key: 'K10', text: K10_TEXT('R2') }]);
  assert.ok(!('line' in item[0]));
  assert.deepEqual(specItems(specOf({ reqs: ['R1', 'R2'], meets: ['R1'] })).filter((g) => g.key === 'K10').map((g) => 'file' in g), [false], 'with no id the item has no file');
});

test('K10 catch: an id that stands twice stands once, at its first place; a want of the A kind is no requirement; a met id with no requirement line is no item', () => {
  const twice = '# t\n\n## Requirements\n\n- R2. a [1]\n- R1. b [1]\n- R2. c [1]\n- A1. d [1]\n\n## Methods\n\n' + `${METHODS_HEAD}\n| M1 | x | y | z | R9 |\n`;
  assert.deepEqual(k10(twice), [{ key: 'K10', text: K10_TEXT('R2, R1') }]);
  assert.deepEqual(k10('# t\n\n## Requirements\n\n- A1. a want [1]\n'), [], 'no requirement line, no item');
  assert.deepEqual(k10('# t\n\n## Open\n\n- O1. x. Settled by: him.\n'), []);
});

test('K10 catch: an id is matched as a full id: R1 is not met by R12 and R12 is not met by R1', () => {
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R12'], meets: ['R12'] })), [{ key: 'K10', text: K10_TEXT('R1') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R12'], meets: ['R1'] })), [{ key: 'K10', text: K10_TEXT('R12') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R10', 'R100'], meets: ['R10'] })), [{ key: 'K10', text: K10_TEXT('R1, R100') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R2'], meets: ['XR2, R2x, R20'] })), [{ key: 'K10', text: K10_TEXT('R2') }], 'R2 is not found inside XR2, R2x or R20');
});

test('K10 catch: a met id is a match of \\bR\\d+\\b in the last cell: a list meets its ids, a range R1-R3 meets R1 and R3 and not R2, other marks around an id do not matter', () => {
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2', 'R3'], meets: ['R1, R3'] })), [{ key: 'K10', text: K10_TEXT('R2') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2', 'R3'], meets: ['R1-R3'] })), [{ key: 'K10', text: K10_TEXT('R2') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2', 'R3'], meets: ['(R1); **R2**, R3.'] })), []);
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2'], meets: ['R1 and R2'] })), []);
});

test('K10 catch: the rows of two Methods tables are read together; a file with no Methods table meets no id', () => {
  const second = `\n## Methods again\n\n${METHODS_HEAD}\n| M9 | x | y | z | R3 |\n`;
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2', 'R3'], meets: ['R1'] }) + second), [{ key: 'K10', text: K10_TEXT('R2') }]);
  assert.deepEqual(k10('# t\n\n## Requirements\n\n- R1. a [1]\n- R2. b [1]\n'), [{ key: 'K10', text: K10_TEXT('R1, R2') }]);
  assert.deepEqual(k10(specOf({ reqs: ['R1'], meets: ['R1'] }).replace(METHODS_HEAD, '| # | What it does | Why it holds | Where it stops |\n|---|---|---|---|')), [{ key: 'K10', text: K10_TEXT('R1') }], 'a table with another header is no Methods table');
});

test('K10 catch: the header of the table is read as K3 reads it, in another case and spacing; a cell other than the last meets no id; a table of another header meets no id', () => {
  const head = '|#|WHAT IT DOES|Why it holds|  Where it stops  |meets|\n|---|---|---|---|---|';
  assert.deepEqual(k10(specOf({ reqs: ['R1', 'R2'], meets: ['R1'], head })), [{ key: 'K10', text: K10_TEXT('R2') }]);
  const wrongCells = specOf({ reqs: ['R1', 'R2'], meets: ['R1'] }).replace('| M1 | does | holds | stops | R1 |', '| M1 | R2 does | R2 holds | R2 stops | R1 |');
  assert.deepEqual(k10(wrongCells), [{ key: 'K10', text: K10_TEXT('R2') }]);
  const bars = specOf({ reqs: ['R1', 'R2'], meets: ['R1'] }).replace('| B1 | a thing | a run | it passes |', '| B1 | a thing | a run | R2 passes |');
  assert.deepEqual(k10(bars), [{ key: 'K10', text: K10_TEXT('R2') }], 'the last cell of a Bars row meets no id');
  const emptyLast = specOf({ reqs: ['R1'], meets: [''] });
  assert.deepEqual(k10(emptyLast), [{ key: 'K10', text: K10_TEXT('R1') }]);
});

test('K10 catch: a fenced requirement line is no id and a fenced Methods table meets no id', () => {
  const fencedReq = `${specOf({ reqs: ['R1'], meets: ['R1'] })}\n\`\`\`\n- R7. In a fence. [1]\n\`\`\`\n`;
  assert.deepEqual(k10(fencedReq), []);
  assert.deepEqual(specIds(fencedReq), ['R1']);
  const fencedTable = `# t\n\n## Requirements\n\n- R1. a [1]\n- R2. b [1]\n\n\`\`\`\n${METHODS_HEAD}\n| M1 | x | y | z | R1, R2 |\n\`\`\`\n`;
  assert.deepEqual(k10(fencedTable), [{ key: 'K10', text: K10_TEXT('R1, R2') }]);
});

test('K10 catch: a body row of a Methods table that is a placeholder line of the template meets no id: the template with its R1 line filled and its M1 row as the template has it gives `no method meets R1.`', () => {
  const R1 = '- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]';
  const M1 = '| M1 | <how the thing works> | <the cause it removes> | <what it does not cover> | R1 |';
  assert.ok(SPEC_TEMPLATE.includes(R1) && SPEC_TEMPLATE.includes(M1));
  const filledR1 = SPEC_TEMPLATE.replace(R1, '- R1. One want. [5]');
  assert.deepEqual(specIds(filledR1), ['R1']);
  assert.deepEqual(k10(filledR1), [{ key: 'K10', text: K10_TEXT('R1') }]);
  assert.deepEqual(specItems(filledR1, { id: '1' }).filter((g) => g.key === 'K10'), [{ file: 'SPEC-1.md', key: 'K10', text: K10_TEXT('R1') }]);
  const filledRow = filledR1.replace(M1, '| M1 | works | holds | stops | R1 |');
  assert.deepEqual(k10(filledRow), [], 'control: the same row filled meets R1');
  const bothFilled = filledR1.replace(M1, `${M1}\n| M2 | works | holds | stops | R1 |`);
  assert.deepEqual(k10(bothFilled), [], 'control: a filled row beside the placeholder row meets R1');
  const other = filledR1.replace('- R1. One want. [5]', '- R1. One want. [5]\n- R2. Another want. [6]').replace(M1, `${M1}\n| M2 | works | holds | stops | R2 |`);
  assert.deepEqual(k10(other), [{ key: 'K10', text: K10_TEXT('R1') }], 'R2 is met by the filled row; R1 by the placeholder row alone');
});

test('K10 catch: the requirement lines are read as one text, under whatever heading they stand', () => {
  const spread = '# t\n\n## What it is\n\n- R5. under What it is [1]\n\n## Open\n\n- R3. under Open [1]\n\n## Bars\n\n- R4. under Bars [1]\n';
  assert.deepEqual(specIds(spread), ['R5', 'R3', 'R4']);
  assert.deepEqual(k10(spread), [{ key: 'K10', text: K10_TEXT('R5, R3, R4') }]);
});

test('K10 catch: at most 12 ids, then ` and <m> more` before the full stop', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => `R${i + 1}`);
  const list12 = ids(12).join(', ');
  assert.deepEqual(k10(specOf({ reqs: ids(12), meets: [] })), [{ key: 'K10', text: K10_TEXT(list12) }]);
  assert.deepEqual(k10(specOf({ reqs: ids(13), meets: [] })), [{ key: 'K10', text: K10_TEXT(`${list12} and 1 more`) }]);
  assert.deepEqual(k10(specOf({ reqs: ids(14), meets: [] })), [{ key: 'K10', text: K10_TEXT(`${list12} and 2 more`) }]);
  assert.deepEqual(k10(specOf({ reqs: ids(14), meets: ['R13, R14'] })), [{ key: 'K10', text: K10_TEXT(list12) }], 'the met ids are left out before the count');
});

test('specIds: the R ids of the text in the order of the file; an id that stands twice once; no A id; no id in a fence or on a placeholder line; no id in the templates', () => {
  assert.deepEqual(specIds(SAMPLE_SPEC), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(specIds('# t\n\n- R10. a [1]\n- R9. b [1]\n- R10. again [1]\n- A1. c [1]\n- R12a. not an id\n- R. nope\n'), ['R10', 'R9']);
  assert.deepEqual(specIds('# t\n\n```\n- R5. x\n```\n- R6. y [1]\n'), ['R6']);
  assert.deepEqual(specIds(SPEC_TEMPLATE), [], 'the placeholder R1 is no id');
  assert.deepEqual(specIds(''), []);
});

test('placeholder catch: a pair made now from the templates gives no item; a placeholder line is no want, no heading, no id and no section', () => {
  assert.deepEqual(specItems(SPEC_TEMPLATE), []);
  assert.deepEqual(planItems(TEMPLATE), []);
  assert.deepEqual(planItems(TEMPLATE, { specs: [] }), []);
  assert.deepEqual(specIds(SPEC_TEMPLATE), [], 'the placeholder R1 and the template headings are no ids');
  const R1 = '- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]\n';
  assert.ok(SPEC_TEMPLATE.includes(R1));
  assert.deepEqual(specKey(SPEC_TEMPLATE.replace(R1, ''), 'K8', { ids: specIds(SPEC_TEMPLATE) }), [], 'no K8 for a placeholder id taken out');
  // a template line that is edited is a line of the file: the plan's placeholder step heading, and a want with a seq missing
  assert.deepEqual(planItems(TEMPLATE.replace('<name>', 'x')).map(codeOf), ['K2']);
  assert.deepEqual(specKey(SPEC_TEMPLATE.replace(R1, '- R1. a want [<seq>]\n'), 'K7'), [{ key: 'K7', text: 'R1 name no message of his ([seq]) and are not marked (mine).' }]);
});

const COUNTS = (items) => {
  const c = {};
  for (const g of items) c[g.key] = (c[g.key] ?? 0) + 1;
  return c;
};

test('fixture catch: writeItems on good-restated-spec.txt (a real file) gives K1 1 and K2 7: its seven level 2 headings are not fields', () => {
  assert.deepEqual(COUNTS(specItems(fixture('good-restated-spec.txt'))), { K1: 1, K2: 7 });
});

test('fixture catch: writeItems on bad-appended-spec.txt gives K1 1, K2 3, K3 1, K4 1, K9 1: Bars and Open are fields at level 2, the file is over 10,000 chars', () => {
  const text = fixture('bad-appended-spec.txt');
  assert.equal(text.length, 11902);
  const items = specItems(text);
  assert.deepEqual(COUNTS(items), { K1: 1, K2: 3, K3: 1, K4: 1, K9: 1 });
  assert.deepEqual(bare(ofKey(items, 'K9')), [{ key: 'K9', text: K9_SPEC(text.length) }]);
  assert.deepEqual(ofKey(items, 'K2').map((g) => g.text), ['"## Problem"', '"## Out"', '"## Wrong if"'].map((h) => NOT_A_FIELD(h.slice(1, -1))));
});

test('fixture catch: writeItems on bad-spec-f1f1f1f1.txt gives K1 1, K2 7, K3 1, K9 1: Bars and Open are fields at level 2, the file is over 10,000 chars', () => {
  const text = fixture('bad-spec-f1f1f1f1.txt');
  assert.equal(text.length, 10523);
  const items = specItems(text);
  assert.deepEqual(COUNTS(items), { K1: 1, K2: 7, K3: 1, K9: 1 });
  assert.deepEqual(ofKey(items, 'K9').map((g) => g.text), [K9_SPEC(text.length)]);
});

test('fixture catch: writeItems on bad-leak-spec-f1f1f1f1.txt (9,518 chars, under the bound of 10,000) gives K1 1, K2 5, K3 2, K4 1 and no K9', () => {
  const leakSpec = fixture('bad-leak-spec-f1f1f1f1.txt');
  assert.equal(leakSpec.length, 9518);
  assert.deepEqual(COUNTS(specItems(leakSpec)), { K1: 1, K2: 5, K3: 2, K4: 1 });
  assert.deepEqual(ofKey(specItems(leakSpec), 'K9'), []);
});

test('fixture catch: writeItems on bad-leak-plan-f1f1f1f1.txt gives K1 1, K2 3, K3 1, K4 1', () => {
  assert.deepEqual(COUNTS(planItems(fixture('bad-leak-plan-f1f1f1f1.txt'))), { K1: 1, K2: 3, K3: 1, K4: 1 });
});

test('fixture catch: bad-steps-in-one-spec-f1f1f1f1.txt, a real SPEC.md with two steps in one file (9,646 chars, under the bound of 10,000), read as a spec file gives K2 13, K10 1 and K12 1, and no K9, item by item', () => {
  const text = fixture('bad-steps-in-one-spec-f1f1f1f1.txt');
  assert.equal(text.length, 9646);
  const stepText = (h, id) => `"${h}": a spec holds one step. The lines of another step go into its own SPEC-${id}.md.`;
  const headings = [
    [6, '## Across steps', NOT_A_FIELD('## Across steps')],
    [15, '## Step 1: the two templates and the checks of a write', stepText('## Step 1: the two templates and the checks of a write', '1')],
    [17, '### What it is', NOT_A_FIELD('### What it is')],
    [21, '### Requirements', NOT_A_FIELD('### Requirements')],
    [35, '### Methods', NOT_A_FIELD('### Methods')],
    [44, '### Bars', NOT_A_FIELD('### Bars')],
    [53, '### Open', NOT_A_FIELD('### Open')],
    [59, '## Step 2: the life of an entry, in the prompt and the guide', stepText('## Step 2: the life of an entry, in the prompt and the guide', '2')],
    [61, '### What it is', NOT_A_FIELD('### What it is')],
    [65, '### Requirements', NOT_A_FIELD('### Requirements')],
    [77, '### Methods', NOT_A_FIELD('### Methods')],
    [87, '### Bars', NOT_A_FIELD('### Bars')],
    [96, '### Open', NOT_A_FIELD('### Open')],
  ];
  const lines = text.split('\n');
  for (const [n, head] of headings) assert.equal(lines[n - 1], head, `line ${n} of the fixture`);
  const expected = [
    ...headings.map(([n, , t]) => ({ key: 'K2', line: n, text: t })),
    { key: 'K10', text: 'no method meets R2, R11.' },
    // The spec was written before a requirement line asked for its reason: none of its 11 requirements holds `because`.
    { key: 'K12', text: 'R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11 give no reason: a requirement says, after `because`, the reader, caller or invariant that needs it.' },
  ];
  assert.deepEqual(specItems(text), expected);
  const items = specItems(text);
  for (const key of ['K1', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9', 'K11', 'K13', 'P4']) assert.deepEqual(ofKey(items, key), [], `${key}: no item`);
  assert.deepEqual(items.map(codeOf), [...Array(13).fill('K2'), 'K10', 'K12'], 'the keys stand in the order K1 to K15');
  assert.deepEqual(specIds(text), ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11'], 'the ids of the two steps are one list: R1 to R9 of step 2 stand at their first place');
});

test('fixture catch: the same fixture read as SPEC-1.md gives the heading of step 1 today\'s text, the heading of step 2 the text of a step heading, and the file name on the 15 items', () => {
  const text = fixture('bad-steps-in-one-spec-f1f1f1f1.txt');
  const items = specItems(text, { id: '1' });
  assert.deepEqual(items.map((g) => g.file), Array(items.length).fill('SPEC-1.md'));
  const k2 = ofKey(items, 'K2');
  assert.equal(k2.find((g) => g.line === 15).text, NOT_A_FIELD('## Step 1: the two templates and the checks of a write'));
  assert.equal(k2.find((g) => g.line === 59).text, '"## Step 2: the life of an entry, in the prompt and the guide": a spec holds one step. The lines of another step go into its own SPEC-2.md.');
  assert.equal(items.length, 15);
});

test('the K items come in the order K1 to K10, then P4, whatever the line of an item; a write of a step file reads P4 alone', () => {
  const table = `| a | b |\n|---|---|\n| ${'c'.repeat(201)} | d |\n`;
  const spec = `${SAMPLE_SPEC}\n${table}\n## Done, in use\n\n- R9. A want, because the thing fails without it.\n${'e'.repeat(10000)}\nat 10:53\n`;
  assert.deepEqual(specItems(spec).map(codeOf), ['K1', 'K2', 'K3', 'K4', 'K7', 'K9', 'K10']);
  const plan = planWith(ALL_SERVED, [blockOf('8a', [pieceRow(1, '3 helpers')]), blockOf('3', [pieceRow(1, 'me')])]).replace('| outline |', '| done |');
  assert.deepEqual(planItems(plan, { specs: ['5'] }).map((g) => [g.key, g.file]), [['K5', 'PLAN.md'], ['K6', 'PLAN.md'], ['K6', 'SPEC-5.md'], ['P4', 'PLAN.md']]);
  assert.deepEqual(writeItems('step', `# t\n\nat 10:53\n\n## Later\n\n${blockOf('7', [pieceRow(1, '3 helpers')])}`).map(codeOf), ['P4']);
});

test('P4 catch: a Who with a number and a role word, a plural role word, or x <n>; a step file write too', () => {
  assert.deepEqual(itemsOf('p4a').map((g) => g.text), [WHO_TEXT]);
  assert.deepEqual(codesOf('p4b'), ['P4', 'P4', 'P4', 'P4']);
  assert.deepEqual(codesOf('p4d'), ['P4', 'P4', 'P4', 'P4']);
  for (const w of ['2 test writers', '3helpers', '3 Implementers (sonnet)', 'two helpers', '3 helper', '2 lead', 'helper x 5', 'implementer x2']) assert.deepEqual(who(w), ['P4'], w);
  assert.deepEqual(codesOf('p4f'), ['P4']);
  assert.equal(itemsOf('p4a')[0].line, writeById('p4a').text.split('\n').findIndex((l) => l.includes('3 helpers')) + 1);
});

test('P4 catch: Who `helper` and `reviewer` (one role word), `lead`, `reviewer-1`, `implementer (sonnet)`, `xhigh`, `helper 2`, an empty or template Who warn nothing', () => {
  for (const w of ['helper', 'reviewer', 'leadership', 'helper 2', 'xhigh', 'implementer, xhigh', 'implementer, sonnet-5.5, xhigh', 'max 3 retries', '', '<me, or the role of one session>']) assert.deepEqual(who(w), [], w);
  assert.deepEqual(codesOf('p4c'), []);
  assert.deepEqual(codesOf('p4g'), []);
});

test('a plan in the form before this change (a six-column pieces table with Passes wrongly if) is still read by P4 and by the count of hook B', () => {
  const oldBlock = (rows) => blockOf('8a', rows, OLD_PIECE_HEAD);
  const old = planWith(STEPS, [oldBlock([oldPieceRow(1, '3 helpers'), oldPieceRow(2, 'helper')])]);
  assert.deepEqual(p4Items(old.split('\n')).map((g) => [g.key, g.line]), [['P4', lineOf(old, '3 helpers')]]);
  assert.deepEqual(planItems(old).map(codeOf).filter((k) => k !== 'K3'), ['P4'], 'the write reads P4; the table is a K3 item');
  const r = runCase({ files: { 'PLAN.md': planWith(ALL_SERVED, [oldBlock([oldPieceRow(1, 'designer'), oldPieceRow(2, 'designer'), oldPieceRow(3, 'designer')])]) } });
  assert.equal(r.decision, 'R2');
  assert.ok(r.reason.includes('step 8a of') && r.reason.includes('has 3 pieces for other sessions'), r.reason);
});

test('the line To think through: in a block of the plan is text with no check of its own: a time in it is a K1 item that names its line, a line with no time is no item', () => {
  const clean = SAMPLE_PLAN.split('\n').find((l) => l.startsWith('To think through:'));
  assert.ok(clean, 'the sample plan has the line');
  assert.deepEqual(planItems(SAMPLE_PLAN), []);
  const dated = addAfter(SAMPLE_PLAN, 'To think through:', 'To think through: what he said at 23:07 [13384]');
  assert.deepEqual(planItems(dated), [{ file: 'PLAN.md', key: 'K1', text: `a date or a time in 1 line(s): ${lineOf(dated, 'at 23:07')}. A line says what holds now, not when it was said or done.` }]);
  const noSeq = addAfter(SAMPLE_PLAN, 'To think through:', 'To think through: a thing with no seq');
  assert.deepEqual(planItems(noSeq), [], 'the line has no check of its own: no K7 on a plan');
});

// ---- writtenKind, specStepId and the other exports of section 8a -----------------------------------------------------------

test('writtenKind: PLAN.md and step-*.md of a plan folder are kinds; another file, a file in a subfolder and a folder that is no id8 have no kind', () => {
  const f = (n) => `C:\\x\\plan\\aaaa0001\\${n}`;
  assert.equal(writtenKind(f('PLAN.md')), 'plan');
  assert.equal(writtenKind(f('step-8a.md')), 'step');
  assert.equal(writtenKind(f('review-step-8a.md')), null);
  assert.equal(writtenKind('C:\\x\\plan\\aaaa0001\\sub\\x.md'), null);
  assert.equal(writtenKind('C:\\x\\plan\\notanid\\PLAN.md'), null);
  assert.equal(writtenKind(undefined), null);
});

test('writtenKind: SPEC-<id>.md is a spec; SPEC.md and a name not in the table have no kind; the folder part is read as for PLAN.md', () => {
  const f = (n) => `C:\\x\\plan\\aaaa0001\\${n}`;
  for (const name of ['SPEC-1.md', 'SPEC-2a.md', 'SPEC-3.1.md', 'SPEC-10.md', 'SPEC-0.md', 'SPEC-12ab.md']) assert.equal(writtenKind(f(name)), 'spec', name);
  for (const name of ['SPEC.md', 'SPEC-a.md', 'spec-1.md', 'Spec-1.md', 'SPEC-1.txt', 'SPEC-1.md.txt', 'SPEC-.md', 'SPEC-1-2.md', 'SPEC-1_a.md', 'SPEC- 1.md', 'SPEC-1.MD', 'xSPEC-1.md', 'SPEC-1.mdx', 'plan.md']) assert.equal(writtenKind(f(name)), null, name);
  assert.equal(writtenKind('C:\\x\\plan\\notanid\\SPEC-1.md'), null);
  assert.equal(writtenKind('C:\\x\\plan\\aaaa0001\\sub\\SPEC-1.md'), null);
  assert.equal(writtenKind('C:\\x\\SPEC-1.md'), null);
});

test('specStepId: the id of a spec file is read from the last part of the path alone; a name that is not a spec file gives null', async () => {
  const { specStepId } = await import('../plan-lib.mjs');
  assert.equal(specStepId('C:\\tmp\\SPEC-2a.md'), '2a');
  assert.equal(specStepId('SPEC-2a.md'), '2a');
  assert.equal(specStepId('C:\\tmp\\SPEC-3.md'), '3', 'a folder that is no plan folder: the name decides');
  assert.equal(specStepId('C:\\x\\plan\\notanid\\SPEC-12.md'), '12');
  assert.equal(specStepId('C:\\x\\plan\\aaaa0001\\sub\\SPEC-3.1.md'), '3.1');
  for (const name of ['SPEC.md', 'SPEC-a.md', 'spec-1.md', 'SPEC-1.txt', 'PLAN.md', 'step-1.md', 'C:\\tmp\\SPEC.md', 'C:\\SPEC-1.md\\x.md']) assert.equal(specStepId(name), null, name);
});

test('fillTemplate: the third argument names the template; the fields {session}, {time} and {spec-template} are filled, the last with the absolute path of spec-template.md', () => {
  const text = fillTemplate('session-x', '2026-12-03 08:53', TEMPLATE_PATH);
  assert.ok(!text.includes('{'), text);
  assert.ok(text.includes('Holder: session-x, since 2026-12-03 08:53. '), text);
  assert.ok(text.includes(`written by ${SPEC_TEMPLATE_PATH}.`), text);
  assert.ok(isAbsolute(SPEC_TEMPLATE_PATH) && existsSync(SPEC_TEMPLATE_PATH));
  assert.equal(fillTemplate('session-x', '2026-12-03 08:53'), text, 'the plan template is the default');
});

test('fillTemplate: a template named by the third argument is the one filled, with a field that stands twice filled at its two places', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fill-'));
  try {
    const other = join(dir, 'other-template.md');
    writeFileSync(other, 'Head {session}\r\nMid {time} and {spec-template}\r\nTail {session}\r\n');
    const expected = `Head session-q\nMid 2026-12-04 09:17 and ${SPEC_TEMPLATE_PATH}\nTail session-q\n`;
    assert.equal(fillTemplate('session-q', '2026-12-04 09:17', other), expected, 'the file given is read, its CRLF lines are LF lines, the {session} at line 1 and at line 3 are filled');
    assert.notEqual(fillTemplate('session-q', '2026-12-04 09:17'), expected, 'control: the default template is another text');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('makePlan: it makes PLAN.md and a .gitignore beside it and its result is { plan }; a second call finds the file and makes no file', () => {
  const w = mkRoot();
  const ctx = sessionPaths(SID, w.cwd);
  const first = inEnv(w, () => makePlan(ctx, new Date(NOW)));
  assert.deepEqual(first, { plan: true });
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filled(TEMPLATE, SID));
  const second = inEnv(w, () => makePlan(ctx, new Date(NOW)));
  assert.deepEqual(second, { plan: false });
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made']);
});

test('makePlan .gitignore catch: the file is `.gitignore` with the one line `*` in `plan\\<id8>\\` and in no other folder: the folder of the run and `plan\\` get none', () => {
  const w = mkRoot();
  inEnv(w, () => makePlan(sessionPaths(SID, w.cwd), new Date(NOW)));
  assert.equal(readFileSync(join(planDir(w, ID8), '.gitignore'), 'utf8'), '*\n');
  assert.deepEqual(readdirSync(w.cwd), ['plan'], 'the folder of the run holds plan\\ alone');
  assert.deepEqual(readdirSync(join(w.cwd, 'plan')), [ID8], 'plan\\ holds the plan folder alone');
});

test('makePlan .gitignore catch: a .gitignore of the user in `plan\\`, one already in the plan folder, or a folder of that name there, is not changed, and the plan is made', () => {
  const w = mkRoot();
  writeFileSync(join(w.cwd, 'plan', '.gitignore'), 'mine\r\n');
  put(w, { '.gitignore': 'also mine' });
  assert.deepEqual(inEnv(w, () => makePlan(sessionPaths(SID, w.cwd), new Date(NOW))), { plan: true });
  assert.equal(readFileSync(join(w.cwd, 'plan', '.gitignore'), 'utf8'), 'mine\r\n');
  assert.equal(readFileSync(join(planDir(w, ID8), '.gitignore'), 'utf8'), 'also mine');
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made']);
  const folder = mkRoot();
  mkdirSync(join(planDir(folder, ID8), '.gitignore'), { recursive: true });
  takeNotes();
  assert.deepEqual(inEnv(folder, () => makePlan(sessionPaths(SID, folder.cwd), new Date(NOW))), { plan: true });
  assert.deepEqual(readdirSync(planDir(folder, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.ok(statSync(join(planDir(folder, ID8), '.gitignore')).isDirectory(), 'the folder is still a folder');
  assert.deepEqual(takeNotes(), [], 'a name that is taken is not a failure to write');
});

test('makePlan .gitignore catch: a .gitignore that cannot be written does not stop the plan: PLAN.md is made, the made record is written, the result is { plan: true }, and one note names the .gitignore', () => {
  const w = mkRoot();
  const ctx = sessionPaths(SID, w.cwd);
  const fs = createRequire(import.meta.url)('node:fs');
  const real = fs.writeFileSync;
  takeNotes();
  // plan-lib.mjs imports writeFileSync from node:fs: the stand-in reaches it through syncBuiltinESMExports.
  fs.writeFileSync = (file, ...rest) => {
    if (basename(String(file)) === '.gitignore') throw Object.assign(new Error('simulated'), { code: 'EACCES' });
    return real(file, ...rest);
  };
  syncBuiltinESMExports();
  let result;
  try {
    result = inEnv(w, () => makePlan(ctx, new Date(NOW)));
  } finally {
    fs.writeFileSync = real;
    syncBuiltinESMExports();
  }
  const notes = takeNotes();
  assert.deepEqual(result, { plan: true });
  assert.deepEqual(readdirSync(planDir(w, ID8)), ['PLAN.md']);
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filled(TEMPLATE, SID));
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made']);
  assert.equal(notes.length, 1, notes.join('\n'));
  assert.match(notes[0], /\.gitignore.*EACCES.*the plan is made without it/);
});

test('hook A file making catch: the .gitignore beside PLAN.md is no spec file and no later plan: line 1 of hook A names the specs and the later plan that stand and no other file, and hook B reads the plan as before', () => {
  const w = mkRoot();
  runEntry(HOOK_A, upsA(SID, w), w);
  assert.ok(existsSync(join(planDir(w, ID8), '.gitignore')), 'the hook made the .gitignore');
  assert.equal(linesOf(runEntry(HOOK_A, upsA(SID, w), w))[0], `Plan of this session: ${planFile(w, ID8)}. No spec beside it.`);
  writeFileSync(specFileOf(w, ID8, '1'), '# a thing\n');
  writeFileSync(laterPath(w), '# later\n');
  assert.equal(linesOf(runEntry(HOOK_A, upsA(SID, w), w))[0], `Plan of this session: ${planFile(w, ID8)}. Specs beside it: SPEC-1.md. Later plan beside it: PLAN-LATER.md.`);
  assert.equal(decisionOf(dispatch(w, PLAIN, SID)), 'R1');
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN-LATER.md', 'PLAN.md', 'SPEC-1.md']);
});

test('sessionPaths: its result has no specFile; the other fields are as before', () => {
  const w = mkRoot();
  const r = sessionPaths(SID, w.cwd);
  assert.ok(!('specFile' in r), JSON.stringify(r));
  assert.equal(r.sessionId, SID);
  assert.equal(r.id8, ID8);
  assert.equal(r.human, true);
  assert.equal(r.planDir, planDir(w, ID8));
  assert.equal(r.planFile, planFile(w, ID8));
  assert.equal(r.cwd, w.cwd);
  assert.equal(r.home, w.cwd);
});

// ---- hook C, the run: plan-write.mjs ------------------------------------------------------------------------------------

const HOOK_C_FIRST = 'plan-write.mjs (the write went as written):';
/** The lines hook C prints for a write of `file` by the session SID, [] for no byte. */
const runC = (w, file, opts) => linesOf(runEntry(HOOK_C, postC(SID, w, file, opts), w));
const planPath = (w) => planFile(w, ID8);
const specPath = (w, id = '1') => specFileOf(w, ID8, id);

/** K14's text, as SPEC-3.md R10 gives it, word for word; `n` is the `#` of the row. */
const K14_R10 = (n) => `step ${n}: the Reason changed and the Step did not since the last write. Name in your reply what changed the Reason. The human rejected the old reason or its step: drop the step, since a step kept under a new reason makes the reason an excuse, and reply with the reason before a new one. Otherwise: keep the step when it follows from the new Reason, and say why it does.`;

test('K14 catch, the run: plan-write.mjs at two writes of PLAN.md, with no agent launched for the step, with the Reason of row 8a changed and its Step kept prints the K14 item (the text of SPEC-3.md R10) at the second write, at the row\'s line; a `rows` record is appended per write that changes the rows, and no other record is written; the same file again prints no K14', () => {
  const w = mkRoot();
  const rowsOf = (reason) => [{ n: '8a', reason, step: 'two' }, { n: '9', reason: REASON, step: 'three' }];
  const first = planWith(STEPS);
  put(w, { 'PLAN.md': first });
  assert.deepEqual(runC(w, planPath(w)), [], 'the first write: no record to read K14 against, no item');
  assert.deepEqual(records(w, SID).map((r) => [r.event, r.rows]), [['rows', rowsOf(REASON)]], 'the first write appends the rows of the plan');
  const NEW_REASON = 'a call is refused -> the plan has no step for it -> the session that sends the call';
  const second = first.replace(REASON, NEW_REASON);
  assert.notEqual(second, first);
  put(w, { 'PLAN.md': second });
  assert.deepEqual(runC(w, planPath(w)), [HOOK_C_FIRST, `PLAN.md:${lineOf(second, '| 8a |')}: ${K14_R10('8a')}`], 'the second write: the Reason of 8a changed, its Step did not, no agent was launched');
  assert.deepEqual(records(w, SID).map((r) => [r.event, r.rows]), [['rows', rowsOf(REASON)], ['rows', rowsOf(NEW_REASON)]], 'the second write appends the rows again, and the state file holds no other record');
  assert.deepEqual(runC(w, planPath(w)), [], 'the same file again: the rows are the last record\'s, no K14 and no new record');
  assert.equal(records(w, SID).length, 2);
});

test('K14 catch, the run, per row: with no agent launched, a write that changes the Reason of two rows (Steps kept) prints one K14 item per row, in table order, each with its own #; a later write by Edit that changes one of them prints that item alone', () => {
  const w = mkRoot();
  const first = planWith(STEPS);
  put(w, { 'PLAN.md': first });
  assert.deepEqual(runC(w, planPath(w)), [], 'the first write: no item');
  const R8A = 'a call is refused -> the plan has no step for it -> the session that sends the call';
  const R9 = 'a plan row changes -> the hook compares it with the last write -> the session that wrote the row';
  const second = first.replace(`| 8a | ${REASON} |`, `| 8a | ${R8A} |`).replace(`| 9 | ${REASON} |`, `| 9 | ${R9} |`);
  assert.ok(second.includes(R8A) && second.includes(R9) && !second.includes(REASON));
  put(w, { 'PLAN.md': second });
  assert.deepEqual(runC(w, planPath(w)), [
    HOOK_C_FIRST,
    `PLAN.md:${lineOf(second, '| 8a |')}: ${K14_R10('8a')}`,
    `PLAN.md:${lineOf(second, '| 9 |')}: ${K14_R10('9')}`,
  ], 'the second write: both Reasons changed, both Steps kept');
  const R9_AGAIN = 'the check reads the row -> it asks what changed the Reason -> the session that wrote the row';
  const third = second.replace(`| 9 | ${R9} |`, `| 9 | ${R9_AGAIN} |`);
  assert.notEqual(third, second);
  put(w, { 'PLAN.md': third });
  assert.deepEqual(runC(w, planPath(w), { tool: 'edit' }), [HOOK_C_FIRST, `PLAN.md:${lineOf(third, '| 9 |')}: ${K14_R10('9')}`], 'the third write, by Edit: the Reason of 9 changed, the Reason of 8a is the last write\'s');
  assert.equal(records(w, SID).length, 3, 'one `rows` record per write that changed the rows, and no other record');
});

test('K1 catch, repeat: the same item is printed at two writes in a row, as a line of the file with no line number; an edit that removes it prints no byte', () => {
  const w = mkRoot();
  const spec = addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.');
  put(w, { 'SPEC-1.md': spec });
  const expected = [HOOK_C_FIRST, `SPEC-1.md: a date or a time in 1 line(s): ${lineOf(spec, '10:53')}. A line says what holds now, not when it was said or done.`];
  assert.deepEqual(runC(w, specPath(w)), expected);
  assert.deepEqual(runC(w, specPath(w), { tool: 'edit' }), expected, 'the second write of the same file prints it again');
  put(w, { 'SPEC-1.md': SAMPLE_SPEC });
  assert.deepEqual(runC(w, specPath(w)), []);
});

test('hook C, the prefix: an item of a spec file is named `SPEC-<id>.md`, with its line when it has one and with no line otherwise; the key is not printed', () => {
  const w = mkRoot();
  const spec = `${addAfter(SAMPLE_SPEC, IN_SPEC, 'at 10:53')}\n- R9. A want, because the thing fails without it. [5]\n`;
  put(w, { 'SPEC-2a.md': spec });
  const out = runC(w, specPath(w, '2a'));
  assert.deepEqual(out, [
    HOOK_C_FIRST,
    `SPEC-2a.md: a date or a time in 1 line(s): ${lineOf(spec, 'at 10:53')}. A line says what holds now, not when it was said or done.`,
    'SPEC-2a.md: no method meets R9.',
  ]);
  assert.ok(!out.some((l) => /\bK\d+\b/.test(l)), 'the key is not printed');
});

test('hook C, the template line: a K2 or K3 item that is printed adds a last line with the path of the template of the file\'s kind; items of other keys do not', () => {
  const w = mkRoot();
  const planLast = `The fields and the tables of PLAN.md: ${TEMPLATE_PATH}.`;
  const specLast = (line) => line.startsWith('The fields and the tables of ') && line.endsWith(`: ${SPEC_TEMPLATE_PATH}.`);
  put(w, { 'SPEC-1.md': `${SAMPLE_SPEC}\n## Later\n\n- x\n`, 'PLAN.md': `${SAMPLE_PLAN}\n## Later\n\n- x\n` });
  let out = runC(w, specPath(w));
  assert.equal(out.length, 3);
  assert.ok(out[1].startsWith('SPEC-1.md:') && out[1].endsWith('"## Later" is not a field. Its lines go into a field, or leave.'), out[1]);
  assert.ok(specLast(out[2]), out[2]);
  out = runC(w, planPath(w));
  assert.equal(out.length, 3);
  assert.equal(out[2], planLast);
  put(w, { 'SPEC-1.md': `${SAMPLE_SPEC}\n## Step 2: x\n\n- x\n`, 'PLAN.md': SAMPLE_PLAN });
  out = runC(w, specPath(w));
  assert.equal(out.length, 3, 'a K2 item for a step heading');
  assert.ok(specLast(out[2]), out[2]);
  put(w, { 'SPEC-1.md': `${SAMPLE_SPEC}\n| # | Deliverable | Checked by |\n|---|---|---|\n| B3 | x | y |\n`, 'PLAN.md': SAMPLE_PLAN });
  out = runC(w, specPath(w));
  assert.equal(out.length, 3, 'a K3 item');
  assert.ok(out[1].endsWith('a table that is not the template\'s.'), out[1]);
  assert.ok(specLast(out[2]), out[2]);
  put(w, { 'SPEC-1.md': addAfter(SAMPLE_SPEC, IN_SPEC, 'at 10:53', '- R9. A want, because the thing fails without it.'), 'PLAN.md': SAMPLE_PLAN });
  out = runC(w, specPath(w));
  assert.equal(out.length, 4, 'a K1 item, a K7 item and a K10 item: no template line');
  assert.ok(!out.some((l) => l.startsWith('The fields and the tables')));
});

test('hook C: at most 12 item lines, then `and <k> more.`, then the template line', () => {
  const w = mkRoot();
  const heads = Array.from({ length: 14 }, (_, i) => `## Later ${i + 1}`);
  const spec = `${SAMPLE_SPEC}\n${heads.join('\n\n- x\n')}\n`;
  put(w, { 'SPEC-1.md': spec });
  const out = runC(w, specPath(w));
  assert.equal(out.length, 1 + 12 + 1 + 1);
  assert.equal(out[0], HOOK_C_FIRST);
  assert.equal(out[1], `SPEC-1.md:${lineOf(spec, '## Later 1')}: "## Later 1" is not a field. Its lines go into a field, or leave.`);
  assert.equal(out[12], `SPEC-1.md:${lineOf(spec, '## Later 12')}: "## Later 12" is not a field. Its lines go into a field, or leave.`);
  assert.equal(out[13], 'and 2 more.');
  assert.ok(out[14].startsWith('The fields and the tables of ') && out[14].endsWith(`: ${SPEC_TEMPLATE_PATH}.`), out[14]);
  const twelve = `${SAMPLE_SPEC}\n${heads.slice(0, 12).join('\n\n- x\n')}\n`;
  put(w, { 'SPEC-1.md': twelve });
  const exact = runC(w, specPath(w));
  assert.equal(exact.length, 1 + 12 + 1);
  assert.ok(!exact.some((l) => l.startsWith('and ')), '12 items: no count line');
});

test('K6 catch, the run: a write of a spec file prints its K6 item and no item of the plan; a write of the plan prints its items, then the K6 items of the spec files beside it; with no PLAN.md no K6 item is printed', () => {
  const w = mkRoot();
  const spec = SAMPLE_SPEC;
  const plan = SAMPLE_PLAN.replace('| A test on a spec and a plan with two steps | in work |', '| A test on a spec and a plan with two steps | outline |');
  put(w, { 'SPEC-7.md': spec });
  assert.deepEqual(runC(w, specPath(w, '7')), [], 'no PLAN.md beside the spec file');
  put(w, { 'SPEC-7.md': spec, 'PLAN.md': plan });
  const itemSpec = `SPEC-7.md: ${NO_ROW('7')}`;
  const itemPlan = `PLAN.md:${lineOf(plan, '## Step 1, in work')}: the block of step 1 stands, and its row is \`outline\`.`;
  assert.deepEqual(runC(w, specPath(w, '7')), [HOOK_C_FIRST, itemSpec], 'the item of the plan is given at a write of the plan');
  assert.deepEqual(runC(w, planPath(w)), [HOOK_C_FIRST, itemPlan, itemSpec]);
  rmSync(specPath(w, '7'));
  assert.deepEqual(runC(w, planPath(w)), [HOOK_C_FIRST, itemPlan], 'no spec file beside the plan');
  put(w, { 'SPEC-1.md': spec, 'SPEC-3.md': spec, 'PLAN.md': SAMPLE_PLAN });
  assert.deepEqual(runC(w, planPath(w)), [], 'the spec files 1 and 3 have rows');
});

test('K6 catch, the run: a write of PLAN.md names the spec files with no row in the order of their ids: SPEC-4.md before SPEC-10.md', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': SAMPLE_PLAN, 'SPEC-10.md': SAMPLE_SPEC, 'SPEC-4.md': SAMPLE_SPEC, 'SPEC-2.md': SAMPLE_SPEC, 'SPEC.md': SAMPLE_SPEC, 'SPEC-a.md': SAMPLE_SPEC });
  assert.deepEqual(runC(w, planPath(w)), [HOOK_C_FIRST, `SPEC-4.md: ${NO_ROW('4')}`, `SPEC-10.md: ${NO_ROW('10')}`]);
});

test('K8 catch, the run: an id gone between two writes of a spec file is named at the second write and not at the third; the ids are kept in an `ids` record per file, as an array', () => {
  const w = mkRoot();
  const write = (text, id = '1') => { put(w, { [`SPEC-${id}.md`]: text }); return runC(w, specPath(w, id)); };
  const without = (text, id) => text.split('\n').filter((l) => !l.startsWith(`- ${id}.`)).join('\n');
  const idsOf = () => records(w, SID).filter((r) => r.event === 'ids');
  const gone = (list) => [HOOK_C_FIRST, `SPEC-1.md: gone since the last write: ${list}. Put back what he did not withdraw and you did not merge.`];
  assert.deepEqual(write(SAMPLE_SPEC), [], 'the first write of the file: no record, no K8 item');
  assert.equal(idsOf().length, 1);
  assert.equal(idsOf()[0].file, specPath(w).toLowerCase());
  assert.deepEqual(idsOf()[0].ids, ['R1', 'R2', 'R3', 'R4']);
  assert.match(idsOf()[0].time, /^\d{4}-\d\d-\d\dT/);
  const lost = without(SAMPLE_SPEC, 'R2');
  assert.deepEqual(write(lost), gone('R2'));
  assert.deepEqual(idsOf().map((r) => r.ids), [['R1', 'R2', 'R3', 'R4'], ['R1', 'R3', 'R4']], 'a record is appended when the ids differ');
  assert.deepEqual(write(lost), [], 'the third write: the id is gone since the second write, not the last');
  assert.equal(idsOf().length, 2, 'no record when the ids are the same');
  assert.deepEqual(write(SAMPLE_SPEC), [], 'an id put back');
  assert.equal(idsOf().length, 3);
  assert.deepEqual(write(without(without(SAMPLE_SPEC, 'R1'), 'R4')), gone('R1, R4'));
  write(SAMPLE_SPEC);
  const lines = SAMPLE_SPEC.split('\n').filter((l) => !/^- O1\.|^\| B2 \|/.test(l));
  assert.deepEqual(write(lines.join('\n')), [], 'O1 and B2 are not ids of K8');
});

test('K8 catch, the run: the ids are kept per file: SPEC-2.md written with fewer ids than SPEC-1.md has no K8 item, and the later write of SPEC-1.md is read against its own record', () => {
  const w = mkRoot();
  const write = (id, text) => { put(w, { [`SPEC-${id}.md`]: text }); return runC(w, specPath(w, id)); };
  const two = specOf({ reqs: ['R1', 'R2'], meets: ['R1, R2'] });
  const one = specOf({ reqs: ['R1'], meets: ['R1'] });
  assert.deepEqual(write('1', two), []);
  assert.deepEqual(write('2', one), [], 'the first write of SPEC-2.md: no record of its own');
  assert.deepEqual(write('1', one), [HOOK_C_FIRST, 'SPEC-1.md: gone since the last write: R2. Put back what he did not withdraw and you did not merge.']);
  const recs = records(w, SID).filter((r) => r.event === 'ids');
  assert.deepEqual(recs.map((r) => [r.file, r.ids]), [[specPath(w, '1').toLowerCase(), ['R1', 'R2']], [specPath(w, '2').toLowerCase(), ['R1']], [specPath(w, '1').toLowerCase(), ['R1']]]);
});

test('K8 catch, the run: a spec file written again after a delete is read against the last record of its path: written with R1 and R2, deleted, written with R1 gives the item for R2', () => {
  const w = mkRoot();
  const text = (ids) => specOf({ reqs: ids, meets: [ids.join(', ')] });
  put(w, { 'SPEC-1.md': text(['R1', 'R2']) });
  assert.deepEqual(runC(w, specPath(w)), []);
  rmSync(specPath(w));
  put(w, { 'SPEC-1.md': text(['R1']) });
  assert.deepEqual(runC(w, specPath(w)), [HOOK_C_FIRST, 'SPEC-1.md: gone since the last write: R2. Put back what he did not withdraw and you did not merge.']);
});

test('placeholder catch, the run: a plan made now from the template gives hook C no byte at a write; a spec file copied from the template gives no byte; the rows record of the plan holds no row and the ids record of the copy no id', () => {
  const w = mkRoot();
  makeByCommand(w, SID);
  assert.equal(readFileSync(planPath(w), 'utf8'), filled(TEMPLATE, SID));
  assert.equal(runEntry(HOOK_C, postC(SID, w, planPath(w)), w).stdout, '');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made', 'rows']);
  assert.deepEqual(records(w, SID)[1].rows, []);
  writeFileSync(specPath(w), SPEC_TEMPLATE);
  assert.equal(runEntry(HOOK_C, postC(SID, w, specPath(w)), w).stdout, '');
  assert.deepEqual(records(w, SID).map((r) => r.event), ['made', 'rows', 'ids']);
  assert.deepEqual(records(w, SID)[2].ids, []);
  assert.equal(runEntry(HOOK_C, postC(SID, w, specPath(w), { tool: 'edit' }), w).stdout, '');
});

test('plan-write.mjs: no byte for a file outside a plan folder, a review file, SPEC.md and a name that is not a spec file, a tool other than write and edit, a subagent with no folder; a missing file; a step file prints P4', () => {
  const w = mkRoot();
  const bad = planWith(ALL_SERVED, [blockOf('8a', [pieceRow(1, '3 helpers')])]);
  const later = '## Later\n\nat 10:53\n';
  put(w, { 'PLAN.md': bad, 'review-step-8a.md': later, 'step-8a.md': blockOf('8a', [pieceRow(1, '2 reviewers')]), 'SPEC.md': later, 'SPEC-a.md': later, 'spec-1.md': later, 'SPEC-1.txt': later });
  writeFileSync(join(w.cwd, 'notes.md'), '## Later\n');
  assert.equal(runEntry(HOOK_C, postC(SID, w, join(w.cwd, 'notes.md')), w).stdout, '');
  for (const name of ['review-step-8a.md', 'SPEC.md', 'SPEC-a.md', 'spec-1.md', 'SPEC-1.txt']) {
    assert.equal(runEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), name)), w).stdout, '', name);
  }
  assert.equal(runEntry(HOOK_C, postC(SID, w, planFile(w, ID8), { tool: 'PowerShell' }), w).stdout, '');
  assert.equal(runEntry(HOOK_C, postC(SID, w, planFile(w, ID8), { tool: 'subagent' }), w).stdout, '');
  assert.equal(runEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), 'PLAN-missing.md')), w).stdout, '');
  assert.equal(runEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), 'SPEC-3.md')), w).stdout, '', 'a spec file that does not stand');
  assert.equal(runEntry(HOOK_C, postC(SUB, w, planFile(w, ID8)), w).stdout, '', 'a subagent with no plan folder of its own');
  assert.deepEqual(records(w, SID), []);
  // Control: the same session writing the plan of its folder gets the item of the plan (the bad plan has a Who of 3 helpers).
  assert.ok(runEntry(HOOK_C, postC(SID, w, planFile(w, ID8)), w).stdout.includes(WHO_TEXT), 'control: a write of the plan prints its item');
  const step = JSON.parse(runEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), 'step-8a.md')), w).stdout).hookSpecificOutput.additionalContext.split('\n');
  assert.ok(step[1].startsWith('step-8a.md:') && step[1].endsWith(WHO_TEXT));
  assert.equal(step.length, 2, 'a step file reads P4 alone');
});

test('plan-write.mjs: a step file with a clean block, a time, a heading that is not a field and a wide table prints no byte', () => {
  const w = mkRoot();
  put(w, { 'step-8a.md': `# t\n\nat 10:53\n\n## Later\n\n| a | b |\n|---|---|\n| ${'c'.repeat(300)} | d |\n\n${blockOf('8a', [pieceRow(1, 'helper'), pieceRow(2, 'reviewer')])}` });
  assert.equal(runEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), 'step-8a.md')), w).stdout, '');
});

test('plan-write.mjs: a subagent with its own plan folder is acted on', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': planWith(ALL_SERVED, [blockOf('8a', [pieceRow(1, 'helpers')])]) }, SUB8);
  const out = runEntry(HOOK_C, postC(SUB, w, planFile(w, SUB8)), w);
  assert.ok(out.stdout.includes('Who stands for several sessions'));
  assert.deepEqual(records(w, SUB).map((r) => r.event), ['rows']);
});

// ---- hook A: the line with the counts of the check of a write ---------------------------------------------------------

test('hook A, the last line: it prints no line that starts `When this message changes`: the line of the install before this change is gone and no line stands in its place', () => {
  const lines = (files) => {
    const w = mkRoot();
    put(w, files);
    return linesOf(runEntry(HOOK_A, upsA(SID, w), w));
  };
  const specBad = addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.') + '\n## Later\n\n- x\n';
  const runs = [
    lines({ 'PLAN.md': SAMPLE_PLAN }),
    lines({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC }),
    lines({ 'PLAN.md': `${SAMPLE_PLAN}\n## Later\n\n- x\n`, 'SPEC-1.md': specBad }),
    lines({ 'PLAN.md': TEMPLATE.replace('{session}', SID).replace('{time}', '10:53').replace('{spec-template}', SPEC_TEMPLATE_PATH), 'SPEC-1.md': SPEC_TEMPLATE }),
  ];
  for (const ls of runs) {
    assert.ok(ls.length >= 1, 'control: hook A printed its first line');
    assert.ok(ls[0].startsWith('Plan of this session: '), ls[0]);
    assert.ok(!ls.some((l) => l.startsWith('When this message changes')), ls.join('\n'));
    assert.ok(!ls.some((l) => /change (SPEC\.md|its SPEC-N\.md)|before your next act/.test(l)), ls.join('\n'));
  }
  assert.ok(runs[2].some((l) => l.startsWith('The check of a write finds ')), 'control: a run with items prints its counts line');
  const made = mkRoot();
  makeByCommand(made, SID);
  const first = linesOf(runEntry(HOOK_A, upsA(SID, made), made));
  assert.ok(first.length >= 1, 'control: hook A printed its first line for a plan made by the command');
  assert.ok(!first.some((l) => l.startsWith('When this message changes')), first.join('\n'));
});

test('hook A, the counts line: it names the items of the check of a write per file, spec files first in the order of line 1, then PLAN.md; a file with no item is left out; no last changed line, no map record, no last line after it', () => {
  const run = (files) => {
    const w = mkRoot();
    put(w, files);
    const ls = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
    assert.deepEqual(records(w, SID), [], 'hook A writes no record for a plan that stands');
    assert.ok(!ls.some((l) => /last changed/.test(l)), ls.join('\n'));
    return { w, ls };
  };
  const head = (w, specs) => `Plan of this session: ${planPath(w)}. ${specs.length === 0 ? 'No spec beside it.' : `Specs beside it: ${specs.join(', ')}.`}`;
  const specTwo = addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.') + '\n## Later\n\n- x\n'; // K1, K2
  const specOne = `${SAMPLE_SPEC}- R9. A want, because the thing fails without it. [1]\n`; // K10
  const planOne = `${SAMPLE_PLAN}\n## Later\n\n- x\n`; // K2
  let r = run({ 'SPEC-2.md': specOne, 'SPEC-1.md': specTwo, 'PLAN.md': planOne });
  assert.deepEqual(r.ls, [head(r.w, ['SPEC-1.md', 'SPEC-2.md']), 'The check of a write finds 2 item(s) in SPEC-1.md, 1 in SPEC-2.md and 1 in PLAN.md; the next write of a file prints them.']);
  r = run({ 'SPEC-1.md': specTwo, 'PLAN.md': SAMPLE_PLAN });
  assert.deepEqual(r.ls, [head(r.w, ['SPEC-1.md']), 'The check of a write finds 2 item(s) in SPEC-1.md; the next write of the file prints them.']);
  r = run({ 'SPEC-1.md': SAMPLE_SPEC, 'PLAN.md': planOne });
  assert.deepEqual(r.ls, [head(r.w, ['SPEC-1.md']), 'The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.']);
  r = run({ 'SPEC-1.md': specTwo, 'SPEC-2.md': specOne, 'PLAN.md': SAMPLE_PLAN });
  assert.deepEqual(r.ls[1], 'The check of a write finds 2 item(s) in SPEC-1.md and 1 in SPEC-2.md; the next write of a file prints them.');
  r = run({ 'SPEC-1.md': SAMPLE_SPEC, 'SPEC-2.md': specOne, 'PLAN.md': planOne });
  assert.deepEqual(r.ls[1], 'The check of a write finds 1 item(s) in SPEC-2.md and 1 in PLAN.md; the next write of a file prints them.', 'SPEC-1.md has no item and is left out');
  r = run({ 'SPEC-1.md': SAMPLE_SPEC, 'PLAN.md': SAMPLE_PLAN });
  assert.deepEqual(r.ls, [head(r.w, ['SPEC-1.md'])], 'the sample pair: no counts line and no last line');
  r = run({ 'PLAN.md': planOne });
  assert.deepEqual(r.ls, [head(r.w, []), 'The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.']);
});

test('hook A, the counts line: a K6 item counts once, under its spec file; K8 and P4 are not counted; K10 is counted; the items of a spec file are those of a write with the plan beside it', () => {
  const run = (files) => {
    const w = mkRoot();
    put(w, files);
    return linesOf(runEntry(HOOK_A, upsA(SID, w), w)).filter((l) => l.startsWith('The check of a write'));
  };
  const outline = SAMPLE_PLAN.replace('| A test on a spec and a plan with two steps | in work |', '| A test on a spec and a plan with two steps | outline |');
  assert.deepEqual(run({ 'SPEC-1.md': SAMPLE_SPEC, 'SPEC-7.md': SAMPLE_SPEC, 'PLAN.md': outline }), ['The check of a write finds 1 item(s) in SPEC-7.md and 1 in PLAN.md; the next write of a file prints them.'], 'step 7 has no row: one item, in SPEC-7.md; the outline block of step 1 is one item of the plan');
  assert.deepEqual(run({ 'SPEC-7.md': SAMPLE_SPEC, 'PLAN.md': SAMPLE_PLAN }), ['The check of a write finds 1 item(s) in SPEC-7.md; the next write of the file prints them.']);
  assert.deepEqual(run({ 'SPEC-1.md': SAMPLE_SPEC, 'PLAN.md': SAMPLE_PLAN.replace('| 1 | me |', '| 1 | 3 helpers |') }), [], 'a P4 item is not counted');
  assert.deepEqual(run({ 'SPEC-1.md': `${SAMPLE_SPEC}- R9. A want, because the thing fails without it. [1]\n- R10. A want, because the thing fails without it. [1]\n`, 'PLAN.md': SAMPLE_PLAN }), ['The check of a write finds 1 item(s) in SPEC-1.md; the next write of the file prints them.'], 'K10 is one item for the file');
  assert.deepEqual(run({ 'PLAN.md': SAMPLE_PLAN }), [], 'no spec beside a plan: no item');
  assert.deepEqual(run({ 'SPEC.md': `${SAMPLE_SPEC}\n## Later\n`, 'PLAN.md': SAMPLE_PLAN }), [], 'SPEC.md is not a spec file: it is not read');
});

test('K6 catch, the dots of an id: one dot at the end of the id is cut; a second dot at the end, or a dot inside an id, makes another step', () => {
  const plan = planWith([['3.1', 'one', 'B1', 'in work'], ['9', 'nine', 'B3a', 'in work']]);
  const k6 = (id) => ofKey(specItems(SAMPLE_SPEC, { id, other: plan }), 'K6').length;
  assert.equal(k6('9.'), 0, 'the id 9. is the step 9: one dot at the end is cut');
  assert.equal(k6('9..'), 1, 'the id 9.. is no row of the Steps table');
  assert.equal(k6('31'), 1, 'the id 31 is no row: the row 3.1 is another step');
  assert.equal(k6('3.1'), 0, 'control: the id 3.1 meets its row');
});

test('K2 catch, the step heading of a spec: a level-2 heading `Step 3: x` of a plan is an ordinary K2 item; the text that a spec holds one step is for a spec file (control)', () => {
  const plan = `${SAMPLE_PLAN}\n## Step 3: x\n`;
  const at = (items, text) => ofKey(items, 'K2').filter((g) => g.line === lineOf(text, '## Step 3: x')).map((g) => g.text);
  assert.deepEqual(at(planItems(plan), plan), ['"## Step 3: x" is not a field. Its lines go into a field, or leave.']);
  const spec = `${SAMPLE_SPEC}\n## Step 3: x\n`;
  assert.equal(at(specItems(spec, { id: '7' }), spec).length, 1, 'control: the heading of a spec file is a K2 item');
  assert.match(at(specItems(spec, { id: '7' }), spec)[0], /a spec holds one step/);
});

test('K10 catch, the requirement lines: a line that starts with spaces or with a star is no requirement line; a line `- R93.` is (control)', () => {
  const withLine = (line) => `${SAMPLE_SPEC}\n${line}\n`;
  const unmet = (text) => ofKey(specItems(text, { id: '7' }), 'K10').map((g) => g.text);
  const before = unmet(SAMPLE_SPEC);
  assert.deepEqual(unmet(withLine('  - R91. a thing [3]')), before, 'an indented line is no requirement line');
  assert.deepEqual(unmet(withLine('* R92. a thing [3]')), before, 'a line that starts with a star is no requirement line');
  assert.match(unmet(withLine('- R93. a thing [3]'))[0], /R93/, 'control: a line `- R93.` that no method meets is named');
});

test('K2 catch, the field names: the letter case of a field heading is counted, so `## requirements` is a K2 item; the sample spec with its headings in the template case gives no K2 item (control)', () => {
  const text = `${SAMPLE_SPEC}\n## requirements\n\nA line.\n`;
  assert.deepEqual(specKey(text, 'K2', { id: '7' }).filter((g) => g.line === lineOf(text, '## requirements')).map((g) => g.text), ['"## requirements" is not a field. Its lines go into a field, or leave.']);
  assert.deepEqual(specKey(SAMPLE_SPEC, 'K2', { id: '7' }), [], 'control: no K2 item in the sample spec');
});

test('K9 catch, the bound counts the last newline: a spec of 10000 chars whose last char is a newline gives no K9 item, one of 10001 chars gives it', () => {
  const head = '# A thing\n\n## What it is\n\n';
  const spec = (n) => `${head}${'x'.repeat(n - head.length - 1)}\n`;
  assert.equal(spec(10000).length, 10000);
  assert.equal(spec(10001).length, 10001);
  assert.deepEqual(specKey(spec(10000), 'K9', { id: '7' }), []);
  assert.deepEqual(specKey(spec(10001), 'K9', { id: '7' }), [{ key: 'K9', text: K9_SPEC(10001) }]);
});

test('hook A, line 1: the spec files are listed in the natural order of their ids: SPEC-8.md, SPEC-8a.md, SPEC-10.md', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': SAMPLE_PLAN, 'SPEC-10.md': SAMPLE_SPEC, 'SPEC-8a.md': SAMPLE_SPEC, 'SPEC-8.md': SAMPLE_SPEC });
  assert.equal(linesOf(runEntry(HOOK_A, upsA(SID, w), w))[0], `Plan of this session: ${planPath(w)}. Specs beside it: SPEC-8.md, SPEC-8a.md, SPEC-10.md.`);
});

test('hook B, the spec file of a step: one dot at the end of an id is cut, as under K6; the reviewer line names the file by its name on disk', () => {
  const reasonOf = (root, step) => JSON.parse(runEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: call(1, step) }, cwd: root.cwd }, root).stdout).hookSpecificOutput.permissionDecisionReason;
  const lineOfStep = (spec) => {
    const w = mkRoot();
    put(w, { 'PLAN.md': planOf({ steps: [['3', 'three', 'B1', 'in work']], blocks: [blockOf('3.', three('designer'))] }), ...(spec === null ? {} : { [spec]: SAMPLE_SPEC }) });
    return { w, line: reasonOf(w, '3').split('\n')[1] };
  };
  const reads = (w, file) => R2_T1(`It reads ${planFile(w, ID8)} and the spec of the step, ${join(planDir(w, ID8), file)}, and writes ${join(planDir(w, ID8), 'review-step-3.md')}.`);
  const a = lineOfStep('SPEC-3.md');
  assert.equal(a.line, reads(a.w, 'SPEC-3.md'), 'a block `Step 3.` and the file SPEC-3.md: the file is named');
  const b = lineOfStep('SPEC-3..md');
  assert.equal(b.line, reads(b.w, 'SPEC-3..md'), 'the file SPEC-3..md has the id `3.`, the same step as 3: the file is named by its name on disk');
  const c = lineOfStep('SPEC-4.md');
  assert.equal(c.line, R2_T1(`It reads ${planFile(c.w, ID8)} and writes ${join(planDir(c.w, ID8), 'review-step-3.md')}.`), 'control: the file of another step is not named');
});

test('specStepId catch, the id keeps its letter case: SPEC-2A.md is `2A`, and its K6 item with no row names step 2A and the file SPEC-2A.md', async () => {
  const { specStepId } = await import('../plan-lib.mjs');
  assert.equal(specStepId('SPEC-2A.md'), '2A');
  assert.equal(specStepId('C:\\x\\plan\\aaaa0001\\SPEC-2A.md'), '2A');
  const items = specItems(SAMPLE_SPEC, { id: specStepId('SPEC-2A.md'), other: planWith(STEPS) });
  assert.deepEqual(ofKey(items, 'K6').map((g) => [g.file, g.text]), [['SPEC-2A.md', NO_ROW('2A')]]);
});

// ---- hook B: the text of R2 ------------------------------------------------------------------------------------------------

test('hook B, R2 text: the reviewer line names the spec of the step when its file stands and holds T1; the last line is T2; the other lines are as before', () => {
  assert.equal(PIECE_HEAD.split('\n')[0].split('|').length - 2, 5, 'the builders write a five-column pieces table');
  const r = runCase(byId('r2a'));
  assert.equal(r.decision, 'R2');
  const lines = r.reason.split('\n');
  const review = join(planDir(r.w, ID8), 'review-step-8a.md');
  assert.equal(lines.length, 10);
  assert.equal(lines[0], `Blocked by plan-dispatch.mjs: step 8a of ${planFile(r.w, ID8)} has 3 pieces for other sessions and no ${review}.`);
  assert.equal(lines[1], R2_T1(`It reads ${planFile(r.w, ID8)} and the spec of the step, ${join(planDir(r.w, ID8), 'SPEC-8a.md')}, and writes ${review}.`));
  assert.equal(lines[2], '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.');
  assert.equal(lines[3], '2. What it would have to ask before it could do the first piece of step 8a from these files.');
  assert.equal(lines[4], '3. A wrong result of a piece that its Shown done by passes.');
  assert.equal(lines[5], '4. A row that stands for the work of several sessions.');
  assert.equal(lines[6], '5. A line that stands because the template has a place for it and gives no act.');
  assert.equal(lines[7], '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.');
  assert.equal(lines[8], 'A finding names its case. Change the plan for the findings, then send this call again.');
  assert.equal(lines[9], R2_T2(review));
  assert.ok(!r.reason.includes('Passes wrongly if') && !r.reason.includes('names no bar it moves') && !r.reason.includes('SPEC.md'));
  assert.ok(runCase({ files: base([blockOf('8a', [pieceRow(1, 'designer'), pieceRow(2, 'reviewer')])]) }).reason.includes('has 2 pieces for other sessions'));
});

test('hook B, R2 text, as one text: the refusal for a held step is the first line, T1 with its reads filled, the six items and T2 with the review path filled; with no spec file the reads has no spec', () => {
  const whole = (r, reads, review) => [
    `Blocked by plan-dispatch.mjs: step 8a of ${planFile(r.w, ID8)} has 3 pieces for other sessions and no ${review}.`,
    R2_T1(reads),
    '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.',
    '2. What it would have to ask before it could do the first piece of step 8a from these files.',
    '3. A wrong result of a piece that its Shown done by passes.',
    '4. A row that stands for the work of several sessions.',
    '5. A line that stands because the template has a place for it and gives no act.',
    '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.',
    'A finding names its case. Change the plan for the findings, then send this call again.',
    R2_T2(review),
  ].join('\n');
  let r = runCase(byId('r2a'));
  let review = join(planDir(r.w, ID8), 'review-step-8a.md');
  assert.equal(r.reason, whole(r, `It reads ${planFile(r.w, ID8)} and the spec of the step, ${join(planDir(r.w, ID8), 'SPEC-8a.md')}, and writes ${review}.`, review));
  r = runCase({ files: { 'PLAN.md': planOf({ blocks: [blockOf('8a', three('designer'))] }) } });
  review = join(planDir(r.w, ID8), 'review-step-8a.md');
  assert.equal(r.reason, whole(r, `It reads ${planFile(r.w, ID8)} and writes ${review}.`, review));
});

test('hook A, held step: the line for a step with 3 pieces for other sessions and no review is T3 with its values filled; text in the review file ends it, an empty file does not', () => {
  const w = mkRoot();
  put(w, base([blockOf('8a', three('designer'))]));
  const review = join(planDir(w, ID8), 'review-step-8a.md');
  const stepLines = () => linesOf(runEntry(HOOK_A, upsA(SID, w), w)).filter((l) => l.startsWith('Step '));
  assert.deepEqual(stepLines(), [HOLD_T3('8a', 3, review)]);
  writeFileSync(review, ' \n');
  assert.deepEqual(stepLines(), [HOLD_T3('8a', 3, review)], 'an empty review file: the hold stands');
  writeFileSync(review, 'He said pass it. [12]\n');
  assert.deepEqual(stepLines(), [], 'text in the review file: no line');
});

test('spec-template.md, T5: line 5 is the later-message line, right after line 4, with no blank line between; line 4 and the lines after it are as before', () => {
  const lines = SPEC_TEMPLATE.split('\n');
  assert.equal(lines[3], 'A requirement is his, with the seq of his messages in [ ], or it is marked (mine).');
  assert.equal(lines[4], 'A later message of his extends a requirement or sets another target, unless his words say it replaces the requirement.');
  assert.equal(lines[5], '');
  assert.equal(lines[6], '## What it is');
});

test('hook B, R2 text: with no spec file of the step the reviewer line is `It reads <plan> and writes <review>.`; the spec file of another step is not named', () => {
  const plan = planOf({ blocks: [blockOf('8a', three('designer'))] });
  for (const files of [{ 'PLAN.md': plan }, { 'PLAN.md': plan, 'SPEC-9.md': specOf(), 'SPEC-1.md': specOf() }, { 'PLAN.md': plan, 'SPEC.md': specOf() }]) {
    const r = runCase({ files });
    const lines = r.reason.split('\n');
    const review = join(planDir(r.w, ID8), 'review-step-8a.md');
    assert.equal(lines[1], R2_T1(`It reads ${planFile(r.w, ID8)} and writes ${review}.`), Object.keys(files).join(' '));
  }
});

test('hook B, R2 text: the spec of the step is the file of the step the refusal is about, also when the block stands in step-8a.md and when other steps have spec files', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': planOf({ steps: [['3', 'x', 'B1', 'outline']] }), 'step-3.md': blockOf('3', three('impl')), 'SPEC-3.md': specOf(), 'SPEC-4.md': specOf(), 'SPEC-2.md': specOf() });
  const reason = dispatch(w, PLAIN, SID);
  assert.ok(reason.includes(`and the spec of the step, ${join(planDir(w, ID8), 'SPEC-3.md')}, and writes ${join(planDir(w, ID8), 'review-step-3.md')}.`), reason);
  assert.ok(!reason.includes('SPEC-4.md') && !reason.includes('SPEC-2.md'), reason);
});

test('hook B: R1 and R2 read the plan alone: a spec file that is wrong in its text changes no decision, and a spec file that stands lifts no refusal', () => {
  const wrong = [`${specOf()}## Later\n`, 'x'.repeat(7000), '- R1. no seq\n\n| a | b |\n|---|---|\n| 1 | 2 |\n'];
  for (const spec of wrong) {
    assert.equal(runCase({ files: { ...base([blockOf('8a', three('designer'))]), 'SPEC-8a.md': spec } }).decision, 'R2');
    assert.equal(runCase({ files: { ...base([]), 'SPEC-8a.md': spec } }).decision, 'pass');
  }
});

// ---- the making of PLAN.md: hook A, hook B, the command ---------------------------------------------------------------------

test('hook A file making catch: a PLAN.md with no spec file beside it: hook A makes no spec file and writes no record; line 1 says so; the next run is the same', () => {
  const w = mkRoot();
  const planText = planWith(ALL_SERVED, []);
  put(w, { 'PLAN.md': planText });
  const ls = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
  assert.equal(ls[0], `Plan of this session: ${planFile(w, ID8)}. No spec beside it.`);
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), planText);
  assert.deepEqual(readdirSync(planDir(w, ID8)), ['PLAN.md']);
  assert.deepEqual(records(w, SID), []);
  const again = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
  assert.equal(again[0], `Plan of this session: ${planFile(w, ID8)}. No spec beside it.`);
  assert.deepEqual(records(w, SID), []);
});

test('hook A file making catch: a subagent with a plan folder and a PLAN.md gets no spec file; a subagent with no folder gets no file', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': planWith(ALL_SERVED, []) }, SUB8);
  runEntry(HOOK_A, upsA(SUB, w), w);
  assert.deepEqual(readdirSync(planDir(w, SUB8)), ['PLAN.md']);
  const w2 = mkRoot();
  assert.equal(runEntry(HOOK_A, upsA(SUB, w2), w2).stdout, '');
  assert.deepEqual(readdirSync(join(w2.cwd, 'plan')), []);
});

test('hook B file making catch: no plan: PLAN.md made and R1; a PLAN.md with no spec file: the plan as it was, no spec file made, no record, the decision on the plan', () => {
  const w = mkRoot();
  const r = runEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: PLAIN }, cwd: w.cwd }, w);
  assert.ok(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason.includes(R1_WHY));
  assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filled(TEMPLATE, SID));
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.deepEqual(records(w, SID).map((x) => x.event), ['made']);
  const w2 = mkRoot();
  const planText = planWith(ALL_SERVED, []);
  put(w2, { 'PLAN.md': planText });
  const r2 = runEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: PLAIN }, cwd: w2.cwd }, w2);
  assert.equal(r2.stdout, '', 'the filled plan passes');
  assert.equal(readFileSync(planFile(w2, ID8), 'utf8'), planText);
  assert.deepEqual(readdirSync(planDir(w2, ID8)), ['PLAN.md']);
  assert.deepEqual(records(w2, SID), []);
});

test('hook B file making catch: a subagent with its folder and a PLAN.md gets no spec file; with a folder and no PLAN.md it gets no file; with no folder, no file made', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': planWith(ALL_SERVED, []) }, SUB8);
  assert.equal(dispatch(w, PLAIN, SUB), null);
  assert.deepEqual(readdirSync(planDir(w, SUB8)), ['PLAN.md']);
  const w2 = mkRoot();
  mkdirSync(planDir(w2, SUB8), { recursive: true });
  assert.equal(dispatch(w2, PLAIN, SUB), null);
  assert.deepEqual(readdirSync(planDir(w2, SUB8)), []);
  const w3 = mkRoot();
  assert.equal(dispatch(w3, PLAIN, SUB), null);
  assert.ok(!existsSync(planDir(w3, SUB8)));
});

test('hook A file making catch: no script makes a spec file and no output line names SPEC.md: the command, hook A, hook B and hook C leave the folder with PLAN.md and .gitignore alone', () => {
  const w = mkRoot();
  const outputs = [
    `${makeByCommand(w, SID).out.join('\n')}\n`,
    runEntry(HOOK_A, upsA(SID, w), w).stdout,
    runEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: PLAIN }, cwd: w.cwd }, w).stdout,
    runEntry(HOOK_C, postC(SID, w, planPath(w)), w).stdout,
  ];
  assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
  for (const o of outputs) assert.ok(!o.includes('SPEC.md'), o);
});

// ---- the rule of spec M1: no plan hook reads `plan\hooks-on` ---------------------------------------------------------
// Each test below puts the file in each of its states (SWITCH_STATES) and expects the same answer in all of them: the answer hook C
// gave before this rule in a folder with an empty file.

const SUB_ID8 = SUB8;
/** The lines hook C prints for a write by the session `sid` of `file`, [] for no byte. */
const lineOfC = (w, sid, file, opts) => linesOf(runEntry(HOOK_C, postC(sid, w, file, opts), w));

test('no switch a1: hook C, a session the human talks to: a write of PLAN.md, of SPEC-1.md and of step-8a.md in its plan folder prints the items of the file as it stood with an empty `plan\\hooks-on`, with the file in each of its states', () => {
  for (const state of STATE_NAMES) {
    // the plan with a Who of 3 helpers: the item of P4 with its file and line
    const w1 = mkRoot();
    setSwitch(w1, state, ID8);
    const plan = planWith(STEPS, [blockOf('8a', [pieceRow(1, '3 helpers')])]);
    put(w1, { 'PLAN.md': plan });
    assert.deepEqual(lineOfC(w1, SID, planPath(w1)), [HOOK_C_FIRST, `PLAN.md:${lineOf(plan, '3 helpers')}: ${WHO_TEXT}`], `PLAN.md: ${state}`);
    // a spec file with a time in a line: the item of K1
    const w2 = mkRoot();
    setSwitch(w2, state, ID8);
    const spec = addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.');
    put(w2, { 'SPEC-1.md': spec });
    assert.deepEqual(lineOfC(w2, SID, specPath(w2), { tool: 'edit' }),
      [HOOK_C_FIRST, `SPEC-1.md: a date or a time in 1 line(s): ${lineOf(spec, '10:53')}. A line says what holds now, not when it was said or done.`], `SPEC-1.md: ${state}`);
    // a step file: P4 alone
    const w3 = mkRoot();
    setSwitch(w3, state, ID8);
    const step = blockOf('8a', [pieceRow(1, '3 helpers')]);
    put(w3, { 'step-8a.md': step });
    assert.deepEqual(lineOfC(w3, SID, join(planDir(w3, ID8), 'step-8a.md')), [HOOK_C_FIRST, `step-8a.md:${lineOf(step, '3 helpers')}: ${WHO_TEXT}`], `step-8a.md: ${state}`);
    assert.deepEqual(records(w1, SID).map((r) => r.event), ['rows'], `a plan write appends a rows record and no other: ${state}`);
  }
});

test('no switch a2: hook C acts for a session the human talks to in a folder of its choice: a folder at a path with a space and Chinese characters, with no `plan\\` before the plan folder is made', () => {
  const w = mkBareRoot();
  assert.ok(!existsSync(join(w.cwd, 'plan')), 'the folder had no plan\\');
  const plan = planWith(STEPS, [blockOf('8a', [pieceRow(1, '3 helpers')])]);
  put(w, { 'PLAN.md': plan });
  assert.deepEqual(lineOfC(w, SID, planPath(w)), [HOOK_C_FIRST, `PLAN.md:${lineOf(plan, '3 helpers')}: ${WHO_TEXT}`]);
  const spec = addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.');
  put(w, { 'SPEC-1.md': spec });
  assert.deepEqual(lineOfC(w, SID, specPath(w))[1], `SPEC-1.md: a date or a time in 1 line(s): ${lineOf(spec, '10:53')}. A line says what holds now, not when it was said or done.`);
  assert.deepEqual(readdirSync(join(w.cwd, 'plan')), [ID8], 'hook C made no file');
});

test('no switch a3: hook C, a bare-uuid session: acted on when its plan folder exists, no byte when it has none, with `plan\\hooks-on` in each of its states; the session the human talks to, writing the same file, gets the item (control)', () => {
  for (const state of STATE_NAMES) {
    const w = mkRoot();
    setSwitch(w, state, SUB_ID8);
    const plan = planWith(ALL_SERVED, [blockOf('8a', [pieceRow(1, 'helpers')])]);
    // a plan folder of another session (ID8) stands in the same folder; the subagent has none of its own yet
    put(w, { 'PLAN.md': plan }, ID8);
    assert.equal(runEntry(HOOK_C, postC(SUB, w, planFile(w, ID8)), w).stdout, '', `no plan folder of its own: ${state}`);
    assert.ok(runEntry(HOOK_C, postC(SID, w, planFile(w, ID8)), w).stdout.includes(WHO_TEXT), `control, the session the human talks to: ${state}`);
    // its own plan folder
    put(w, { 'PLAN.md': plan }, SUB_ID8);
    const own = lineOfC(w, SUB, planFile(w, SUB_ID8));
    assert.equal(own[0], HOOK_C_FIRST, state);
    assert.ok(own.some((l) => l.includes(WHO_TEXT)), `its own plan folder: ${state}: ${own.join(' | ')}`);
    put(w, { 'SPEC-1.md': addAfter(SAMPLE_SPEC, IN_SPEC, 'It stood at 10:53.') }, SUB_ID8);
    const spec = lineOfC(w, SUB, specFileOf(w, SUB_ID8, '1'));
    assert.ok(spec.some((l) => l.startsWith('SPEC-1.md: a date or a time in 1 line(s)')), `its spec file: ${state}: ${spec.join(' | ')}`);
    assert.deepEqual(records(w, SUB).filter((r) => r.event !== 'ids' && r.event !== 'rows'), [], `no plan record for it: ${state}`);
  }
});

test('no switch a4: actContext, called in this process: a session-<uuid> payload is acted on for a message, a subagent call and a write, with `plan\\hooks-on` in each of its states and in a folder with no plan\\; a bare-uuid session only when its plan folder exists', () => {
  const calls = (sid, w, file) => [
    ['hook A', { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt: 'go', cwd: w.cwd }, {}],
    ['hook B', { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: PLAIN }, cwd: w.cwd }, { subagentCall: true }],
    ['hook C', postC(sid, w, file), { writeCall: true }],
  ];
  const acts = (w, sid, file) => calls(sid, w, file).map(([name, input, opts]) => [name, inEnv(w, () => actContext(input, opts)) !== null]);
  for (const state of STATE_NAMES) {
    const w = mkRoot();
    setSwitch(w, state, ID8);
    assert.deepEqual(acts(w, SID, planFile(w, ID8)), [['hook A', true], ['hook B', true], ['hook C', true]], `the session the human talks to: ${state}`);
    const ws = mkRoot();
    setSwitch(ws, state, SUB_ID8);
    assert.deepEqual(acts(ws, SUB, planFile(ws, SUB_ID8)), [['hook A', false], ['hook B', false], ['hook C', false]], `a subagent with no plan folder: ${state}`);
    mkdirSync(planDir(ws, SUB_ID8), { recursive: true });
    assert.deepEqual(acts(ws, SUB, planFile(ws, SUB_ID8)), [['hook A', true], ['hook B', true], ['hook C', true]], `a subagent with its plan folder: ${state}`);
  }
  const b = mkBareRoot();
  assert.deepEqual(acts(b, SID, planFile(b, ID8)), [['hook A', true], ['hook B', true], ['hook C', true]], 'a folder with no plan\\');
});

// ---- the later plan, PLAN-LATER.md: spec M4, M5 and B6 --------------------------------------
// K9_PLAN, K9_SPEC and K9_LATER at the top of this file are the three warnings of the draft print, after the count.
// A test that holds an absence (no byte, no item, no word) holds it with a control: the same lookup on the file that has the thing
// finds it, so that the test fails on a copy of this folder with no later plan.

/** A later plan of exactly `n` chars: a heading, a step that waits, then one line of `a` that ends in a newline. */
const laterOf = (n) => {
  const head = '# Later\n\n## Step 5: a thing that waits\n\n- It waits for step 3.\n\n';
  assert.ok(n >= head.length + 2, `${n} chars is shorter than the head of a later plan`);
  return `${head}${'a'.repeat(n - head.length - 1)}\n`;
};
const laterPath = (w, id8 = ID8) => join(planDir(w, id8), 'PLAN-LATER.md');
/** What hook C prints for a write of `file` whose one item is `text`. */
const ONE_ITEM = (file, text) => ({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `${HOOK_C_FIRST}\n${file}: ${text}` } });
/** The payload of a write of `file` whose content is `text`, as the write tool sends it (the payloads of the tests above send `x`: hook C reads the file). */
const postLater = (w, file, text) => ({ ...postC(SID, w, file), tool_input: { file_path: file, content: text } });
/** Line 1 of hook A for the plan of `w`: `specs` are the spec files beside it, `later` says whether PLAN-LATER.md stands beside it. */
const line1 = (w, { specs = [], later = false } = {}) =>
  `Plan of this session: ${planPath(w)}. ${specs.length === 0 ? 'No spec beside it.' : `Specs beside it: ${specs.join(', ')}.`}${later ? ' Later plan beside it: PLAN-LATER.md.' : ''}`;
/** Names that are no later plan: another letter case of the name, another extension, another name. */
const NOT_LATER_NAMES = ['plan-later.md', 'Plan-Later.md', 'PLAN-later.md', 'PLAN-LATER.MD', 'PLAN-LATER.Md', 'PLAN-LATER.txt', 'PLAN-LATER.md.txt', 'PLAN-LATER-2.md', 'PLAN_LATER.md', 'LATER.md', 'xPLAN-LATER.md'];
const sizedPlan = (n) => SAMPLE_PLAN + 'a'.repeat(n - SAMPLE_PLAN.length);
const sizedSpec = (n) => SAMPLE_SPEC + 'a'.repeat(n - SAMPLE_SPEC.length);

test('K9 text, the run: plan-write.mjs after a write of PLAN.md of 10001 chars prints the plan\'s warning, and after a write of SPEC-1.md of 10001 chars the spec\'s, with the size of the file as the count; at 10000 chars it prints no byte', () => {
  const written = (w, file) => runEntry(HOOK_C, postC(SID, w, file), w).stdout;
  const w = mkRoot();
  put(w, { 'PLAN.md': sizedPlan(10001) });
  assert.deepEqual(JSON.parse(written(w, planPath(w))), ONE_ITEM('PLAN.md', K9_PLAN(10001)));
  put(w, { 'PLAN.md': sizedPlan(10336) });
  assert.deepEqual(JSON.parse(written(w, planPath(w))), ONE_ITEM('PLAN.md', K9_PLAN(10336)), 'the count is the size of the file');
  put(w, { 'PLAN.md': sizedPlan(10000) });
  assert.equal(written(w, planPath(w)), '');
  const ws = mkRoot();
  put(ws, { 'SPEC-1.md': sizedSpec(10001) });
  assert.deepEqual(JSON.parse(written(ws, specPath(ws))), ONE_ITEM('SPEC-1.md', K9_SPEC(10001)));
  put(ws, { 'SPEC-1.md': sizedSpec(10336) });
  assert.deepEqual(JSON.parse(written(ws, specPath(ws))), ONE_ITEM('SPEC-1.md', K9_SPEC(10336)), 'the count is the size of the file');
  put(ws, { 'SPEC-1.md': sizedSpec(10000) });
  assert.equal(written(ws, specPath(ws)), '');
});

test('the later plan, its name: plan-lib.mjs exports LATER_NAME, PLAN-LATER.md in capitals, and the item of a later plan names that file', async () => {
  const lib = await import('../plan-lib.mjs');
  assert.equal(lib.LATER_NAME, 'PLAN-LATER.md');
  assert.deepEqual(lib.writeItems('later', laterOf(10001)).map((g) => g.file), [lib.LATER_NAME]);
});

test('writtenKind, the later plan: PLAN-LATER.md in a plan folder is `later`, also in a home folder with a space and Chinese characters; the kinds plan, spec and step stand', () => {
  const f = (n) => `C:\\x\\plan\\aaaa0001\\${n}`;
  assert.equal(writtenKind(f('PLAN-LATER.md')), 'later');
  assert.equal(writtenKind('D:\\a folder\\桌面 work\\plan\\bbbb0002\\PLAN-LATER.md'), 'later', 'a home folder with a space and Chinese characters');
  assert.equal(writtenKind(f('PLAN.md')), 'plan');
  assert.equal(writtenKind(f('SPEC-1.md')), 'spec');
  assert.equal(writtenKind(f('step-8a.md')), 'step');
});

test('writtenKind, the later plan: PLAN-LATER.md outside `plan\\<id8>\\` has no kind, nor has a name in another letter case or another name in a plan folder; PLAN-LATER.md in a plan folder is `later` (control)', () => {
  const f = (n) => `C:\\x\\plan\\aaaa0001\\${n}`;
  assert.equal(writtenKind(f('PLAN-LATER.md')), 'later', 'control');
  for (const name of NOT_LATER_NAMES) assert.equal(writtenKind(f(name)), null, name);
  for (const path of ['PLAN-LATER.md', 'C:\\x\\PLAN-LATER.md', 'C:\\x\\plan\\PLAN-LATER.md', 'C:\\x\\plan\\notanid\\PLAN-LATER.md', 'C:\\x\\plan\\aaaa0001\\sub\\PLAN-LATER.md', 'C:\\x\\other\\aaaa0001\\PLAN-LATER.md', 'C:\\x\\plan\\aaaa0001\\PLAN-LATER.md\\x.md']) {
    assert.equal(writtenKind(path), null, path);
  }
});

test('writeItems later, the bound: a later plan of 10001 chars is one K9 item of PLAN-LATER.md with the text of the later plan and no line; 10000 chars, 9999 and fewer give no item', () => {
  assert.deepEqual(writeItems('later', laterOf(10001)), [{ file: 'PLAN-LATER.md', key: 'K9', text: K9_LATER(10001) }]);
  assert.deepEqual(writeItems('later', laterOf(25000)), [{ file: 'PLAN-LATER.md', key: 'K9', text: K9_LATER(25000) }], 'the count is the size of the text');
  for (const n of [10000, 9999, 8000, 6001, 100]) assert.deepEqual(writeItems('later', laterOf(n)), [], `${n} chars`);
  assert.deepEqual(writeItems('later', ''), []);
});

test('writeItems later, the size is text.length in UTF-16 units: 10000 chars of two bytes, and 5000 pairs of units, are not over the bound; one unit more is', () => {
  const head = '# Later\n\n';
  const twoByte = head + 'é'.repeat(10000 - head.length);
  assert.equal(twoByte.length, 10000);
  assert.ok(Buffer.byteLength(twoByte) > 10000);
  assert.deepEqual(writeItems('later', twoByte), [], 'over 10000 bytes, not over 10000 chars');
  assert.deepEqual(writeItems('later', `${twoByte}é`).map((g) => g.text), [K9_LATER(10001)]);
  const pairs = '😀'.repeat(5000);
  assert.equal(pairs.length, 10000);
  assert.deepEqual(writeItems('later', pairs), [], 'a count by code points would be 5000 either way; 10000 units are not over the bound');
  assert.deepEqual(writeItems('later', `${pairs}a`).map((g) => g.text), [K9_LATER(10001)]);
  assert.deepEqual(writeItems('later', '😀'.repeat(5001)).map((g) => g.text), [K9_LATER(10002)], 'a pair of units counts as two');
});

test('writeItems later, no check of form runs on it: a date, a heading that is no field, a Who of 3 helpers, a done step and a want no method meets give no item at 10000 chars and no item but K9 at 10001', () => {
  const body = 'It stood at 10:53 on 2026-12-03.\n\n## Later 1\n\n- x\n\n| Piece | Who | Produces | Shown done by | State |\n|---|---|---|---|---|\n| 1 | 3 helpers | f1.md | B1 | in work |\n\n| # | Reason | Step | Proved by | State |\n|---|---|---|---|---|\n| 1 | a -> b -> c | a thing | B1 | done |\n\n- R9. A want, because the thing fails without it. [1]\n\n## Step 3: x\n\n';
  const sized = (n) => body + 'a'.repeat(n - body.length);
  assert.ok(planItems(sized(9000)).length > 0, 'control: the same text read as a plan has items');
  assert.deepEqual(writeItems('later', sized(10000)), []);
  assert.deepEqual(writeItems('later', sized(10001)), [{ file: 'PLAN-LATER.md', key: 'K9', text: K9_LATER(10001) }]);
});

test('hook C, the later plan: a write of PLAN-LATER.md of 10001 chars in the plan folder of the session prints the item of the later plan as its one item; of 10000 chars it prints no byte', () => {
  const w = mkRoot();
  const written = (n) => {
    put(w, { 'PLAN-LATER.md': laterOf(n) });
    return runEntry(HOOK_C, postLater(w, laterPath(w), laterOf(n)), w);
  };
  const over = written(10001);
  assert.deepEqual(JSON.parse(over.stdout), ONE_ITEM('PLAN-LATER.md', K9_LATER(10001)));
  assert.deepEqual(JSON.parse(written(10336).stdout), ONE_ITEM('PLAN-LATER.md', K9_LATER(10336)), 'the count is the size of the file');
  assert.equal(written(10000).stdout, '');
  assert.equal(written(9999).stdout, '');
});

test('hook C, the later plan: no check of form runs on it: a later plan of 9000 chars with a time, a Who of 3 helpers and a heading that is no field prints no byte, and at 10001 chars the K9 item alone; the same text as PLAN.md has items (control)', () => {
  const body = `It stood at 10:53.\n\n## Later 1\n\n- x\n\n${blockOf('8a', [pieceRow(1, '3 helpers')])}\n`;
  const sized = (n) => body + 'a'.repeat(n - body.length);
  const wp = mkRoot();
  put(wp, { 'PLAN.md': sized(9000) });
  const asPlan = linesOf(runEntry(HOOK_C, postC(SID, wp, planPath(wp)), wp)).join('\n');
  assert.ok(asPlan.includes(WHO_TEXT) && asPlan.includes(NOT_A_FIELD('## Later 1')), `control: PLAN.md with this text has its items: ${asPlan}`);
  const w = mkRoot();
  const written = (n) => {
    put(w, { 'PLAN-LATER.md': sized(n) });
    return runEntry(HOOK_C, postLater(w, laterPath(w), sized(n)), w).stdout;
  };
  assert.equal(written(9000), '');
  assert.deepEqual(JSON.parse(written(10001)), ONE_ITEM('PLAN-LATER.md', K9_LATER(10001)));
});

test('hook A, line 1 with a later plan: PLAN-LATER.md in the plan folder ends line 1 with ` Later plan beside it: PLAN-LATER.md.`, after the spec files or after `No spec beside it.`; no line follows it, and the counts line is the one of the files without it', () => {
  const run = (files) => {
    const w = mkRoot();
    put(w, files);
    return { w, ls: linesOf(runEntry(HOOK_A, upsA(SID, w), w)) };
  };
  let r = run({ 'PLAN.md': SAMPLE_PLAN, 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(r.ls, [line1(r.w, { later: true })], 'no spec beside the plan');
  assert.equal(r.ls[0], `Plan of this session: ${planPath(r.w)}. No spec beside it. Later plan beside it: PLAN-LATER.md.`);
  r = run({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC, 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(r.ls, [`Plan of this session: ${planPath(r.w)}. Specs beside it: SPEC-1.md. Later plan beside it: PLAN-LATER.md.`], 'a spec beside the plan');
  r = run({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-10.md': SAMPLE_SPEC, 'SPEC-8a.md': SAMPLE_SPEC, 'SPEC-8.md': SAMPLE_SPEC, 'PLAN-LATER.md': laterOf(500) });
  assert.equal(r.ls[0], `Plan of this session: ${planPath(r.w)}. Specs beside it: SPEC-8.md, SPEC-8a.md, SPEC-10.md. Later plan beside it: PLAN-LATER.md.`, 'the later plan stands after the list of the spec files');
  // The check of a write finds ... does not read the later plan: a later plan over the bound adds no item to the counts line.
  const planOne = `${SAMPLE_PLAN}\n## Later\n\n- x\n`; // K2
  r = run({ 'PLAN.md': planOne, 'PLAN-LATER.md': laterOf(10001) });
  assert.deepEqual(r.ls, [line1(r.w, { later: true }), 'The check of a write finds 1 item(s) in PLAN.md; the next write of the file prints them.']);
  r = run({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC, 'PLAN-LATER.md': laterOf(10001) });
  assert.deepEqual(r.ls, [line1(r.w, { specs: ['SPEC-1.md'], later: true })], 'a later plan of 10001 chars: line 1 alone, no counts line');
});

test('hook A, line 1 with no later plan file: line 1 is as before and has no word of a later plan; the same folder with PLAN-LATER.md has the sentence (control)', () => {
  const w = mkRoot();
  put(w, { 'PLAN.md': SAMPLE_PLAN });
  const without = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
  assert.deepEqual(without, [`Plan of this session: ${planPath(w)}. No spec beside it.`]);
  assert.ok(!without.join('\n').includes('PLAN-LATER'), without.join('\n'));
  assert.ok(!/later plan/i.test(without.join('\n')), without.join('\n'));
  const ws = mkRoot();
  put(ws, { 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, ws), ws)), [`Plan of this session: ${planPath(ws)}. Specs beside it: SPEC-1.md.`]);
  put(ws, { 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, ws), ws)), [line1(ws, { specs: ['SPEC-1.md'], later: true })], 'control: with the file the sentence is there');
});

test('hook A, line 1 names no folder PLAN-LATER.md: a folder of that name beside the plan, with files in it, gives line 1 as before; the file of that name gives the sentence (control)', () => {
  const dirMade = (files) => {
    const w = mkRoot();
    put(w, files);
    mkdirSync(laterPath(w), { recursive: true });
    writeFileSync(join(laterPath(w), 'note.md'), laterOf(500));
    writeFileSync(join(laterPath(w), 'PLAN-LATER.md'), laterOf(10001));
    return w;
  };
  const w = dirMade({ 'PLAN.md': SAMPLE_PLAN });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, w), w)), [line1(w)], 'no spec beside the plan');
  const ws = dirMade({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, ws), ws)), [line1(ws, { specs: ['SPEC-1.md'] })], 'a spec beside the plan');
  const wf = mkRoot();
  put(wf, { 'PLAN.md': SAMPLE_PLAN, 'SPEC-1.md': SAMPLE_SPEC, 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, wf), wf)), [line1(wf, { specs: ['SPEC-1.md'], later: true })], 'control: a file of that name');
});

test('hook A, line 1 names no file in another letter case or of another name: plan-later.md and the others of the list give line 1 as before, with a spec beside the plan or with no spec; PLAN-LATER.md gives the sentence (control)', () => {
  for (const name of NOT_LATER_NAMES) {
    for (const specs of [[], ['SPEC-1.md']]) {
      const w = mkRoot();
      put(w, { 'PLAN.md': SAMPLE_PLAN, [name]: laterOf(500), ...Object.fromEntries(specs.map((s) => [s, SAMPLE_SPEC])) });
      assert.ok(readdirSync(planDir(w, ID8)).includes(name), `the file is on disk as ${name}`);
      assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, w), w)), [line1(w, { specs })], `${name}, specs: ${specs.length}`);
    }
  }
  const wc = mkRoot();
  put(wc, { 'PLAN.md': SAMPLE_PLAN, 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, wc), wc)), [line1(wc, { later: true })], 'control');
});

test('hook A, line 1 with no PLAN.md: a bare-uuid session with PLAN-LATER.md and no PLAN.md gets no byte, and a session whose plan was removed gets the line of the removal with no word of the later plan; with a PLAN.md the sentence is there (control)', () => {
  // a bare-uuid session: hook A makes no plan for it
  const sub = mkRoot();
  put(sub, { 'PLAN-LATER.md': laterOf(500) }, SUB8);
  assert.equal(runEntry(HOOK_A, upsA(SUB, sub), sub).stdout, '', 'no PLAN.md');
  put(sub, { 'PLAN.md': SAMPLE_PLAN }, SUB8);
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SUB, sub), sub)), [`Plan of this session: ${planFile(sub, SUB8)}. No spec beside it. Later plan beside it: PLAN-LATER.md.`], 'control: with PLAN.md');
  // a session the human talks to: hook A made the plan, then it was removed
  const w = mkRoot();
  runEntry(HOOK_A, upsA(SID, w), w);
  rmSync(planPath(w));
  put(w, { 'PLAN-LATER.md': laterOf(500) });
  assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, w), w)), [`This session has no plan file: the one made ${nodeClock(NOW)} was removed. For new work make it again: node "${MAKE}"`]);
});

// ---- the cases that run a script as a process -------------------------------------------------------------------------------
// The cases above call the function a hook script or the command runs, in this process. What only a process shows stays a process
// case, and is in this suite: the JSON a script reads on stdin, what it prints on stdout and stderr, its exit code, the line of an
// error in errors.log, and the arguments and environment variables of the command. Each case spawns the script (spawnEntry, spawnNode)
// with no wait, and the cases of the suite run at the same time: each works in a folder and a state folder of its own. The case of hook A
// that makes a plan is the one that checks the made file's time against Windows's: it sets no PLAN_FILE_CLOCK and starts powershell.exe.
describe('the scripts run as processes', { concurrency: true }, () => {
  test('P4 catch: plan-write.mjs after a write of PLAN.md with a Who of 3 helpers prints the item with its file and line; the same write again prints it again; one `rows` record is written', async () => {
    const w = mkRoot();
    const text = planWith(STEPS, [blockOf('8a', [pieceRow(1, '3 helpers')])]);
    put(w, { 'PLAN.md': text });
    const line = text.split('\n').findIndex((l) => l.includes('3 helpers')) + 1;
    const first = await spawnEntry(HOOK_C, postC(SID, w, planPath(w)), w);
    assert.deepEqual(JSON.parse(first.stdout), { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `${HOOK_C_FIRST}\nPLAN.md:${line}: ${WHO_TEXT}` } });
    assert.equal(runEntry(HOOK_C, postC(SID, w, planPath(w)), w).stdout, first.stdout, 'the same write again, by the function in this process: the same bytes');
    assert.deepEqual(records(w, SID).map((r) => r.event), ['rows'], 'a plan write appends a rows record, once: the same write again appends no second');
  });

  // A folder named like a spec file is no spec file: the hooks do not read it, do not throw, and name it nowhere.
  test('a folder named SPEC-7.md beside the plan is no spec file: hook A does not list it and counts no item, hook B names no spec of its step, hook C reads it at no write; no hook throws; a file of that name is the control', async () => {
    const dirMade = (files, name = 'SPEC-7.md') => {
      const w = mkRoot();
      put(w, files);
      mkdirSync(join(planDir(w, ID8), name));
      writeFileSync(join(planDir(w, ID8), name, 'note.md'), `# inside\n\nat 10:53\n`);
      return w;
    };
    // hook A
    const w = dirMade({ 'PLAN.md': SAMPLE_PLAN });
    const ls = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
    assert.deepEqual(ls, [`Plan of this session: ${planPath(w)}. No spec beside it.`], 'line 1 lists no spec and no counts line follows');
    const wf = mkRoot();
    put(wf, { 'PLAN.md': SAMPLE_PLAN, 'SPEC-7.md': SAMPLE_SPEC });
    assert.deepEqual(linesOf(runEntry(HOOK_A, upsA(SID, wf), wf)), [`Plan of this session: ${planPath(wf)}. Specs beside it: SPEC-7.md.`, 'The check of a write finds 1 item(s) in SPEC-7.md; the next write of the file prints them.'], 'control: a file of that name is listed and its K6 item is counted');
    const w2 = dirMade({ 'PLAN.md': SAMPLE_PLAN, 'SPEC-2.md': SAMPLE_SPEC }, 'SPEC-1.md');
    assert.equal(linesOf(runEntry(HOOK_A, upsA(SID, w2), w2))[0], `Plan of this session: ${planPath(w2)}. Specs beside it: SPEC-2.md.`, 'a folder SPEC-1.md beside the file SPEC-2.md: the file is listed and the folder is not');
    assert.equal(runEntry(HOOK_C, postC(SID, w2, join(planDir(w2, ID8), 'SPEC-1.md')), w2).stdout, '', 'a write at the path of the folder SPEC-1.md: no byte');
    // hook C: a write of the plan, and a write at the path of the folder
    assert.equal(runEntry(HOOK_C, postC(SID, w, planPath(w)), w).stdout, '', 'the plan write gives no K6 item for the folder');
    // The two runs below are processes: the exit code, the stderr and errors.log are the script's own.
    const wErr = mkRoot();
    mkdirSync(planFile(wErr, ID8), { recursive: true });
    const [atFolder, atPlanFolder] = await Promise.all([
      spawnEntry(HOOK_C, postC(SID, w, join(planDir(w, ID8), 'SPEC-7.md')), w),
      spawnEntry(HOOK_C, postC(SID, wErr, planFile(wErr, ID8)), wErr),
    ]);
    assert.equal(atFolder.stdout, '', 'a write at the path of the folder: no byte');
    assert.equal(atFolder.status, 0, 'a write at the path of the folder: exit 0');
    assert.equal(atFolder.stderr, '', 'a write at the path of the folder: an empty stderr');
    // A hook that meets an error prints no byte, exits 0 and writes a line to errors.log: a write at the folder path that reads the folder as a file would show there.
    assert.ok(!existsSync(join(w.state, 'errors.log')), 'a write at the path of the folder: no line in errors.log');
    assert.equal(atPlanFolder.stdout, '', 'control: a write at the path of a folder named PLAN.md prints no byte');
    assert.match(readFileSync(join(wErr.state, 'errors.log'), 'utf8'), /plan-write\.mjs .*EISDIR/, 'control: a folder read as a file leaves a line in errors.log');
    assert.deepEqual(runC(wf, planPath(wf)), [HOOK_C_FIRST, `SPEC-7.md: ${NO_ROW(7)}`], 'control: the plan write names the file of that name');
    // hook B: the reviewer line of step 8a
    const wb = dirMade({ 'PLAN.md': base([blockOf('8a', three('designer'))])['PLAN.md'] }, 'SPEC-8a.md');
    const reasonOf = (root) => JSON.parse(runEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: call(1, '8a') }, cwd: root.cwd }, root).stdout).hookSpecificOutput.permissionDecisionReason;
    const review = join(planDir(wb, ID8), 'review-step-8a.md');
    assert.equal(reasonOf(wb).split('\n')[1], R2_T1(`It reads ${planFile(wb, ID8)} and writes ${review}.`));
    const wbf = mkRoot();
    put(wbf, { ...base([blockOf('8a', three('designer'))]), 'SPEC-8a.md': SAMPLE_SPEC });
    assert.equal(reasonOf(wbf).split('\n')[1], R2_T1(`It reads ${planFile(wbf, ID8)} and the spec of the step, ${specFileOf(wbf, ID8, '8a')}, and writes ${join(planDir(wbf, ID8), 'review-step-8a.md')}.`), 'control: a file of that name is named');
  });

  test('hook B file making catch, the made file: in an empty temp root hook B makes PLAN.md and a .gitignore, with the path of spec-template.md in its header; the made record has no specHash (the check of the file hook A made before this rule)', async () => {
    const w = mkRoot();
    const r = await spawnEntry(HOOK_B, { session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'subagent', tool_input: { description: 'x', prompt: PLAIN }, cwd: w.cwd }, w);
    assert.ok(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason.includes(R1_WHY));
    const text = readFileSync(planFile(w, ID8), 'utf8');
    assert.equal(text, filled(TEMPLATE, SID));
    assert.ok(text.includes(`Holder: ${SID}, since ${nodeClock(NOW)}. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`), text.split('\n')[2]);
    assert.ok(!text.includes('{'), 'no field left');
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
    const made = records(w, SID);
    assert.equal(made.length, 1);
    assert.deepEqual(Object.keys(made[0]).sort(), ['cwd', 'event', 'hash', 'local', 'time']);
    assert.equal(made[0].event, 'made');
    assert.ok(made[0].hash && !('specHash' in made[0]));
  });

  test('hook A file making catch, the made file: in an empty temp root, with no `plan\\hooks-on`, hook A makes PLAN.md and a .gitignore, with the path of spec-template.md in its header; line 1 ends `(made now)`; the made record has no specHash; the next run makes no file and no record', async () => {
    const w = mkRoot();
    const [run, windowsTime] = await Promise.all([spawnEntry(HOOK_A, upsA(SID, w), w, { windowsClock: true }), winLocal(NOW)]);
    const ls = linesOf(run);
    assert.ok(ls.length >= 1, 'hook A printed no byte for a session the human talks to that has no plan');
    const text = readFileSync(planFile(w, ID8), 'utf8');
    assert.equal(text, filled(TEMPLATE, SID, windowsTime));
    assert.ok(text.includes(`Holder: ${SID}, since ${windowsTime}. The spec of step N is SPEC-N.md beside this file, written by ${SPEC_TEMPLATE_PATH}.`), text.split('\n')[2]);
    assert.ok(!text.includes('{'), 'no field left');
    assert.equal(ls[0], `Plan of this session: ${planFile(w, ID8)} (made now). No spec beside it.`);
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
    const made = records(w, SID);
    assert.equal(made.length, 1);
    assert.deepEqual(Object.keys(made[0]).sort(), ['cwd', 'event', 'hash', 'local', 'time']);
    assert.equal(made[0].event, 'made');
    assert.ok(made[0].hash && !('specHash' in made[0]));
    const again = linesOf(runEntry(HOOK_A, upsA(SID, w), w));
    assert.equal(again[0], `Plan of this session: ${planFile(w, ID8)}. No spec beside it.`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), text);
    assert.equal(records(w, SID).length, 1, 'the next run writes no record');
    // a subagent (bare uuid) with no folder: no plan made for it (R5)
    const sub = mkRoot();
    assert.equal(runEntry(HOOK_A, upsA(SUB, sub), sub).stdout, '');
    assert.ok(!existsSync(planDir(sub, SUB8)), 'no plan folder made for a bare-uuid session');
    assert.deepEqual(records(sub, SUB), []);
  });

  test('hook A file making catch: the command plan-make.mjs --id <id> makes PLAN.md and a .gitignore; the id may be bare; no id, or an id that does not match, is exit 1 with one line on stderr', async () => {
    const w = mkRoot();
    const make = (args, { env = {} } = {}) => {
      const e = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node' };
      delete e.CLAUDE_CODE_SESSION_ID; // a run inside a Claude Code session has it; the command takes it as the id when there is no `--id`
      delete e.CLAUDECODE; // a run inside a Claude Code session has it; the command reads no such variable
      return spawnNode([MAKE, ...args], { cwd: w.cwd, env: { ...e, ...env } });
    };
    const a = await make(['--id', SID]);
    assert.equal(a.status, 0, a.stderr);
    assert.equal(a.stdout, `Plan of this session: ${planFile(w, ID8)} (made now).\n`);
    assert.equal(readFileSync(planFile(w, ID8), 'utf8'), filled(TEMPLATE, SID));
    assert.deepEqual(readdirSync(planDir(w, ID8)).sort(), ['.gitignore', 'PLAN.md']);
    // The runs after the first do not wait for each other: the first run made the file the second finds, the folders of the others are their own.
    const [b, c, d, noId, badId] = await Promise.all([
      make(['--id', SID]),
      make(['--id', SUB]),
      make([], { env: { CLAUDE_CODE_SESSION_ID: 'aaaa0003-0000-4000-8000-000000000003' } }),
      make([]),
      make(['--id', 'abc']),
    ]);
    assert.equal(b.stdout, `Plan of this session: ${planFile(w, ID8)} (it was there).\n`);
    assert.equal(c.status, 0);
    assert.deepEqual(readdirSync(planDir(w, SUB8)).sort(), ['.gitignore', 'PLAN.md']);
    assert.equal(d.status, 0, 'the id from CLAUDE_CODE_SESSION_ID');
    assert.ok(existsSync(planFile(w, 'aaaa0003')));
    for (const r of [noId, badId]) {
      assert.equal(r.status, 1);
      assert.equal(r.stdout, '');
      assert.equal(r.stderr.trim().split('\n').length, 1);
    }
    assert.match(noId.stderr, /no session id: pass --id <id>, or set CLAUDE_CODE_SESSION_ID\./);
    assert.match(badId.stderr, /does not start with 8 characters/);
    const lib = makeOwnPlan({}, w.cwd, ['--id']);
    assert.equal(lib.code, 1);
  });

  test('hook C, the later plan: no byte for a folder named PLAN-LATER.md, for a file in another letter case or of another name, and for PLAN-LATER.md outside the plan folder of the session; the file PLAN-LATER.md of 10001 chars in the plan folder prints its item (control)', async () => {
    const big = laterOf(10001);
    const written = (w, file) => runEntry(HOOK_C, postLater(w, file, big), w);
    const wc = mkRoot();
    put(wc, { 'PLAN-LATER.md': big });
    assert.deepEqual(JSON.parse(written(wc, laterPath(wc)).stdout), ONE_ITEM('PLAN-LATER.md', K9_LATER(10001)), 'control');
    // a folder of that name, with a file of 10001 chars inside it: the script reads the folder as a file, meets an error, and prints no byte
    // and exits 0 (its catch is the script's own: a process run, as the function throws)
    const wf = mkRoot();
    mkdirSync(laterPath(wf), { recursive: true });
    writeFileSync(join(laterPath(wf), 'note.md'), big);
    assert.equal((await spawnEntry(HOOK_C, postLater(wf, laterPath(wf), big), wf)).stdout, '', 'a write at the path of a folder named PLAN-LATER.md: no byte');
    // another letter case, another extension, another name: the file stands in the plan folder and is over the bound
    for (const name of NOT_LATER_NAMES) {
      const w = mkRoot();
      put(w, { [name]: big });
      assert.ok(readdirSync(planDir(w, ID8)).includes(name), `the file is on disk as ${name}`);
      assert.equal(written(w, join(planDir(w, ID8), name)).stdout, '', name);
    }
    // PLAN-LATER.md in the home folder, in plan\, in a folder that is no id8 and in a subfolder of the plan folder
    const wo = mkRoot();
    for (const dir of [wo.cwd, join(wo.cwd, 'plan'), join(wo.cwd, 'plan', 'notanid'), join(planDir(wo, ID8), 'sub')]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'PLAN-LATER.md'), big);
      assert.equal(written(wo, join(dir, 'PLAN-LATER.md')).stdout, '', dir);
    }
  });
});
