// Tests for the reminder of hook A: SPEC-8.md (the spec of step 8 of the plan), bars B1 to B6, B9 and B10.
// Hook A (`cc-hook.mjs plan-file.mjs`, the UserPromptSubmit row) gives main one more line when the human has typed 5 messages since
// PLAN.md and the spec files beside it last changed on disk; `dump-transcript.cjs --human` stops printing a message of another session as his.
//   B1a-B1b   main, a filled plan, 5 typed messages after the plan's change time: today's line, then the reminder with 5 and the five seqs
//             (the five of one form; the five of five forms the reader prints, a question-box answer among them)
//   B2a-B2b   4 such messages; 4 after the change time and one at exactly the change time: today's output
//   B3a-B3b   slash commands of Claude Code and harness texts are no messages: 3 typed and 2 of those, no line; with 2 more typed, the line with 5
//   B4a-B4c   6 messages and a SPEC file changed after the third: no line (the count is 3); a SPEC file changed after the first: the line with 5;
//             files beside the plan that are no spec file, changed after the third: the line with 6
//   B5        the one transcript growing from 5 to 15 messages, the hook run at the 11 sizes in a row: the line at 5, 10 and 15 and at no size between
//   B6a-B6g   the blank plan; no plan; a lead's payload; no transcript_path; a transcript_path whose file is not there; plan-file.mjs given
//             the payload as Claude Code sends it (session id with no `session-` in front): today's output; and the control, the same transcript and a filled plan: the line
//   B9        the line at 5, then PLAN.md changed, then 5 more messages: none at the 4 messages after the change, the line at the fifth
//   B10a-B10d the reader with `--human`: a message another session sent (`rowSource` `recorded`) is not printed and the typed ones around it are;
//             without `--human` the output is as before; a line with another `rowSource` is still printed
// The line is the one of SPEC-8.md ("What it is"), copied letter for letter into REMINDER; B1a is the one test that holds it as a whole (R9), the others read the count and the seqs out of it. The lines of "today"
// (the plan line, the Not filled in line, the default output of the reader) are the output of a run of the plugin before the change.
// Every case runs in a folder of its own under the temp folder (made-up session id, no path or id of the machine): the hook runs in a
// folder other than the payload's cwd, with PLAN_FILE_STATE_DIR, HOME and TEMP in the case's folder and the clock PLAN_FILE_NOW. Times in the
// transcripts and the change times of the plan files are made up (year 2099): a message is later than a change time when its minute is higher,
// and the plan the hook makes itself (the real clock) is older than every message.
// How a case runs the code:
//   - hook A's decision (what `plan-file.mjs` prints) is `planFileAnswer` of plan-lib.mjs, which `plan-file.mjs` runs on the payload. The cases
//     that check what hook A prints call it in this process (outputOf), with the payload as cc-hook.mjs's `translate` gives it to the script (the
//     session id as `session-<id>`): in a worker thread of the case, which has the case's environment (`env` of the worker) and
//     so changes no environment of this process. plan-lib.mjs starts the reader `dump-transcript.cjs --human` with spawnSync inside the call, which
//     holds its thread; the cases have a thread each, so their readers run at the same time. The cases that check how the script is started keep
//     the process: B1a, B6c, B6g through `cc-hook.mjs plan-file.mjs`, B6f `plan-file.mjs` alone;
//   - the reader cases B10a-B10d start `dump-transcript.cjs` as a process;
//   - the processes run async: the cases of the file run at the same time, each in a folder of its own;
//   - a case that calls `planFileAnswer` runs in the working folder of the test process, not in the case's `hookCwd` folder; that folder is not
//     the payload's cwd (`proj`) either, and no case of this file puts a plan in `hookCwd`;
//   - PLAN_FILE_CLOCK=node: the plan the hook makes gets node's local time and no powershell.exe starts (no case checks Windows's time).
// Run: node --test tests\cc-reminder.test.mjs   (in skills\agent-swarm\scripts)
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const FRONT = join(SCRIPTS, 'cc-hook.mjs');
const HOOK_A = join(SCRIPTS, 'plan-file.mjs');
const READER = join(SCRIPTS, 'dump-transcript.cjs');
const TEMPLATE = readFileSync(join(SCRIPTS, 'plan-template.md'), 'utf8');

