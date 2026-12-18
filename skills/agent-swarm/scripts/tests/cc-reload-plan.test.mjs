// Tests for the texts the plugin gives main after a compaction: SPEC-4.md (the spec of step 4 of the plan), bars B1 to B5.
// After a compaction, `cc-hook.mjs reload` tells main to read its PLAN.md and the specs beside it (text 1), and says no word of the skill;
// `cc-hook.mjs moments` prints CC_MOMENTS whose line 4 no longer says "or you compacted during the task" (text 2).
//   B1a-B1f  `reload`, main, a filled plan: the whole of text 1 with the plan's path and the names of the spec files
//   B2a-B2b  `reload`, main, a filled plan and no spec file beside it: the whole of text 1 with its second sentence of that case
//   B3a-B3f  `reload`, main, no plan, or the blank plan of the plugin: no byte, and no file is made anywhere under the case's folder
//   B4a-B4c  `reload`, an agent of the plugin whose log is not there: the output of the code before the change (the strings below, from a
//            run of the plugin as it was) and, after it, CC_PROMPT_LOST with the log's path (SPEC-1.md M4: the compaction step)
//   B5a-B5b  `moments` (R4): no "compacted", line 4 is text 2, the rest of the text is as before (the block is still printed after a compaction)
//   P1-P5    `reload`, an agent of the plugin whose log is there (SPEC-1.md M3 to M5, bars B2 and B3): the prompt back word for word, the first
//            message of the log, no caller's line twice, no log message to give, the 10,000 characters of a context. The log of a case is
//            `<transcript_path without .jsonl>\subagents\agent-<agent_id>.jsonl`, made in the case's folder.
// The words of CC_PROMPT_BACK and CC_PROMPT_LOST are those of texts.json of SPEC-1.md, written into the block below by a script, not typed.
// The two texts are the words of SPEC-4.md ("What it is", lines 14, 15 and 18), copied letter for letter. The strings of "as before" are
// the output of a run of the plugin before the change (one run of `reload` for each agent case, one of `moments`), not typed from a design.
// Every case runs in a folder of its own (made-up session id, no path or id of the machine): the hook runs with its working folder somewhere
// else than the payload's cwd, CLAUDE_CONFIG_DIR, CLAUDE_PLUGIN_DATA, PLAN_FILE_STATE_DIR, HOME and TEMP in that folder.
// How a case runs the code:
//   - `cc-hook.mjs` exports nothing, so a case that checks its text (B1a, B1b, B1f, B2a, the control of B3a, B4a-B4c, B5a-B5b) starts it as a
//     process (async: the cases of the file run at the same time, each in its folder);
//   - a case that checks which plan and which spec files `reload` finds for the payload (B1c, B1d, B1e, B2b, B3b-B3f) calls `reloadPlan` of
//     plan-lib.mjs in this process, the function `cc-hook.mjs reload` runs for main, with the payload as cc-hook.mjs's `translate` gives it
//     to it (`session-<id>` added). The text built from that result is the one the process cases above check;
//   - the blank plan of a case is made by `planFileAnswer` (what the UserPromptSubmit row runs) or `makeOwnPlan` (what plan-make.mjs runs),
//     called in this process, with PLAN_FILE_CLOCK=node (no powershell.exe start for the local time of the `made` record).
// A call in this process sets the environment and the working folder of the case and puts them back before it returns (inCase), so no
// other case sees them.
// Run: node --test tests\cc-reload-plan.test.mjs   (in skills\agent-swarm\scripts)
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeOwnPlan, planFileAnswer, reloadPlan, takeNotes } from '../plan-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const FRONT = join(SCRIPTS, 'cc-hook.mjs');

// ---- the words of SPEC-4.md ------------------------------------------------------------------------------------------------------
// Text 1 after the change (spec line 14), `<plan>` the full path of PLAN.md, `<specs>` the names of the spec files joined by a comma and a blank.
const TEXT_1 = 'agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan> and, beside it, <specs>. Where the summary above differs from them, they hold.';
// With no spec file beside the plan (spec line 15) the second sentence is "Before your next act, read <plan>; no spec stands beside it."
const TEXT_1_NO_SPEC = 'agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan>; no spec stands beside it. Where the summary above differs from them, they hold.';
// Line 4 of CC_MOMENTS today (spec line 17) and after the change (spec line 18).
const MOMENTS_LINE_BEFORE = '- Work you kept needs a call you did not list, or you compacted during the task.';
const MOMENTS_LINE_AFTER = '- Work you kept needs a call you did not list.';

