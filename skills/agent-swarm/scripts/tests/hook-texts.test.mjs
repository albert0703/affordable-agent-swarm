// Tests for ../hook-texts.mjs, the one file that holds each harness's timer texts (row HA of the hooks design, "Cut into pieces";
// its «Shared part 1», lines 266-314; spec R3, R8).
//
// Where the words come from. A case holds the words of its source and no wording of the test's own:
//  - the Claude Code texts (`CLAUDE_CODE`, `CC_MOMENTS`, `CC_RELOAD`, `CC_RELOAD_AGENT`) are the spans between the backticks of
//    «Shared part 1» (the hooks design, SHA-256 of the file starts BE5AED97): `\n` in a span is a newline, `${NAME}` the text
//    of that export, put in as a JS template literal puts it in. The block below was written into this file by a script from those
//    lines, not typed; `CC_MOMENTS` is the 10 lines of the block at :292-301 joined by `\n`.
//  - `CLAUDE_CODE.MARKS_TEXT`, the 15th key (row HG; «After the six pieces», part "The timer's minutes in the start texts", :734), is the
//    span between the backticks of that line, copied by a script (the test writer's extract script), not typed (SHA-256 of
//    the hooks design starts BF19225A). The 14 keys of «Shared part 1» are as they were.
//  - DSH's texts (`DSH`) are lines 53-78 of `git show 49b33be:skills/agent-swarm/cordis/subagent-timer.mjs`, copied as they stand.
//    A test below runs the same lines out of git and compares, where the repository has that commit.
//
// How it runs: plain node. `HOOK_TEXTS_PATH` (env) points the file at another copy of the module (a copy with one text changed, to
// see that a test fails). The module is loaded inside each test, so a missing module fails each test by its own name.
// Run: node --test scripts\tests\hook-texts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dshHits } from './dsh-names.mjs';
import { DEFAULTS } from '../settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK_TEXTS_PATH = process.env.HOOK_TEXTS_PATH || join(HERE, '..', 'hook-texts.mjs');
let loaded;
const load = () => (loaded ??= import(pathToFileURL(HOOK_TEXTS_PATH).href));

// ---- the words of «Shared part 1» ---------------------------------------------------------------------------------------------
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
const CALLER_LINE = `Your caller's agent id: <caller>.`;
const STOP_SEND_TEXT = `Agent timer: your final text reaches main, not your caller <parent>. Your work is done: send <parent> your RETURN with SendMessage, then end your turn. You wait for <parent>'s answer to a message you sent: end your turn again.`;
const STOPPED_TEXT = `Agent timer: <child>, which you stopped, is an agent of <parent>. Tell <parent> with SendMessage.`;
const MARKS_TEXT = `The timer's check comes at <think> minutes of an agent's run, and its close at <close> minutes. The user changes the two with the settings check_minutes and close_minutes (TUNING.md). The newest line of this kind is the one that holds.`;
const CC_RELOAD = `agent-swarm: this compaction kept at most the first 5,000 tokens of a skill you had loaded, or dropped it. If you loaded the skill agent-swarm before it, load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.`;
const CC_RELOAD_AGENT = `agent-swarm: this compaction dropped the text of the skill agent-swarm that your agent file loaded at your start. Load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.`;
const CC_MOMENTS = [
  "Who does the work. You will want to do the work yourself, and your context runs out: what you read and run stays in it until a compaction drops it. The skill agent-swarm (the Skill tool, agent-swarm:agent-swarm) decides what goes to an agent and how. Load it at these moments, and before your next call write the plan by its sections 1 to 6:",
  "",
  "- At the start of a task (a change, a question, a search, an audit, a review), you cannot list the tool calls that finish it. When you can, list them in the todo list.",
  "- Work you kept needs a call you did not list, or you compacted during the task.",
  "- A search or a listing returns items that each need reading, a judgment or an edit.",
  "- Code is to be written beyond a few edits in files you already have open.",
  "- An approach must trade off two or more of: API contract, storage, failure handling, concurrency, security.",
  "- A result your checks cannot prove, where a wrong one is costly or hard to undo.",
  "",
  "\"I can do it\" and \"it fits my context\" do not skip a moment.",
].join('\n');