// ---- the words of SPEC-8.md ----------------------------------------------------------------------------------------------------
// The line (spec "What it is"), `<n>` the count and `<seqs>` the seqs of the counted messages (the newest 10 at most) joined by a comma and a blank.
const REMINDER = (n, seqs) => `agent-swarm: ${n} messages of the human since your plan or a spec last changed (seq ${seqs.join(', ')}). Hold them against the plan: what he decided, corrected or asked for goes into the plan or the spec with its seq.`;

// ---- today's lines (a run of the plugin before the change) --------------------------------------------------------------------------
const PLAN_LINE = (c, { specs = [], made = false, later = false } = {}) => `Plan of this session: ${c.planPath}${made ? ' (made now)' : ''}. ${specs.length === 0 ? 'No spec beside it.' : `Specs beside it: ${specs.join(', ')}.`}${later ? ' Later plan beside it: PLAN-LATER.md.' : ''}`;
const NOT_FILLED = 'Not filled in, PLAN.md: lines 1, 4, 10, 12, 14, 15, 16, 20, 24.'; // the blank plan of plan-template.md
// `dump-transcript.cjs --transcript <the file of B10b>` with no --human, for the four lines of that test, as the reader printed them before the change.
const READER_DEFAULT_BEFORE = [
  '[seq 1] 2099-03-02T10:01:00.000Z user | first typed message',
  '[seq 2] 2099-03-02T10:02:00.000Z user | Another Claude session sent a message: ⏎ <teammate-message teammate_id="helper-one" summary="status">words of the other session</teammate-message>',
  '[seq 3] 2099-03-02T10:03:00.000Z assistant | a reply',
  '[seq 4] 2099-03-02T10:04:00.000Z user | second typed message',
  '',
].join('\n');

// ---- made-up ids and times -------------------------------------------------------------------------------------------------------
const SID = '6c4d1e2f-0000-4000-8000-0000000000b2'; // main's session; its plan folder is plan\6c4d1e2f
const ID8 = '6c4d1e2f';
const AGENT_PAYLOAD = { agent_id: 'a9b8c7d6e5f4a3b2c1d0e9f8', agent_type: 'agent-swarm:agent-swarm-lead' };
const T0 = Date.parse('2099-03-02T10:00:00.000Z'); // the change time of the plan: minute 0
const NOW = '2099-03-02T12:00:00.000Z'; // PLAN_FILE_NOW
const at = (minute) => new Date(T0 + minute * 60000).toISOString();