// ---- the output of the plugin before the change (one run each; see the header) ----------------------------------------------------
const MOMENTS_BEFORE = [
  'Who does the work. You will want to do the work yourself, and your context runs out: what you read and run stays in it until a compaction drops it. The skill agent-swarm (the Skill tool, agent-swarm:agent-swarm) decides what goes to an agent and how. Load it at these moments, and before your next call write the plan by its sections 1 to 6:',
  '',
  '- At the start of a task (a change, a question, a search, an audit, a review), you cannot list the tool calls that finish it. When you can, list them in the todo list.',
  '- Work you kept needs a call you did not list, or you compacted during the task.',
  '- A search or a listing returns items that each need reading, a judgment or an edit.',
  '- Code is to be written beyond a few edits in files you already have open.',
  '- An approach must trade off two or more of: API contract, storage, failure handling, concurrency, security.',
  '- A result your checks cannot prove, where a wrong one is costly or hard to undo.',
  '',
  '"I can do it" and "it fits my context" do not skip a moment.',
  '',
  "The timer's check comes at 30 minutes of an agent's run, and its close at 60 minutes. The user changes the two with the settings check_minutes and close_minutes (TUNING.md). The newest line of this kind is the one that holds.",
].join('\n');
// `reload` for a lead (and a designer) with no caller known, and with the caller PARENT; for a reviewer with the caller PARENT.
const AGENT_TEXT_BEFORE = 'agent-swarm: this compaction dropped the text of the skill agent-swarm that your agent file loaded at your start. Load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.';
const CALLER_LINE_BEFORE = "Your caller's agent id: a1b2c3d4e5f60718.";
// <<<SPEC1-TEXTS (written by a script from texts.json beside SPEC-1.md; the block between the markers is the script's)
const CC_PROMPT_BACK = "agent-swarm: the prompt the calling session sent you, put back word for word after this compaction. Your summary says what of it is done and holds the later messages that are still open.";
const CC_PROMPT_LOST = "agent-swarm: this compaction dropped the prompt the calling session sent you, and it could not be put back. Before your next act, read it: it is the first user message in <log>. When that log holds no such message, ask the calling session for the prompt.";
// SPEC1-TEXTS>>>

// ---- made-up ids ----------------------------------------------------------------------------------------------------------------
const SID = '5a1b2c3d-0000-4000-8000-0000000000a1'; // main's session; its plan folder is plan\5a1b2c3d
const ID8 = '5a1b2c3d';
const OTHER_BEFORE = '0e1d2c3b'; // other sessions' plan folders: one that sorts before ID8 and one after it
const OTHER_AFTER = '9c8d7e6f';
const AGENT = 'a6000000000000006';
const PARENT = 'a1b2c3d4e5f60718'; // the id inside CALLER_LINE_BEFORE

// ---- a case: a folder of its own ----------------------------------------------------------------------------------------------------
const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
/** `proj` the payload's cwd, `hookCwd` the folder the hook process is started in (a different one), and the folders the hook may write to. */
function mkCase() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'rlp-')));
  roots.push(root);
  const c = {
    root, proj: join(root, 'work dir'), hookCwd: join(root, 'hook cwd'), data: join(root, 'data'), state: join(root, 'state'),
    config: join(root, 'config'), home: join(root, 'home'), transcript: join(root, 'session.jsonl'),
  };
  for (const dir of [c.proj, c.hookCwd, c.data, c.state, c.config, c.home]) mkdirSync(dir);
  c.planDir = (id8 = ID8, base = c.proj) => join(base, 'plan', id8);
  c.planPath = (id8 = ID8, base = c.proj) => join(c.planDir(id8, base), 'PLAN.md');
  return c;
}
function envOf(c) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^(CLAUDE_PLUGIN_OPTION_|CLAUDE_CONFIG_DIR$|CLAUDECODE$|CLAUDE_PLUGIN_DATA$|CLAUDE_PLUGIN_ROOT$|CLAUDE_CODE_SESSION_ID$|AGENT_SWARM_SETTINGS$|PLAN_FILE_)/i.test(name)) delete env[name];
  }
  return {
    ...env, CLAUDE_CONFIG_DIR: c.config, CLAUDE_PLUGIN_DATA: c.data, PLAN_FILE_STATE_DIR: c.state, PLAN_FILE_CLOCK: 'node', HOME: c.home, USERPROFILE: c.home, TEMP: c.home, TMP: c.home, TMPDIR: c.home,
  };
}
/** `node cc-hook.mjs <arg>` with the payload on stdin, started in `c.hookCwd`, as a process that runs while the other cases run. */
function run(c, arg, payload) {
  return new Promise((done) => {
    let stdout = '';
    let stderr = '';
    let error;
    let settled = false;
    const finish = (status) => { if (settled) return; settled = true; clearTimeout(timer); done({ status, stdout, stderr, error }); };
    const child = spawn(process.execPath, [FRONT, arg], { env: envOf(c), cwd: c.hookCwd, windowsHide: true });
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { error = e; finish(null); });
    child.on('close', (status) => finish(status));
    child.stdin.on('error', () => { /* the hook ended before it read the payload */ });
    child.stdin.end(JSON.stringify(payload));
  });
}
/**
 * Runs `fn` in this process with the environment and the working folder a hook run of case `c` has (envOf, `c.hookCwd`), then puts both back.
 * `fn` is synchronous and nothing awaits inside it, so no other case runs while the environment is changed.
 */
