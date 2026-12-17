// Tests for ../cc-timer.mjs, the Claude Code timer (piece HB of the hooks design, «M5: the timer» (line 399), «Shared part 2: the records»
// (line 315), «Shared part 1» (line 266); spec M5, M19, M24). Row HB, «Cut into pieces» (line 583).
//
// The public surface the tests call, as M5 gives it (lines 404-429):
//   startRecord(payload, env, now)            -> undefined; writes <CLAUDE_PLUGIN_DATA>/timer/<session_id>/<agent_id>.json
//   keepOverdue(payload, env, marks, io)      -> a Promise of { code: 0 } or { code: 2, stderr }; io = { now, sleep, pid, alive }
//   timerAnswer(payload, env, now, marks)     -> { hookSpecificOutput: { hookEventName, additionalContext } } or null
//   stopRecord(payload, env)                  -> { decision: 'block', reason } or null
//   readParent(payload, env)                  -> the text of <agent_id>.parent, or null
//   `env` is an object of the form of process.env (the functions read env.CLAUDE_PLUGIN_DATA and no other key); `now` is ms since 1970;
//   `marks` is { thinkMs, closeMs, overdueMs } in ms. A throw inside a function gives its no-text answer.
//
// The texts are the spec's, written out below as literals (shared part 1, lines 273-289 of the hooks design, `\n` a newline,
// `${NAME}` that constant's text): a test never builds an expected text with the code it checks. The marks of the tests are
// thinkMs 120000, closeMs 270000, overdueMs 450000, which `fmtMin` writes as `2`, `4.5` and `7.5` minutes: three distinct values, so that
// a swap of two marks shows in the text. Test [C0] holds the words of `CLAUDE_CODE` (HA's `hook-texts.mjs`) against the literals, so that a
// word of HA's file that differs from the spec fails there first.
//
// Where the module comes from: `../cc-timer.mjs`, or the file `CC_TIMER_MJS` names (a copy of the module with one thing changed);
// `../hook-texts.mjs`, or `HOOK_TEXTS_MJS`, for test [C0]. Each test loads the module by `import()`, so a missing module fails the tests
// one by one at their own names.
//
// What the tests read and write: temp folders only. `CLAUDE_PLUGIN_DATA` of the process is deleted at the top of this file; every value
// of a run comes through the `env` object a test passes. The keeper's `io` is a stand-in: a clock that `sleep` moves, a pid, an `alive`.
//
// Rulings of the caller (the lead of this piece) on places M5 leaves open, which the tests hold (the implementer has the same four):
//   1. The caller's `Agent` PostToolUse with `tool_response.status` `async_launched` makes the session's folder when it is absent and writes
//      `<agentId>.parent`, with no text in the answer (in the run s1 it came 4 ms before the agent's SubagentStart, which makes the folder).
//      Another call in a session with no folder keeps the no-text answer and writes no file.
//   2. With no `.parent` file an agent's caller is main: `stopRecord` makes the `returned` claim for a RETURN text, THINK_TEXT's `<parent>`
//      is `main`, and the close text is CLOSE_TEXT_MAIN.
//   3. `<below>` holds the agent ids in sorted order.
//   4. A `session_id` that does not match `^[A-Za-z0-9._-]+$`, or is `.` or `..`, gets the no-text answer of the export called, and no
//      file is written.
// Choices the spec leaves open, which the tests take in both readings (each is listed in the RETURN of the test writer):
//   - whether `<agent_id>.parent` ends with a newline: the tests trim the text they read back from a file the module wrote;
//   - the `to <agent_id or main>` of a think or close line of the log: any word (an agent id or main).
// Closed by the rulings of the fix round (the fix round, T1 to T3), which the tests hold: the keeper's log line names the agent the text is
// for (a relay to a lead L: `to L`); the overdue texts of one output follow the order of the ids (`a4f2` before `a4f2-b`); `<parent>` of
// CLOSED_SEND_SENTENCE in an overdue text is filled with the closed caller's own caller; a stopped agent with a `.parent` that names a lead and
// no record gets STOPPED_TEXT (the text has its own condition, M5 item 2b).
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/); one file: node --test scripts/tests/cc-timer.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dshHits } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TIMER = process.env.CC_TIMER_MJS ? resolve(process.env.CC_TIMER_MJS) : join(HERE, '..', 'cc-timer.mjs');
const TEXTS = process.env.HOOK_TEXTS_MJS ? resolve(process.env.HOOK_TEXTS_MJS) : join(HERE, '..', 'hook-texts.mjs');
const load = () => import(pathToFileURL(TIMER).href);
const loadTexts = () => import(pathToFileURL(TEXTS).href);

// A real CLAUDE_PLUGIN_DATA in the environment of this run must reach no test.
delete process.env.CLAUDE_PLUGIN_DATA;

// ---------------------------------------------------------------------------------------------------------------------------
// The texts of shared part 1, word for word (the block below is cut from lines 273-289 of the hooks design by a script).
const THINK_TEXT = `Agent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your caller (SendMessage to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:\nTIMER CHECK: finishing - what is left ends before the close.\nTIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.\nTIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your caller sends the shares you do not keep.`;
const CLOSE_BELOW_SENTENCE = ` Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.`;
const CLOSE_TEXT = `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your caller (SendMessage to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.`;
const CLOSE_TEXT_MAIN = `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then end your turn with the final text whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CLOSE_BELOW_SENTENCE} What is left comes back as smaller pieces.`;
const CALL_SENTENCE = ` Stop it with TaskStop for <child>.`;
const BELOW_SENTENCE = ` Agents below it still run: <below>. Stop each of them with TaskStop first, then <child>.`;
const SEND_SENTENCE = ` and start an agent for each piece.`;
const CLOSED_SEND_SENTENCE = ` and send them to your caller (SendMessage to <parent>) in a message that begins RETURN, then end your turn. The timer closed your own run: start no agent for them.`;
const CLOSED_TEXT_SENTENCE = ` and end your turn with them in your final text, which begins RETURN. The timer closed your own run: start no agent for them.`;
const OVERDUE_TEXT = `Agent timer: your agent <child> has run <overdue> minutes and its run has not ended.${CALL_SENTENCE} Then cut what <child> had left into two or more pieces, from its note file and the end of its transcript,${SEND_SENTENCE}`;
const RELAY_TEXT = `Agent timer, for your agent <caller>: send <caller> the text below with SendMessage, as it stands, then go on with what you were doing.`;
const STOP_SEND_TEXT = `Agent timer: your final text reaches main, not your caller <parent>. Your work is done: send <parent> your RETURN with SendMessage, then end your turn. You wait for <parent>'s answer to a message you sent: end your turn again.`;
const STOPPED_TEXT = `Agent timer: <child>, which you stopped, is an agent of <parent>. Tell <parent> with SendMessage.`;

// ---------------------------------------------------------------------------------------------------------------------------
// Values of the tests.
const T0 = Date.parse('2026-12-15T03:56:52.209Z');
const iso = (ms) => new Date(ms).toISOString();
const MARKS = { thinkMs: 120_000, closeMs: 270_000, overdueMs: 450_000 };
const SID = 'c0c0c011-0000-4000-8000-000000000011';
const LEAD = 'a6000000000000006';
const KID = 'ae000000000000007';
const KID2 = 'a2c9f0d1e5b7a3c64';
const GKID = 'a7d3b1f09e2c4a581';
const GGKID = 'a9e8c7b6a5d4c3b2a';
const HKID = 'a0f1e2d3c4b5a6978';
const ZED = 'a5c4b3a291807f6e5';
const OTHER = 'a3b2c1d0e9f8a7b6c';
const DA = 'a4f2'; // DA < DB as ids, and DB.json < DA.json as file names ('-' is before '.'): see the tests of `<below>`
const DB = 'a4f2-b';
const TYPE = (t) => `agent-swarm:agent-swarm-${t}`;

// The expected texts, filled. `fillT` is the fill of shared part 1 (line 269) with the keys of this file's texts.
const fillT = (text, vars) => text.replace(/<(think|close|overdue|parent|child|below|caller)>/g, (whole, key) => (key in vars ? String(vars[key]) : whole));
const sortedIds = (ids) => [...ids].sort(); // ruling 3: `<below>` holds the ids in sorted order

// parent: the `.parent` text, an agent id or `main`; no `.parent` file is `main` (ruling 2).
const thinkText = (parent) => fillT(THINK_TEXT, { think: '2', close: '4.5', parent: parent ?? 'main' });
// parent: an agent id -> CLOSE_TEXT; 'main' or null (no .parent file) -> CLOSE_TEXT_MAIN. With no agent open, CLOSE_BELOW_SENTENCE is taken out before fill.
const closeText = (parent, below = []) => {
  let text = parent && parent !== 'main' ? CLOSE_TEXT : CLOSE_TEXT_MAIN;
  if (below.length === 0) text = text.replace(CLOSE_BELOW_SENTENCE, '');
  return fillT(text, { close: '4.5', parent, below: sortedIds(below).join(', ') });
};
// sent: 'send' (SEND_SENTENCE stays), 'closed-agent' (CLOSED_SEND_SENTENCE, `parent` = the closed caller's own caller), 'closed-main' (CLOSED_TEXT_SENTENCE).
const overdueText = (child, { below = [], sent = 'send', parent } = {}) => {
  let text = OVERDUE_TEXT;
  if (below.length > 0) text = text.replace(CALL_SENTENCE, () => BELOW_SENTENCE);
  if (sent === 'closed-agent') text = text.replace(SEND_SENTENCE, () => CLOSED_SEND_SENTENCE);
  if (sent === 'closed-main') text = text.replace(SEND_SENTENCE, () => CLOSED_TEXT_SENTENCE);
  const vars = { overdue: '7.5', child, below: sortedIds(below).join(', ') };
  if (parent) vars.parent = parent; // with no `parent`, `<parent>` stays in the text, as `fill` leaves a key that is not in vars
  return fillT(text, vars);
};
const stoppedText = (child, parent) => fillT(STOPPED_TEXT, { child, parent });
const stopSendText = (parent) => fillT(STOP_SEND_TEXT, { parent });
const relayText = (caller, overdue) => `${fillT(RELAY_TEXT, { caller })}\n${overdue}`;
const ctx = (event, ...texts) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: texts.join('\n\n') } });

// Every text a function gives holds no DSH name (row HB, last case): `dshHits` gives [] on it.
function textsOf(ans) {
  if (!ans || typeof ans !== 'object') return [];
  const out = [];
  if (typeof ans.stderr === 'string') out.push(ans.stderr);
  if (typeof ans.reason === 'string') out.push(ans.reason);
  const c = ans.hookSpecificOutput && ans.hookSpecificOutput.additionalContext;
  if (typeof c === 'string') out.push(c);
  return out;
}
function dshClean(ans) {
  for (const text of textsOf(ans)) assert.deepEqual(dshHits(text), [], 'a text for a Claude Code agent names a DSH name');
}
function eq(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  dshClean(actual);
}

// ---------------------------------------------------------------------------------------------------------------------------
// A session folder in a temp CLAUDE_PLUGIN_DATA, and the files of shared part 2 written by hand where a test needs a state.
const roots = [];
after(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

function world(sid = SID) {
  const data = fs.mkdtempSync(join(os.tmpdir(), 'cc-timer-'));
  roots.push(data);
  const dir = join(data, 'timer', sid);
  const w = {
    data,
    dir,
    env: { CLAUDE_PLUGIN_DATA: data },
    rec(id, o = {}) {
      fs.mkdirSync(dir, { recursive: true });
      const runStart = o.runStart ?? T0;
      const rec = { agentId: id, agentType: o.type ?? TYPE('reviewer'), sessionId: sid, firstStart: iso(o.firstStart ?? runStart), run: o.run ?? 1, runStart: iso(runStart), wakes: o.wakes ?? 0 };
      fs.writeFileSync(join(dir, `${id}.json`), JSON.stringify(rec));
      return rec;
    },
    parent(id, text) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(join(dir, `${id}.parent`), text);
    },
    claim(id, run, name, content = '') {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(join(dir, `${id}.${run}.${name}`), content);
    },
    has: (id, run, name) => fs.existsSync(join(dir, `${id}.${run}.${name}`)),
    files: () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []),
    readRec: (id) => JSON.parse(fs.readFileSync(join(dir, `${id}.json`), 'utf8')),
    readText: (file) => fs.readFileSync(join(dir, file), 'utf8'),
    log: () => {
      const f = join(data, 'timer', 'timer.log');
      return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => l !== '') : [];
    },
  };
  return w;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The payloads, as Claude Code gives them (docs\hooks.md; the hooks design M5).
const startP = (id, type = TYPE('reviewer'), sid = SID) => ({ hook_event_name: 'SubagentStart', session_id: sid, agent_id: id, agent_type: type, cwd: 'C:/proj', transcript_path: 'C:/proj/main.jsonl' });
const stopP = (id, text, extra = {}) => ({ hook_event_name: 'SubagentStop', session_id: SID, agent_id: id, agent_type: TYPE('reviewer'), stop_hook_active: false, last_assistant_message: text, agent_transcript_path: 'C:/proj/agent.jsonl', ...extra });
const callerFields = (caller) => (caller ? { agent_id: caller, agent_type: TYPE('lead') } : {});
const postP = (caller, o = {}) => ({ hook_event_name: 'PostToolUse', session_id: SID, ...callerFields(caller), tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: '', stderr: '' }, ...o });
const failP = (caller, o = {}) => ({ hook_event_name: 'PostToolUseFailure', session_id: SID, ...callerFields(caller), tool_name: 'Bash', tool_input: { command: 'false' }, error: 'Command failed with exit code 1', is_interrupt: false, ...o });
// `status: null` (a second argument of null, not undefined: undefined would take the default) builds an Agent response with no status key.
const launchP = (caller, child, status = 'async_launched') => postP(caller, { tool_name: 'Agent', tool_input: { description: 'a piece', prompt: 'Piece: 1 of 1', subagent_type: TYPE('implementer'), run_in_background: true }, tool_response: { ...(status === null ? {} : { status }), agentId: child, description: 'a piece' } });
const sendP = (caller, to, message) => postP(caller, { tool_name: 'SendMessage', tool_input: { to, message }, tool_response: { success: true, message: 'Message sent' } });
const taskStopP = (caller, taskId, taskType = 'local_agent') => postP(caller, { tool_name: 'TaskStop', tool_input: { task_id: taskId }, tool_response: { message: 'Successfully stopped task', task_id: taskId, task_type: taskType } });