// ---- a case: a folder of its own -----------------------------------------------------------------------------------------------------
const roots = [];
const workers = [];
after(async () => {
  await Promise.all(workers.map((w) => w.terminate()));
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
function mkCase() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ccrem-')));
  roots.push(root);
  const c = { root, proj: join(root, 'work dir'), hookCwd: join(root, 'hook cwd'), state: join(root, 'state'), home: join(root, 'home'), config: join(root, 'config'), data: join(root, 'data'), transcript: join(root, 'session.jsonl') };
  for (const dir of [c.proj, c.hookCwd, c.state, c.home, c.config, c.data]) mkdirSync(dir);
  c.planDir = join(c.proj, 'plan', ID8);
  c.planPath = join(c.planDir, 'PLAN.md');
  return c;
}
function envOf(c) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^(CLAUDE|AGENT_SWARM_|PLAN_FILE_)/i.test(name)) delete env[name];
  }
  return { ...env, CLAUDE_CONFIG_DIR: c.config, CLAUDE_PLUGIN_DATA: c.data, PLAN_FILE_STATE_DIR: c.state, PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node', HOME: c.home, USERPROFILE: c.home, TEMP: c.home, TMP: c.home, TMPDIR: c.home };
}
// The worker thread of a case: it imports plan-lib.mjs and answers each message { id, payload } with { id, answer } (planFileAnswer's string or null)
// or { id, error }. The calls of one case run one after the other in its thread.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const loaded = import(workerData.lib);
parentPort.on('message', async ({ id, payload }) => {
  const { planFileAnswer, takeNotes } = await loaded;
  try { parentPort.postMessage({ id, answer: planFileAnswer(payload) }); } catch (e) { parentPort.postMessage({ id, error: String((e && e.stack) || e) }); }
  takeNotes();
});`;
/** The worker thread of case `c` (made at the first ask), with the environment of `c`'s hook runs; `ask(payload)` resolves with the string `planFileAnswer` gives for the payload, or null. */
function answerWorker(c) {
  if (c.answers) return c.answers;
  const worker = new Worker(WORKER_SOURCE, { eval: true, env: envOf(c), workerData: { lib: pathToFileURL(join(SCRIPTS, 'plan-lib.mjs')).href } });
  workers.push(worker);
  const pending = new Map();
  let last = 0;
  const failAll = (e) => { for (const p of pending.values()) p.reject(e); pending.clear(); };
  worker.on('message', (m) => {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error === undefined) p.resolve(m.answer); else p.reject(new Error(`planFileAnswer threw: ${m.error}`));
  });
  worker.on('error', failAll);
  worker.on('exit', () => failAll(new Error('the worker of the case ended')));
  c.answers = { ask: (payload) => new Promise((resolve, reject) => { pending.set(++last, { resolve, reject }); worker.postMessage({ id: last, payload }); }) };
  return c.answers;
}
/** A child process of the case, started in `cwd` with the case's environment, `input` on its stdin; resolves with { status, stdout, stderr } (status null when it ran past 60 seconds or did not start). */
function startProcess(c, args, cwd, input) {
  return new Promise((done) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (status) => { if (settled) return; settled = true; clearTimeout(timer); done({ status, stdout, stderr }); };
    const child = spawn(process.execPath, args, { env: envOf(c), cwd, windowsHide: true });
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { stderr += String(e); finish(null); });
    child.on('close', (status) => finish(status));
    child.stdin.on('error', () => { /* the child ended before it read its input */ });
    child.stdin.end(input);
  });
}
/** The change time of a file, as epoch milliseconds, set on disk: `minute` of the case's clock (the transcripts' minutes). */
function touch(file, minute) {
  const when = new Date(T0 + minute * 60000);
  utimesSync(file, when, when);
}

// ---- plans and spec files ---------------------------------------------------------------------------------------------------------------
const FILLED_PLAN = [
  '# The checkout page asks for a postcode', '',
  `Holder: session-${SID}, since 2099-03-02 09:00. The spec of step N is SPEC-N.md beside this file.`, '',
  '## Steps', '', '| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|',
  '| 1 | a customer orders -> the page takes no postcode -> the carrier that delivers the order | Add the postcode field | a test of the form | in work |', '',
  '## Step 1, in work: the postcode field', '', 'Path: the checkout page asks for a postcode > the checkout form > the postcode field > the form',
  'To think through: whether the field is required [12]', '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|', '| 1 | me | the form | B1 | in work |', '',
  '## How he wants the work done', '', '- The form keeps its layout, because a moved field breaks the page a returning customer knows. [12]', '',
].join('\n');
// A spec file with every place of spec-template.md filled in, for step 1 (the plan has a row for it), so that the check of a write adds no line to hook A's output.
const SPEC_TEXT = [
  '# A postcode field on the checkout page', '',
  'Read by the one who builds or checks the thing and has not read the conversation. A line is true of the thing when it is built.',
  'A requirement is his, with the seq of his messages in [ ], or it is marked (mine).',
  'A later message of his extends a requirement or sets another target, unless his words say it replaces the requirement.', '',
  '## What it is', '', 'The checkout page gets a postcode field that the customer fills in.', '',
  '## Requirements', '', '- R1. The page asks for a postcode, because an order with no postcode cannot be delivered. [12]', '',
  '## Methods', '', '| # | What it does | Why it holds | Where it stops | Meets |', '|---|---|---|---|---|',
  '| M1 | A text field above the pay button | It is where the customer looks | A foreign format is not checked | R1 |', '',
  '## Bars', '', '| # | Deliverable | Checked by | Passes when |', '|---|---|---|---|',
  '| B1 | The form with the field | A run of the page | The field is shown |', '',
  '## Open', '', '- No open item.', '',
].join('\n');
/** PLAN.md (a filled plan unless `text` says otherwise) with its change time at minute 0, and the files `files` (name -> text) beside it, also at minute 0. */
function writePlan(c, { text = FILLED_PLAN, files = {} } = {}) {
  mkdirSync(c.planDir, { recursive: true });
  writeFileSync(c.planPath, text);
  touch(c.planPath, 0);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(c.planDir, name), body);
    touch(join(c.planDir, name), 0);
  }
}

// ---- transcripts ---------------------------------------------------------------------------------------------------------------------
// A transcript is made from a pattern: one word per line; the seq of a line is its place (1, 2, ...) and, but for the words with their own time,
// its minute is its seq. The words that make a message of the human for the count are in COUNTS.
const COUNTS = new Set(['m', 'plain', 'blocks', 'queued', 'answer']);
const typed = (minute, text, extra = {}) => ({ type: 'user', timestamp: at(minute), message: { role: 'user', content: text }, origin: { kind: 'human' }, turnOrigin: 'human', promptSource: 'typed', ...extra });
const SHAPES = {
  // typed in the app (marks of a typed message) and in the terminal (no mark), a list of text blocks, a message typed while work ran, his answer to a question box
  m: (seq) => typed(seq, `typed message ${seq}`),
  plain: (seq) => ({ type: 'user', timestamp: at(seq), message: { role: 'user', content: `typed in the terminal ${seq}` } }),
  blocks: (seq) => typed(seq, [{ type: 'text', text: `first block ${seq}` }, { type: 'text', text: `second block ${seq}` }]),
  queued: (seq) => ({ type: 'attachment', timestamp: at(seq), attachment: { type: 'queued_command', prompt: `typed while work ran ${seq}`, commandMode: 'prompt', origin: { kind: 'human' } } }),
  answer: (seq) => ({
    type: 'user', timestamp: at(seq), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu_${seq}`, content: 'answered' }] },
    toolUseResult: { questions: [{ question: 'Which folder?', header: 'Pick', multiSelect: false, options: [{ label: 'One', description: 'first' }, { label: 'Two', description: 'second' }] }], answers: { 'Which folder?': 'One' } },
  }),
  a: (seq) => ({ type: 'assistant', timestamp: at(seq), message: { role: 'assistant', content: [{ type: 'text', text: `reply at ${seq}` }] } }),
  // lines that are no message of his: a command of Claude Code, the text the harness gives back for it, a message another session sent to main
  slash: (seq) => ({ type: 'user', timestamp: at(seq), rowSource: 'local', message: { role: 'user', content: '<command-name>/effort</command-name>\n            <command-message>effort</command-message>\n            <command-args>high</command-args>' } }),
  harness: (seq) => ({ type: 'user', timestamp: at(seq), rowSource: 'local', message: { role: 'user', content: '<local-command-stdout>Set effort level to high</local-command-stdout>' } }),
  recorded: (seq) => ({ type: 'user', timestamp: at(seq), rowSource: 'recorded', message: { role: 'user', content: 'Another Claude session sent a message:\n<teammate-message teammate_id="helper-one" summary="status">words of the other session</teammate-message>' } }),
  // a typed message with its own time: before the change time of the plan (minute -5), and at exactly the change time (minute 0)
  old: (seq) => typed(-5, `typed before the change ${seq}`),
  equal: (seq) => typed(0, `typed at the change time ${seq}`),
};
/** The records of `pattern` and the seqs of the lines that count as his messages. */
function transcriptOf(pattern) {
  const records = pattern.map((word, i) => { assert.ok(SHAPES[word], `the fixture: no line form ${word}`); return SHAPES[word](i + 1); });
  const seqs = pattern.flatMap((word, i) => (COUNTS.has(word) ? [i + 1] : []));
  return { records, seqs };
}
const writeTranscript = (c, records) => writeFileSync(c.transcript, `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
/** `n` typed messages, a reply of the assistant after each but the last; the k-th is at seq 2k - 1. */
const growing = (n) => Array.from({ length: 2 * n - 1 }, (_, i) => (i % 2 === 0 ? 'm' : 'a'));

// ---- a run of hook A ---------------------------------------------------------------------------------------------------------------------
/** The payload of a Claude Code UserPromptSubmit for main; `extra` adds to it, a key with the value undefined is left out. */
function payloadOf(c, extra = {}) {
  const payload = { session_id: SID, cwd: c.proj, transcript_path: c.transcript, hook_event_name: 'UserPromptSubmit', prompt: 'the prompt of this hook run', ...extra };
  for (const key of Object.keys(payload)) if (payload[key] === undefined) delete payload[key];
  return payload;
}
/** `node cc-hook.mjs plan-file.mjs` (or `node plan-file.mjs`, with `direct`) with the payload on stdin, started in a folder other than the payload's cwd. */
async function runHook(c, extra = {}, { direct = false } = {}) {
  const args = direct ? [HOOK_A] : [FRONT, 'plan-file.mjs'];
  const r = await startProcess(c, args, c.hookCwd, JSON.stringify(payloadOf(c, extra)));
  assert.equal(r.status, 0, `the hook exited ${r.status}: ${r.stderr}`);
  return { stdout: r.stdout, stderr: r.stderr };
}
/** The payload of main as `translate` of cc-hook.mjs hands it to plan-file.mjs: the session id as `session-<id>`. */
const translated = (payload) => ({ ...payload, session_id: `session-${payload.session_id}` });
/** The additionalContext of a run: Claude Code's JSON with the one key `hookSpecificOutput` (no key that holds a call or a message back), or null when the run printed no byte. */
function contextOf(r) {
  if (r.stdout === '') return null;
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput'], `top-level keys of ${r.stdout}`);
  assert.deepEqual(Object.keys(out.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName'], `keys of hookSpecificOutput in ${r.stdout}`);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  return out.hookSpecificOutput.additionalContext;
}
/** What hook A prints for main's payload, run as a process (`runHook`): the additionalContext, or null for no byte. */
const outputByHook = async (c, extra, options) => contextOf(await runHook(c, extra, options));
/**
 * What hook A prints for main's payload, with `planFileAnswer` of plan-lib.mjs called in the case's worker thread: the function `plan-file.mjs`
 * runs and prints the string of (nothing when it is null). The additionalContext, or null for no byte.
 */
const outputOf = async (c, extra = {}) => contextOf({ stdout: (await answerWorker(c).ask(translated(payloadOf(c, extra)))) ?? '', stderr: '' });
const joinLines = (...lines) => lines.join('\n');
/**
 * The output is `today` and then a reminder line with the count `n` and the seqs `seqs`. Only B1a holds the words of that line (REMINDER);
 * here the count and the seqs are read out of the last line, whatever its other words.
 */
function assertReminded(actual, today, n, seqs, label = '') {
  const cut = actual.lastIndexOf('\n');
  assert.ok(cut > 0, `${label}: no line after today's lines: ${JSON.stringify(actual)}`);
  assert.equal(actual.slice(0, cut), today, `${label}: today's lines`);
  const m = /^agent-swarm: (\d+) .*\(seq (\d+(?:, \d+)*)\)/.exec(actual.slice(cut + 1));
  assert.ok(m, `${label}: the last line is no reminder with a count and seqs: ${JSON.stringify(actual.slice(cut + 1))}`);
  assert.deepEqual({ n: Number(m[1]), seqs: m[2].split(', ').map(Number) }, { n, seqs }, `${label}: the count and the seqs of the line`);
}