function inCase(c, fn) {
  const saved = { ...process.env };
  const savedCwd = process.cwd();
  const env = envOf(c);
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
  Object.assign(process.env, env);
  process.chdir(c.hookCwd);
  try {
    return fn();
  } finally {
    process.chdir(savedCwd);
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    takeNotes();
  }
}
const sessionStart = (c, extra = {}) => ({ session_id: SID, transcript_path: c.transcript, cwd: c.proj, hook_event_name: 'SessionStart', source: 'compact', ...extra });
const agentStart = (c, type) => sessionStart(c, { agent_id: AGENT, agent_type: `agent-swarm:agent-swarm-${type}` });
/** The log of the agent of case `c`: `<transcript_path without .jsonl>\subagents\agent-<agent_id>.jsonl` (SPEC-1.md M5). */
const logPath = (c) => join(c.transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${AGENT}.jsonl`);
/** CC_PROMPT_LOST with the log's path of case `c`; the text that `reload` gives when it has no prompt to give back (SPEC-1.md M4). */
const lostText = (c) => CC_PROMPT_LOST.replace('<log>', () => logPath(c));
const backText = (prompt) => `${CC_PROMPT_BACK}\n\n${prompt}`;
const userRow = (content) => ({ type: 'user', message: { role: 'user', content } });
const assistantRow = (content) => ({ type: 'assistant', message: { role: 'assistant', content } });
/** The log of case `c` with `rows`, one JSON object per line. */
function writeLog(c, rows) {
  mkdirSync(dirname(logPath(c)), { recursive: true });
  writeFileSync(logPath(c), `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
}
/** The payload of main as `translate` of cc-hook.mjs hands it on: the session id as `session-<id>`. */
const translated = (payload) => ({ ...payload, session_id: `session-${payload.session_id}` });
/** What `reload` finds for main of case `c`: `{ plan, specs }` or null (reloadPlan of plan-lib.mjs, the function `cc-hook.mjs reload` runs for main). */
const reloadOf = (c) => inCase(c, () => reloadPlan(translated(sessionStart(c))));