const CLAUDE_CODE_WORDS = {
  THINK_TEXT, CLOSE_BELOW_SENTENCE, CLOSE_TEXT, CLOSE_TEXT_MAIN, CALL_SENTENCE, BELOW_SENTENCE, SEND_SENTENCE, CLOSED_SEND_SENTENCE,
  CLOSED_TEXT_SENTENCE, OVERDUE_TEXT, RELAY_TEXT, CALLER_LINE, STOP_SEND_TEXT, STOPPED_TEXT, MARKS_TEXT,
};
const CLAUDE_CODE_KEYS = ['THINK_TEXT', 'CLOSE_BELOW_SENTENCE', 'CLOSE_TEXT', 'CLOSE_TEXT_MAIN', 'CALL_SENTENCE', 'BELOW_SENTENCE', 'SEND_SENTENCE',
  'CLOSED_SEND_SENTENCE', 'CLOSED_TEXT_SENTENCE', 'OVERDUE_TEXT', 'RELAY_TEXT', 'CALLER_LINE', 'STOP_SEND_TEXT', 'STOPPED_TEXT', 'MARKS_TEXT'];
const DSH_KEYS = ['START_NOTICE_TEXT', 'THINK_TEXT', 'CLOSE_BELOW_SENTENCE', 'CLOSE_TEXT', 'CALL_SENTENCE', 'BELOW_SENTENCE', 'SEND_SENTENCE',
  'CLOSED_SEND_SENTENCE', 'OVERDUE_TEXT'];
const EXPORT_NAMES = ['CC_MOMENTS', 'CC_RELOAD', 'CC_RELOAD_AGENT', 'CLAUDE_CODE', 'DSH', 'MIN', 'fill', 'fmtMin'];

// ---- DSH's words: lines 53-78 of 49b33be:skills/agent-swarm/cordis/subagent-timer.mjs, as they stand -------------------------------
const DSH_TODAY = (() => {
const START_NOTICE_TEXT = `<system-reminder>
Subagent timer: this run is asked how it stands at <think> minutes and is closed at <close> minutes. Your task stays as it was given.
</system-reminder>`;

const THINK_TEXT = `<system-reminder>
Subagent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your parent (send_message to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:
TIMER CHECK: finishing - what is left ends before the close.
TIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.
TIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your parent sends the shares you do not keep.
</system-reminder>`;

// The sentence of the close text that holds `<below>`; it is left out when no run is open below the child.
const CLOSE_BELOW_SENTENCE = ' Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.';
const CLOSE_TEXT = `<system-reminder>
Subagent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your parent (send_message to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.
</system-reminder>`;

// The call sentence of the overdue text. With open runs below the child, BELOW_SENTENCE (which holds `<below>`) takes its place.
const CALL_SENTENCE = ' Call interrupt_agent for <child>.';
const BELOW_SENTENCE = ' Agents below it still run: <below>. <child> stays open while one of them runs, and interrupt_agent for <child> does not stop them: call interrupt_agent for the agents below it first. While <child> is idle, interrupt_agent for it stops nothing, and the stop notices of those agents start a turn of it. When list_agents shows <child> running, call interrupt_agent for <child>.';
// The send sentence of the overdue text. When the timer's close message already went to the parent's own run, CLOSED_SEND_SENTENCE takes its place.
const SEND_SENTENCE = ' and send them at your next subagent call.';
const CLOSED_SEND_SENTENCE = ' and send them to your parent in a message that begins RETURN. The timer closed your own run: start no agent for them.';
const OVERDUE_TEXT = `<system-reminder>
Subagent timer: your agent <child> has run <overdue> minutes and its run has not ended.${CALL_SENTENCE} Then cut what <child> had left into two or more pieces, from its file and the end of its log,${SEND_SENTENCE}
</system-reminder>`;
  return { START_NOTICE_TEXT, THINK_TEXT, CLOSE_BELOW_SENTENCE, CLOSE_TEXT, CALL_SENTENCE, BELOW_SENTENCE, SEND_SENTENCE, CLOSED_SEND_SENTENCE, OVERDUE_TEXT };
})();

// Every text a Claude Code session reads: the 15 keys, the moments and the two reloads.
const claudeCodeTexts = (mod) => [
  ...Object.entries(mod.CLAUDE_CODE).map(([key, text]) => [`CLAUDE_CODE.${key}`, text]),
  ['CC_MOMENTS', mod.CC_MOMENTS], ['CC_RELOAD', mod.CC_RELOAD], ['CC_RELOAD_AGENT', mod.CC_RELOAD_AGENT],
];

// ---- the exports ----------------------------------------------------------------------------------------------------------------