// The keeper's io: a clock that `sleep` moves; `onSleep(n, ms, state)` runs in the middle of the nth sleep (the clock at half of `ms`):
// a call of the caller, a file made by another process.
function fakeIo(t0, { pid = 31337, alive = () => false, onSleep } = {}) {
  const st = { t: t0, sleeps: [], asked: [] };
  const io = {
    now: () => st.t,
    sleep: async (ms) => {
      st.sleeps.push(ms);
      const half = Math.floor(ms / 2);
      st.t += half;
      if (onSleep) await onSleep(st.sleeps.length, ms, st);
      st.t += ms - half;
    },
    pid,
    alive: (p) => {
      st.asked.push(p);
      return alive(p);
    },
  };
  return { io, st };
}
const SLEEPS_TO_MARK = [60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 30_000]; // 450 s from the start of the run, 60 s at a time
const MARK_AT = T0 + MARKS.overdueMs;

// A run of KID (a record with run `run`, started at `runStart`) whose caller is `parent` (text of KID.parent; null: no such file).
function kidWorld({ parent = 'main', runStart = T0, run = 1 } = {}) {
  const w = world();
  w.rec(KID, { runStart, run });
  if (parent !== null) w.parent(KID, parent);
  return w;
}

// ===========================================================================================================================
// [C0] the words the timer fills
test('[C0] HA\'s CLAUDE_CODE holds the 13 timer texts of shared part 1 word for word, and fmtMin writes the marks of this file as 2, 4.5 and 7.5', async () => {
  const { CLAUDE_CODE, fmtMin } = await loadTexts();
  const want = { THINK_TEXT, CLOSE_BELOW_SENTENCE, CLOSE_TEXT, CLOSE_TEXT_MAIN, CALL_SENTENCE, BELOW_SENTENCE, SEND_SENTENCE, CLOSED_SEND_SENTENCE, CLOSED_TEXT_SENTENCE, OVERDUE_TEXT, RELAY_TEXT, STOP_SEND_TEXT, STOPPED_TEXT };
  for (const [key, text] of Object.entries(want)) assert.equal(CLAUDE_CODE[key], text, `CLAUDE_CODE.${key}`);
  assert.deepEqual([fmtMin(MARKS.thinkMs), fmtMin(MARKS.closeMs), fmtMin(MARKS.overdueMs)], ['2', '4.5', '7.5']);
});

// ===========================================================================================================================
// Row HB, case 1: startRecord, the three starts (shared part 2, lines 318-326)
test('[C1] startRecord, a first start: gives undefined and writes the record of shared part 2 (run 1, runStart = firstStart = now, wakes 0) and no other file', async () => {
  const { startRecord } = await load();
  const w = world();
  const now = Date.parse('2026-12-15T03:56:52.209Z');
  const answer = startRecord(startP(LEAD, 'agent-swarm:agent-swarm-lead'), w.env, now);
  assert.equal(answer, undefined);
  assert.deepEqual(w.readRec(LEAD), {
    agentId: 'a6000000000000006', agentType: 'agent-swarm:agent-swarm-lead', sessionId: 'c0c0c011-0000-4000-8000-000000000011',
    firstStart: '2026-12-15T03:56:52.209Z', run: 1, runStart: '2026-12-15T03:56:52.209Z', wakes: 0,
  });
  assert.deepEqual(w.files(), [`${LEAD}.json`], 'only the record: no .tmp file left, no claim');
});

test('[C2] startRecord, a start inside a run (no returned claim): run, runStart and firstStart stay, wakes + 1 at each start', async () => {
  const { startRecord } = await load();
  const w = world();
  startRecord(startP(KID), w.env, T0);
  startRecord(startP(KID), w.env, T0 + 100_000);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 1, runStart: iso(T0), wakes: 1 });
  startRecord(startP(KID), w.env, T0 + 250_000);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 1, runStart: iso(T0), wakes: 2 });
  assert.deepEqual(w.files(), [`${KID}.json`]);
});

test('[C3] startRecord, a start after the run\'s returned claim: run + 1, runStart = now, wakes 0, firstStart stays; the next start inside run 2 is a wake although run 1 has a returned claim', async () => {
  const { startRecord } = await load();
  const w = world();
  startRecord(startP(KID), w.env, T0);
  startRecord(startP(KID), w.env, T0 + 100_000); // wakes 1
  w.claim(KID, 1, 'returned');
  assert.equal(startRecord(startP(KID), w.env, T0 + 600_000), undefined);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 2, runStart: iso(T0 + 600_000), wakes: 0 });
  startRecord(startP(KID), w.env, T0 + 700_000);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 2, runStart: iso(T0 + 600_000), wakes: 1 }, 'the claim of run 1 does not end run 2');
  w.claim(KID, 2, 'returned');
  startRecord(startP(KID), w.env, T0 + 900_000);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 3, runStart: iso(T0 + 900_000), wakes: 0 });
  assert.deepEqual(w.files(), [`${KID}.1.returned`, `${KID}.2.returned`, `${KID}.json`].sort());
});

test('[C1b] startRecord, two agents and two sessions: a record per agent_id under the folder of the payload\'s own session_id', async () => {
  const { startRecord } = await load();
  const w = world();
  startRecord(startP(KID), w.env, T0);
  startRecord(startP(KID2, TYPE('helper')), w.env, T0 + 5_000);
  const SID2 = '0b9d6f43-aaaa-4bbb-8ccc-123456789abc';
  startRecord(startP(KID, TYPE('reviewer'), SID2), w.env, T0 + 9_000);
  assert.deepEqual(w.files(), [`${KID}.json`, `${KID2}.json`].sort());
  assert.equal(w.readRec(KID2).agentType, TYPE('helper'));
  assert.equal(w.readRec(KID2).firstStart, iso(T0 + 5_000));
  const second = JSON.parse(fs.readFileSync(join(w.data, 'timer', SID2, `${KID}.json`), 'utf8'));
  assert.deepEqual(second, { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID2, firstStart: iso(T0 + 9_000), run: 1, runStart: iso(T0 + 9_000), wakes: 0 });
  assert.equal(w.readRec(KID).firstStart, iso(T0), 'the first session\'s record is not touched');
});

// ===========================================================================================================================
// Row HB, cases 2: .parent from an Agent PostToolUse, and readParent (shared part 2, line 327; M5 item 1 and readParent)
test('[C4] timerAnswer item 1: the caller\'s Agent PostToolUse with status async_launched writes <tool_response.agentId>.parent: `main` for main\'s call, the payload\'s agent_id for an agent\'s call; it gives null', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(LEAD, { type: TYPE('lead') });
  assert.equal(timerAnswer(launchP(null, KID), w.env, T0 + 1_000, MARKS), null);
  assert.equal(timerAnswer(launchP(LEAD, KID2), w.env, T0 + 2_000, MARKS), null);
  assert.equal(w.readText(`${KID}.parent`).trim(), 'main');
  assert.equal(w.readText(`${KID2}.parent`).trim(), LEAD);
  assert.deepEqual(w.files(), [`${LEAD}.json`, `${KID}.parent`, `${KID2}.parent`].sort(), 'a file of its own per agent, no other file');
});

test('[C4] timerAnswer item 1 is for status async_launched of an Agent call alone: another status, no status, or another tool writes no .parent', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(LEAD, { type: TYPE('lead') });
  const before = w.files();
  assert.equal(timerAnswer(launchP(null, KID, 'completed'), w.env, T0 + 1_000, MARKS), null);
  assert.equal(timerAnswer(launchP(null, KID, null), w.env, T0 + 1_000, MARKS), null, 'no status key');
  assert.equal(timerAnswer(postP(null, { tool_name: 'Bash', tool_response: { status: 'async_launched', agentId: KID2 } }), w.env, T0 + 1_000, MARKS), null);
  assert.deepEqual(w.files(), before);
});

test('[C5] readParent gives the text of <agent_id>.parent, `main` or an agent id, and null for a missing file, folder, agent_id or CLAUDE_PLUGIN_DATA', async () => {
  const { readParent } = await load();
  const w = world();
  w.rec(KID);
  w.parent(KID, 'main');
  w.rec(KID2);
  w.parent(KID2, LEAD);
  w.rec(GKID); // a record with no .parent file
  assert.equal(readParent({ session_id: SID, agent_id: KID }, w.env), 'main');
  assert.equal(readParent({ session_id: SID, agent_id: KID2 }, w.env), LEAD);
  assert.equal(readParent({ session_id: SID, agent_id: GKID }, w.env), null, 'no .parent file');
  assert.equal(readParent({ session_id: '11111111-2222-3333-4444-555555555555', agent_id: KID }, w.env), null, 'no folder of that session');
  assert.equal(readParent({ session_id: SID }, w.env), null, 'no agent_id');
  assert.equal(readParent({ session_id: SID, agent_id: KID }, {}), null, 'no CLAUDE_PLUGIN_DATA');
  assert.equal(readParent({ session_id: SID, agent_id: KID }, { CLAUDE_PLUGIN_DATA: join(w.data, 'nothing-here') }), null, 'no data folder');
});

test('[C4+C5] a caller\'s Agent call, then readParent: main\'s call gives `main`, an agent\'s gives its agent_id (the flow of s1-h)', async () => {
  const { timerAnswer, readParent } = await load();
  const w = world();
  w.rec(LEAD, { type: TYPE('lead') });
  timerAnswer(launchP(null, KID), w.env, T0 + 1_000, MARKS);
  timerAnswer(launchP(LEAD, KID2), w.env, T0 + 1_000, MARKS);
  assert.equal(String(readParent({ session_id: SID, agent_id: KID }, w.env)).trim(), 'main');
  assert.equal(String(readParent({ session_id: SID, agent_id: KID2 }, w.env)).trim(), LEAD);
});

// ===========================================================================================================================
// Row HB, cases 3: `returned` by a RETURN, by the rule /^\s*RETURN\b/ (shared part 2, lines 329-334; N1), or by a SubagentHandback, whatever its text
const RETURN_ENDS = ['RETURN x', '  RETURN x', '\n  RETURN x', '\tRETURN x', 'RETURN', 'RETURN: no item left', 'RETURN timeout\nthe items done: a.md'];
const RETURN_NOT = ['note\nRETURN x', 'progress: RETURN x', 'RETURNED x', 'RETURN_X', 'return x', 'Return x', 'xRETURN', 'NOT A RETURN x', '', '   '];

test('[C6] returned by SendMessage: a called agent\'s PostToolUse whose tool_input.message matches /^\\s*RETURN\\b/ makes the claim of its current run: "  RETURN x" ends the run, "note\\nRETURN x" does not', async () => {
  const { timerAnswer } = await load();
  for (const [messages, ends] of [[RETURN_ENDS, true], [RETURN_NOT, false]]) {
    for (const message of messages) {
      const w = world();
      w.rec(KID);
      w.parent(KID, LEAD);
      assert.equal(timerAnswer(sendP(KID, LEAD, message), w.env, T0 + 1_000, MARKS), null, JSON.stringify(message));
      assert.equal(w.has(KID, 1, 'returned'), ends, `message ${JSON.stringify(message)}`);
      assert.deepEqual(w.files(), ends ? [`${KID}.1.returned`, `${KID}.json`, `${KID}.parent`].sort() : [`${KID}.json`, `${KID}.parent`], `files after ${JSON.stringify(message)}`);
    }
  }
});

test('[C6] returned by SubagentHandback, the report tool of auto mode: an agent whose caller is main and an agent of an agent each make the claim of their current run, whatever the first word of the report, also past the marks; the stop after it and a keeper started after it then give no text', async () => {
  const { timerAnswer, stopRecord, keepOverdue } = await load();
  for (const caller of ['main', LEAD]) {
    for (const message of ['RETURN 3 files', '**RETURN** 3 files', 'Review 1: 12 faults']) {
      const w = world();
      w.rec(KID, { run: 2, type: TYPE(caller === 'main' ? 'lead' : 'reviewer') });
      w.parent(KID, caller);
      const answer = timerAnswer(postP(KID, { tool_name: 'SubagentHandback', tool_input: { message }, tool_response: { success: true, message: 'Report delivered to your caller.' } }), w.env, T0 + MARKS.closeMs, MARKS);
      const name = `${message}, caller ${caller}`;
      assert.equal(answer, null, name);
      assert.deepEqual(w.files(), [`${KID}.2.returned`, `${KID}.json`, `${KID}.parent`], `${name}: the claim of run 2 and no other file`);
      assert.equal(stopRecord(stopP(KID, 'The report went to my caller.'), w.env), null, `${name}: the stop`);
      const { io } = fakeIo(T0);
      assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 }, `${name}: the keeper`);
    }
  }
});

test('[C6] returned by SendMessage, the edges: the claim is of the agent\'s current run; main\'s send, a Write call, a message that is no string, a report that was not sent, and an agent with no record make none', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { run: 2, runStart: T0 + 50_000 });
  timerAnswer(sendP(KID, LEAD, 'RETURN x'), w.env, T0 + 60_000, MARKS);
  assert.deepEqual(w.files(), [`${KID}.2.returned`, `${KID}.json`].sort(), 'run 2: the claim is .2.returned and no .1.returned');

  const m = world();
  m.rec(KID);
  assert.equal(timerAnswer(sendP(null, KID, 'RETURN x'), m.env, T0 + 1_000, MARKS), null, 'main sends a text that begins RETURN');
  assert.equal(timerAnswer(postP(KID, { tool_name: 'Write', tool_input: { file_path: 'a.md', content: 'RETURN x', message: 'RETURN x' } }), m.env, T0 + 1_000, MARKS), null);
  for (const message of [{ type: 'shutdown_request' }, null, 7]) {
    assert.equal(timerAnswer(sendP(KID, LEAD, message), m.env, T0 + 1_000, MARKS), null);
  }
  for (const tool_name of ['SubagentHandback', 'SendMessage']) {
    assert.equal(timerAnswer(postP(KID, { tool_name, tool_input: { message: 'RETURN x' }, tool_response: { success: false, message: 'Nothing was sent.' } }), m.env, T0 + 1_000, MARKS), null);
  }
  assert.equal(timerAnswer(sendP(ZED, LEAD, 'RETURN x'), m.env, T0 + 1_000, MARKS), null, 'ZED has no record');
  assert.deepEqual(m.files(), [`${KID}.json`], 'no claim, no record made at a tool call');
});