// ---- plans, specs, and what stands beside them ------------------------------------------------------------------------------------
const FILLED_PLAN = [
  '# The checkout page asks for a postcode', '',
  `Holder: session-${SID}, since 2026-12-16 09:00. The spec of step N is SPEC-N.md beside this file.`, '',
  '## Steps', '', '| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|',
  '| 1 | a customer orders -> the page takes no postcode -> the carrier that delivers the order | Add the postcode field | a test of the form | in work |', '',
  '## Step 1, in work: the postcode field', '', 'The order of the work. Material: the checkout form.',
  'To think through: whether the field is required [12]', '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|', '| 1 | me | the form | B1 | in work |', '',
  '## How he wants the work done', '', '- The form keeps its layout. [12]', '',
].join('\n');
/** PLAN.md of the session `id8` (a filled plan unless `text` says otherwise) in the work folder `base`, and the spec files named in `specs`, made in the order given. */
function writePlan(c, { id8 = ID8, text = FILLED_PLAN, specs = [], base = c.proj } = {}) {
  mkdirSync(c.planDir(id8, base), { recursive: true });
  writeFileSync(c.planPath(id8, base), text);
  for (const name of specs) writeFileSync(join(c.planDir(id8, base), name), `# ${name}: a spec\n`);
}
/** Files beside a plan that are no spec file: none is named `SPEC-<id>.md`. */
function writeNoSpecs(c, id8 = ID8) {
  for (const name of ['.gitignore', 'notes.md', 'review-step-4.md', 'investigator-notes.md', 'SPEC-3.txt', 'old-SPEC-5.md']) writeFileSync(join(c.planDir(id8), name), `# ${name}: not a spec file\n`);
}
/** The blank plan of the plugin, made by the UserPromptSubmit row (`cc-hook.mjs plan-file.mjs` runs `planFileAnswer`) for session SID in `c.proj`. */
function makeBlankByRow(c) {
  const payload = { session_id: SID, transcript_path: c.transcript, cwd: c.proj, hook_event_name: 'UserPromptSubmit', prompt: 'hello' };
  inCase(c, () => planFileAnswer(translated(payload)));
  assertBlank(c);
}
/** The blank plan of the plugin, made by `plan-make.mjs --id <SID>` run in `c.proj` (the script runs `makeOwnPlan` with the folder it is started in). */
function makeBlankByCommand(c) {
  const r = inCase(c, () => makeOwnPlan(envOf(c), c.proj, ['--id', SID]));
  assert.equal(r.code, 0, `plan-make.mjs exits ${r.code}: ${r.err}`);
  assertBlank(c);
}
function assertBlank(c) {
  assert.ok(existsSync(c.planPath()), 'the blank plan was not made');
  assert.match(readFileSync(c.planPath(), 'utf8').split('\n')[0], /^# <.*>$/, 'the title line of the blank plan is the one of the template');
}
/** The blank plan of `c` with its title line filled in and nothing else changed. */
function fillTitle(c) {
  const text = readFileSync(c.planPath(), 'utf8');
  writeFileSync(c.planPath(), text.replace(/^# <.*>/, '# The compaction texts of the plugin'));
}

// ---- looking at a run ---------------------------------------------------------------------------------------------------------------
/** The additionalContext of a run that printed Claude Code's SessionStart JSON; exit 0 asserted. */
function contextOf(r, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.notEqual(r.stdout, '', `${label}: nothing printed (stderr ${JSON.stringify(r.stderr.slice(0, 200))})`);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['hookSpecificOutput'], `${label}: top-level keys`);
  assert.deepEqual(Object.keys(out.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName'], `${label}: keys of hookSpecificOutput`);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart', `${label}: hookEventName`);
  return out.hookSpecificOutput.additionalContext;
}
function assertNoByte(r, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stdout, '', `${label}: stdout`);
}
const permutations = (items) => (items.length <= 1 ? [items] : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])));
/** Text 1 for the plan path and the spec names: the spec gives no order of the names, so every order of them is a right text. */
const text1Variants = (plan, names) => permutations(names).map((order) => TEXT_1.replace('<plan>', () => plan).replace('<specs>', () => order.join(', ')));
const text1NoSpec = (plan) => TEXT_1_NO_SPEC.replace('<plan>', () => plan);
function assertOneOf(context, texts, label) {
  assert.ok(texts.includes(context), `${label}: the text is not text 1 of the spec.\n  got:    ${JSON.stringify(context)}\n  wanted: ${JSON.stringify(texts.length === 1 ? texts[0] : texts)}`);
}
/** `reload` found the plan of case `c` and exactly the spec files `names` (in no set order: the spec gives none). */
function assertFound(found, c, names, label) {
  assert.notEqual(found, null, `${label}: reload found no plan`);
  assert.equal(found.plan, c.planPath(), `${label}: the plan`);
  assert.deepEqual([...found.specs].sort(), [...names].sort(), `${label}: the spec files`);
}
/** Every file and folder under `dir` with the hash of each file: a run that makes, changes or removes anything shows. */
function snapshot(dir, rel = '') {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => (e.isDirectory()
    ? [`${rel}${e.name}/`, ...snapshot(join(dir, e.name), `${rel}${e.name}/`)]
    : [`${rel}${e.name} ${createHash('sha256').update(readFileSync(join(dir, e.name))).digest('hex')}`]));
}
/**
 * `reload` for main finds no plan and makes no file (anywhere under the case's folder: the work folder, the folder the hook is started in,
 * the state, plugin data, config and home folders). Then the control: a filled plan at the place the payload names, and the same payload finds it.
 */
function assertSilentThenControl(c, label, { beforeControl = () => {} } = {}) {
  const before = snapshot(c.root);
  assert.equal(reloadOf(c), null, `${label}: reload found a plan`);
  assert.deepEqual(snapshot(c.root), before, `${label}: the run changed the folder`);
  beforeControl();
  const control = reloadOf(c);
  assert.ok(control !== null && control.plan === c.planPath(), `${label}, control: the same payload with a filled plan in place finds the plan ${c.planPath()}: ${JSON.stringify(control)}`);
}
/** The same as a process: `cc-hook.mjs reload` prints no byte and makes no file; then the control prints a text that names the plan. */
async function assertSilentThenControlByHook(c, label, { beforeControl = () => {} } = {}) {
  const before = snapshot(c.root);
  assertNoByte(await run(c, 'reload', sessionStart(c)), label);
  assert.deepEqual(snapshot(c.root), before, `${label}: the run changed the folder`);
  beforeControl();
  const control = contextOf(await run(c, 'reload', sessionStart(c)), `${label}, control: the same payload with a filled plan in place`);
  assert.ok(control.includes(c.planPath()), `${label}, control: the text does not name the plan ${c.planPath()}: ${JSON.stringify(control)}`);
}