test('H1 the module exports MIN, fmtMin, fill, DSH, CLAUDE_CODE, CC_MOMENTS, CC_RELOAD and CC_RELOAD_AGENT, each of the kind its words give (:269-272, :290-309)', async () => {
  const mod = await load();
  const missing = EXPORT_NAMES.filter((name) => !(name in mod));
  assert.deepEqual(missing, []);
  assert.equal(typeof mod.MIN, 'number');
  assert.equal(typeof mod.fmtMin, 'function');
  assert.equal(typeof mod.fill, 'function');
  assert.equal(typeof mod.DSH, 'object');
  assert.equal(typeof mod.CLAUDE_CODE, 'object');
  for (const name of ['CC_MOMENTS', 'CC_RELOAD', 'CC_RELOAD_AGENT']) assert.equal(typeof mod[name], 'string', name);
});

test('H2 MIN is 60000, the milliseconds of a minute (:269 "MIN = 60_000")', async () => {
  const { MIN } = await load();
  assert.equal(MIN, 60_000);
});

// ---- fmtMin ---------------------------------------------------------------------------------------------------------------------

test('H3a fmtMin(1_800_000) is \'30\' and fmtMin(90_000) is \'1.5\' (row HA)', async () => {
  const { fmtMin } = await load();
  assert.equal(fmtMin(1_800_000), '30');
  assert.equal(fmtMin(90_000), '1.5');
});

test('H3b fmtMin rounds a fraction of a minute to 2 decimals and writes a whole number with none: 100_000 -> \'1.67\', 60_000 -> \'1\', 0 -> \'0\' (moved word for word from 49b33be:80-83)', async () => {
  const { fmtMin } = await load();
  assert.equal(fmtMin(100_000), '1.67');
  assert.equal(fmtMin(60_000), '1');
  assert.equal(fmtMin(0), '0');
  assert.equal(fmtMin(4_200_000), '70');
});

// ---- fill -----------------------------------------------------------------------------------------------------------------------

// The keys of the one regular expression of :269. Each key gets its own test, so that a key the code lacks is named: the old `fill` of
// 49b33be:84 had six keys and no `caller`.
const FILL_KEYS = ['think', 'close', 'overdue', 'parent', 'child', 'below', 'caller'];
for (const key of FILL_KEYS) {
  test(`H4a fill puts the value of vars.${key} where the text holds <${key}> (:269)`, async () => {
    const { fill } = await load();
    assert.equal(fill(`before <${key}> after`, { [key]: 'v-7q' }), 'before v-7q after');
  });
}

test('H4b fill with all seven keys at once gives each its own value (distinct values: a value copied to the wrong key shows)', async () => {
  const { fill } = await load();
  const vars = { think: 'T1', close: 'C2', overdue: 'O3', parent: 'P4', child: 'K5', below: 'B6', caller: 'L7' };
  assert.equal(
    fill('<think>|<close>|<overdue>|<parent>|<child>|<below>|<caller>', vars),
    'T1|C2|O3|P4|K5|B6|L7',
  );
});

test('H4c a key that is absent from vars leaves <key> as it stands, the others are filled (:269 "key in vars")', async () => {
  const { fill } = await load();
  assert.equal(fill('<think> and <close> and <caller>', { think: '5' }), '5 and <close> and <caller>');
  assert.equal(fill('<caller>', {}), '<caller>');
});

test('H4d fill fills every place of a key, not the first alone (:269, the /g flag)', async () => {
  const { fill } = await load();
  assert.equal(fill('<child> then <child>, <caller> and <caller>', { child: 'a1', caller: 'b2' }), 'a1 then a1, b2 and b2');
});

test('H4e a <name> that is no key of fill stays, also when vars holds it (the regular expression lists the seven)', async () => {
  const { fill } = await load();
  assert.equal(fill('<other> <system-reminder> <think>', { other: 'X', 'system-reminder': 'Y', think: 'T' }), '<other> <system-reminder> T');
});

test('H4f a value is put in by String(): the number 0 and the empty string are values, not absences (:269 "key in vars ? String(vars[key])")', async () => {
  const { fill } = await load();
  assert.equal(fill('[<think>]', { think: 0 }), '[0]');
  assert.equal(fill('[<think>]', { think: '' }), '[]');
  assert.equal(fill('[<think>]', { think: 1.5 }), '[1.5]');
});