test('[C7] returned by SubagentStop: an agent of main (.parent `main`, or no .parent file) whose last_assistant_message matches /^\\s*RETURN\\b/ gets the claim of its current run, and stopRecord gives null', async () => {
  const { stopRecord } = await load();
  for (const parent of ['main', null]) {
    for (const [messages, ends] of [[RETURN_ENDS, true], [RETURN_NOT, false]]) {
      for (const message of messages) {
        const w = world();
        w.rec(KID, { type: TYPE('implementer') });
        if (parent) w.parent(KID, parent);
        assert.equal(stopRecord(stopP(KID, message, { agent_type: TYPE('implementer') }), w.env), null, `parent ${parent}, ${JSON.stringify(message)}`);
        assert.equal(w.has(KID, 1, 'returned'), ends, `parent ${parent}, message ${JSON.stringify(message)}`);
      }
    }
  }
});

test('[C7] stopRecord for an agent of main, the edges: the claim is of the current run; a final text that is no string, and a reviewer\'s text that does not begin RETURN, make no claim and no block', async () => {
  const { stopRecord } = await load();
  const w = world();
  w.rec(KID, { run: 3, runStart: T0 + 90_000 });
  w.parent(KID, 'main');
  assert.equal(stopRecord(stopP(KID, 'RETURN done'), w.env), null);
  assert.deepEqual(w.files(), [`${KID}.3.returned`, `${KID}.json`, `${KID}.parent`].sort());
  const v = world();
  v.rec(KID);
  v.parent(KID, 'main');
  assert.equal(stopRecord(stopP(KID, 'I have finished the review.'), v.env), null, 'main\'s agent is not blocked');
  assert.equal(stopRecord(stopP(KID, undefined), v.env), null);
  assert.equal(stopRecord(stopP(KID, { text: 'RETURN x' }), v.env), null);
  assert.deepEqual(v.files(), [`${KID}.json`, `${KID}.parent`]);
});

// ===========================================================================================================================
// Row HB, cases 4: returned by TaskStop (N2); STOPPED_TEXT (the caller's point 4)
test('[C8] timerAnswer item 2b: a TaskStop PostToolUse with task_type local_agent makes the returned claim of the current run of tool_input.task_id, and the stopped agent\'s keeper then gives { code: 0 }', async () => {
  const { timerAnswer, keepOverdue } = await load();
  const w = world();
  w.rec(KID, { run: 2, runStart: T0 + 30_000 });
  w.parent(KID, 'main');
  const answer = timerAnswer(
    postP(null, { tool_name: 'TaskStop', tool_input: { task_id: KID }, tool_response: { message: 'Successfully stopped task', task_type: 'local_agent' } }),
    w.env, T0 + 40_000, MARKS,
  );
  assert.equal(answer, null, 'main stops its own agent: no text');
  assert.deepEqual(w.files(), [`${KID}.2.returned`, `${KID}.json`, `${KID}.parent`].sort(), 'the claim of run 2 (tool_input.task_id; the response names no task_id)');
  const { io, st } = fakeIo(T0 + 41_000);
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
  assert.ok(st.sleeps.every((ms) => ms <= 60_000));
  assert.equal(w.has(KID, 2, 'overdue'), false);
});

test('[C8] timerAnswer item 2b: a task_id with no record makes no claim (of another agent either); a TaskStop by an agent makes the claim of the task_id\'s agent', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID);
  w.parent(KID, LEAD);
  timerAnswer(taskStopP(null, OTHER), w.env, T0 + 1_000, MARKS);
  assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], 'OTHER has no record: no claim');
  timerAnswer(taskStopP(LEAD, KID), w.env, T0 + 1_000, MARKS);
  assert.deepEqual(w.files(), [`${KID}.1.returned`, `${KID}.json`, `${KID}.parent`].sort());
});

test('[C9] timerAnswer item 2b: a TaskStop PostToolUse whose task_type is not local_agent makes no returned claim (N2)', async () => {
  const { timerAnswer } = await load();
  for (const taskType of ['local_bash', 'local_workflow', 'remote_agent', '']) { // no task_type at all: the construct after the loop
    const w = world();
    w.rec(KID);
    w.parent(KID, 'main');
    const answer = timerAnswer(taskStopP(null, KID, taskType), w.env, T0 + 1_000, MARKS);
    assert.equal(answer, null, `task_type ${taskType}`);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `task_type ${taskType}`);
  }
  const w = world();
  w.rec(KID);
  w.parent(KID, 'main');
  timerAnswer(postP(null, { tool_name: 'TaskStop', tool_input: { task_id: KID }, tool_response: { message: 'stopped' } }), w.env, T0 + 1_000, MARKS);
  assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], 'a response with no task_type');
});

test('[C9] a TaskStop PostToolUse whose task_type is not local_agent gives no STOPPED_TEXT and no claim, also for an agent whose .parent names a lead (the text is item 2b\'s, and 2b runs for local_agent alone)', async () => {
  const { timerAnswer } = await load();
  for (const taskType of ['local_bash', 'local_workflow', 'remote_agent', '']) {
    const w = world();
    w.rec(KID);
    w.parent(KID, LEAD);
    assert.equal(timerAnswer(taskStopP(null, KID, taskType), w.env, T0 + 1_000, MARKS), null, `task_type ${JSON.stringify(taskType)}`);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `task_type ${JSON.stringify(taskType)}`);
    const v = world();
    v.parent(KID, LEAD); // and with no record
    assert.equal(timerAnswer(taskStopP(null, KID, taskType), v.env, T0 + 1_000, MARKS), null, `no record, task_type ${JSON.stringify(taskType)}`);
  }
});

test('[C10] STOPPED_TEXT: main (or another agent) stops an agent whose .parent holds a lead\'s id: the answer gives <child> = the stopped id and <parent> = the lead, and the returned claim is made', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { type: TYPE('implementer') });
  w.parent(KID, LEAD);
  const answer = timerAnswer(taskStopP(null, KID), w.env, T0 + 1_000, MARKS);
  eq(answer, ctx('PostToolUse', `Agent timer: ${KID}, which you stopped, is an agent of ${LEAD}. Tell ${LEAD} with SendMessage.`));
  assert.equal(w.has(KID, 1, 'returned'), true);
  const v = world();
  v.rec(KID, { type: TYPE('implementer') });
  v.parent(KID, LEAD);
  eq(timerAnswer(taskStopP(ZED, KID), v.env, T0 + 1_000, MARKS), ctx('PostToolUse', stoppedText(KID, LEAD)), 'another agent than the lead stops it');
});

test('[C10] STOPPED_TEXT with no record of the stopped agent (P8, run E3): its .parent names a lead, so main (or another agent) gets the text, and no claim and no other file is made; a .parent that is the stopper\'s or `main`, or none, gives none', async () => {
  const { timerAnswer } = await load();
  const text = `Agent timer: ${KID}, which you stopped, is an agent of ${LEAD}. Tell ${LEAD} with SendMessage.`;
  const w = world();
  w.parent(KID, LEAD); // a .parent file and no record (no KID.json)
  eq(timerAnswer(taskStopP(null, KID), w.env, T0 + 1_000, MARKS), ctx('PostToolUse', text), 'main stops it: the text has its own condition, a record is the claim\'s');
  assert.deepEqual(w.files(), [`${KID}.parent`], 'no record, so no returned claim; no file is made');
  const v = world();
  v.parent(KID, LEAD);
  eq(timerAnswer(taskStopP(ZED, KID), v.env, T0 + 1_000, MARKS), ctx('PostToolUse', text), 'another agent than the lead stops it');
  assert.deepEqual(v.files(), [`${KID}.parent`]);
  // The text's own condition (the hooks design): a .parent that holds an agent id other than the stopper's. No record, and one of the others:
  const s = world();
  s.parent(KID, LEAD);
  assert.equal(timerAnswer(taskStopP(LEAD, KID), s.env, T0 + 1_000, MARKS), null, 'the lead itself stops it');
  const m = world();
  m.parent(KID, 'main');
  assert.equal(timerAnswer(taskStopP(null, KID), m.env, T0 + 1_000, MARKS), null, 'its caller is main');
  const n = world();
  n.parent(KID2, LEAD); // the folder exists; KID has no .parent file and no record
  assert.equal(timerAnswer(taskStopP(null, KID), n.env, T0 + 1_000, MARKS), null, 'no .parent file');
  assert.deepEqual(n.files(), [`${KID2}.parent`]);
});

test('[C11] STOPPED_TEXT: none when the lead itself stops its agent (the caller knows); none when main stops an agent of main; a failed TaskStop gives none and no claim', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID);
  w.parent(KID, LEAD);
  assert.equal(timerAnswer(taskStopP(LEAD, KID), w.env, T0 + 1_000, MARKS), null);
  assert.equal(w.has(KID, 1, 'returned'), true, 'the claim is made all the same');
  const v = world();
  v.rec(KID);
  v.parent(KID, 'main');
  assert.equal(timerAnswer(taskStopP(null, KID), v.env, T0 + 1_000, MARKS), null);
  const f = world();
  f.rec(KID);
  f.parent(KID, LEAD);
  assert.equal(timerAnswer(failP(null, { tool_name: 'TaskStop', tool_input: { task_id: KID } }), f.env, T0 + 1_000, MARKS), null);
  assert.deepEqual(f.files(), [`${KID}.json`, `${KID}.parent`], 'a PostToolUseFailure of TaskStop: no claim');
});

// ===========================================================================================================================
// Row HB, cases 5 and 6: stopRecord with .parent an agent id (point 4; round 3, the waiting case)
const FIVE = ['investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];

test('[C12] stopRecord, .parent an agent id P: a final text that begins RETURN gives { decision: "block", reason: STOP_SEND_TEXT with <parent> = P } and makes no claim', async () => {
  const { stopRecord } = await load();
  for (const type of ['reviewer', 'lead']) {
    const w = world();
    w.rec(KID, { type: TYPE(type) });
    w.parent(KID, LEAD);
    const answer = stopRecord(stopP(KID, 'RETURN x\nthe items done: a.md', { agent_type: TYPE(type) }), w.env);
    eq(answer, { decision: 'block', reason: stopSendText(LEAD) }, type);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `${type}: no claim, no other file`);
  }
});

test('[C13] stopRecord, .parent an agent id: a final text that does not begin RETURN, of an agent of one of the five types that call no agent (investigator, implementer, test-writer, reviewer, helper), gives the block', async () => {
  const { stopRecord } = await load();
  for (const type of FIVE) {
    const w = world();
    w.rec(KID, { type: TYPE(type) });
    w.parent(KID, LEAD);
    eq(stopRecord(stopP(KID, 'I looked at the files and found two problems.', { agent_type: TYPE(type) }), w.env), { decision: 'block', reason: stopSendText(LEAD) }, type);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `${type}: no claim`);
  }
});

test('[C14] stopRecord, .parent an agent id: a lead\'s or a designer\'s final text that does not begin RETURN gives null (it waits for its agents); so does an agent of another type, or of a name that holds a type\'s but is not `agent-swarm:agent-swarm-<type>`', async () => {
  const { stopRecord } = await load();
  for (const type of ['agent-swarm:agent-swarm-lead', 'agent-swarm:agent-swarm-designer', 'other:agent-swarm-reviewer', 'agent-swarm-reviewer', 'general-purpose', 'Explore', '']) {
    const w = world();
    w.rec(KID, { type: type || TYPE('lead') });
    w.parent(KID, LEAD);
    assert.equal(stopRecord(stopP(KID, 'Waiting for my agents.', { agent_type: type }), w.env), null, `agent_type ${JSON.stringify(type)}`);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `agent_type ${JSON.stringify(type)}`);
  }
});

test('[C15] stopRecord, .parent an agent id: stop_hook_active true gives null (no block, no claim, the run stays open), also for a text that begins RETURN; false or absent still blocks', async () => {
  const { stopRecord } = await load();
  for (const text of ['RETURN x', 'Waiting for the answer.']) {
    const w = world();
    w.rec(KID);
    w.parent(KID, LEAD);
    assert.equal(stopRecord(stopP(KID, text, { stop_hook_active: true }), w.env), null, text);
    assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], `${text}: no claim`);
    eq(stopRecord(stopP(KID, text, { stop_hook_active: false }), w.env), { decision: 'block', reason: stopSendText(LEAD) }, `${text}, false`);
    const { stop_hook_active, ...absent } = stopP(KID, text);
    eq(stopRecord(absent, w.env), { decision: 'block', reason: stopSendText(LEAD) }, `${text}, absent`);
  }
});

test('[C15] stopRecord: with the run\'s returned claim (the agent sent its RETURN by SendMessage first) it gives null at its stop, whatever its text', async () => {
  const { timerAnswer, stopRecord } = await load();
  const w = world();
  w.rec(KID);
  w.parent(KID, LEAD);
  assert.equal(timerAnswer(sendP(KID, LEAD, 'RETURN x'), w.env, T0 + 5_000, MARKS), null);
  assert.equal(stopRecord(stopP(KID, 'RETURN x'), w.env), null);
  assert.equal(stopRecord(stopP(KID, 'Done.'), w.env), null);
});

