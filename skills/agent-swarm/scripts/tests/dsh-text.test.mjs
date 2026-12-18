// The mirror test (the text design part 3, row TM; the text design, "The limit of `--check` and B16"): the twin of b15.test.mjs.
// b15.test.mjs holds that the text a Claude Code session reads names nothing of DSH. This file holds that the text DSH reads, which
// `make-text.mjs` builds from Claude Code's text and the items of `dsh/text.md`, names nothing of Claude Code.
//
//   `node scripts/make-text.mjs --out <temp folder>` builds DSH's text. The `.md` files of the build are read, and `scan` of
//   ./dsh-names.mjs, with the list `CC_NAMES` below and no exception, finds the lines that hold a name of the list. 0 lines is a
//   pass. A hit is listed as `<path>:<line>: <names>`, one line per hit: <path> is the file's path from the skill's folder, with `/`,
//   and <line> is the line of the built file (not of the source file or of `dsh/text.md`).
//
// What it finds: a Claude Code sentence added to the source with no item (it is built into DSH's text unchanged), and an item whose
// DSH block holds a name. What it does not find: a DSH block left stale when its Claude Code block was changed with the source line
// (case M1 of the text design); that is the rule of the two blocks, not this test's.
// The set read: every `.md` file of the build, in every folder of it. The build holds the files of the skill's folder less `dsh/`; the
// files that are not `.md` (the scripts, which name Claude Code's tools in their code) are not read.
// When the build fails, the test fails with the script's fault lines (its stderr) and its exit code: a failed build holds no hit, and
// does not pass for one with 0 hits. A build that wrote no `SKILL.md` fails too.
//
// The list. Its home is the text design of the plan folder; this file is where the build holds it. The probe table holds the same
// names once more, each with a line of its own, so that a name left off `CC_NAMES` fails its test.
//
// Where it runs: the repository's root is found from this file's place (tests/ -> scripts/ -> agent-swarm/ -> skills/ -> root), so a
// copy of the repository run in its own folder tests the copy. The build goes to a new temp folder; the repository is only read. The
// tests of the test (K1, B2 to B6) build their own small skill folders in a temp folder: the script is copied there (copyFileSync; the
// tests never read it), plus a few `.md` files and the `dsh/text.md` that the test writes. DSH_*, CLAUDE*, AGENT_SWARM* and PLAN_FILE*
// variables are left out of the environment of every run of the script.
// make-text.mjs exports no function (it runs when it is loaded), so the cases run it, unmodified, as the main module of a worker_threads
// Worker (`runWorker`: its argv, its environment, its stdout and stderr, its exit code from the worker's `exit` event), which starts no
// node process. The script reads no working folder: `--out` is an absolute path in every case. B1 and the test M8 run it as a child
// process (`runProc`); M8 runs 4 cases both ways and compares stdout, stderr and the exit code, the files of the build too. The tests
// are under one suite with `concurrency`, so they run at the same time and not one after another. The 16 tests of B2 share one build.
// Run: node --test scripts/tests/dsh-text.test.mjs  (in skills/agent-swarm/)
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { scan } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = realpathSync.native(join(HERE, '..', '..', '..', '..')); // the repository's root
const MAKE_TEXT = join(REPO, 'skills', 'agent-swarm', 'scripts', 'make-text.mjs');

/** The mirror list: the names of Claude Code that DSH's text must not hold (the text design). */
const CC_NAMES = [
  'SendMessage', 'SendMessages', 'TaskStop', 'subagent_type', 'run_in_background', 'task-notification', 'CLAUDE_', 'dump-transcript.cjs',
  '`Agent`', 'Agent call', 'Agent calls', 'start text', 'Start text', 'start texts', 'Start texts', 'agent-swarm:agent-swarm',
];