test('H4g a value that holds $& or $1 goes in as it stands (the replacement is a function, :269)', async () => {
  const { fill } = await load();
  assert.equal(fill('<child>', { child: 'a$&b$1c$$d' }), 'a$&b$1c$$d');
});

test('H4h fill fills the texts of the module: the Claude Code overdue text with its fields, no <field> left (:284, :289)', async () => {
  const { fill, CLAUDE_CODE } = await load();
  const filled = fill(CLAUDE_CODE.OVERDUE_TEXT, { overdue: '70', child: 'agent-child-1' });
  assert.equal(filled, OVERDUE_TEXT.replace('<overdue>', '70').replaceAll('<child>', 'agent-child-1'));
  assert.doesNotMatch(filled, /<(think|close|overdue|parent|child|below|caller)>/);
});

// ---- DSH: the words of today -----------------------------------------------------------------------------------------------------

test('H5a DSH has the 9 keys of :270 and no other', async () => {
  const { DSH } = await load();
  assert.deepEqual(Object.keys(DSH).sort(), [...DSH_KEYS].sort());
});

for (const key of DSH_KEYS) {
  test(`H5b DSH.${key} equals lines 53-78 of 49b33be's subagent-timer.mjs word for word (:270 "moved word for word"; spec R8, last sentence)`, async () => {
    const { DSH } = await load();
    assert.equal(DSH[key], DSH_TODAY[key]);
  });
}