test('[C16] the waiting case (round 3): a reviewer of a1 sends a1 a message that does not begin RETURN, then stops: the block with the wording of the row, no claim, no file but those of shared part 2; its next stop with stop_hook_active true: null; a SubagentStart of it: the same run, wakes + 1', async () => {
  const { startRecord, timerAnswer, stopRecord } = await load();
  const w = world();
  startRecord(startP('a1', TYPE('lead')), w.env, T0);
  assert.equal(timerAnswer(launchP('a1', 'r1'), w.env, T0 + 1_000, MARKS), null);
  startRecord(startP('r1', TYPE('reviewer')), w.env, T0 + 1_500);
  assert.equal(timerAnswer(sendP('r1', 'a1', 'Question: may I read the second file as well?'), w.env, T0 + 60_000, MARKS), null);
  const answer = stopRecord(stopP('r1', "Waiting for a1's answer."), w.env);
  assert.deepEqual(answer, {
    decision: 'block',
    reason: "Agent timer: your final text reaches main, not your caller a1. Your work is done: send a1 your RETURN with SendMessage, then end your turn. You wait for a1's answer to a message you sent: end your turn again.",
  });
  dshClean(answer);
  const files = ['a1.json', 'r1.json', 'r1.parent'];
  assert.deepEqual(w.files(), files, 'no claim and no mark: no file other than those of shared part 2');
  assert.equal(stopRecord(stopP('r1', 'Still waiting.', { stop_hook_active: true }), w.env), null);
  assert.deepEqual(w.files(), files);
  assert.equal(startRecord(startP('r1', TYPE('reviewer')), w.env, T0 + 200_000), undefined);
  assert.deepEqual(w.readRec('r1'), { agentId: 'r1', agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0 + 1_500), run: 1, runStart: iso(T0 + 1_500), wakes: 1 });
  assert.deepEqual(w.files(), files);
});

test('[C16] a stop with a record of its own and no .parent file or `main` is no waiting case: the block is for a caller that is an agent', async () => {
  const { stopRecord } = await load();
  for (const parent of ['main', null]) {
    const w = world();
    w.rec(KID, { type: TYPE('reviewer') });
    if (parent) w.parent(KID, parent);
    assert.equal(stopRecord(stopP(KID, "Waiting for a1's answer."), w.env), null, `parent ${parent}`);
  }
});

// ===========================================================================================================================
// Row HB, cases: timerAnswer item 3, the agent's own marks (shared part 1; M5 item 3)
test('[C17] think: a finished call of an agent at e >= thinkMs gives THINK_TEXT filled (think 2, close 4.5, parent = its .parent text) once, in the additionalContext of its own event, and makes the think claim; one ms before the mark, nothing', async () => {
  const { timerAnswer } = await load();
  for (const parent of [LEAD, 'main', null]) { // null: no .parent file, whose caller is main (ruling 2): `<parent>` is `main`
    const w = kidWorld({ parent });
    assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs - 1, MARKS), null, 'one ms before the mark');
    assert.deepEqual(w.files(), parent ? [`${KID}.json`, `${KID}.parent`] : [`${KID}.json`], 'nothing made before the mark');
    eq(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(parent)), `parent ${parent}`);
    assert.equal(w.has(KID, 1, 'think'), true);
    assert.equal(w.has(KID, 1, 'close'), false);
    assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs + 5_000, MARKS), null, 'once');
    assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs - 1, MARKS), null, 'still once, one ms before the close');
  }
});

test('[C17] think at a PostToolUseFailure: the answer names that event; the same agent\'s next call is then given nothing', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  eq(timerAnswer(failP(KID), w.env, T0 + MARKS.thinkMs + 10, MARKS), ctx('PostToolUseFailure', thinkText(LEAD)));
  assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs + 20, MARKS), null);
});

test('[C17] think for an agent with no .parent file (ruling 2): its caller is main, so `<parent>` is `main` in the text, word for word', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: null });
  eq(
    timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs, MARKS),
    ctx('PostToolUse', 'Agent timer: this run has gone 2 minutes and is closed at 4.5 minutes. Your task stays as it was given. Send your caller (SendMessage to main) one message that begins with one of these three, then go on working without waiting for an answer:\nTIMER CHECK: finishing - what is left ends before the close.\nTIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.\nTIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your caller sends the shares you do not keep.'),
  );
  assert.equal(w.has(KID, 1, 'think'), true);
});

test('[C18] close in place of think on a late call: CLOSE_TEXT for a .parent that holds an agent id, CLOSE_TEXT_MAIN for `main` or for no .parent file (CLOSE_BELOW_SENTENCE taken out with no agent of its own open); the think claim is made too, and no later call gets a text', async () => {
  const { timerAnswer } = await load();
  for (const parent of [LEAD, 'main', null]) {
    const w = kidWorld({ parent });
    eq(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs, MARKS), ctx('PostToolUse', closeText(parent)), `parent ${parent}`);
    assert.deepEqual(w.files(), [`${KID}.1.close`, `${KID}.1.think`, `${KID}.json`, ...(parent ? [`${KID}.parent`] : [])].sort(), `parent ${parent}: claims close and think`);
    assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs + 1_000, MARKS), null, `parent ${parent}: a late call does not get both`);
    assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.overdueMs - 1, MARKS), null);
  }
});

test('[C18] close after think: the call at e >= closeMs gives CLOSE_TEXT although the think claim is made; at a PostToolUseFailure the answer names that event; one ms before closeMs the call gives nothing', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  eq(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs + 1, MARKS), ctx('PostToolUse', thinkText(LEAD)));
  assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs - 1, MARKS), null);
  eq(timerAnswer(failP(KID), w.env, T0 + MARKS.closeMs, MARKS), ctx('PostToolUseFailure', closeText(LEAD)));
  assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs + 1, MARKS), null);
});

test('[C18] close with agents of its own open: CLOSE_BELOW_SENTENCE stays, <below> = the ids of the agents whose .parent holds it and whose run is open, joined by `, ` (a returned one, a grandchild and another caller\'s agent are not in it)', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  // DA and DB: sorted, DA is first ('a4f2' < 'a4f2-b'); their record files sort the other way ('a4f2-b.json' < 'a4f2.json', as '-' < '.'),
  // and DB is made first, so that neither the order of the files of the folder nor the order of the records' making is the sorted order.
  for (const id of [DB, DA]) { w.rec(id, { runStart: T0 + 10_000 }); w.parent(id, KID); }
  w.rec(HKID, { runStart: T0 + 10_000 }); w.parent(HKID, KID); w.claim(HKID, 1, 'returned');
  w.rec(GGKID, { runStart: T0 + 10_000 }); w.parent(GGKID, DA);
  w.rec(ZED, { runStart: T0 + 10_000 }); w.parent(ZED, 'main');
  const answer = timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs, MARKS);
  eq(answer, ctx('PostToolUse', closeText(LEAD, [DA, DB])), '`<below>` holds the two ids in sorted order (ruling 3)');
  assert.ok(answer.hookSpecificOutput.additionalContext.includes(' Agents of yours still run: a4f2, a4f2-b. An item one of them'));
  const one = kidWorld({ parent: 'main' });
  one.rec(GKID, { runStart: T0 + 10_000 }); one.parent(GKID, KID);
  eq(timerAnswer(postP(KID), one.env, T0 + MARKS.closeMs, MARKS), ctx('PostToolUse', closeText('main', [GKID])), 'one agent open, parent main: CLOSE_TEXT_MAIN with the sentence');
});

test('[C19] the marks run from runStart of the current run, not from firstStart, and a wake (wakes + 1) does not move them; the claims are of the current run', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { run: 2, firstStart: T0, runStart: T0 + 1_000_000 });
  w.parent(KID, LEAD);
  assert.equal(timerAnswer(postP(KID), w.env, T0 + 1_000_000 + MARKS.thinkMs - 1, MARKS), null, 'firstStart is long past the think mark; the run is new');
  eq(timerAnswer(postP(KID), w.env, T0 + 1_000_000 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(LEAD)));
  assert.deepEqual(w.files(), [`${KID}.2.think`, `${KID}.json`, `${KID}.parent`].sort());
  const v = world();
  v.rec(KID, { wakes: 3, runStart: T0 });
  v.parent(KID, LEAD);
  eq(timerAnswer(postP(KID), v.env, T0 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(LEAD)), 'after wakes, the clock of the run goes on');
});

test('[C19] a run is open while its returned claim is absent: the returned claim of an earlier run does not close run 2; the claim of the current run does', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { run: 2, firstStart: T0, runStart: T0 + 600_000 });
  w.parent(KID, LEAD);
  w.claim(KID, 1, 'returned');
  eq(timerAnswer(postP(KID), w.env, T0 + 600_000 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(LEAD)));
  const v = world();
  v.rec(KID, { run: 2, firstStart: T0, runStart: T0 + 600_000 });
  v.parent(KID, LEAD);
  v.claim(KID, 2, 'returned');
  assert.equal(timerAnswer(postP(KID), v.env, T0 + 600_000 + MARKS.closeMs + 5_000, MARKS), null, 'run 2 has returned');
  assert.deepEqual(v.files(), [`${KID}.2.returned`, `${KID}.json`, `${KID}.parent`].sort());
});

test('[C20] no record, no own text: a call of an agent with no record, and a call of main, give no text and write no file, however late; no .parent file is made at a tool call either', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD }); // KID is open and long overdue, its caller is LEAD
  const before = w.files();
  assert.equal(timerAnswer(postP(ZED), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, 'ZED has no record');
  assert.equal(timerAnswer(postP(null), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, 'main has no marks of its own, and KID is not its agent');
  assert.equal(timerAnswer(postP(OTHER), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, 'another caller than the one that holds KID');
  assert.deepEqual(w.files(), before);
});

// ===========================================================================================================================
// Row HB, cases: timerAnswer item 4, the overdue at a caller's call
test('[C21] overdue at main\'s call: an open agent of main with now - runStart >= overdueMs gives OVERDUE_TEXT (overdue 7.5, child its id) to main once, makes the overdue claim; one ms before the mark, nothing; a sibling that is not overdue is not named', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: 'main' });
  w.rec(ZED, { runStart: T0 + 400_000 });
  w.parent(ZED, 'main');
  assert.equal(timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs - 1, MARKS), null, 'one ms before the mark');
  eq(timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)));
  assert.equal(w.has(KID, 1, 'overdue'), true);
  assert.equal(w.has(ZED, 1, 'overdue'), false);
  assert.equal(timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs + 1_000, MARKS), null, 'once');
  const f = kidWorld({ parent: 'main' });
  eq(timerAnswer(failP(null), f.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUseFailure', overdueText(KID)), 'at a PostToolUseFailure');
});

test('[C21] overdue at an agent\'s call: only the caller that holds the agent in .parent gets the text (a lead\'s agent: the lead, not main, not another agent); a returned run and a run that is not overdue give none', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 }); // the lead is in its first minute: no mark of its own yet
  assert.equal(timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs, MARKS), null, 'main');
  assert.equal(timerAnswer(postP(OTHER), w.env, T0 + MARKS.overdueMs, MARKS), null, 'another agent');
  assert.equal(w.has(KID, 1, 'overdue'), false);
  eq(timerAnswer(postP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)), 'the lead');
  assert.equal(w.has(KID, 1, 'overdue'), true);
  const r = kidWorld({ parent: LEAD });
  r.claim(KID, 1, 'returned');
  assert.equal(timerAnswer(postP(LEAD), r.env, T0 + 10 * MARKS.overdueMs, MARKS), null, 'a returned run');
  assert.equal(r.has(KID, 1, 'overdue'), false);
});

test('[C21] overdue measures run 2 from its own runStart, and run 1\'s returned claim does not close it', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { run: 2, firstStart: T0, runStart: T0 + 600_000 });
  w.parent(KID, 'main');
  w.claim(KID, 1, 'returned');
  assert.equal(timerAnswer(postP(null), w.env, T0 + 600_000 + MARKS.overdueMs - 1, MARKS), null);
  eq(timerAnswer(postP(null), w.env, T0 + 600_000 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)));
  assert.deepEqual(w.files(), [`${KID}.1.returned`, `${KID}.2.overdue`, `${KID}.json`, `${KID}.parent`].sort());
});

test('[C22] BELOW_SENTENCE by the .parent chain: the open agents below the child at any depth (child of the child, and its child) are <below>, in place of CALL_SENTENCE; a returned one, a sibling and an agent of another caller are not', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: 'main' });
  // DB is the child's child and DA is DB's child: the chain is walked from the child down; <below> is DA, DB in sorted order (ruling 3).
  w.rec(DB, { runStart: T0 + 5_000 }); w.parent(DB, KID);
  w.rec(DA, { runStart: T0 + 5_000 }); w.parent(DA, DB);
  w.rec(HKID, { runStart: T0 + 5_000 }); w.parent(HKID, KID); w.claim(HKID, 1, 'returned');
  w.rec(ZED, { runStart: T0 + 400_000 }); w.parent(ZED, 'main');
  w.rec(OTHER, { runStart: T0 + 5_000 }); w.parent(OTHER, LEAD);
  const answer = timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs, MARKS);
  eq(answer, ctx('PostToolUse', overdueText(KID, { below: [DA, DB] })));
  assert.ok(answer.hookSpecificOutput.additionalContext.includes(' Agents below it still run: a4f2, a4f2-b. Stop each of them with TaskStop first, then '));
  assert.deepEqual(w.files().filter((f) => f.endsWith('.overdue')), [`${KID}.1.overdue`], 'the claim of the child alone');
  const one = kidWorld({ parent: LEAD });
  one.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  one.rec(GKID, { runStart: T0 + 5_000 }); one.parent(GKID, KID);
  eq(timerAnswer(postP(LEAD), one.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID, { below: [GKID] })), 'a lead\'s call, one agent below');
});