describe('cc-hook.mjs reload and moments, the cases at the same time', { concurrency: true }, () => {
  // ============================== B1: main, a filled plan, spec files beside it ======================================================

  test('B1a reload, main, a filled plan and two spec files, other files beside them: the output is text 1 with the plan\'s full path and both names, as the one additionalContext', async () => {
    const c = mkCase();
    writePlan(c, { specs: ['SPEC-7.md', 'SPEC-2.md'] });
    writeNoSpecs(c);
    const context = contextOf(await run(c, 'reload', sessionStart(c)), 'B1a');
    assertOneOf(context, text1Variants(c.planPath(), ['SPEC-2.md', 'SPEC-7.md']), 'B1a');
  });

  test('B1b reload, main, a filled plan with one spec file, and with three: text 1 names the one name alone, and the three joined by a comma and a blank', async () => {
    const one = mkCase();
    writePlan(one, { specs: ['SPEC-3.md'] });
    const three = mkCase();
    writePlan(three, { specs: ['SPEC-9.md', 'SPEC-10.md', 'SPEC-2.md'] });
    const [oneRun, threeRun] = await Promise.all([run(one, 'reload', sessionStart(one)), run(three, 'reload', sessionStart(three))]);
    assertOneOf(contextOf(oneRun, 'B1b one spec'), text1Variants(one.planPath(), ['SPEC-3.md']), 'B1b one spec');
    assertOneOf(contextOf(threeRun, 'B1b three specs'), text1Variants(three.planPath(), ['SPEC-2.md', 'SPEC-9.md', 'SPEC-10.md']), 'B1b three specs');
  });

  test('B1c reload, main: the plan and the specs are those of the payload\'s session when other sessions\' plans stand before and after it in plan\\ (the own one made first, so the newest folder is another)', () => {
    const c = mkCase();
    writePlan(c, { specs: ['SPEC-2.md', 'SPEC-7.md'] });
    writePlan(c, { id8: OTHER_BEFORE, specs: ['SPEC-1.md', 'SPEC-4.md'] });
    writePlan(c, { id8: OTHER_AFTER, specs: ['SPEC-5.md', 'SPEC-6.md'] });
    assertFound(reloadOf(c), c, ['SPEC-2.md', 'SPEC-7.md'], 'B1c');
  });

  test('B1d reload, main: the plan is looked for in the payload\'s cwd, not in the folder the hook is started in, where a filled plan of the same session stands with other specs', () => {
    const c = mkCase();
    writePlan(c, { specs: ['SPEC-2.md', 'SPEC-7.md'] });
    writePlan(c, { base: c.hookCwd, specs: ['SPEC-8.md'] });
    assertFound(reloadOf(c), c, ['SPEC-2.md', 'SPEC-7.md'], 'B1d');
  });

  test('B1e reload, main (M2): a plan whose title line is filled in and whose other template lines are not counts as filled: text 1 with its path and its spec file', () => {
    const c = mkCase();
    makeBlankByRow(c);
    fillTitle(c);
    writeFileSync(join(c.planDir(), 'SPEC-3.md'), '# SPEC-3.md: a spec\n');
    assertFound(reloadOf(c), c, ['SPEC-3.md'], 'B1e');
  });

  test('B1f reload, main: text 1 says no word of the skill, of a load or of the 5,000 tokens (R1, R3), and says that the plan and the spec hold over the summary (R5)', async () => {
    const c = mkCase();
    writePlan(c, { specs: ['SPEC-2.md', 'SPEC-7.md'] });
    const context = contextOf(await run(c, 'reload', sessionStart(c)), 'B1f');
    const prose = context.split(c.planPath()).join('<plan>'); // the path of the case is not part of the words
    for (const word of [/skill/i, /\bload/i, /5,000/, /tokens/, /re-?execut/i]) assert.doesNotMatch(prose, word, `B1f: the text matches ${word}: ${JSON.stringify(context)}`);
    assert.ok(context.endsWith('Where the summary above differs from them, they hold.'), `B1f: the last sentence: ${JSON.stringify(context)}`);
    assert.ok(context.includes(c.planPath()), 'B1f: the plan\'s path');
  });

  // ============================== B2: main, a filled plan, no spec file beside it ====================================================

  test('B2a reload, main, a filled plan with no spec file, only files that are no spec file beside it: text 1 with the plan\'s path and "no spec stands beside it"', async () => {
    const c = mkCase();
    writePlan(c);
    writeNoSpecs(c);
    const context = contextOf(await run(c, 'reload', sessionStart(c)), 'B2a');
    assert.equal(context, text1NoSpec(c.planPath()), 'B2a');
  });

  test('B2b reload, main, a filled plan with no spec file beside it while the plans of other sessions have spec files: "no spec stands beside it"', () => {
    const c = mkCase();
    writePlan(c);
    writePlan(c, { id8: OTHER_BEFORE, specs: ['SPEC-1.md', 'SPEC-4.md'] });
    writePlan(c, { id8: OTHER_AFTER, specs: ['SPEC-5.md'] });
    writePlan(c, { base: c.hookCwd, specs: ['SPEC-8.md'] }); // and a spec beside the plan of the folder the hook is started in
    assertFound(reloadOf(c), c, [], 'B2b');
  });

  // ============================== B3: main, no plan, or the blank plan: no byte, no file =============================================

  test('B3a reload, main, no plan folder at all in the work folder: no byte and no file is made; control: a filled plan there makes the same payload print its path', async () => {
    const c = mkCase();
    await assertSilentThenControlByHook(c, 'B3a', { beforeControl: () => writePlan(c) });
  });

  test('B3b reload, main, plan\\ holds only the plans of other sessions (filled, with specs): no byte and no file is made', () => {
    const c = mkCase();
    writePlan(c, { id8: OTHER_BEFORE, specs: ['SPEC-1.md'] });
    writePlan(c, { id8: OTHER_AFTER, specs: ['SPEC-5.md'] });
    assertSilentThenControl(c, 'B3b', { beforeControl: () => writePlan(c) });
  });

  test('B3c reload, main, the session\'s plan folder holds a spec file and no PLAN.md: no byte and no file is made', () => {
    const c = mkCase();
    mkdirSync(c.planDir(), { recursive: true });
    writeFileSync(join(c.planDir(), 'SPEC-2.md'), '# SPEC-2.md: a spec\n');
    assertSilentThenControl(c, 'B3c', { beforeControl: () => writePlan(c, { specs: ['SPEC-2.md'] }) });
  });

  test('B3d reload, main, the blank plan the UserPromptSubmit row made: no byte, the plan file and everything else stay as they were; control: the same plan with its title line filled in makes the payload print', () => {
    const c = mkCase();
    makeBlankByRow(c);
    assertSilentThenControl(c, 'B3d', { beforeControl: () => fillTitle(c) });
  });

  test('B3e reload, main, the blank plan that plan-make.mjs made: no byte, nothing is made or changed; control: the same plan with its title line filled in makes the payload print', () => {
    const c = mkCase();
    makeBlankByCommand(c);
    assertSilentThenControl(c, 'B3e', { beforeControl: () => fillTitle(c) });
  });

  test('B3f reload, main, no plan in the payload\'s cwd while a filled plan of the same session stands in the folder the hook is started in: no byte and no file is made', () => {
    const c = mkCase();
    writePlan(c, { base: c.hookCwd, specs: ['SPEC-2.md'] });
    assertSilentThenControl(c, 'B3f', { beforeControl: () => writePlan(c) });
  });

  // ============================== B4: an agent of the plugin: the output of the code before ==========================================

  /** Where the plan of the session stands when an agent compacts: a filled plan with two specs, no plan folder, the blank plan of the row. */
  const PLAN_STATES = {
    'a filled plan and two spec files beside it': (c) => writePlan(c, { specs: ['SPEC-2.md', 'SPEC-7.md'] }),
    'no plan folder': () => {},
    'the blank plan': (c) => makeBlankByRow(c),
  };
  /** The record and the `.parent` file of an agent in the plugin data folder, as the timer of the plugin makes them. */
  function writeParent(c, type) {
    const dir = join(c.data, 'timer', SID);
    mkdirSync(dir, { recursive: true });
    const runStart = new Date(Date.now() - 60000).toISOString();
    writeFileSync(join(dir, `${AGENT}.json`), JSON.stringify({ agentId: AGENT, agentType: `agent-swarm:agent-swarm-${type}`, sessionId: SID, firstStart: runStart, run: 1, runStart, wakes: 0 }));
    writeFileSync(join(dir, `${AGENT}.parent`), PARENT);
  }

  test('B4a reload, a lead (and a designer) with no caller known and no log: the text of the code before, one newline and CC_PROMPT_LOST with the log\'s path, for a filled plan with specs, for no plan folder and for the blank plan', async () => {
    await Promise.all(['lead', 'designer'].flatMap((type) => Object.entries(PLAN_STATES).map(async ([state, setup]) => {
      const c = mkCase();
      setup(c);
      assert.equal(contextOf(await run(c, 'reload', agentStart(c, type)), `B4a ${type}, ${state}`), `${AGENT_TEXT_BEFORE}\n${lostText(c)}`, `B4a ${type}, ${state}`);
    })));
  });

  test('B4b reload, a lead and a designer whose caller is in the plugin data folder, no log: the text of the code before, CC_PROMPT_LOST with the log\'s path and the caller line, joined by one newline, for a filled plan with specs and for no plan folder', async () => {
    await Promise.all(['lead', 'designer'].flatMap((type) => ['a filled plan and two spec files beside it', 'no plan folder'].map(async (state) => {
      const c = mkCase();
      PLAN_STATES[state](c);
      writeParent(c, type);
      assert.equal(contextOf(await run(c, 'reload', agentStart(c, type)), `B4b ${type}, ${state}`), `${AGENT_TEXT_BEFORE}\n${lostText(c)}\n${CALLER_LINE_BEFORE}`, `B4b ${type}, ${state}`);
    })));
  });

  test('B4c reload, a reviewer with no log, a filled plan with specs beside it: CC_PROMPT_LOST with the log\'s path and the caller line when a caller is known, CC_PROMPT_LOST alone with none', async () => {
    const known = mkCase();
    PLAN_STATES['a filled plan and two spec files beside it'](known);
    writeParent(known, 'reviewer');
    const unknown = mkCase();
    PLAN_STATES['a filled plan and two spec files beside it'](unknown);
    const [knownRun, unknownRun] = await Promise.all([run(known, 'reload', agentStart(known, 'reviewer')), run(unknown, 'reload', agentStart(unknown, 'reviewer'))]);
    assert.equal(contextOf(knownRun, 'B4c, caller known'), `${lostText(known)}\n${CALLER_LINE_BEFORE}`, 'B4c, caller known');
    assert.equal(contextOf(unknownRun, 'B4c, no caller known'), lostText(unknown), 'B4c, no caller known');
  });

  // ============================== P1-P5: an agent of the plugin whose log is there (SPEC-1.md M3 to M5) ===============================
  // The prompt of the agent is the first message of its log. No case sets a caller unless it says so, so no caller's line comes into the context.

  // A prompt that a copy through `fill`, a replace with a string, a trim or a second encoding would change: the keys of `fill`, `$&`, `$1`, `$$`,
  // quotes, a back slash, a tab, non-ASCII text (also beyond the first 65,536 code points), a CR LF and a line break inside, blanks around it.
  const NASTY_PROMPT = [
    '  Piece: 1 of 2 — <plan> and <log> and <caller> and <specs> stay as written; $& $1 $$ $` and $\' too.',
    'He said "go on" and she said \'no\'; a back\\slash, a tab\there.',
    'Ünïcödé: 日本語 café — naïve 🙂',
    'a CR LF ahead\r\nand a blank line after it',
    '',
  ].join('\n');
  const OTHER_TYPE = 'pr-review-toolkit:code-reviewer';
  const SEVEN = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
  const agentOf = (c, agentType) => sessionStart(c, { agent_id: AGENT, agent_type: agentType });

  test('P1 reload, an agent whose log holds its prompt: the context is CC_PROMPT_BACK, two newlines and the prompt word for word, for each of the seven types and for an agent of another type; a lead and a designer have the text of the code before and one newline in front; a fork gets no byte', async () => {
    assert.ok(NASTY_PROMPT.includes('$&') && NASTY_PROMPT.includes('<plan>') && NASTY_PROMPT.includes('\r\n'), 'the fixture: the prompt holds the awkward parts');
    await Promise.all([...SEVEN.map((type) => [type, `agent-swarm:agent-swarm-${type}`]), ['another type', OTHER_TYPE], ['a fork', 'fork']].map(async ([label, agentType]) => {
      const c = mkCase();
      writeLog(c, [userRow(NASTY_PROMPT), assistantRow('on it')]);
      const r = await run(c, 'reload', agentOf(c, agentType));
      if (agentType === 'fork') return assertNoByte(r, 'P1 fork');
      const front = label === 'lead' || label === 'designer' ? `${AGENT_TEXT_BEFORE}\n` : '';
      assert.equal(contextOf(r, `P1 ${label}`), `${front}${backText(NASTY_PROMPT)}`, `P1 ${label}`);
    }));
  });

  test('P2 reload: the prompt is the first row of the log with type user whose content is a text that is not empty, or a list with no tool_result part whose text parts count, joined by a newline; the rows before it and the user row after it are not it', async () => {
    const c = mkCase();
    writeLog(c, [
      assistantRow('an assistant row first'),
      userRow(''),
      userRow([{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'a result' }, { type: 'text', text: 'beside a result' }]),
      userRow([{ type: 'text', text: 'part one' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'part two' }]),
      userRow('a later user message'),
    ]);
    assert.equal(contextOf(await run(c, 'reload', agentStart(c, 'reviewer')), 'P2'), backText('part one\npart two'), 'P2');
  });

  test('P3 reload, a lead with a caller known whose log holds no such message (an assistant row, an empty text, a tool_result list): the text of the code before, CC_PROMPT_LOST with the log\'s path and the caller line, joined by one newline', async () => {
    const c = mkCase();
    writeParent(c, 'lead');
    writeLog(c, [assistantRow('on it'), userRow(''), userRow([{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'a result' }])]);
    assert.equal(contextOf(await run(c, 'reload', agentStart(c, 'lead')), 'P3'), `${AGENT_TEXT_BEFORE}\n${lostText(c)}\n${CALLER_LINE_BEFORE}`, 'P3');
  });

  test('P4 reload, a lead: a context of 10,000 characters is the prompt back, one of 10,001 is CC_PROMPT_LOST (the whole context counts, in characters, not bytes)', async () => {
    const front = `${AGENT_TEXT_BEFORE}\n${CC_PROMPT_BACK}\n\n`;
    const exact = 'é'.repeat(10000 - front.length); // 2 bytes each: a count of bytes gives 10,000 before the text ends
    const [fits, over] = [mkCase(), mkCase()];
    writeLog(fits, [userRow(exact)]);
    writeLog(over, [userRow(`${exact}é`)]);
    const [fitsRun, overRun] = await Promise.all([run(fits, 'reload', agentStart(fits, 'lead')), run(over, 'reload', agentStart(over, 'lead'))]);
    const fitsContext = contextOf(fitsRun, 'P4 10,000');
    assert.equal(fitsContext.length, 10000, 'the fixture: the context is 10,000 characters');
    assert.equal(fitsContext, `${front}${exact}`, 'P4 10,000');
    assert.equal(contextOf(overRun, 'P4 10,001'), `${AGENT_TEXT_BEFORE}\n${lostText(over)}`, 'P4 10,001');
  });

  test('P5 reload, a lead and a reviewer with a caller known whose prompt ends with the caller line: the caller line stands once, as the end of the prompt, and no other follows', async () => {
    await Promise.all(['lead', 'reviewer'].map(async (type) => {
      const c = mkCase();
      writeParent(c, type);
      const prompt = `Piece: 1 of 1\nTask: a task\n\n${CALLER_LINE_BEFORE}`;
      writeLog(c, [userRow(prompt)]);
      const context = contextOf(await run(c, 'reload', agentStart(c, type)), `P5 ${type}`);
      assert.equal(context, `${type === 'lead' ? `${AGENT_TEXT_BEFORE}\n` : ''}${backText(prompt)}`, `P5 ${type}`);
      assert.equal(context.split(CALLER_LINE_BEFORE).length - 1, 1, `P5 ${type}: the caller line stands once`);
    }));
  });

  // ============================== B5: moments ===========================================================================================

  const SOURCES = ['startup', 'resume', 'clear', 'compact', 'fork'];
  // B5a and B5b read the same five runs of `moments` (one per source, in one case folder, at the same time): the runs start when the first of the two asks.
  let momentsRuns;
  const momentsContexts = () => {
    momentsRuns ??= (() => {
      const c = mkCase();
      return Promise.all(SOURCES.map(async (source) => ({ source, context: contextOf(await run(c, 'moments', sessionStart(c, { source })), `B5 ${source}`) })));
    })();
    return momentsRuns;
  };

  test('B5a moments, main, each source: the output holds no "compacted", and its line 4 is text 2', async () => {
    assert.ok(MOMENTS_BEFORE.includes(MOMENTS_LINE_BEFORE), 'the fixture: the text before holds the old line 4');
    for (const { source, context } of await momentsContexts()) {
      assert.doesNotMatch(context, /compacted/i, `B5a ${source}: the output holds "compacted"`);
      assert.equal(context.split('\n')[3], MOMENTS_LINE_AFTER, `B5a ${source}: line 4 of the text`);
    }
  });

  test('B5b moments, main, each source: the text is the one of the code before with line 4 replaced by text 2 and no other change (the lines around it, the closing line of the timer\'s minutes)', async () => {
    const expected = MOMENTS_BEFORE.replace(MOMENTS_LINE_BEFORE, MOMENTS_LINE_AFTER);
    assert.notEqual(expected, MOMENTS_BEFORE, 'the fixture: the replacement changed the text');
    for (const { source, context } of await momentsContexts()) assert.equal(context, expected, `B5b ${source}`);
  });
});