test('H5c DSH equals lines 53-78 of `git show 49b33be:skills/agent-swarm/cordis/subagent-timer.mjs`, run out of git, word for word (row HA; skipped where the repository has no such commit)', async (t) => {
  const { DSH } = await load();
  let source;
  try {
    source = execFileSync('git', ['show', '49b33be:skills/agent-swarm/cordis/subagent-timer.mjs'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    t.skip(`git show 49b33be failed here (${error.code ?? error.status ?? error.message}): the repository has no such commit, or git cannot run`);
    return;
  }
  const lines = source.split(/\r?\n/).slice(52, 78).join('\n');
  const fromGit = new Function(`${lines}\nreturn { ${DSH_KEYS.join(', ')} };`)();
  assert.deepEqual({ ...DSH }, fromGit);
  assert.deepEqual(fromGit, DSH_TODAY, 'the words this file holds differ from git\'s lines 53-78');
});

test('H5d the sentences the DSH timer swaps are in the texts it swaps them in: CLOSE_BELOW_SENTENCE in CLOSE_TEXT, CALL_SENTENCE and SEND_SENTENCE in OVERDUE_TEXT (49b33be:64-77)', async () => {
  const { DSH } = await load();
  assert.ok(DSH.CLOSE_TEXT.includes(DSH.CLOSE_BELOW_SENTENCE), 'DSH.CLOSE_TEXT lacks DSH.CLOSE_BELOW_SENTENCE');
  assert.ok(DSH.OVERDUE_TEXT.includes(DSH.CALL_SENTENCE), 'DSH.OVERDUE_TEXT lacks DSH.CALL_SENTENCE');
  assert.ok(DSH.OVERDUE_TEXT.includes(DSH.SEND_SENTENCE), 'DSH.OVERDUE_TEXT lacks DSH.SEND_SENTENCE');
});

// ---- CLAUDE_CODE: the 15 keys and their words -------------------------------------------------------------------------------------

test('H6a CLAUDE_CODE has the 14 keys of :272 and MARKS_TEXT (:734, "a 15th key"), and no other (no START_NOTICE_TEXT: :271 "There is no start notice")', async () => {
  const { CLAUDE_CODE } = await load();
  assert.equal(CLAUDE_CODE_KEYS.length, 15);
  assert.deepEqual(Object.keys(CLAUDE_CODE).sort(), [...CLAUDE_CODE_KEYS].sort());
  assert.ok(!('START_NOTICE_TEXT' in CLAUDE_CODE), 'CLAUDE_CODE holds a start notice');
});

for (const key of CLAUDE_CODE_KEYS) {
  test(`H6b CLAUDE_CODE.${key} equals its words in shared part 1`, async () => {
    const { CLAUDE_CODE } = await load();
    assert.equal(CLAUDE_CODE[key], CLAUDE_CODE_WORDS[key]);
  });
}

test('H6c CC_MOMENTS equals the 10 lines of :292-301 joined by \\n, with no \\n at its end (:290)', async () => {
  const { CC_MOMENTS: text } = await load();
  assert.equal(text, CC_MOMENTS);
  assert.equal(text.split('\n').length, 10);
});

test('H6d CC_RELOAD equals its words in shared part 1 (:308)', async () => {
  const { CC_RELOAD: text } = await load();
  assert.equal(text, CC_RELOAD);
});

test('H6e CC_RELOAD_AGENT equals its words in shared part 1 (:309)', async () => {
  const { CC_RELOAD_AGENT: text } = await load();
  assert.equal(text, CC_RELOAD_AGENT);
});

test('H6f CLOSE_TEXT and CLOSE_TEXT_MAIN hold CLOSE_BELOW_SENTENCE, which HB takes out with replace (:277); CLOSE_BELOW_SENTENCE is DSH\'s sentence word for word (:274)', async () => {
  const { CLAUDE_CODE, DSH } = await load();
  for (const key of ['CLOSE_TEXT', 'CLOSE_TEXT_MAIN']) {
    const text = CLAUDE_CODE[key];
    assert.ok(text.includes(CLAUDE_CODE.CLOSE_BELOW_SENTENCE), `${key} lacks CLOSE_BELOW_SENTENCE`);
    const without = text.replace(CLAUDE_CODE.CLOSE_BELOW_SENTENCE, '');
    assert.ok(!without.includes('<below>'), `${key} without the sentence still holds <below>`);
  }
  assert.equal(CLAUDE_CODE.CLOSE_BELOW_SENTENCE, DSH.CLOSE_BELOW_SENTENCE);
});

test('H6g OVERDUE_TEXT holds CALL_SENTENCE and SEND_SENTENCE, the two HB swaps (:284)', async () => {
  const { CLAUDE_CODE } = await load();
  assert.ok(CLAUDE_CODE.OVERDUE_TEXT.includes(CLAUDE_CODE.CALL_SENTENCE), 'OVERDUE_TEXT lacks CALL_SENTENCE');
  assert.ok(CLAUDE_CODE.OVERDUE_TEXT.includes(CLAUDE_CODE.SEND_SENTENCE), 'OVERDUE_TEXT lacks SEND_SENTENCE');
});

test('H6i MARKS_TEXT holds <think> once and <close> once, and fill with the two fills both, as the marks of the user: 10 and 20 minutes, a fraction 0.5, and the 1.5 that fmtMin writes for 90_000 ms (:734-735)', async () => {
  const { CLAUDE_CODE, fill, fmtMin } = await load();
  const text = CLAUDE_CODE.MARKS_TEXT;
  assert.equal(typeof text, 'string', 'CLAUDE_CODE.MARKS_TEXT is not a text');
  assert.equal(text.split('<think>').length - 1, 1, '<think> is in MARKS_TEXT once');
  assert.equal(text.split('<close>').length - 1, 1, '<close> is in MARKS_TEXT once');
  assert.equal(fill(text, { think: fmtMin(600_000), close: fmtMin(1_200_000) }), filledLine(10, 20));
  assert.equal(fill(text, { think: fmtMin(30_000), close: fmtMin(90_000) }), filledLine(0.5, 1.5));
  assert.doesNotMatch(fill(text, { think: '7', close: '9' }), /<(think|close|overdue|parent|child|below|caller)>/);
  assert.equal(fill(text, { think: '7' }), filledLine(7, '<close>'), 'a key absent from vars stays, the other is filled');
});

test('H6h the Claude Code texts have no <system-reminder> tag (:271); control: the DSH text of the same job has them', async () => {
  const dshLines = DSH_TODAY.THINK_TEXT.split('\n');
  assert.equal(dshLines[0], '<system-reminder>', 'control: the lookup finds the opening tag in the DSH think text');
  assert.equal(dshLines.at(-1), '</system-reminder>', 'control: the lookup finds the closing tag in the DSH think text');
  const mod = await load();
  const hits = claudeCodeTexts(mod).filter(([, text]) => /<\/?system-reminder>/.test(text)).map(([name]) => name);
  assert.deepEqual(hits, []);
});

// ---- a Claude Code text holds no name of DSH --------------------------------------------------------------------------------------

test('H7a dshHits gives [] on each Claude Code text: the 15 keys (MARKS_TEXT among them, :739), CC_MOMENTS, CC_RELOAD and CC_RELOAD_AGENT (row HA; spec R8); control: the same lookup finds send_message and interrupt_agent in the DSH texts', async () => {
  // control, before the module is loaded: the lookup is no blind one
  const think = dshHits(DSH_TODAY.THINK_TEXT);
  assert.ok(think.some((hit) => hit.names.includes('send_message')), `control: no hit of send_message in ${JSON.stringify(think)}`);
  const overdue = dshHits(DSH_TODAY.OVERDUE_TEXT);
  assert.ok(overdue.some((hit) => hit.names.includes('interrupt_agent')), `control: no hit of interrupt_agent in ${JSON.stringify(overdue)}`);
  const mod = await load();
  const texts = claudeCodeTexts(mod);
  assert.equal(texts.length, 18);
  assert.ok(texts.some(([name]) => name === 'CLAUDE_CODE.MARKS_TEXT'), 'MARKS_TEXT is among the texts looked at');
  const found = texts.map(([name, text]) => ({ name, hits: dshHits(text) })).filter((x) => x.hits.length > 0);
  assert.deepEqual(found, []);
});

// The filled line of row HG: `fill(CLAUDE_CODE.MARKS_TEXT, { think: fmtMin(thinkMs), close: fmtMin(closeMs) })` (:735). The marks a test gives
// are its own inputs (10 and 20 minutes, a fraction); the defaults come from the reader's DEFAULTS, no mark is a figure of the test's own.
const filledLine = (think, close) => MARKS_TEXT.replace('<think>', String(think)).replace('<close>', String(close));

test('H7b dshHits gives [] on MARKS_TEXT filled with the marks of the reader\'s defaults, and with 10 and 20 minutes (:739 "the two texts with the filled line"); control: the same lookup finds a name in a line that holds one', async () => {
  assert.notDeepEqual(dshHits(`${filledLine(10, 20)} Use send_message to tell the parent.`), [], 'control: the lookup finds send_message');
  const { CLAUDE_CODE, fill, fmtMin, MIN } = await load();
  assert.equal(typeof CLAUDE_CODE.MARKS_TEXT, 'string', 'CLAUDE_CODE.MARKS_TEXT is not a text');
  for (const [think, close] of [[DEFAULTS.check_minutes, DEFAULTS.close_minutes], [10, 20], [0.5, 90]]) {
    const line = fill(CLAUDE_CODE.MARKS_TEXT, { think: fmtMin(think * MIN), close: fmtMin(close * MIN) });
    assert.deepEqual(dshHits(line), [], `marks ${think} and ${close}`);
  }
});

// ---- no mark in an export; the objects are frozen ------------------------------------------------------------------------------------

// The numbers of the three marks, taken from the reader's DEFAULTS (minutes, and the same in ms): a text that holds one of them as a
// figure holds a mark; the marks come through `fill`, from the user's setting (:268, spec R18).
const MARK_FIGURES = ['check_minutes', 'close_minutes', 'overdue_minutes'].flatMap((key) => [DEFAULTS[key], DEFAULTS[key] * 60_000]);
const markFigure = new RegExp(`(?<![\\d,.])(?:${MARK_FIGURES.join('|')})(?![\\d,])`);
const MARK_NAME = /^(?:thinkMs|closeMs|overdueMs|check_minutes|close_minutes|overdue_minutes|\w*MARKS?\w*)$/i;
/**
 * True when a value holds a mark as a number (:739 "No export and no text holds a mark as a number"): a number equal to a default mark (minutes
 * or ms), a text with such a figure, an object with a mark's name as a key over a number or an object, or one that holds one. A name that
 * matches a mark's (CLAUDE_CODE's 15th key is `MARKS_TEXT`, :734) is no mark when its value is a text, a function or the like: the text is
 * looked at as a text, and holds `<think>` and `<close>` and no figure. The caller's ruling after the implementer's run: the name alone
 * is not what :739 forbids.
 */
function holdsMark(value) {
  if (typeof value === 'number') return MARK_FIGURES.includes(value);
  if (typeof value === 'string') return markFigure.test(value);
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).some(([key, inner]) => (MARK_NAME.test(key) && (typeof inner === 'number' || (inner !== null && typeof inner === 'object'))) || holdsMark(inner));
  }
  return false;
}