test('[C23] a caller whose own close claim for its current run exists, with .parent `main` or no .parent file: CLOSED_TEXT_SENTENCE takes the place of SEND_SENTENCE; one whose own close claim is not of its current run, or is absent: SEND_SENTENCE stays', async () => {
  const { timerAnswer } = await load();
  for (const lead of ['main', null]) {
    const w = kidWorld({ parent: LEAD });
    w.rec(LEAD, { type: TYPE('lead') });
    if (lead) w.parent(LEAD, lead);
    w.claim(LEAD, 1, 'think');
    w.claim(LEAD, 1, 'close');
    eq(timerAnswer(postP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID, { sent: 'closed-main' })), `the lead's parent: ${lead}`);
  }
  const open = kidWorld({ parent: LEAD });
  open.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 400_000 });
  open.parent(LEAD, 'main');
  eq(timerAnswer(postP(LEAD), open.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)), 'its run has not closed');
  const earlier = kidWorld({ parent: LEAD });
  earlier.rec(LEAD, { type: TYPE('lead'), run: 2, firstStart: T0, runStart: T0 + 400_000 });
  earlier.parent(LEAD, 'main');
  earlier.claim(LEAD, 1, 'close');
  eq(timerAnswer(postP(LEAD), earlier.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)), 'the close claim is of run 1; its run 2 has not closed');
});

// CLOSED_SEND_SENTENCE holds `<parent>`, the closed caller's own caller (shared part 1: «`<parent>` is the agent's caller»); the text the agent
// reads has the id in it and no `<parent>` (P1 of the marks: a module that leaves `<parent>` unfilled fails these two cases).
test('[C23] a closed caller whose .parent holds an agent id: CLOSED_SEND_SENTENCE takes the place of SEND_SENTENCE, with `<parent>` filled with the closed caller\'s own caller (P1)', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead') });
  w.parent(LEAD, OTHER);
  w.claim(LEAD, 1, 'think');
  w.claim(LEAD, 1, 'close');
  const answer = timerAnswer(postP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS);
  assert.ok(answer !== null, 'the closed lead\'s call gives the overdue text of its agent');
  const text = answer.hookSpecificOutput.additionalContext;
  assert.ok(!text.includes('<parent>'), `a \`<parent>\` is left in the text, the closed caller's caller ${OTHER} is not named: ${JSON.stringify(text)}`);
  assert.ok(text.includes(`(SendMessage to ${OTHER})`), `the closed caller's caller ${OTHER} is named in the send sentence: ${JSON.stringify(text)}`);
  eq(answer, ctx('PostToolUse', overdueText(KID, { sent: 'closed-agent', parent: OTHER })));
  const b = kidWorld({ parent: LEAD });
  b.rec(LEAD, { type: TYPE('lead') });
  b.parent(LEAD, OTHER);
  b.claim(LEAD, 1, 'think');
  b.claim(LEAD, 1, 'close');
  b.rec(GKID, { runStart: T0 + 5_000 });
  b.parent(GKID, KID);
  const both = timerAnswer(postP(LEAD), b.env, T0 + MARKS.overdueMs, MARKS);
  assert.ok(both !== null && !both.hookSpecificOutput.additionalContext.includes('<parent>'), JSON.stringify(both));
  eq(both, ctx('PostToolUse', overdueText(KID, { sent: 'closed-agent', parent: OTHER, below: [GKID] })), 'both swaps in one text');
});

test('[C24] two overdue agents of one caller: both texts in one additionalContext, joined by a blank line, in the order of the ids (T2), and both overdue claims made', async () => {
  const { timerAnswer } = await load();
  // KID ('ae16...') is made first and runs from earlier than KID2 ('a2c9...'): the order of the ids puts KID2 first, the order of making and of runStart put KID first.
  const w = kidWorld({ parent: 'main' });
  w.rec(KID2, { runStart: T0 + 1_000 });
  w.parent(KID2, 'main');
  const answer = timerAnswer(postP(null), w.env, T0 + 1_000 + MARKS.overdueMs, MARKS);
  eq(answer, ctx('PostToolUse', overdueText(KID2), overdueText(KID)), 'the overdue texts of one output follow the order of the ids');
  assert.equal(w.has(KID, 1, 'overdue'), true);
  assert.equal(w.has(KID2, 1, 'overdue'), true);
});

test('[C24] two overdue agents whose ids are `a4f2` and `a4f2-b` (one id the start of the other): the texts come in the order of the ids, `a4f2` first (T2), not in the order of the file names (`a4f2-b.json` sorts before `a4f2.json`)', async () => {
  const { timerAnswer } = await load();
  // DB is made first and runs from earlier: neither the order of making nor the order of runStart is the order of the ids; the order of the file names puts DB first too.
  const w = world();
  w.rec(DB, { runStart: T0 });
  w.parent(DB, 'main');
  w.rec(DA, { runStart: T0 + 1_000 });
  w.parent(DA, 'main');
  const answer = timerAnswer(postP(null), w.env, T0 + 1_000 + MARKS.overdueMs, MARKS);
  const text = answer && answer.hookSpecificOutput ? answer.hookSpecificOutput.additionalContext : '';
  const at = (id) => text.indexOf(`Agent timer: your agent ${id} has run`);
  assert.ok(at(DA) >= 0 && at(DB) >= 0, `both texts are given: ${JSON.stringify(answer)}`);
  assert.ok(at(DA) < at(DB), `the overdue texts of one output follow the order of the ids (${DA} before ${DB}), not the order of the file names (${DB}.json before ${DA}.json): the text of ${DB} comes first in ${JSON.stringify(text.split('\n\n').map((t) => t.slice(0, 40)))}`);
  eq(answer, ctx('PostToolUse', overdueText(DA), overdueText(DB)));
  assert.equal(w.has(DA, 1, 'overdue'), true);
  assert.equal(w.has(DB, 1, 'overdue'), true);
});

test('[C24] the texts of 2b, 3 and 4 in one additionalContext, in that order, joined by a blank line: a lead stops an agent of another caller, is itself past the think mark, and has an overdue agent', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(LEAD, { type: TYPE('lead'), run: 2, firstStart: T0, runStart: T0 + 400_000 });
  w.parent(LEAD, 'main');
  w.rec(KID, { runStart: T0 }); // the lead's own agent, overdue at T0 + 520 s
  w.parent(KID, LEAD);
  w.rec(ZED, { runStart: T0 + 100_000 }); // an agent of another caller, which the lead stops
  w.parent(ZED, OTHER);
  const now = T0 + 400_000 + MARKS.thinkMs;
  const answer = timerAnswer(taskStopP(LEAD, ZED), w.env, now, MARKS);
  eq(answer, ctx('PostToolUse', stoppedText(ZED, OTHER), thinkText('main'), overdueText(KID)));
  assert.deepEqual(w.files(), [`${KID}.1.overdue`, `${KID}.json`, `${KID}.parent`, `${LEAD}.2.think`, `${LEAD}.json`, `${LEAD}.parent`, `${ZED}.1.returned`, `${ZED}.json`, `${ZED}.parent`].sort());
});

test('[C25] a claim that exists makes no text: a think, close or overdue claim made by another process of the same run is met (EEXIST) and the call gives nothing for that mark', async () => {
  const { timerAnswer } = await load();
  const t = kidWorld({ parent: LEAD });
  t.claim(KID, 1, 'think');
  assert.equal(timerAnswer(postP(KID), t.env, T0 + MARKS.thinkMs + 1, MARKS), null, 'think claim made');
  eq(timerAnswer(postP(KID), t.env, T0 + MARKS.closeMs, MARKS), ctx('PostToolUse', closeText(LEAD)), 'a think claim does not hold the close');
  const c = kidWorld({ parent: LEAD });
  c.claim(KID, 1, 'think');
  c.claim(KID, 1, 'close');
  assert.equal(timerAnswer(postP(KID), c.env, T0 + MARKS.closeMs + 1, MARKS), null, 'think and close claims made');
  const o = kidWorld({ parent: 'main' });
  o.claim(KID, 1, 'overdue');
  assert.equal(timerAnswer(postP(null), o.env, T0 + MARKS.overdueMs + 1, MARKS), null, 'overdue claim made');
  assert.deepEqual(o.files(), [`${KID}.1.overdue`, `${KID}.json`, `${KID}.parent`]);
});

test('[C26] the log: one line per mark sent, appended to <CLAUDE_PLUGIN_DATA>/timer/timer.log as `<ISO time> <agent_id> <mark> run <n> to <agent_id or main> by <hook or clock>`; a mark that gives no text makes no line', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  const ISO = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z';
  assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs - 1, MARKS), null);
  assert.deepEqual(w.log(), [], 'no text, no line');
  timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs, MARKS);
  timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs, MARKS);
  timerAnswer(postP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS);
  const lines = w.log();
  assert.equal(lines.length, 3, lines.join(' | '));
  assert.match(lines[0], new RegExp(`^${ISO} ${KID} think run 1 to \\S+ by hook$`));
  assert.match(lines[1], new RegExp(`^${ISO} ${KID} close run 1 to \\S+ by hook$`));
  assert.match(lines[2], new RegExp(`^${ISO} ${KID} overdue run 1 to ${LEAD} by hook$`));
});