/** The names again, in the list's order, each with a line that holds it and no other name of the list. */
const PROBES = [
  ['SendMessage', 'Send the result with SendMessage to the caller.'],
  ['SendMessages', 'Two SendMessages go out before the turn ends.'],
  ['TaskStop', 'Call TaskStop on the agent that runs too long.'],
  ['subagent_type', 'Pass subagent_type with the call.'],
  ['run_in_background', 'Set run_in_background to true for the call.'],
  ['task-notification', 'The task-notification arrives after the agent ends.'],
  ['CLAUDE_', 'Read CLAUDE_PLUGIN_ROOT from the shell.'],
  ['dump-transcript.cjs', 'Run node dump-transcript.cjs on the log.'],
  ['`Agent`', 'Start the piece with the `Agent` tool.'],
  ['Agent call', 'Make one Agent call per piece.'],
  ['Agent calls', 'Make two Agent calls per step.'],
  ['start text', 'Read the start text before the Task.'],
  ['Start text', 'Start text: read it before the Task.'],
  ['start texts', 'Read the start texts before the Task.'],
  ['Start texts', 'Start texts: read them before the Task.'],
  ['agent-swarm:agent-swarm', 'Load agent-swarm:agent-swarm at the start.'],
];

// ---- environment, temp folders, worlds, the check ------------------------------------------------------------------------------

const STRIPPED = /^(DSH_|CLAUDE|AGENT_SWARM|PLAN_FILE)/i;
/** `env` without this PC's DSH_*, CLAUDE*, AGENT_SWARM* and PLAN_FILE* variables (names compared in any case: Windows has no case). */
const cleanEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([key]) => !STRIPPED.test(key)));

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
function newTemp(prefix) {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  temps.push(tmp);
  return tmp;
}

/** A piece of work done once, by the first test that asks; a promise that failed fails each test that awaits it. */
const memo = (fn) => { let p; return () => (p ??= fn()); };

const L = (lines) => lines.join('\n') + '\n';
function put(s, rel, content) {
  const path = join(s, ...rel.split('/'));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/**
 * A small skill folder S in a temp folder (`<tmp>/root/skills/agent-swarm/`): the script copied to `scripts/make-text.mjs`, `files`
 * (rel -> text), and `text` as `dsh/text.md` (null for none). Returns the path of the copied script.
 */
function makeWorld({ files, text }) {
  assert.ok(existsSync(MAKE_TEXT), `${MAKE_TEXT} is not there: scripts/make-text.mjs is not written`);
  const s = join(newTemp('dsht-'), 'root', 'skills', 'agent-swarm');
  mkdirSync(join(s, 'scripts'), { recursive: true });
  copyFileSync(MAKE_TEXT, join(s, 'scripts', 'make-text.mjs'));
  for (const [rel, content] of Object.entries(files)) put(s, rel, content);
  if (text !== null) put(s, 'dsh/text.md', text);
  return join(s, 'scripts', 'make-text.mjs');
}

/** The `.md` files under `dir` (any depth), as paths from `dir` with `/`, in code-unit order. */
function mdFilesUnder(dir, rel = '') {
  const found = [];
  for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...mdFilesUnder(dir, path));
    else if (entry.isFile() && entry.name.endsWith('.md')) found.push(path);
  }
  return found.sort();
}

const LIMIT_MS = 120000;
/** Runs `node <script> <args>` as a child process, in `cwd`; gives a promise of { status, stdout, stderr, error }. */
function runProc(script, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], timeout: LIMIT_MS });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', (error) => resolve({ status: null, stdout, stderr, error }));
    child.on('close', (status, signal) => resolve({ status, stdout, stderr, error: signal ? new Error(`the script was ended by ${signal}`) : undefined }));
  });
}
/**
 * Runs the script as the main module of a Worker with `args` as its argv and the environment of `cleanEnv()`; gives a promise of
 * { status, stdout, stderr, error }, the status being the worker's exit code. A worker has no working folder of its own: the script
 * is given absolute paths. A worker that has not ended in LIMIT_MS is ended and gives an error.
 */
function runWorker(script, args) {
  return new Promise((resolve) => {
    const worker = new Worker(pathToFileURL(script), { argv: args, env: cleanEnv(), stdout: true, stderr: true });
    let stdout = '';
    let stderr = '';
    let status = null;
    let error;
    let waiting = 3; // the exit and the end of the two streams
    const part = () => { if (--waiting === 0) { clearTimeout(timer); resolve({ status, stdout, stderr, error }); } };
    const timer = setTimeout(() => { error = new Error(`the script did not end in ${LIMIT_MS} ms`); worker.terminate(); }, LIMIT_MS);
    worker.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; }).on('end', part);
    worker.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; }).on('end', part);
    worker.on('error', (err) => { stderr += String(err.stack ?? err); });
    worker.on('exit', (code) => { status = code; part(); });
  });
}