test('H8a no export holds a mark as a number (:739; :268 "The marks are not in it"): no export, and no key inside one, gives a default mark\'s minutes or ms as a number or sits under a mark\'s name as a number or an object, and every value of DSH and CLAUDE_CODE is a string (a key named MARKS_TEXT over a text is no mark); control: holdsMark finds each of them in a stand-in', async () => {
  assert.equal(MARK_FIGURES.length, 6);
  assert.ok(holdsMark(1_800_000), 'control: a mark in ms');
  assert.ok(holdsMark({ thinkMs: 5 }), 'control: a mark\'s name as a key');
  assert.ok(holdsMark({ inner: { x: 70 } }), 'control: a mark in a nested value');
  assert.ok(!holdsMark(60_000), 'control: MIN is no mark');
  assert.ok(holdsMark({ MARKS_TEXT: 'closed at 60 minutes' }), 'control: a text under a mark\'s name that holds a mark\'s figure');
  assert.ok(holdsMark({ thinkMs: { x: 1 } }), 'control: a mark\'s name over an object');
  assert.ok(!holdsMark({ MARKS_TEXT: 'a check at <think> minutes and a close at <close> minutes' }), 'control: a text under a mark\'s name with no figure (the 15th key)');
  assert.ok(!holdsMark({ fillMarks: () => 1 }), 'control: a function under a name with MARKS in it is no mark');
  assert.ok(holdsMark({ thinkMs: 1_800_000 }), 'control: a mark\'s name over a number');
  const mod = await load();
  const found = Object.entries(mod).filter(([name, value]) => holdsMark({ [name]: value })).map(([name]) => name);
  assert.deepEqual(found, []);
  for (const object of [mod.DSH, mod.CLAUDE_CODE]) {
    const notText = Object.entries(object).filter(([, value]) => typeof value !== 'string').map(([key]) => key);
    assert.deepEqual(notText, []);
  }
});