// ===========================================================================================================================
// Row HB, cases: timerAnswer, the events and the payload
test('[C27] a PostToolUseFailure with no tool_response gives no throw: items 1, 2 and 2b run on PostToolUse alone (a failed Agent call writes no .parent, a failed SendMessage that begins RETURN makes no claim), items 3 to 5 run', async () => {
  const { timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  const before = w.files();
  const failAgent = failP(null, { tool_name: 'Agent', tool_input: { description: 'a piece', prompt: 'Piece: 1 of 1', subagent_type: TYPE('implementer'), run_in_background: true } });
  assert.equal('tool_response' in failAgent, false);
  assert.equal(timerAnswer(failAgent, w.env, T0 + 1_000, MARKS), null);
  assert.equal(timerAnswer(failP(KID, { tool_name: 'SendMessage', tool_input: { to: LEAD, message: 'RETURN x' } }), w.env, T0 + 1_000, MARKS), null);
  assert.deepEqual(w.files(), before, 'no claim, no .parent');
  eq(timerAnswer(failP(KID), w.env, T0 + MARKS.thinkMs, MARKS), ctx('PostToolUseFailure', thinkText(LEAD)), 'item 3 runs');
  eq(timerAnswer(failP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUseFailure', overdueText(KID)), 'item 4 runs');
});

test('[C28] no session folder: timerAnswer gives null for a call of main and of an agent, however late, and makes no folder (the node start alone is the cost of a session that started no agent)', async () => {
  const { timerAnswer } = await load();
  const w = world();
  assert.equal(timerAnswer(postP(null), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null);
  assert.equal(timerAnswer(postP(KID), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null);
  assert.equal(timerAnswer(taskStopP(null, KID), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null);
  assert.equal(timerAnswer(sendP(KID, LEAD, 'RETURN x'), w.env, T0, MARKS), null);
  assert.deepEqual(fs.readdirSync(w.data), [], 'nothing made under CLAUDE_PLUGIN_DATA');
  const e = world();
  fs.mkdirSync(join(e.data, 'timer'), { recursive: true });
  assert.equal(timerAnswer(postP(KID), e.env, T0 + 10 * MARKS.overdueMs, MARKS), null, 'a folder of the data root, none of this session');
  assert.deepEqual(fs.readdirSync(join(e.data, 'timer')), []);
});

// ===========================================================================================================================
// Row HB, cases: keepOverdue (M5 items 1 to 4)
test('[C29] keeper, caller main: it sleeps to runStart + overdueMs in steps of at most 60 s, then gives { code: 2, stderr: OVERDUE_TEXT filled }; it makes the keeper claim (with io.pid, at once, before it sleeps) and the overdue claim; main\'s next call gets no second text', async () => {
  const { keepOverdue, timerAnswer } = await load();
  const w = kidWorld({ parent: 'main' });
  let claimAtFirstSleep = null;
  const { io, st } = fakeIo(T0 + 1_000, {
    onSleep: (n) => {
      if (n === 1) claimAtFirstSleep = fs.existsSync(join(w.dir, `${KID}.1.keeper`)) ? w.readText(`${KID}.1.keeper`).trim() : null;
    },
  });
  const answer = await keepOverdue(startP(KID), w.env, MARKS, io);
  eq(answer, { code: 2, stderr: overdueText(KID) });
  assert.ok(st.t >= MARK_AT && st.t < MARK_AT + 60_000, `sent at ${st.t - T0} ms from the run's start`);
  assert.ok(st.sleeps.length >= 8 && st.sleeps.every((ms) => ms > 0 && ms <= 60_000), JSON.stringify(st.sleeps));
  assert.equal(claimAtFirstSleep, '31337', 'the keeper claim holds io.pid, and it stood while the first sleep ran');
  assert.equal(Number(w.readText(`${KID}.1.keeper`).trim()), 31337);
  assert.equal(w.has(KID, 1, 'overdue'), true);
  assert.equal(timerAnswer(postP(null), w.env, st.t, MARKS), null, 'one send');
  const lines = w.log();
  assert.equal(lines.length, 1, lines.join(' | '));
  assert.match(lines[0], new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z ${KID} overdue run 1 to main by clock$`));
});

test('[C29] keeper, caller main, with agents below the child: the stderr holds BELOW_SENTENCE in place of CALL_SENTENCE; a closed caller does not exist for main (SEND_SENTENCE stays)', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  w.rec(GKID, { runStart: T0 + 5_000 });
  w.parent(GKID, KID);
  const { io } = fakeIo(T0 + 1_000);
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: overdueText(KID, { below: [GKID] }) });
});

test('[C30] keeper of run 2: it sleeps to runStart + overdueMs of run 2 (not of firstStart), makes the claims of run 2, and run 1\'s returned claim does not stop it', async () => {
  const { keepOverdue } = await load();
  const w = world();
  w.rec(KID, { run: 2, firstStart: T0, runStart: T0 + 600_000 });
  w.parent(KID, 'main');
  w.claim(KID, 1, 'returned');
  const { io, st } = fakeIo(T0 + 601_000);
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: overdueText(KID) });
  assert.ok(st.t >= T0 + 600_000 + MARKS.overdueMs && st.t < T0 + 600_000 + MARKS.overdueMs + 60_000, `sent at ${st.t - T0}`);
  assert.deepEqual(w.files(), [`${KID}.1.returned`, `${KID}.2.keeper`, `${KID}.2.overdue`, `${KID}.json`, `${KID}.parent`].sort());
});

test('[C31] keeper: the run\'s returned claim made while it sleeps gives { code: 0 } at its next read, within 60 s of the claim, with no overdue claim; made before it starts, { code: 0 } at once', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  let madeAt = null;
  const { io, st } = fakeIo(T0 + 1_000, {
    onSleep: (n, ms, s) => {
      if (n === 3) { w.claim(KID, 1, 'returned'); madeAt = s.t; }
    },
  });
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
  assert.ok(madeAt !== null && st.t - madeAt <= 60_000 && st.t < MARK_AT, `claim at ${madeAt}, exit at ${st.t}`);
  assert.equal(w.has(KID, 1, 'overdue'), false);
  const v = kidWorld({ parent: 'main' });
  v.claim(KID, 1, 'returned');
  const b = fakeIo(T0 + 1_000);
  assert.deepEqual(await keepOverdue(startP(KID), v.env, MARKS, b.io), { code: 0 });
  assert.ok(b.st.t <= T0 + 1_000 + 60_000, 'at once: before a first full read interval');
  assert.equal(v.has(KID, 1, 'overdue'), false);
});

test('[C32] keeper: the record\'s run past its own (a later run opened while it sleeps) gives { code: 0 }, with no overdue claim of its own run', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  const { io, st } = fakeIo(T0 + 1_000, {
    onSleep: (n, ms, s) => {
      if (n === 2) w.rec(KID, { run: 2, firstStart: T0, runStart: s.t });
    },
  });
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
  assert.ok(st.t < MARK_AT, `exit at ${st.t - T0}`);
  assert.equal(w.has(KID, 1, 'overdue'), false);
  assert.equal(w.has(KID, 2, 'overdue'), false);
});

test('[C33] keeper: a second keeper of one run, whose claim holds a pid that is alive, gives { code: 0 } with no sleep and leaves the claim and the run alone', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  w.claim(KID, 1, 'keeper', '4242');
  const { io, st } = fakeIo(T0 + 1_000, { alive: (p) => Number(p) === 4242 });
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
  assert.deepEqual(st.sleeps, []);
  assert.ok(st.asked.map(Number).includes(4242), 'alive was asked about the claim\'s pid');
  assert.equal(Number(w.readText(`${KID}.1.keeper`).trim()), 4242);
  assert.equal(w.has(KID, 1, 'overdue'), false);
});

test('[C34] keeper: a claim whose pid is not alive is taken over: io.pid is written into it and the keeper goes on to the mark', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  w.claim(KID, 1, 'keeper', '4242');
  const { io, st } = fakeIo(T0 + 1_000, { alive: () => false });
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: overdueText(KID) });
  assert.ok(st.asked.map(Number).includes(4242));
  assert.equal(Number(w.readText(`${KID}.1.keeper`).trim()), 31337);
});

test('[C35] keeper, .parent an agent id: at the mark it sleeps 60 s more and, with no call of that caller meanwhile, gives { code: 2, stderr: RELAY_TEXT filled for the caller + a newline + OVERDUE_TEXT filled }', async () => {
  const { keepOverdue, timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  const { io, st } = fakeIo(T0 + 1_000);
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: relayText(LEAD, overdueText(KID)) });
  assert.ok(st.t >= MARK_AT + 60_000 && st.t < MARK_AT + 120_000, `sent at ${st.t - MARK_AT} ms after the mark`);
  assert.ok(st.sleeps.every((ms) => ms > 0 && ms <= 60_000));
  assert.equal(timerAnswer(postP(LEAD), w.env, st.t, MARKS), null, 'one send: the lead\'s later call gets no second text');
  const lines = w.log();
  assert.equal(lines.length, 1);
  // T1 (the fix round): the line names the agent the text is for; a relay to the lead is `to <the lead>`, not `to main` (every `by clock` text goes through main).
  assert.match(
    lines[0],
    new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z ${KID} overdue run 1 to ${LEAD} by clock$`),
    `the keeper's log line for a relay to the lead ${LEAD} names the agent the text is for (\`to ${LEAD}\`), not main: got ${JSON.stringify(lines[0])}`,
  );
});

test('[C35] keeper, the log of three sends (T1): a relay to a lead logs `to <that lead>`, two relays to two leads each name their own lead, and a send for an agent of main logs `to main`', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: LEAD }); // KID: an agent of the lead LEAD
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  w.rec(KID2, { runStart: T0 }); // KID2: an agent of the lead OTHER
  w.parent(KID2, OTHER);
  w.rec(OTHER, { type: TYPE('lead'), runStart: T0 + 440_000 });
  w.rec(ZED, { runStart: T0 }); // ZED: an agent of main
  w.parent(ZED, 'main');
  for (const id of [KID, KID2, ZED]) assert.equal((await keepOverdue(startP(id), w.env, MARKS, fakeIo(T0 + 1_000).io)).code, 2, id);
  const ISO = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z';
  const lines = w.log();
  assert.equal(lines.length, 3, lines.join(' | '));
  for (const [line, id, to] of [[lines[0], KID, LEAD], [lines[1], KID2, OTHER], [lines[2], ZED, 'main']]) {
    assert.match(line, new RegExp(`^${ISO} ${id} overdue run 1 to ${to} by clock$`), `the log line of ${id}'s overdue text names \`${to}\`, the agent the text is for: got ${JSON.stringify(line)}`);
  }
});

test('[C35] keeper, a closed caller: the OVERDUE_TEXT of the relay holds the sentence of item 4 for that caller (CLOSED_TEXT_SENTENCE for a lead whose own close claim is made and whose .parent holds main); the below sentence for an open agent below', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead') });
  w.parent(LEAD, 'main');
  w.claim(LEAD, 1, 'think');
  w.claim(LEAD, 1, 'close');
  w.rec(GKID, { runStart: T0 + 5_000 });
  w.parent(GKID, KID);
  const { io } = fakeIo(T0 + 1_000);
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: relayText(LEAD, overdueText(KID, { sent: 'closed-main', below: [GKID] })) });
});

test('[C35] keeper, a closed caller whose own caller is an agent (P1): the relay\'s OVERDUE_TEXT holds CLOSED_SEND_SENTENCE with `<parent>` filled with the closed caller\'s own caller, no `<parent>` left in the text', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead') });
  w.parent(LEAD, OTHER);
  w.claim(LEAD, 1, 'think');
  w.claim(LEAD, 1, 'close');
  const answer = await keepOverdue(startP(KID), w.env, MARKS, fakeIo(T0 + 1_000).io);
  assert.equal(answer.code, 2);
  assert.ok(!answer.stderr.includes('<parent>'), `a \`<parent>\` is left in the relay's text: ${JSON.stringify(answer.stderr)}`);
  eq(answer, { code: 2, stderr: relayText(LEAD, overdueText(KID, { sent: 'closed-agent', parent: OTHER })) });
});

test('[C36] keeper and the caller\'s call give one send (N4): a finished call of the caller in the 60 s after the mark gets the text from timerAnswer, and the keeper then gives { code: 0 }', async () => {
  const { keepOverdue, timerAnswer } = await load();
  const w = kidWorld({ parent: LEAD });
  w.rec(LEAD, { type: TYPE('lead'), runStart: T0 + 440_000 });
  let got = null;
  const { io, st } = fakeIo(T0 + 1_000, {
    onSleep: (n, ms, s) => {
      if (got === null && s.t > MARK_AT) got = timerAnswer(postP(LEAD), w.env, s.t, MARKS);
    },
  });
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
  eq(got, ctx('PostToolUse', overdueText(KID)), 'the call of the lead');
  assert.equal(w.has(KID, 1, 'overdue'), true);
  const lines = w.log();
  assert.equal(lines.length, 1, lines.join(' | '));
  assert.match(lines[0], /by hook$/);
});

test('[C37] keeper: an overdue claim that exists at the mark (the caller\'s call got there first) gives { code: 0 } and no text', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: 'main' });
  w.claim(KID, 1, 'overdue');
  const { io } = fakeIo(T0 + 1_000);
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 0 });
});

test('[C38] keeper with no .parent file gives { code: 0 }; a .parent file made while it sleeps (the caller\'s Agent PostToolUse came after the start) is read at the mark, and the keeper sends', async () => {
  const { keepOverdue } = await load();
  const w = kidWorld({ parent: null });
  const a = fakeIo(T0 + 1_000);
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, a.io), { code: 0 });
  assert.equal(w.has(KID, 1, 'overdue'), false);
  const v = kidWorld({ parent: null });
  const b = fakeIo(T0 + 1_000, { onSleep: (n) => { if (n === 1) v.parent(KID, 'main'); } });
  eq(await keepOverdue(startP(KID), v.env, MARKS, b.io), { code: 2, stderr: overdueText(KID) });
});

test('[C39] keeper with no record, and with no CLAUDE_PLUGIN_DATA or a bad payload: { code: 0 }, no sleep, no file', async () => {
  const { keepOverdue } = await load();
  const w = world();
  const a = fakeIo(T0);
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, a.io), { code: 0 }, 'no record');
  assert.deepEqual(a.st.sleeps, []);
  assert.deepEqual(w.files(), []);
  for (const [payload, env] of [[startP(KID), {}], [startP(KID), { CLAUDE_PLUGIN_DATA: '' }], [{}, w.env], [null, w.env], ['x', w.env], [startP('a\\b'), w.env], [startP('../x'), w.env], [startP(7), w.env], [startP(KID, 'x', 7), w.env]]) {
    const k = kidWorld({ parent: 'main' });
    const b = fakeIo(T0);
    assert.deepEqual(await keepOverdue(payload, env === w.env ? k.env : env, MARKS, b.io), { code: 0 }, JSON.stringify(payload));
    assert.deepEqual(b.st.sleeps, [], JSON.stringify(payload));
    assert.equal(k.has(KID, 1, 'keeper'), false);
  }
});

// ===========================================================================================================================
// Row HB, cases: no CLAUDE_PLUGIN_DATA, a bad payload, a throw
const NOT_OBJECTS = [null, undefined, 'a string', 42, true, []];
const BAD_IDS = ['', 'a\\b', 'a/b', '../x', 'a b', 'a:b', 'x\n', 7, null, ['a'], {}];

test('[C40] no CLAUDE_PLUGIN_DATA in env (absent, empty, a DSH payload): the five functions give their no-text answers and the process writes no file in its working folder or its home', async () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'cc-timer-nodata-'));
  roots.push(dir);
  const cwd = join(dir, 'cwd');
  const home = join(dir, 'home');
  fs.mkdirSync(cwd);
  fs.mkdirSync(home);
  const script = `
    const m = await import(process.argv[1]);
    const out = [];
    const envs = [{}, { CLAUDE_PLUGIN_DATA: '' }, { HOME: process.cwd() }];
    const dsh = { hook_event_name: 'subagent/start', session_id: 'session-1', agent_id: 'child-1', agent_type: 'worker' };
    const cc = { hook_event_name: 'SubagentStart', session_id: '${SID}', agent_id: '${KID}', agent_type: '${TYPE('reviewer')}' };
    const io = { now: () => 0, sleep: async () => {}, pid: 1, alive: () => false };
    for (const env of envs) {
      for (const p of [cc, dsh]) {
        out.push(m.startRecord(p, env, ${T0}));
        out.push(await m.keepOverdue(p, env, ${JSON.stringify(MARKS)}, io));
        out.push(m.timerAnswer({ ...p, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {}, tool_response: {} }, env, ${T0 + 10 * MARKS.overdueMs}, ${JSON.stringify(MARKS)}));
        out.push(m.stopRecord({ ...p, hook_event_name: 'SubagentStop', last_assistant_message: 'RETURN x', stop_hook_active: false }, env));
        out.push(m.readParent(p, env));
      }
    }
    console.log(JSON.stringify(out));
  `;
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData'), LOCALAPPDATA: join(home, 'Local'), XDG_DATA_HOME: join(home, 'xdg'), TMPDIR: home, TEMP: home, TMP: home };
  delete env.CLAUDE_PLUGIN_DATA;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script, pathToFileURL(TIMER).href], { cwd, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const want = [];
  for (let i = 0; i < 6; i += 1) want.push(null, { code: 0 }, null, null, null); // JSON.stringify turns undefined into null
  assert.deepEqual(out, want);
  assert.deepEqual(fs.readdirSync(cwd), [], 'nothing in the working folder');
  assert.deepEqual(fs.readdirSync(home), [], 'nothing in the home');
});

test('[C41] the functions read env.CLAUDE_PLUGIN_DATA of their argument and no other key: a CLAUDE_PLUGIN_DATA of the process points elsewhere and stays empty', async () => {
  const { startRecord, timerAnswer, stopRecord, readParent } = await load();
  const decoy = fs.mkdtempSync(join(os.tmpdir(), 'cc-timer-decoy-'));
  roots.push(decoy);
  const had = process.env.CLAUDE_PLUGIN_DATA;
  process.env.CLAUDE_PLUGIN_DATA = decoy;
  try {
    const w = world();
    startRecord(startP(KID), w.env, T0);
    timerAnswer(launchP(null, KID), w.env, T0 + 1, MARKS);
    assert.equal(String(readParent({ session_id: SID, agent_id: KID }, w.env)).trim(), 'main');
    assert.equal(stopRecord(stopP(KID, 'RETURN x'), w.env), null);
    assert.equal(w.has(KID, 1, 'returned'), true);
    assert.deepEqual(fs.readdirSync(decoy), [], 'the decoy folder is not touched');
    startRecord(startP(KID), {}, T0);
    assert.deepEqual(fs.readdirSync(decoy), [], 'an env with no CLAUDE_PLUGIN_DATA: nothing, whatever the process has');
  } finally {
    if (had === undefined) delete process.env.CLAUDE_PLUGIN_DATA;
    else process.env.CLAUDE_PLUGIN_DATA = had;
  }
});