/**
 * The check. Runs `<script> --out <a new temp folder>` (as a worker, or as a process with `run = runProc`); fails with the script's
 * stderr and exit code when the build fails; fails when the build holds no SKILL.md; fails with one `<path>:<line>: <names>` line per
 * hit when a `.md` file of the build holds a name of CC_NAMES. Returns the folder of the build when it passes.
 */
async function assertNoCcNames(script, run = runWorker) {
  const root = newTemp('dsht-build-');
  const built = join(root, 'built');
  const r = await run(script, ['--out', built], root);
  if (r.error) throw r.error;
  if (r.status !== 0) {
    assert.fail(`make-text.mjs --out failed (exit code ${r.status}); its stderr:\n${r.stderr.trimEnd()}`);
  }
  const files = existsSync(built) ? mdFilesUnder(built) : [];
  if (!files.includes('SKILL.md')) {
    assert.fail(`the build holds no SKILL.md, so it holds no text to check; its .md files (${files.length}): ${files.join(', ') || 'none'}`);
  }
  const hits = [];
  for (const path of files) {
    for (const hit of scan(readFileSync(join(built, ...path.split('/')), 'utf8'), CC_NAMES)) hits.push(`${path}:${hit.line}: ${hit.names.join(', ')}`);
  }
  if (hits.length > 0) {
    const inFiles = new Set(hits.map((h) => h.slice(0, h.indexOf(':')))).size;
    assert.fail(`${hits.length} lines in ${inFiles} built files hold a name of the Claude Code list (path from the skill's folder, line of the built file):\n${hits.join('\n')}`);
  }
  return built;
}

/** The hit lines of a failure's message: the lines of the form `<path>:<line>: <names>`. */
const hitLines = (message) => message.split('\n').filter((l) => /^\S+:\d+: /.test(l));
/** Runs the check on a script and returns the AssertionError it fails with; fails when the check passes. */
async function failureOf(script) {
  try {
    await assertNoCcNames(script);
  } catch (e) {
    assert.equal(e.name, 'AssertionError', `the check threw ${e.name}: ${e.message}`);
    return e;
  }
  return assert.fail('the check passed; it should have failed');
}

// ---- the small skill folders of the tests of the test ----------------------------------------------------------------------------

const SKILL_SRC = [
  '# Skill title', //                                                1
  'State lives in ~\\.agent-swarm\\state\\ for both harnesses.', //    2   `.agent-swarm` is no name of the list
  'Send the result by SendMessage to the caller.', //                3   Claude Code's name; the item's line
  'TIMER CHECK means the end is near.', //                           4   `TIMER CHECK` is no name of the list
  'Keep going.', //                                                  5
];
const LEAD_SRC = [
  'Lead line one.', //                                               1
  'Use run_in_background for each agent.', //                        2   Claude Code's name; the item's line
  'Lead line three.', //                                             3
];
const CLEAN_SKILL_LINE = 'Send the result by send_message to the caller.';
const item = (heading, cc, dsh) => [`## ${heading}`, 'Why the two differ: a free line.', 'Claude Code:', '~~~~', ...cc, '~~~~', 'DSH:', '~~~~', ...dsh, '~~~~'];
const textOf = (...items) => L(['# DSH items of the skill', '', 'Head text, not read.', '', ...items.flatMap((it, i) => (i ? ['', ...it] : it))]);

/**
 * Two files and two items. The DSH block of `SKILL.md 3` is three lines, with `third` the last (`third` may be a list of lines, which
 * come last): it replaces one source line, so a line of the built file is two lines below the same line of the source. A clean
 * `third` gives a build with no name of the list.
 */
function dshFixture(third, skillSrc = SKILL_SRC) {
  return {
    files: { 'SKILL.md': L(skillSrc), 'references/lead.md': L(LEAD_SRC) },
    text: textOf(
      item('SKILL.md 3', [SKILL_SRC[2]], [CLEAN_SKILL_LINE, 'A second DSH line.', ...[third].flat()]),
      item('references/lead.md 2', [LEAD_SRC[1]], ['Use the subagent tool for each job.']),
    ),
  };
}
const NEUTRAL = 'A third DSH line.';