// The tests below (up to the closing line of the file) run at the same time: the cases that start a process wait for it, the cases that call
// `planFileAnswer` in this process run one after the other (each runs to its end before another starts). The tests are not indented.
describe('hook A and the reader, the cases at the same time', { concurrency: true }, () => {

// ============================== B1: main, a filled plan, 5 typed messages after the change time ================================================

test('B1a hook A, main, a filled plan, 5 typed messages after its change time (and one before it): today\'s line, then the line with 5 and the five seqs', async () => {
  const c = mkCase();
  writePlan(c);
  const t = transcriptOf(['old', 'a', 'a', 'm', 'a', 'm', 'm', 'a', 'a', 'm', 'a', 'm']);
  assert.deepEqual(t.seqs, [4, 6, 7, 10, 12], 'the fixture: the seqs of the counted lines');
  writeTranscript(c, t.records);
  assert.equal(await outputByHook(c), joinLines(PLAN_LINE(c), REMINDER(5, t.seqs)));
});

test('B1b hook A, main, a filled plan, 5 messages of five forms the reader prints (typed, typed in the terminal, a list of blocks, typed while work ran, an answer to a question box): the line with 5 and the five seqs', async () => {
  const c = mkCase();
  writePlan(c);
  const t = transcriptOf(['old', 'a', 'm', 'a', 'plain', 'blocks', 'a', 'queued', 'a', 'answer']);
  assert.deepEqual(t.seqs, [3, 5, 6, 8, 10], 'the fixture: the seqs of the counted lines');
  writeTranscript(c, t.records);
  assertReminded(await outputOf(c), PLAN_LINE(c), 5, t.seqs);
});

// ============================== B2: 4 messages: today's output ==========================================================================

test('B2a hook A, main, a filled plan, 4 typed messages after its change time: the output equals today\'s', async () => {
  const c = mkCase();
  writePlan(c);
  const t = transcriptOf(['old', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']);
  assert.equal(t.seqs.length, 4, 'the fixture');
  writeTranscript(c, t.records);
  assert.equal(await outputOf(c), PLAN_LINE(c));
});

test('B2b hook A, main, a filled plan, 4 typed messages after its change time and a fifth at exactly the change time (M2: "later than"): the output equals today\'s; control: B1a', async () => {
  const c = mkCase();
  writePlan(c);
  assert.equal(statSync(c.planPath).mtimeMs, T0, 'the fixture: the change time read back from the disk is the time that was set');
  const t = transcriptOf(['equal', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']);
  assert.equal(t.seqs.length, 4, 'the fixture');
  writeTranscript(c, t.records);
  assert.equal(await outputOf(c), PLAN_LINE(c));
});

// ============================== B3: slash commands of Claude Code and harness texts are no messages ===============================================

test('B3a hook A, main, 5 user lines after the change time of which a slash command of Claude Code and a harness text: 3 messages, no such line', async () => {
  const c = mkCase();
  writePlan(c);
  const t = transcriptOf(['m', 'slash', 'a', 'm', 'harness', 'm']);
  assert.equal(t.seqs.length, 3, 'the fixture');
  writeTranscript(c, t.records);
  assert.equal(await outputOf(c), PLAN_LINE(c));
});

test('B3b hook A, main, the same two lines and 5 typed messages: the line with 5, and the seqs are those of the typed messages (control of B3a)', async () => {
  const c = mkCase();
  writePlan(c);
  const t = transcriptOf(['m', 'slash', 'a', 'm', 'harness', 'm', 'a', 'm', 'm']);
  assert.deepEqual(t.seqs, [1, 4, 6, 8, 9], 'the fixture: the seqs of the counted lines');
  writeTranscript(c, t.records);
  assertReminded(await outputOf(c), PLAN_LINE(c), 5, t.seqs);
});

// ============================== B4: a spec file changed ==================================================================================

test('B4a hook A, main, 6 typed messages and a SPEC file changed after the third: the count is 3, no such line (the output is today\'s, naming the spec)', async () => {
  const c = mkCase();
  writePlan(c, { files: { 'SPEC-1.md': SPEC_TEXT } });
  const t = transcriptOf(['m', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']); // the third message is at seq 5
  assert.equal(t.seqs.length, 6, 'the fixture');
  writeTranscript(c, t.records);
  touch(join(c.planDir, 'SPEC-1.md'), 5.5);
  assert.equal(await outputOf(c), PLAN_LINE(c, { specs: ['SPEC-1.md'] }));
});

test('B4b hook A, main, the same 6 typed messages and the SPEC file changed after the first: the count is 5, the line with the seqs of the messages after it (control of B4a)', async () => {
  const c = mkCase();
  writePlan(c, { files: { 'SPEC-1.md': SPEC_TEXT } });
  const t = transcriptOf(['m', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']);
  writeTranscript(c, t.records);
  touch(join(c.planDir, 'SPEC-1.md'), 1.5);
  assertReminded(await outputOf(c), PLAN_LINE(c, { specs: ['SPEC-1.md'] }), 5, [3, 5, 7, 9, 11]);
});

test('B4c hook A, main, 6 typed messages and files beside the plan that are no spec file changed after the third (a later plan, a step file, a review file, notes, .gitignore, SPEC-3.txt, old-SPEC-5.md): the line with 6 (R5 names PLAN.md and the SPEC files)', async () => {
  const c = mkCase();
  const others = ['PLAN-LATER.md', 'step-2.md', 'review-step-8.md', 'notes.md', '.gitignore', 'SPEC-3.txt', 'old-SPEC-5.md'];
  writePlan(c, { files: Object.fromEntries(others.map((name) => [name, `# ${name}: not a plan and not a spec\n`])) });
  const t = transcriptOf(['m', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']);
  writeTranscript(c, t.records);
  for (const name of others) touch(join(c.planDir, name), 5.5);
  assertReminded(await outputOf(c), PLAN_LINE(c, { later: true }), 6, t.seqs);
});

// ============================== B5: one transcript growing from 5 to 15 messages =============================================================

test('B5 hook A, main, the transcript growing from 5 to 15 typed messages, the hook run at the 11 sizes in a row with one state folder: the line at 5, 10 and 15 and at no size between; at 15 it lists the newest 10 seqs', async () => {
  const c = mkCase();
  writePlan(c);
  const seqsOfFirst = (k) => Array.from({ length: k }, (_, i) => 2 * i + 1); // message k is at seq 2k - 1
  const reminded = new Map([[5, seqsOfFirst(5)], [10, seqsOfFirst(10)], [15, seqsOfFirst(15).slice(5)]]); // size -> the seqs the line lists
  assert.deepEqual(seqsOfFirst(15).slice(5), [11, 13, 15, 17, 19, 21, 23, 25, 27, 29], 'the fixture: the newest 10 seqs at 15');
  for (let n = 5; n <= 15; n += 1) {
    const t = transcriptOf(growing(n));
    assert.equal(t.seqs.length, n, 'the fixture');
    writeTranscript(c, t.records);
    if (reminded.has(n)) assertReminded(await outputOf(c), PLAN_LINE(c), n, reminded.get(n), `the transcript holds ${n} messages`);
    else assert.equal(await outputOf(c), PLAN_LINE(c), `the transcript holds ${n} messages`);
  }
});

// ============================== B6: no such line ======================================================================================

/** 6 typed messages after the change time, the transcript of every case of B6 (and of its control B6g). */
function sixMessages(c) {
  const t = transcriptOf(['m', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm', 'a', 'm']);
  assert.equal(t.seqs.length, 6, 'the fixture');
  writeTranscript(c, t.records);
  return t;
}

test('B6a hook A, main, the blank plan of the plugin and 6 typed messages after its change time: the output equals today\'s', async () => {
  const c = mkCase();
  writePlan(c, { text: TEMPLATE });
  assert.match(readFileSync(c.planPath, 'utf8').split('\n')[0], /^# <.*>$/, 'the fixture: the title line of the blank plan is the one of the template');
  sixMessages(c);
  assert.equal(await outputOf(c), joinLines(PLAN_LINE(c), NOT_FILLED));
});

test('B6b hook A, main, no plan (the hook makes one) and 6 typed messages, all later than the plan it makes: the output equals today\'s', async () => {
  const c = mkCase();
  sixMessages(c);
  assert.equal(await outputOf(c), joinLines(PLAN_LINE(c, { made: true }), NOT_FILLED));
  assert.ok(existsSync(c.planPath), 'the plan was made by this run');
});

test('B6c hook A, a lead\'s payload (agent_id and agent_type), a filled plan and 6 typed messages: the output equals today\'s (no byte)', async () => {
  const c = mkCase();
  writePlan(c);
  sixMessages(c);
  assert.equal(await outputByHook(c, AGENT_PAYLOAD), null);
});

test('B6d hook A, main, a filled plan, 6 typed messages and a payload with no transcript_path: the output equals today\'s', async () => {
  const c = mkCase();
  writePlan(c);
  sixMessages(c);
  assert.equal(await outputOf(c, { transcript_path: undefined }), PLAN_LINE(c));
});

test('B6e hook A, main, a filled plan and a transcript_path whose file is not there: the output equals today\'s (R10, F2)', async () => {
  const c = mkCase();
  writePlan(c);
  const missing = join(c.root, 'no-such-session.jsonl');
  assert.ok(!existsSync(missing), 'the fixture: the file is not there');
  assert.equal(await outputOf(c, { transcript_path: missing }), PLAN_LINE(c));
});

test('B6f plan-file.mjs started by itself (not by cc-hook.mjs: the payload is Claude Code\'s own, the session id with no `session-` in front), a filled plan and 6 typed messages: the output equals today\'s (F8)', async () => {
  const c = mkCase();
  writePlan(c);
  sixMessages(c);
  assert.equal(await outputByHook(c, {}, { direct: true }), PLAN_LINE(c));
});

test('B6g hook A, main, the same 6 typed messages and a filled plan, through cc-hook.mjs: the line with 6 (control of B6a-B6f)', async () => {
  const c = mkCase();
  writePlan(c);
  const t = sixMessages(c);
  assertReminded(await outputByHook(c), PLAN_LINE(c), 6, t.seqs);
});

// ============================== B9: the line at 5, the plan changed, 5 more messages ====================================================

test('B9 hook A, main, the line at 5, then PLAN.md changed, then 5 more messages, run in a row with one state folder: no line at the 4 messages after the change, the line with 5 at the fifth', async () => {
  const c = mkCase();
  writePlan(c);
  const first = transcriptOf(growing(5)); // the fifth message is at seq 9
  writeTranscript(c, first.records);
  assertReminded(await outputOf(c), PLAN_LINE(c), 5, [1, 3, 5, 7, 9], 'the line at 5 before the change');
  appendFileSync(c.planPath, '- A rule of his, put into the plan after the line, because the work goes wrong without it. [12]\n');
  touch(c.planPath, 9.5);
  for (let n = 6; n <= 10; n += 1) {
    writeTranscript(c, transcriptOf(growing(n)).records);
    const label = `the transcript holds ${n} messages, ${n - 5} after the change`;
    if (n === 10) assertReminded(await outputOf(c), PLAN_LINE(c), 5, [11, 13, 15, 17, 19], label);
    else assert.equal(await outputOf(c), PLAN_LINE(c), label);
  }
});

// ============================== B10: the reader, `--human`, a message another session sent ===============================================

async function runReader(c, args) {
  const r = await startProcess(c, [READER, '--transcript', c.transcript, ...args], c.root, '');
  assert.equal(r.status, 0, `the reader exited ${r.status}: ${r.stderr}`);
  return r.stdout.replace(/\r\n/g, '\n');
}
/** The `--human` output as a list of { seq, time, kind, text }: a head line `[seq n] <time> <kind>`, the text, an empty line. */
function printed(out) {
  const res = [];
  for (const line of out.split('\n')) {
    const head = /^\[seq (\d+)\] (\S+) (\S+)[ \t]*$/.exec(line);
    if (head) res.push({ seq: Number(head[1]), time: head[2], kind: head[3], lines: [] });
    else if (res.length > 0) res[res.length - 1].lines.push(line);
  }
  for (const p of res) { while (p.lines.length > 0 && p.lines[p.lines.length - 1] === '') p.lines.pop(); p.text = p.lines.join('\n'); }
  return res;
}

test('B10a the reader with --human, a typed message, a user line with rowSource recorded (a message another session sent), a reply and a typed message after it: the two typed messages are printed, the recorded line is not', async () => {
  const c = mkCase();
  const t = transcriptOf(['m', 'recorded', 'a', 'm']);
  writeTranscript(c, t.records);
  const p = printed(await runReader(c, ['--human']));
  assert.deepEqual(p.map((x) => [x.seq, x.kind, x.text]), [[1, 'human', 'typed message 1'], [4, 'human', 'typed message 4']]);
});

test('B10b the reader without --human, the same four lines: the output is as before the change (the recorded line is printed as a user line)', async () => {
  const c = mkCase();
  const lines = [
    typed(1, 'first typed message'),
    { type: 'user', timestamp: at(2), rowSource: 'recorded', message: { role: 'user', content: 'Another Claude session sent a message:\n<teammate-message teammate_id="helper-one" summary="status">words of the other session</teammate-message>' } },
    { type: 'assistant', timestamp: at(3), message: { role: 'assistant', content: [{ type: 'text', text: 'a reply' }] } },
    typed(4, 'second typed message'),
  ];
  writeTranscript(c, lines);
  assert.equal(await runReader(c, []), READER_DEFAULT_BEFORE);
});

test('B10c the reader with --human, a recorded line whose words are not those of a message of another session, and a typed message that starts with those words: the recorded line is not printed (the mark is rowSource), the typed message is', async () => {
  const c = mkCase();
  const startsLikeOne = 'Another Claude session sent a message: a typed line that starts with the words of such a message';
  const records = [
    typed(1, startsLikeOne),
    { ...SHAPES.recorded(2), message: { role: 'user', content: 'plain words of a recorded line, with no teammate tag' } },
    typed(3, 'typed message 3'),
  ];
  writeTranscript(c, records);
  const p = printed(await runReader(c, ['--human']));
  assert.deepEqual(p.map((x) => [x.seq, x.text]), [[1, startsLikeOne], [3, 'typed message 3']]);
});

test('B10d (keeps) the reader with --human, a prompt of a print run (rowSource local, turnOrigin sdk, no origin) and a typed message: both are printed as human (M8 drops the recorded lines "and no other")', async () => {
  const c = mkCase();
  const records = [
    { type: 'user', timestamp: at(1), rowSource: 'local', turnOrigin: 'sdk', promptSource: 'sdk', message: { role: 'user', content: 'the prompt of a print run' } },
    SHAPES.a(2),
    SHAPES.m(3),
  ];
  writeTranscript(c, records);
  const p = printed(await runReader(c, ['--human']));
  assert.deepEqual(p.map((x) => [x.seq, x.kind, x.text]), [[1, 'human', 'the prompt of a print run'], [3, 'human', 'typed message 3']]);
});

}); // the end of the describe of the file