test('[C42] a bad payload (no agent_id, an agent_id with `\\`, `/` or a space, not a string, not an object): startRecord writes no file, and the other four give their no-text answers, with no throw', async () => {
  const { startRecord, timerAnswer, stopRecord, readParent, keepOverdue } = await load();
  for (const id of BAD_IDS) {
    const w = world();
    const label = JSON.stringify(id);
    assert.equal(startRecord({ hook_event_name: 'SubagentStart', session_id: SID, agent_id: id, agent_type: TYPE('reviewer') }, w.env, T0), undefined, label);
    assert.deepEqual(fs.readdirSync(w.data), [], `agent_id ${label}: no file, no folder`);
    assert.equal(stopRecord(stopP(id, 'RETURN x'), w.env), null, label);
    assert.equal(readParent({ session_id: SID, agent_id: id }, w.env), null, label);
    assert.equal(timerAnswer(postP(id), w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, label);
    assert.deepEqual(await keepOverdue({ hook_event_name: 'SubagentStart', session_id: SID, agent_id: id }, w.env, MARKS, fakeIo(T0).io), { code: 0 }, label);
  }
  const w = world();
  w.rec(KID);
  w.parent(KID, 'main');
  for (const payload of NOT_OBJECTS) {
    const label = JSON.stringify(payload);
    assert.equal(startRecord(payload, w.env, T0), undefined, label);
    assert.equal(timerAnswer(payload, w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, label);
    assert.equal(stopRecord(payload, w.env), null, label);
    assert.equal(readParent(payload, w.env), null, label);
    assert.deepEqual(await keepOverdue(payload, w.env, MARKS, fakeIo(T0).io), { code: 0 }, label);
  }
  assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`], 'the files of the one record stand as they were');
});

test('[C43] a throw inside a function gives its no-text answer: CLAUDE_PLUGIN_DATA that is a file (no folder can be made under it), and a record file that is no JSON', async () => {
  const { startRecord, timerAnswer, stopRecord, readParent, keepOverdue } = await load();
  const f = fs.mkdtempSync(join(os.tmpdir(), 'cc-timer-file-'));
  roots.push(f);
  const asFile = join(f, 'plugin-data');
  fs.writeFileSync(asFile, 'not a folder');
  const env = { CLAUDE_PLUGIN_DATA: asFile };
  assert.equal(startRecord(startP(KID), env, T0), undefined);
  assert.equal(timerAnswer(postP(KID), env, T0 + MARKS.closeMs, MARKS), null);
  assert.equal(timerAnswer(launchP(null, KID), env, T0, MARKS), null);
  assert.equal(stopRecord(stopP(KID, 'RETURN x'), env), null);
  assert.equal(readParent({ session_id: SID, agent_id: KID }, env), null);
  assert.deepEqual(await keepOverdue(startP(KID), env, MARKS, fakeIo(T0).io), { code: 0 });
  assert.equal(fs.readFileSync(asFile, 'utf8'), 'not a folder');

  const w = world();
  fs.mkdirSync(w.dir, { recursive: true });
  fs.writeFileSync(join(w.dir, `${KID}.json`), '{ "agentId": ');
  w.parent(KID, LEAD);
  assert.equal(timerAnswer(postP(KID), w.env, T0 + MARKS.closeMs, MARKS), null, 'the agent\'s own record is broken');
  assert.equal(timerAnswer(postP(LEAD), w.env, T0 + MARKS.overdueMs, MARKS), null, 'its caller\'s call meets the broken record');
  assert.equal(stopRecord(stopP(KID, 'Done.'), w.env), null);
  assert.deepEqual(await keepOverdue(startP(KID), w.env, MARKS, fakeIo(T0).io), { code: 0 });
});

test('[C44] a SubagentStop with no record of its agent (the agent a compaction runs: its own id, an empty agent_type, no SubagentStart, t3-c): null, no claim, no file; and a start-less call: no record is made at a tool call', async () => {
  const { stopRecord, timerAnswer } = await load();
  const w = world();
  w.rec(KID);
  w.parent(KID, LEAD);
  const before = w.files();
  assert.equal(stopRecord(stopP(ZED, 'RETURN x', { agent_type: '' }), w.env), null);
  assert.equal(stopRecord(stopP(ZED, 'Done.', { agent_type: TYPE('reviewer') }), w.env), null, 'a final text of a five-type agent, still no record');
  assert.equal(timerAnswer(postP(ZED), w.env, T0 + MARKS.closeMs, MARKS), null);
  assert.deepEqual(w.files(), before);
  const p = world();
  assert.equal(stopRecord(stopP(ZED, 'RETURN x', { agent_type: '' }), p.env), null, 'no folder at all');
  assert.deepEqual(fs.readdirSync(p.data), []);
});

test('[C45] one record, claims and keeper per agent_id, two agents at once: each has its own marks and its own claims', async () => {
  const { timerAnswer } = await load();
  const w = world();
  w.rec(KID, { runStart: T0 });
  w.parent(KID, LEAD);
  w.rec(KID2, { runStart: T0 + 100_000 });
  w.parent(KID2, LEAD);
  eq(timerAnswer(postP(KID), w.env, T0 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(LEAD)));
  assert.equal(timerAnswer(postP(KID2), w.env, T0 + MARKS.thinkMs, MARKS), null, 'KID2 has run 20 s');
  eq(timerAnswer(postP(KID2), w.env, T0 + 100_000 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(LEAD)));
  assert.deepEqual(w.files(), [`${KID}.1.think`, `${KID2}.1.think`, `${KID}.json`, `${KID2}.json`, `${KID}.parent`, `${KID2}.parent`].sort());
});

// ===========================================================================================================================
// The caller's rulings 1 and 4 (see the head of this file)
test('[C4c] ruling 1: the caller\'s Agent PostToolUse with async_launched, in a session whose folder is absent, makes the folder and <agentId>.parent and gives null; the agent\'s SubagentStart 4 ms later finds the folder, and its keeper is told the caller', async () => {
  const { startRecord, timerAnswer, keepOverdue, readParent } = await load();
  const w = world(); // the data folder exists, the folder of the session does not
  assert.deepEqual(fs.readdirSync(w.data), []);
  assert.equal(timerAnswer(launchP(null, KID), w.env, T0, MARKS), null);
  assert.deepEqual(w.files(), [`${KID}.parent`], 'the folder of the session and the one file');
  assert.equal(w.readText(`${KID}.parent`).trim(), 'main');
  assert.equal(startRecord(startP(KID), w.env, T0 + 4), undefined);
  assert.deepEqual(w.files(), [`${KID}.json`, `${KID}.parent`]);
  assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0 + 4), run: 1, runStart: iso(T0 + 4), wakes: 0 });
  assert.equal(String(readParent({ session_id: SID, agent_id: KID }, w.env)).trim(), 'main');
  const { io } = fakeIo(T0 + 5);
  eq(await keepOverdue(startP(KID), w.env, MARKS, io), { code: 2, stderr: overdueText(KID) });
});

test('[C4c] ruling 1, an agent\'s Agent call: in a session with no folder it makes the folder and <agentId>.parent with the caller\'s agent_id, and gives null', async () => {
  const { timerAnswer } = await load();
  const w = world();
  assert.equal(timerAnswer(launchP(LEAD, KID2), w.env, T0, MARKS), null);
  assert.deepEqual(w.files(), [`${KID2}.parent`]);
  assert.equal(w.readText(`${KID2}.parent`).trim(), LEAD);
});

test('[C4c] ruling 1, the one exception: a call that is not an Agent PostToolUse with status async_launched (another status, no status, a PostToolUseFailure of Agent, another tool) in a session with no folder gives null and writes no file', async () => {
  const { timerAnswer } = await load();
  const failAgent = failP(null, { tool_name: 'Agent', tool_input: { description: 'a piece', prompt: 'Piece: 1 of 1', subagent_type: TYPE('implementer'), run_in_background: true } });
  const calls = [
    launchP(null, KID, 'completed'), launchP(null, KID, null), launchP(LEAD, KID2, 'completed'), failAgent,
    postP(null, { tool_name: 'Bash', tool_response: { status: 'async_launched', agentId: KID } }),
    postP(null, { tool_name: 'Task', tool_input: { description: 'a piece' }, tool_response: { status: 'async_launched', agentId: KID } }),
    sendP(KID, LEAD, 'RETURN x'), taskStopP(null, KID), postP(null), postP(KID), failP(KID),
  ];
  for (const call of calls) {
    const w = world();
    assert.equal(timerAnswer(call, w.env, T0 + 10 * MARKS.overdueMs, MARKS), null, JSON.stringify(call).slice(0, 120));
    assert.deepEqual(fs.readdirSync(w.data), [], `nothing under CLAUDE_PLUGIN_DATA after ${JSON.stringify(call).slice(0, 120)}`);
  }
});

// Ruling 4: a session_id that does not match ^[A-Za-z0-9._-]+$, or is `.` or `..`.
const tree = (root, rel = '') => {
  const out = [];
  for (const name of fs.readdirSync(join(root, rel)).sort()) {
    const path = rel ? `${rel}/${name}` : name;
    if (fs.statSync(join(root, path)).isDirectory()) out.push(`${path}/`, ...tree(root, path));
    else out.push(`${path} = ${fs.readFileSync(join(root, path), 'utf8')}`);
  }
  return out;
};
const BAD_SESSIONS = ['', '.', '..', '../x', '../../escape', 'a/b', 'a\\b', 'a b', 'a:b', 'x\n', null, undefined];

test('[C46] ruling 4: a session_id that is not [A-Za-z0-9._-]+, or is `.` or `..`, gives the no-text answer of each of the five exports and writes no file (records of the same agent lie in the folders such an id would reach)', async () => {
  const { startRecord, keepOverdue, timerAnswer, stopRecord, readParent } = await load();
  for (const sid of BAD_SESSIONS) {
    const outer = fs.mkdtempSync(join(os.tmpdir(), 'cc-timer-sid-'));
    roots.push(outer);
    const data = join(outer, 'data');
    // KID is open, long overdue, with a caller `main`: a session folder that `sid` reaches by `..`, `.` or an empty name would give it a text.
    for (const dir of [data, join(data, 'timer')]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(join(dir, `${KID}.json`), JSON.stringify({ agentId: KID, agentType: TYPE('reviewer'), sessionId: SID, firstStart: iso(T0), run: 1, runStart: iso(T0), wakes: 0 }));
      fs.writeFileSync(join(dir, `${KID}.parent`), 'main');
    }
    const env = { CLAUDE_PLUGIN_DATA: data };
    const before = tree(outer);
    const label = JSON.stringify(sid) ?? 'undefined';
    const withSid = (p) => ({ ...p, session_id: sid });
    const late = T0 + 10 * MARKS.overdueMs;
    assert.equal(startRecord(withSid(startP(KID)), env, late), undefined, label);
    assert.equal(startRecord(withSid(startP(KID2)), env, late), undefined, label);
    assert.equal(timerAnswer(withSid(postP(null)), env, late, MARKS), null, `${label}: main's call, KID overdue`);
    assert.equal(timerAnswer(withSid(postP(KID)), env, late, MARKS), null, `${label}: KID's own marks`);
    assert.equal(timerAnswer(withSid(launchP(null, KID2)), env, late, MARKS), null, `${label}: an Agent call`);
    assert.equal(timerAnswer(withSid(sendP(KID, LEAD, 'RETURN x')), env, late, MARKS), null, `${label}: a RETURN`);
    assert.equal(timerAnswer(withSid(taskStopP(null, KID)), env, late, MARKS), null, `${label}: a TaskStop`);
    assert.equal(stopRecord(withSid(stopP(KID, 'RETURN x')), env), null, label);
    assert.equal(readParent({ session_id: sid, agent_id: KID }, env), null, label);
    const io = fakeIo(late);
    assert.deepEqual(await keepOverdue(withSid(startP(KID)), env, MARKS, io.io), { code: 0 }, label);
    assert.deepEqual(io.st.sleeps, [], label);
    assert.deepEqual(tree(outer), before, `${label}: no file made, none changed, none made outside the data folder`);
  }
  // The control: the same calls on a good session id act (the absence above is not a harness that gives nothing).
  const w = world();
  w.rec(KID);
  w.parent(KID, 'main');
  eq(timerAnswer(postP(null), w.env, T0 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID)));
  assert.equal(stopRecord(stopP(KID, 'RETURN x'), w.env), null);
  assert.equal(w.has(KID, 1, 'returned'), true);
  assert.equal(String(readParent({ session_id: SID, agent_id: KID }, w.env)).trim(), 'main');
});

// ===========================================================================================================================
// T4 (the fix round, the review rulings F2): the timer keeps a run for the skill's own seven agents alone. `startRecord` writes no record for a
// SubagentStart whose `agent_type` is not one of the seven strings `agent-swarm:agent-swarm-<type>` (lead, designer, investigator, implementer,
// test-writer, reviewer, helper), compared as they are. With no record the timer acts as it does for any agent with no record: `timer-start`
// (keepOverdue) gives { code: 0 } and keeps no run, `timer` at the agent's own calls gives no text and claims no mark, the caller's `timer`
// names no overdue agent for it, `timer-stop` (stopRecord) gives null. The `.parent` file that `timer` writes at the caller's `Agent`
// PostToolUse stays (the stopped text needs it, hbT P8).
const SEVEN = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'].map(TYPE);
// A payload with its `agent_type` set to `type`, or with no `agent_type` key at all when `type` is undefined (a default parameter would take undefined for the default).
const typed = (payload, type) => {
  const { agent_type, ...rest } = payload;
  return type === undefined ? rest : { ...rest, agent_type: type };
};
// The Agent PostToolUse of a launch whose `tool_input.subagent_type` is `type` (undefined: no such key).
const launchTyped = (caller, child, type) => {
  const p = launchP(caller, child);
  const { subagent_type, ...input } = p.tool_input;
  return { ...p, tool_input: type === undefined ? input : { ...input, subagent_type: type } };
};
const typeName = (type) => (type === undefined ? 'no agent_type' : `agent_type ${JSON.stringify(type)}`);
// The names the dispatch lists, and further names that a wrong reading of "compared as they are" would take for one of the seven.
const OUTSIDE_CORE = ['Explore', 'Plan', 'general-purpose', undefined, 'agent-swarm-lead'];
const OUTSIDE = [
  ...OUTSIDE_CORE,
  '', 'agent-swarm-reviewer', 'other:agent-swarm-reviewer', // no plugin prefix; another plugin's prefix
  'agent-swarm:agent-swarm-', 'agent-swarm:agent-swarm-orchestrator', 'agent-swarm:agent-swarm-reviewers', 'agent-swarm:agent-swarm-lead-2', // the prefix, and a type that is not one of the seven or longer than one
  ' agent-swarm:agent-swarm-reviewer', 'agent-swarm:agent-swarm-reviewer ', 'agent-swarm:agent-swarm-reviewer\n', // a space or a newline round one of the seven
  'Agent-Swarm:agent-swarm-reviewer', 'agent-swarm:agent-swarm-Reviewer', 'AGENT-SWARM:AGENT-SWARM-LEAD', // another case
];
const NOT_STRINGS = [null, 7, true, ['agent-swarm:agent-swarm-lead'], { name: 'agent-swarm:agent-swarm-lead' }]; // a loose comparison or a String() turns the array into one of the seven