test('H8b no text holds a default mark as a figure (30, 60, 70 minutes or their ms); control: the lookup finds one in "closed at 60 minutes"', async () => {
  assert.equal(MARK_FIGURES.length, 6);
  assert.match('closed at 60 minutes', markFigure, 'control: the lookup misses a mark');
  assert.match('closes at 4200000', markFigure, 'control: the lookup misses a mark in ms');
  const mod = await load();
  const texts = [...claudeCodeTexts(mod), ...Object.entries(mod.DSH).map(([key, text]) => [`DSH.${key}`, text])];
  const found = texts.filter(([, text]) => markFigure.test(text)).map(([name]) => name);
  assert.deepEqual(found, []);
});

test('H8c DSH and CLAUDE_CODE are frozen (:268 "every object frozen"); a write, an added key and a delete throw and change nothing', async () => {
  const { DSH, CLAUDE_CODE } = await load();
  for (const [name, object] of [['DSH', DSH], ['CLAUDE_CODE', CLAUDE_CODE]]) {
    assert.ok(Object.isFrozen(object), `${name} is not frozen`);
    const key = Object.keys(object)[0];
    const before = object[key];
    assert.throws(() => { object[key] = 'changed'; }, TypeError, `${name}: a write did not throw`);
    assert.throws(() => { object.NEW_KEY = 'added'; }, TypeError, `${name}: an added key did not throw`);
    assert.throws(() => { delete object[key]; }, TypeError, `${name}: a delete did not throw`);
    assert.equal(object[key], before);
    assert.ok(!('NEW_KEY' in object));
  }
});

test('H8d every export that is an object is frozen, and DSH and CLAUDE_CODE are among them (:268 "every object frozen")', async () => {
  const mod = await load();
  const objects = Object.entries(mod).filter(([, value]) => value !== null && typeof value === 'object');
  const names = objects.map(([name]) => name);
  assert.ok(names.includes('DSH') && names.includes('CLAUDE_CODE'), `the objects among the exports are ${JSON.stringify(names)}`);
  const loose = objects.filter(([, value]) => !Object.isFrozen(value)).map(([name]) => name);
  assert.deepEqual(loose, []);
});

// ---- no import of its own ----------------------------------------------------------------------------------------------------------

const importLine = /^\s*import\s*[\w{*"'`(]/m;
test('H9 the module has no import of its own (:268 "ES module, no import of its own"); control: the lookup finds one in a line that has it', () => {
  assert.match('import { x } from "./y.mjs";\nexport const z = 1;', importLine, 'control: the lookup misses a static import');
  assert.match('const m = await\nimport("./y.mjs");', importLine, 'control: the lookup misses a dynamic import');
  const source = readFileSync(HOOK_TEXTS_PATH, 'utf8');
  assert.doesNotMatch(source, importLine);
});