// ---- the list ----------------------------------------------------------------------------------------------------------------------

// 16 cases at a time: a case waits for a free place, not for the one before it.
describe('make-text.mjs and the mirror list', { concurrency: 16 }, () => {

  test('L1: CC_NAMES is the 16 names of the mirror list, in that order, each once', () => {
    assert.equal(CC_NAMES.length, 16);
    assert.deepStrictEqual(CC_NAMES, PROBES.map(([name]) => name));
    assert.equal(new Set(CC_NAMES).size, 16);
  });

  for (const [name, probe] of PROBES) {
    test(`S1: the name \`${name}\` is a hit of itself and of no other name, in a line, at its start and at its end`, () => {
      assert.deepStrictEqual(scan(probe, CC_NAMES), [{ line: 1, names: [name], text: probe }], 'the probe line');
      assert.deepStrictEqual(scan(`${name} comes first`, CC_NAMES).map((h) => h.names), [[name]], 'at the start');
      assert.deepStrictEqual(scan(`see ${name}`, CC_NAMES).map((h) => h.names), [[name]], 'at the end');
    });
  }

  test('S2: `CLAUDE_` is a prefix: `CLAUDE_PLUGIN_ROOT` and `CLAUDE_SKILL_DIR` are hits of `CLAUDE_`, as `DSH_` is for DSH', () => {
    for (const line of ['CLAUDE_PLUGIN_ROOT', 'Read ${CLAUDE_PLUGIN_ROOT}/scripts.', 'node "${CLAUDE_SKILL_DIR}/x.mjs"', '$env:CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS=4', 'CLAUDE_']) {
      assert.deepStrictEqual(scan(line, CC_NAMES).map((h) => h.names), [['CLAUDE_']], line);
    }
  });

  test('S2: `CLAUDE_` still wants a free character before it, and an underscore: `XCLAUDE_X`, `9CLAUDE_X`, `CLAUDE.md`, `CLAUDE`, `Claude_x`, `claude_x` are no hit', () => {
    for (const line of ['XCLAUDE_X', '9CLAUDE_X', '_CLAUDE_X', 'CLAUDE.md', 'CLAUDE', 'CLAUDE-CODE', 'Claude_x', 'claude_x', 'Claude Code']) {
      assert.deepStrictEqual(scan(line, CC_NAMES), [], line);
    }
  });

  test('S3: `.agent-swarm` and `TIMER CHECK` are no hit: both harnesses have them', () => {
    for (const line of [
      '.agent-swarm', '~\\.agent-swarm\\state\\', 'State lives in ~/.agent-swarm/state/.', 'the .agent-swarm folder', 'TIMER CHECK', 'A TIMER CHECK message arrives.',
      'agent-swarm', 'the agent-swarm skill', 'affordable-agent-swarm', 'agent-swarm-lead',
    ]) {
      assert.deepStrictEqual(scan(line, CC_NAMES), [], line);
    }
  });

  test('S3: the same two beside a name of the list give a hit of that name alone (control)', () => {
    assert.deepStrictEqual(scan('TIMER CHECK and SendMessage', CC_NAMES).map((h) => h.names), [['SendMessage']]);
    assert.deepStrictEqual(scan('~\\.agent-swarm\\state\\ and Agent call', CC_NAMES).map((h) => h.names), [['Agent call']]);
  });

  test('S4: the plural forms are names of their own: `Agent calls` is no hit of `Agent call`, `start texts` none of `start text`', () => {
    assert.deepStrictEqual(scan('Make an Agent call.', CC_NAMES).map((h) => h.names), [['Agent call']]);
    assert.deepStrictEqual(scan('Make two Agent calls.', CC_NAMES).map((h) => h.names), [['Agent calls']]);
    assert.deepStrictEqual(scan('the start text and the start texts', CC_NAMES).map((h) => h.names), [['start text', 'start texts']]);
    assert.deepStrictEqual(scan('Start texts, then the Start text', CC_NAMES).map((h) => h.names), [['Start text', 'Start texts']]);
    assert.deepStrictEqual(scan('one Agent call, two Agent calls, SendMessage', CC_NAMES).map((h) => h.names), [['SendMessage', 'Agent call', 'Agent calls']], 'in the order of the list');
  });

  test('S4: a word before or after a name binds it: `restart text`, `Agent called`, `SendMessageTool`, `subagent_types` are no hit', () => {
    for (const line of [
      'restart text', 'restart texts', 'starts text', 'the Agent called it', 'Agent callback', 'xSendMessage', 'SendMessageTool', 'SendMessage2', 'xTaskStop', 'TaskStopped',
      'subagent_types', 'xsubagent_type', 'run_in_background2', 'my_task-notification', 'task-notifications', 'adump-transcript.cjs', 'dump-transcript.cjsx',
    ]) {
      assert.deepStrictEqual(scan(line, CC_NAMES), [], line);
    }
  });

  test('S4: a character that is no letter, digit or `_` beside a name leaves the hit: `<task-notification>`, `(SendMessage)`, `a-task-notification`', () => {
    assert.deepStrictEqual(scan('<task-notification>', CC_NAMES).map((h) => h.names), [['task-notification']]);
    assert.deepStrictEqual(scan('the (SendMessage) tool', CC_NAMES).map((h) => h.names), [['SendMessage']]);
    assert.deepStrictEqual(scan('a-task-notification', CC_NAMES).map((h) => h.names), [['task-notification']]);
    assert.deepStrictEqual(scan('Agent(subagent_type: "x")', CC_NAMES).map((h) => h.names), [['subagent_type']]);
  });

  test('S4: a name is case-sensitive, and `Agent` with no backticks is no name', () => {
    for (const line of [
      'sendmessage', 'SENDMESSAGE', 'Sendmessage', 'taskstop', 'TASKSTOP', 'SUBAGENT_TYPE', 'Run_in_background', 'Task-Notification', 'Claude_x', 'Dump-transcript.cjs',
      'Agent-swarm:agent-swarm', 'agent call', 'Agent Call', 'AGENT CALL', 'agent calls', 'START TEXT', 'Start Text', 'start Texts',
      'Use the Agent tool.', 'an Agent', '(Agent)', "'Agent'", '"Agent"', 'Agent(x)',
    ]) {
      assert.deepStrictEqual(scan(line, CC_NAMES), [], line);
    }
    assert.deepStrictEqual(scan('Use the `Agent` tool.', CC_NAMES).map((h) => h.names), [['`Agent`']]);
  });

  test('E1: the environment of a run of the script has none of this PC\'s DSH_*, CLAUDE*, AGENT_SWARM* and PLAN_FILE* variables, in any case', () => {
    const env = {
      PATH: 'p', SystemRoot: 'r', TEMP: 't', MY_DSH_HOME: 'kept', DSHELL: 'kept', AGENTS: 'kept', PLAN: 'kept',
      DSH_HOME: 'a', DSH_SESSION_ID: 'b', dsh_lower: 'c', CLAUDE_CODE_SESSION_ID: 'd', CLAUDECODE: 'e', Claude_Mixed: 'f',
      AGENT_SWARM_STATE: 'g', agent_swarm_x: 'h', PLAN_FILE_X: 'i', PLAN_FILES: 'j',
    };
    assert.deepStrictEqual(cleanEnv(env), { PATH: 'p', SystemRoot: 'r', TEMP: 't', MY_DSH_HOME: 'kept', DSHELL: 'kept', AGENTS: 'kept', PLAN: 'kept' });
  });

  // ---- the check on the repository ----------------------------------------------------------------------------------------------------

  test('B1: the built DSH text holds no name of CC_NAMES: `make-text.mjs --out <temp>` builds it, the .md files of the build are scanned', async () => {
    assert.ok(existsSync(MAKE_TEXT), `${MAKE_TEXT} is not there`);
    await assertNoCcNames(MAKE_TEXT, runProc); // as a process: the script as the owner runs it, on the repository's own text
  });

  // ---- the tests of the test ---------------------------------------------------------------------------------------------------------

  test('K1: a small skill folder whose items take Claude Code\'s names out builds and passes (the control of B2 and B4); `.agent-swarm` and `TIMER CHECK` stay in the build', async () => {
    const built = await assertNoCcNames(makeWorld(dshFixture(NEUTRAL)));
    const skill = readFileSync(join(built, 'SKILL.md'), 'utf8');
    assert.deepStrictEqual(skill.split('\n'), [
      '# Skill title', SKILL_SRC[1], CLEAN_SKILL_LINE, 'A second DSH line.', NEUTRAL, 'TIMER CHECK means the end is near.', 'Keep going.', '',
    ], 'the item of SKILL.md 3 was applied');
    assert.ok(skill.includes('.agent-swarm') && skill.includes('TIMER CHECK'));
    assert.equal(readFileSync(join(built, 'references', 'lead.md'), 'utf8'), L(['Lead line one.', 'Use the subagent tool for each job.', 'Lead line three.']));
    // `dsh/text.md` holds `SendMessage` and `run_in_background` in its Claude Code blocks and is no part of DSH's text: it is not built.
    assert.equal(existsSync(join(built, 'dsh')), false);
  });

  // One build for the 16 tests of B2: the DSH block holds the 16 probe lines, the probe of the name number i on line 5 + i of the built
  // SKILL.md, each holding no other name of the list; the check fails with one hit line per probe.
  const b2Failure = memo(() => failureOf(makeWorld(dshFixture(PROBES.map(([, probe]) => probe)))));
  PROBES.forEach(([name], i) => {
    test(`B2: a DSH block that holds \`${name}\` fails the check, and the message names SKILL.md, the line of the built file, and the name`, async () => {
      const e = await b2Failure();
      assert.deepStrictEqual(hitLines(e.message).filter((h) => h.startsWith(`SKILL.md:${5 + i}:`)), [`SKILL.md:${5 + i}: ${name}`], e.message);
      assert.match(e.message, /^16 lines in 1 built files hold a name of the Claude Code list/);
    });
  });

  test('B3: the message lists every hit, one line each, in every `.md` file of the build and every folder (`references/dsh/` too): 6 lines in 5 files; a name in a script or a .txt is no hit', async () => {
    const world = makeWorld({
      files: {
        'SKILL.md': L(['# T', 'ok line', 'Make one Agent call, then use run_in_background.', 'fine', 'Wait for the task-notification.']),
        'references/lead.md': L(['Lead one.', 'Load agent-swarm:agent-swarm first.']),
        'references/deep/more/leaf.md': L(['Read CLAUDE_PLUGIN_ROOT.']),
        'references/dsh/notes.md': L(['Call TaskStop here.']), // a folder `dsh` below the skill's root is a folder like another, and is built
        'scripts/plan-template.md': L(['# Plan', '', 'Read the start texts.']),
        'scripts/tool.mjs': L(['// SendMessage and TaskStop in the code of a script', "console.log('run_in_background');"]),
        'notes.txt': 'SendMessage and subagent_type in a text file\n',
      },
      text: textOf(),
    });
    const e = await failureOf(world);
    assert.deepStrictEqual(hitLines(e.message).sort(), [
      'SKILL.md:3: run_in_background, Agent call',
      'SKILL.md:5: task-notification',
      'references/deep/more/leaf.md:1: CLAUDE_',
      'references/dsh/notes.md:1: TaskStop',
      'references/lead.md:2: agent-swarm:agent-swarm',
      'scripts/plan-template.md:3: start texts',
    ], e.message);
    assert.match(e.message, /^6 lines in 5 built files hold a name of the Claude Code list/);
  });

  test('B4: a Claude Code sentence added to the source with no item is found: it is built into DSH\'s text unchanged', async () => {
    const src = [...SKILL_SRC.slice(0, 4), 'Keep going with run_in_background set.'];
    const fixture = dshFixture(NEUTRAL, src);
    fixture.text = textOf( // the item of SKILL.md 3 with a one-line DSH block, so that a line of the build is the line of the source
      item('SKILL.md 3', [SKILL_SRC[2]], [CLEAN_SKILL_LINE]),
      item('references/lead.md 2', [LEAD_SRC[1]], ['Use the subagent tool for each job.']),
    );
    const e = await failureOf(makeWorld(fixture));
    assert.deepStrictEqual(hitLines(e.message), ['SKILL.md:5: run_in_background'], e.message);
  });

  test('B5: when `make-text.mjs --out` fails, the check fails with the script\'s fault line and its exit code: no `dsh/text.md`', async () => {
    const e = await failureOf(makeWorld({ files: dshFixture(NEUTRAL).files, text: null }));
    assert.match(e.message, /^make-text\.mjs --out failed \(exit code 1\)/);
    assert.ok(e.message.split('\n').includes('dsh/text.md: missing'), e.message);
    assert.equal(hitLines(e.message).length, 0);
  });

  test('B5: when `make-text.mjs --out` fails, the check fails with the script\'s fault line and its exit code: an item whose Claude Code lines are not in its file', async () => {
    const fixture = dshFixture(NEUTRAL);
    fixture.text = textOf(item('SKILL.md 9', ['A Claude Code line that SKILL.md does not hold.'], ['A DSH line.']));
    const e = await failureOf(makeWorld(fixture));
    assert.match(e.message, /^make-text\.mjs --out failed \(exit code 1\)/);
    assert.match(e.message, /\ndsh\/text\.md:5: item "SKILL\.md 9": its Claude Code lines are not found in SKILL\.md; /);
  });

  test('B6: a build that holds no SKILL.md fails the check and does not pass for 0 hits', async () => {
    const e = await failureOf(makeWorld({ files: { 'references/lead.md': L(LEAD_SRC) }, text: textOf() }));
    assert.match(e.message, /^the build holds no SKILL\.md, so it holds no text to check; its \.md files \(1\): references\/lead\.md/);
  });

  test('M8: make-text.mjs run as a worker and as a process gives the same stdout, stderr and exit code: --check, --out, a missing dsh/text.md, a fault in the command', async () => {
    const good = makeWorld(dshFixture(NEUTRAL));
    const noText = makeWorld({ files: dshFixture(NEUTRAL).files, text: null });
    const outFolder = (tag) => join(newTemp('dsht-m8-'), tag);
    const outW = outFolder('w');
    const outP = outFolder('p');
    const cases = [
      { script: good, args: () => ['--check'] },
      { script: good, args: (out) => ['--out', out] },
      { script: noText, args: () => ['--check'] },
      { script: good, args: () => ['--bogus'] },
    ];
    const both = await Promise.all(cases.map(async ({ script, args }, i) => {
      const w = await runWorker(script, args(join(outW, String(i))), dirname(script));
      const p = await runProc(script, args(join(outP, String(i))), dirname(script));
      return { i, w, p };
    }));
    for (const { i, w, p } of both) {
      assert.deepStrictEqual({ status: w.status, stdout: w.stdout, stderr: w.stderr }, { status: p.status, stdout: p.stdout, stderr: p.stderr }, `case ${i}`);
    }
    // the built files too: the same bytes, the same list
    assert.deepStrictEqual(mdFilesUnder(join(outW, '1')), mdFilesUnder(join(outP, '1')));
    for (const rel of mdFilesUnder(join(outW, '1'))) assert.equal(readFileSync(join(outW, '1', ...rel.split('/')), 'utf8'), readFileSync(join(outP, '1', ...rel.split('/')), 'utf8'), rel);
    // the cases are of the three kinds: an exit 0 with text, an exit 0 that wrote files, and an exit that is not 0 with a message in stderr
    const [check, out, missing, usage] = both.map(({ p }) => p);
    assert.ok(check.status === 0 && /^ok: 2 items apply to 2 files\n$/.test(check.stdout), `the first case prints its count: ${check.stdout}`);
    assert.ok(out.status === 0 && out.stdout.includes('wrote SKILL.md'), `the second case writes the files: ${out.stdout}`);
    assert.ok(missing.status === 1 && missing.stderr.includes('dsh/text.md: missing'), `the third case fails on the missing file: ${missing.stderr}`);
    assert.ok(usage.status === 1 && usage.stderr.includes('unknown argument --bogus'), `the fourth case is a fault in the command: ${usage.stderr}`);
  });
});