// KID launched in the background by `caller` (null: main), then its SubagentStart, in the order of the hooks (the `.parent` file at the caller's
// Agent PostToolUse, the record at the agent's SubagentStart). A lead caller has a record of a run that is young: none of its own marks is near.
async function launched(type, caller = null) {
  const { startRecord, timerAnswer } = await load();
  const w = world();
  if (caller) w.rec(caller, { type: TYPE('lead'), runStart: T0 + 440_000 });
  assert.equal(timerAnswer(launchTyped(caller, KID, type), w.env, T0 + 1, MARKS), null, `the launch gives no text (${typeName(type)})`);
  assert.equal(startRecord(typed(startP(KID), type), w.env, T0), undefined, `startRecord (${typeName(type)})`);
  return w;
}
const filesOf = (caller, withRecord) => [`${KID}.parent`, ...(withRecord ? [`${KID}.json`] : []), ...(caller ? [`${caller}.json`] : [])].sort();

test('[C47] T4 startRecord: a SubagentStart whose agent_type is not one of the seven `agent-swarm:agent-swarm-<type>` strings, compared as they are, writes no record: Explore, Plan, general-purpose, no agent_type, a name with no plugin prefix, a name that holds a type\'s, a prefix alone, other case, a space, a value that is no string', async () => {
  const { startRecord } = await load();
  for (const type of [...OUTSIDE, ...NOT_STRINGS]) {
    const w = world();
    assert.equal(startRecord(typed(startP(KID), type), w.env, T0), undefined, typeName(type));
    assert.deepEqual(w.files(), [], `startRecord made a record for ${typeName(type)}, which is not one of the seven: files ${JSON.stringify(w.files())} (T4: no record outside the seven)`);
    assert.equal(startRecord(typed(startP(KID), type), w.env, T0 + 100_000), undefined, typeName(type));
    assert.deepEqual(w.files(), [], `a second start (a wake) of ${typeName(type)} made a record: files ${JSON.stringify(w.files())}`);
  }
});

test('[C48] T4 control: each of the seven types gets its record as today (run 1, runStart = firstStart = now, wakes 0, agentType the string as it came)', async () => {
  const { startRecord } = await load();
  assert.equal(new Set(SEVEN).size, 7);
  for (const type of SEVEN) {
    const w = world();
    assert.equal(startRecord(startP(KID, type), w.env, T0), undefined, type);
    assert.deepEqual(w.files(), [`${KID}.json`], type);
    assert.deepEqual(w.readRec(KID), { agentId: KID, agentType: type, sessionId: SID, firstStart: iso(T0), run: 1, runStart: iso(T0), wakes: 0 }, type);
  }
});

test('[C49] T4 the keeper: for an agent outside the seven (no record) keepOverdue gives { code: 0 } and keeps no run: no sleep, no .keeper claim, no overdue claim, no log line; caller main and caller a lead', async () => {
  const { keepOverdue } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of OUTSIDE_CORE) {
      const label = `${typeName(type)}, caller ${caller ?? 'main'}`;
      const w = await launched(type, caller);
      const { io, st } = fakeIo(T0 + 1_000);
      const answer = await keepOverdue(typed(startP(KID), type), w.env, MARKS, io);
      assert.deepEqual(answer, { code: 0 }, `${label}: the keeper of an agent outside the seven gives no text and keeps no run, got ${JSON.stringify(answer)}`);
      assert.deepEqual(st.sleeps, [], `${label}: the keeper kept a run (it slept)`);
      assert.deepEqual(w.files(), filesOf(caller, false), `${label}: the .parent file alone is left (no record, no .keeper, no overdue claim): ${JSON.stringify(w.files())}`);
      assert.deepEqual(w.log(), [], label);
    }
  }
});

test('[C50] T4 control, the keeper: each of the seven types keeps its run as today: the keeper claim, then at the mark { code: 2, stderr } (OVERDUE_TEXT for caller main; RELAY_TEXT and OVERDUE_TEXT for a lead)', async () => {
  const { keepOverdue } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of SEVEN) {
      const w = await launched(type, caller);
      const { io, st } = fakeIo(T0 + 1_000);
      const expected = caller ? relayText(LEAD, overdueText(KID)) : overdueText(KID);
      eq(await keepOverdue(startP(KID, type), w.env, MARKS, io), { code: 2, stderr: expected }, `${type}, caller ${caller ?? 'main'}`);
      assert.ok(st.sleeps.length > 0 && st.t >= MARK_AT, type);
      assert.equal(w.has(KID, 1, 'keeper'), true, `${type}: the keeper claim`);
      assert.equal(w.has(KID, 1, 'overdue'), true, `${type}: the overdue claim`);
    }
  }
});

test('[C51] T4 own calls: an agent outside the seven (no record) gets no text at its own calls past the check and past the close, whatever the event, and claims no mark; caller main and caller a lead', async () => {
  const { timerAnswer } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of OUTSIDE_CORE) {
      const label = `${typeName(type)}, caller ${caller ?? 'main'}`;
      const w = await launched(type, caller);
      for (const at of [T0 + MARKS.thinkMs, T0 + MARKS.closeMs, T0 + MARKS.closeMs + 1_000]) {
        const post = timerAnswer(typed(postP(KID), type), w.env, at, MARKS);
        assert.equal(post, null, `${label}: a text at its own call, ${at - T0} ms into the run: ${JSON.stringify(post)}`);
        const fail = timerAnswer(typed(failP(KID), type), w.env, at, MARKS);
        assert.equal(fail, null, `${label}: a text at its own failed call, ${at - T0} ms into the run: ${JSON.stringify(fail)}`);
      }
      assert.deepEqual(w.files(), filesOf(caller, false), `${label}: a mark was claimed, or a record made: ${JSON.stringify(w.files())}`);
    }
  }
});

test('[C52] T4 control, own calls: each of the seven gets THINK_TEXT at the check and CLOSE_TEXT (CLOSE_TEXT_MAIN for caller main) at the close, and makes the claims', async () => {
  const { timerAnswer } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of SEVEN) {
      const label = `${type}, caller ${caller ?? 'main'}`;
      const w = await launched(type, caller);
      eq(timerAnswer(typed(postP(KID), type), w.env, T0 + MARKS.thinkMs, MARKS), ctx('PostToolUse', thinkText(caller ?? 'main')), label);
      eq(timerAnswer(typed(postP(KID), type), w.env, T0 + MARKS.closeMs, MARKS), ctx('PostToolUse', closeText(caller ?? 'main')), label);
      assert.equal(w.has(KID, 1, 'think'), true, label);
      assert.equal(w.has(KID, 1, 'close'), true, label);
    }
  }
});

test('[C53] T4 the caller\'s call past the overdue mark: it names no overdue agent for an agent outside the seven (no record) and makes no overdue claim; caller main and caller a lead', async () => {
  const { timerAnswer } = await load();
  for (const type of OUTSIDE_CORE) {
    const m = await launched(type);
    for (const at of [T0 + MARKS.overdueMs, T0 + MARKS.overdueMs + 1_000, T0 + 10 * MARKS.overdueMs]) {
      const answer = timerAnswer(postP(null), m.env, at, MARKS);
      assert.equal(answer, null, `${typeName(type)}, caller main, ${at - T0} ms into the run: the caller's call names an overdue agent: ${JSON.stringify(answer)}`);
    }
    assert.deepEqual(m.files(), filesOf(null, false), `${typeName(type)}, caller main: a claim was made: ${JSON.stringify(m.files())}`);
    const l = await launched(type, LEAD);
    const answer = timerAnswer(postP(LEAD), l.env, T0 + MARKS.overdueMs + 1_000, MARKS); // the lead's own marks are far: it is 451 s into the agent's run, 11 s into the lead's
    assert.equal(answer, null, `${typeName(type)}, caller a lead: the lead's call names an overdue agent: ${JSON.stringify(answer)}`);
    assert.deepEqual(l.files(), filesOf(LEAD, false), `${typeName(type)}, caller a lead: a claim was made: ${JSON.stringify(l.files())}`);
  }
});

test('[C54] T4 the caller\'s call with one overdue agent outside the seven and one inside: the text names the one inside alone and the overdue claim is made for it alone; with both inside, both are named (the control)', async () => {
  const { startRecord, timerAnswer } = await load();
  const both = async (type) => {
    const w = await launched(type);
    assert.equal(timerAnswer(launchP(null, KID2), w.env, T0 + 500, MARKS), null);
    startRecord(startP(KID2, TYPE('reviewer')), w.env, T0 + 1_000);
    return w;
  };
  for (const type of OUTSIDE_CORE) {
    const w = await both(type);
    eq(timerAnswer(postP(null), w.env, T0 + 1_000 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID2)), `${typeName(type)} and a reviewer, both past the mark: the reviewer's text alone`);
    assert.equal(w.has(KID2, 1, 'overdue'), true, typeName(type));
    assert.equal(w.has(KID, 1, 'overdue'), false, `${typeName(type)}: the overdue claim of the agent outside the seven`);
  }
  const c = await both(TYPE('helper'));
  eq(timerAnswer(postP(null), c.env, T0 + 1_000 + MARKS.overdueMs, MARKS), ctx('PostToolUse', overdueText(KID2), overdueText(KID)), 'a helper and a reviewer: both texts, in the order of the ids');
});

test('[C55] T4 stopRecord: an agent outside the seven (no record) gets null at its SubagentStop: no claim, no block, for a final text that begins RETURN and for one that does not, with `.parent` main and with `.parent` a lead', async () => {
  const { stopRecord } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of OUTSIDE_CORE) {
      for (const text of ['RETURN x\nthe items done: a.md', 'I looked at the files and found two problems.']) {
        const label = `${typeName(type)}, caller ${caller ?? 'main'}, ${JSON.stringify(text.slice(0, 12))}`;
        const w = await launched(type, caller);
        const answer = stopRecord(typed(stopP(KID, text), type), w.env);
        assert.equal(answer, null, `${label}: stopRecord answered ${JSON.stringify(answer)}`);
        assert.deepEqual(w.files(), filesOf(caller, false), `${label}: a claim was made: ${JSON.stringify(w.files())}`);
      }
    }
  }
});

test('[C56] T4 control, stopRecord: each of the seven: a final text that begins RETURN with `.parent` main makes the returned claim and gives null; with `.parent` a lead it gives the block STOP_SEND_TEXT and makes no claim', async () => {
  const { stopRecord } = await load();
  for (const type of SEVEN) {
    const m = await launched(type);
    assert.equal(stopRecord(typed(stopP(KID, 'RETURN x\nthe items done: a.md'), type), m.env), null, `${type}, caller main`);
    assert.equal(m.has(KID, 1, 'returned'), true, `${type}, caller main: the returned claim`);
    const l = await launched(type, LEAD);
    eq(stopRecord(typed(stopP(KID, 'RETURN x\nthe items done: a.md'), type), l.env), { decision: 'block', reason: stopSendText(LEAD) }, `${type}, caller a lead`);
    assert.equal(l.has(KID, 1, 'returned'), false, `${type}, caller a lead: no claim`);
  }
});

test('[C57] T4 keeps: the .parent file at the caller\'s Agent PostToolUse is written for an agent outside the seven (main or a lead as the caller), whichever of its launch and its SubagentStart comes first, and readParent gives it', async () => {
  const { startRecord, timerAnswer, readParent } = await load();
  for (const caller of [null, LEAD]) {
    for (const type of OUTSIDE_CORE) {
      for (const startFirst of [false, true]) {
        const label = `${typeName(type)}, caller ${caller ?? 'main'}, ${startFirst ? 'SubagentStart first' : 'launch first'}`;
        const w = world();
        if (startFirst) startRecord(typed(startP(KID), type), w.env, T0);
        assert.equal(timerAnswer(launchTyped(caller, KID, type), w.env, T0 + 1, MARKS), null, label);
        assert.equal(w.files().includes(`${KID}.parent`), true, `${label}: no .parent file: ${JSON.stringify(w.files())}`);
        assert.equal(w.readText(`${KID}.parent`).trim(), caller ?? 'main', label);
        assert.equal(String(readParent({ session_id: SID, agent_id: KID }, w.env)).trim(), caller ?? 'main', label);
      }
    }
  }
});

test('[C58] T4 with P8: an agent outside the seven that a lead launched has a .parent and no record: the TaskStop of main (or of another agent) gives STOPPED_TEXT naming the lead and makes no returned claim; an agent of main gives no text and no claim', async () => {
  const { timerAnswer } = await load();
  for (const type of OUTSIDE_CORE) {
    for (const stopper of [null, ZED]) {
      const label = `${typeName(type)}, stopped by ${stopper ?? 'main'}`;
      const w = await launched(type, LEAD);
      eq(timerAnswer(taskStopP(stopper, KID), w.env, T0 + 2_000, MARKS), ctx('PostToolUse', stoppedText(KID, LEAD)), label);
      assert.equal(w.has(KID, 1, 'returned'), false, `${label}: a returned claim for an agent with no record`);
      assert.deepEqual(w.files(), filesOf(LEAD, false), `${label}: ${JSON.stringify(w.files())}`);
      const m = await launched(type);
      assert.equal(timerAnswer(taskStopP(stopper, KID), m.env, T0 + 2_000, MARKS), null, `${label}, an agent of main`);
      assert.deepEqual(m.files(), filesOf(null, false), `${label}, an agent of main: ${JSON.stringify(m.files())}`);
    }
  }
});
