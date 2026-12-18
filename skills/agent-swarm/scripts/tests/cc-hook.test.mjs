// Tests for ../cc-hook.mjs, the front script through which Claude Code's hook rows reach the skill's six hook scripts
// (spec M2, M13 and B5; the interface is "The front script" of the plugin design in the plan folder).
// Four kinds of test:
//   S1-S6  per hook script: a Claude Code payload through `cc-hook.mjs <file name>` gives the stdout, stderr and exit code that the
//          script gave at 15b2fef, written out here as a literal (the payload makes the script act: the output is not empty).
//          The payloads are the ones of the trial runs of Claude Code in fixtures\cc-hook-payloads.jsonl; where no trial payload makes a
//          script act (S2, S5, S6), the test says which fields of a trial payload it replaces.
//   C1-C10 per change of the payload (tool_name, session_id, tool_input), H1-H2 the hand-on of stdout, stderr and exit code,
//          E1-E2 the error case, L1 a large payload, X1-X3 a hook script that ends by a signal or does not start: the payload each of
//          these sends is read where the front script runs the hook script. A copy of the scripts folder holds a probe in place of
//          each of the six hook scripts; the probe records the stdin it got and answers with the stdout, stderr and exit code the
//          test sets (or ends itself by a signal).
//   A1-A8  `agent-type` (A3n, A4 and A5, which held the reading of the prompt's first line, are out: row TI), M0-M2 `map` (M0: the file claude-code.md is out).
//   Row HD (the hooks design "Cut into pieces", the settings design "The cut"), at the end of the file: W1-W3 the field `harness` that `translate` no longer writes, the error line and hooks.json;
//   SU1 `summary` (the PreCompact row; SPEC-1.md of the compaction step, bar B1), W2, W3, R2, R3, D1, D3 and D6 hold its row, its argument and the
//   CC_PROMPT_LOST that `reload` gives a called agent when no log message can be given back (the log's cases are in cc-reload-plan.test.mjs);
//   T1-T7 the timer's arguments; B1-B16 `agent-type`'s model, effort, additionalContext, deny and caller line; N1-N3 `moments`; R1-R4, RE1 `reload`;
//   M3-M8 `map`'s problems; D1 foreign names in the prints.
//   Rows HG and TI (the hooks design «After the six pieces», parts "Lines above that a ruling replaces" and "The timer's minutes in the start texts
//   (row HG), and the map out"; the text design row TI): `moments` prints CC_MOMENTS, a blank line and the filled line of the timer's minutes
//   (N1, N2, N4-N6); `map` prints the settings' problems as `systemMessage` and no `additionalContext` (M0, M1, M3, M4); `agent-type` takes
//   the type from `subagent_type` alone (A1-A8); S2, S3, C9 and A8 hold the rulings of the same part (UserPromptSubmit gives no byte, the guard's
//   refusal names Agent and CC_TEMPLATE, `translate` adds no `harness`, an agent's call gets the caller line).
// Run: node --test scripts\tests\cc-hook.test.mjs
// The cases start node processes and wait for them, so the cases of this file run at the same time (the `suite` at the end of the file); the
// work of a case that spawns lives in `node()`, which starts at most JOBS processes at once, and a run that two cases ask for is made once (`once`).
import { suite, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { foreignHits } from './foreign-names.mjs';
import { readSettings, DEFAULTS } from '../settings.mjs';

// The cases are collected here and run by `suite` at the end of the file.
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const SKILL_DIR = resolve(SCRIPTS, '..'); // `S`: skills\agent-swarm
const ROOT = resolve(SKILL_DIR, '..', '..'); // the repository's root
const FRONT = join(SCRIPTS, 'cc-hook.mjs');
const HOOKS = ['plan-file.mjs', 'called-files.mjs', 'dispatch-guard.mjs', 'plan-dispatch.mjs', 'plan-write.mjs', 'scope-words-guard.mjs'];
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const NOW = '2026-12-03T16:53:00.000Z';

// ---- payloads of the trial runs ---------------------------------------------------------------------------------------------
const FIXTURES = Object.fromEntries(
  readFileSync(join(HERE, 'fixtures', 'cc-hook-payloads.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => {
    const record = JSON.parse(line);
    return [record.name, record.payload];
  }),
);
/** A copy of the payload of a trial line, by its name in the fixture file. */
const cc = (name) => {
  assert.ok(FIXTURES[name], `no fixture ${name}`);
  return structuredClone(FIXTURES[name]);
};
const omit = (object, keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

// ---- running things ---------------------------------------------------------------------------------------------------------
const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
function tempRoot(prefix) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  roots.push(root);
  return root;
}

/**
 * The environment of a hook run: the state folder of `w`, the clock, no session variable of this shell,
 * and none of the machine's settings (CLAUDE_PLUGIN_OPTION_*, CLAUDE_CONFIG_DIR, AGENT_SWARM_SETTINGS: the start texts of rows HG hold the
 * timer's minutes, which the settings reader takes from them).
 */
function envFor(w, extra = {}) {
  const env = { ...process.env, PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node' };
  for (const name of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'PLAN_FILE_STATE_DIR']) delete env[name];
  for (const name of Object.keys(env)) if (/^(CLAUDE_PLUGIN_OPTION_|CLAUDE_CONFIG_DIR$|AGENT_SWARM_SETTINGS$)/i.test(name)) delete env[name];
  if (w) env.PLAN_FILE_STATE_DIR = w.state;
  return { ...env, ...extra };
}
// At most JOBS node processes run at once (CC_HOOK_TEST_JOBS sets it); the runs of all cases wait here for a place.
const JOBS = Math.max(2, Math.min(availableParallelism(), Number(process.env.CC_HOOK_TEST_JOBS) || 12));
let active = 0;
const waiting = [];
const takePlace = () => new Promise((resolve) => { if (active < JOBS) { active += 1; resolve(); } else waiting.push(resolve); });
const freePlace = () => { const next = waiting.shift(); if (next) next(); else active -= 1; };
async function node(file, args, input, env, cwd) {
  await takePlace();
  try {
    return await new Promise((resolve) => {
      const child = spawn(process.execPath, [file, ...args], { env, cwd, timeout: 60000, windowsHide: true });
      const out = [];
      const err = [];
      child.stdout.on('data', (chunk) => out.push(chunk));
      child.stderr.on('data', (chunk) => err.push(chunk));
      child.stdin?.on('error', () => {}); // the child may end before it has read its stdin
      child.on('error', (error) => resolve({ status: null, stdout: '', stderr: '', error }));
      child.on('close', (status) => resolve({ status, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), error: undefined }));
      child.stdin?.end(input);
    });
  } finally {
    freePlace();
  }
}
/** `fn` with its answers kept by its arguments: the cases that ask for the same run share it (a run reads nothing that a case changes). */
function once(fn) {
  const kept = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (key.length > 100000) return fn(...args);
    if (!kept.has(key)) kept.set(key, fn(...args));
    return kept.get(key);
  };
}
const requireFront = () => assert.ok(existsSync(FRONT), 'scripts\\cc-hook.mjs does not exist');
const asInput = (payload) => (typeof payload === 'string' ? payload : JSON.stringify(payload));
/** `node cc-hook.mjs <arg>` in the repository's scripts folder; `arg` undefined: no argument. A run with no work folder `w` is shared by the cases that ask for it. */
const frontRun = (arg, payload, w, env) => {
  requireFront();
  return node(FRONT, arg === undefined ? [] : [arg], asInput(payload), envFor(w, env), w?.cwd ?? SKILL_DIR);
};
const frontShared = once(frontRun);
const front = (arg, payload, { w, env } = {}) => (w ? frontRun(arg, payload, w, env) : frontShared(arg, payload, undefined, env));

/** A work folder per test: `cwd` with an empty `plan\` folder, and the state folder; `reset` empties both and runs `setup`. */
function mkWork() {
  const root = tempRoot('cc-hook-test-');
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  w.reset = (setup) => {
    rmSync(w.cwd, { recursive: true, force: true });
    rmSync(w.state, { recursive: true, force: true });
    mkdirSync(join(w.cwd, 'plan'), { recursive: true });
    if (setup) setup(w);
  };
  return w;
}
/** One run of `cc-hook.mjs <name>` in a fresh work folder `w` (`setup` makes files in it first) with `payload` on stdin. */
async function viaFront(w, name, payload, { setup } = {}) {
  requireFront();
  w.reset(setup);
  return node(FRONT, [name], JSON.stringify(payload), envFor(w), w.cwd);
}
const summary = (r) => ({ status: r.status, stdout: r.stdout, stderr: r.stderr });
/** The run exited 0 with nothing on stderr and printed `expected` as the one line of JSON the script gives, byte for byte. */
function assertPrints(r, expected, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stderr, '', `${label}: stderr`);
  assert.equal(r.stdout, JSON.stringify(expected), `${label}: stdout`);
}
const hookOutput = (hookEventName, additionalContext) => ({ hookSpecificOutput: { hookEventName, additionalContext } });

// ---- the probe: a copy of the scripts folder whose six hook scripts record their stdin and answer as the test sets ----------
const PROBE_SOURCE = `import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
const config = JSON.parse(readFileSync(process.env.CCHOOK_TEST_PROBE_CONFIG, 'utf8'));
let stdin = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) stdin += chunk;
writeFileSync(process.env.CCHOOK_TEST_PROBE_RECORD, JSON.stringify({ script: basename(fileURLToPath(import.meta.url)), stdin }));
if (config.signal) {
  process.kill(process.pid, config.signal);
  await new Promise((resolve) => setTimeout(resolve, 20000));
}
process.stdout.write(config.stdout);
process.stderr.write(config.stderr);
process.exitCode = config.exit;
`;
// The config the probe reads and the record it writes are files of the run (CCHOOK_TEST_PROBE_CONFIG, CCHOOK_TEST_PROBE_RECORD), so that
// runs of one copy do not meet.
const probeFolders = new Map();
let runNumber = 0;
/** `S` of a copy: scripts\ holds every file of the real scripts folder, with the six hook scripts replaced by the probe; the copy has no references\ folder (row TI removes references\claude-code.md). `label` names the copy: a case that changes the files of its copy has a copy of its own. */
function probeCopy(label = 'shared') {
  requireFront();
  if (!probeFolders.has(label)) {
    const root = tempRoot('cc-hook-probe-');
    const skill = join(root, 'skill');
    const scripts = join(skill, 'scripts');
    mkdirSync(scripts, { recursive: true });
    mkdirSync(join(root, 'runs'));
    for (const name of readdirSync(SCRIPTS)) {
      if (statSync(join(SCRIPTS, name)).isFile()) copyFileSync(join(SCRIPTS, name), join(scripts, name));
    }
    for (const name of HOOKS) writeFileSync(join(scripts, name), PROBE_SOURCE);
    probeFolders.set(label, { root, skill, scripts, runs: join(root, 'runs'), front: join(scripts, 'cc-hook.mjs') });
  }
  return probeFolders.get(label);
}
async function probeNow(arg, payload, answer, extraEnv, label) {
  const p = probeCopy(label);
  const id = (runNumber += 1);
  const configFile = join(p.runs, `${id}-config.json`);
  const recordFile = join(p.runs, `${id}-record.json`);
  writeFileSync(configFile, JSON.stringify({ stdout: '', stderr: '', exit: 0, ...answer }));
  const env = envFor(null, { PLAN_FILE_STATE_DIR: join(p.root, 'state'), CCHOOK_TEST_PROBE_CONFIG: configFile, CCHOOK_TEST_PROBE_RECORD: recordFile });
  if ('PATH' in extraEnv) for (const key of Object.keys(env)) if (/^path$/i.test(key)) delete env[key]; // Windows keeps the name as `Path`
  const r = await node(p.front, arg === undefined ? [] : [arg], asInput(payload), { ...env, ...extraEnv }, p.root);
  const record = existsSync(recordFile) ? JSON.parse(readFileSync(recordFile, 'utf8')) : null;
  return { ...r, ran: record?.script ?? null, received: record ? JSON.parse(record.stdin) : null };
}
const probeShared = once(probeNow);
/** `node <copy>\cc-hook.mjs <arg>` with `payload` (an object, or the raw text) on stdin; `received` is the payload the hook script got, null when it did not run. */
const probe = (arg, payload, answer = {}, extraEnv = {}, label = 'shared') => probeShared(arg, payload, answer, extraEnv, label);
/** The payload `cc-hook.mjs <name>` hands to the hook script; fails when the script did not run or the front script did not exit 0. */
async function through(name, payload) {
  const r = await probe(name, payload);
  assert.equal(r.status, 0, `cc-hook.mjs ${name} exited ${r.status}: ${r.stderr}`);
  assert.equal(r.ran, name, `cc-hook.mjs ${name} ran ${r.ran}`);
  return structuredClone(r.received);
}
/** `through` for each of the six hook scripts at the same time: the payloads they got, in the order of HOOKS. */
const throughAll = (payload) => Promise.all(HOOKS.map((name) => through(name, payload)));

// ============================== S1-S6: the six hook scripts, a Claude Code payload against what they gave at 15b2fef ============

test('S1 plan-file.mjs: the UserPromptSubmit payload of a trial, through cc-hook.mjs, gives the stdout of 15b2fef: the plan of the session made now, no spec beside it, the lines not filled in', async () => {
  const w = mkWork();
  const payload = { ...cc('r1-user-prompt'), cwd: w.cwd };
  const planFile = join(w.cwd, 'plan', payload.session_id.slice(0, 8), 'PLAN.md');
  const text = `Plan of this session: ${planFile} (made now). No spec beside it.\nNot filled in, PLAN.md: lines 1, 4, 10, 12, 14, 15, 16, 20, 24.`;
  assertPrints(await viaFront(w, 'plan-file.mjs', payload), hookOutput('UserPromptSubmit', text), 'plan-file.mjs');
});

test('S2 called-files.mjs: a UserPromptSubmit payload whose prompt is a dispatch of an implementer gives no byte through cc-hook.mjs, and a SubagentStart payload of a trial gives the start text of 15b2fef (agent_type agent-swarm:agent-swarm-lead, and agent-swarm-lead)', async () => {
  const w = mkWork();
  // No trial prompt starts with `agent-swarm: <type>`, so the prompt of the trial line r1-user-prompt is replaced by one that does.
  const prompt = 'agent-swarm: implementer\nPiece: whole — a fixture\nTask: do the thing';
  const ups = { ...cc('r1-user-prompt'), prompt, cwd: w.cwd };
  // the hooks design «After the six pieces», "Lines above that a ruling replaces": called-files.mjs prints no byte at UserPromptSubmit.
  assert.deepEqual(summary(await viaFront(w, 'called-files.mjs', ups)), { status: 0, stdout: '', stderr: '' }, 'called-files.mjs on UserPromptSubmit through cc-hook.mjs');
  // The trial's agent_type `agent-swarm:agent-swarm-lead` is the form of the plugin design's change of called-files.mjs; the form `agent-swarm-lead`
  // (agent_type replaced) is the one the script takes before that change. The transcript of the trial is not on this machine, so line 3 is the command.
  const start = cc('r1-subagent-start');
  for (const agentType of [start.agent_type, 'agent-swarm-lead']) {
    const payload = { ...start, agent_type: agentType, cwd: w.cwd };
    const id8 = payload.agent_id.slice(0, 8);
    const text = [
      `agent-swarm: you are a lead. Your agent id is ${payload.agent_id}. Your note file is lead-${id8}.md, in the folder of the PLAN.md your Piece: line names.`,
      `Your plan: ${join(w.cwd, 'plan', id8, 'PLAN.md')}. The spec of a step is a file SPEC-<id>.md beside it, by the template the plan names.`,
      `The human's last 10 messages: run node "${join(SCRIPTS, 'dump-transcript.cjs')}" --transcript "${payload.transcript_path}" --human --last 10`,
      `The main session's transcript: ${payload.transcript_path}. Give it to dump-transcript.cjs with --transcript.`,
      marksLine(DEFAULTS.check_minutes, DEFAULTS.close_minutes),
    ].join('\n');
    assertPrints(await viaFront(w, 'called-files.mjs', payload), hookOutput('SubagentStart', text), `called-files.mjs on SubagentStart, agent_type ${agentType}`);
  }
});

// The refusal of dispatch-guard.mjs for an Agent call with no Piece: line, as 15b2fef gives it to Claude Code: `Agent` for the tool and CC_TEMPLATE
// (TEMPLATE without its first line) for the template (the hooks design M2).
const PIECE_REFUSAL = 'Blocked by dispatch-guard.mjs: the Agent prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces of the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which work stays with one agent. Then dispatch in its format:\n'
  + 'Piece: <n> of <N> — <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this one shares with them, the pieces that wait and why> | whole — <the plan\'s path, step and piece; what ties the work together>\n'
  + 'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; then what this piece gives him toward it>\n'
  + 'Task: ...\nContext: ...\nAcceptance: ...\nReturn: ...\nDo not: ...';

test('S3 dispatch-guard.mjs: the Agent call of a trial that has no Piece line is refused through cc-hook.mjs with the refusal of 15b2fef for Claude Code: `Agent` for `subagent` and CC_TEMPLATE (TEMPLATE without its first line) for TEMPLATE', async () => {
  const w = mkWork();
  const payload = { ...cc('r1-agent-pre'), cwd: w.cwd };
  const r = await viaFront(w, 'dispatch-guard.mjs', payload);
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stderr, '', 'stderr');
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  const reason = out.permissionDecisionReason;
  assert.match(reason, /^Blocked by dispatch-guard\.mjs: the Agent prompt has no "Piece:" line/);
  assert.doesNotMatch(reason, /^agent-swarm: /m, 'no line of the refusal begins agent-swarm: (CC_TEMPLATE has no first line)');
  assert.doesNotMatch(reason, /subagent/i, 'no subagent in the Claude Code refusal');
  assert.equal(reason, PIECE_REFUSAL, 'the refusal of 15b2fef');
  assertPrints(r, denyOf(PIECE_REFUSAL), 'dispatch-guard.mjs');
});

test('S4 plan-dispatch.mjs: the Agent call of a trial, in a folder whose plan has no filled Steps row, is refused through cc-hook.mjs with the refusal of 15b2fef', async () => {
  const w = mkWork();
  const payload = { ...cc('r1-agent-pre'), cwd: w.cwd };
  const id8 = payload.session_id.slice(0, 8);
  const setup = (work) => {
    mkdirSync(join(work.cwd, 'plan', id8), { recursive: true });
    writeFileSync(join(work.cwd, 'plan', id8, 'PLAN.md'), '# A plan with no steps\n');
  };
  const reason = `Blocked by plan-dispatch.mjs: ${join(w.cwd, 'plan', id8, 'PLAN.md')}: the Steps table has no filled row. Write the steps, then send this call again.`;
  assertPrints(await viaFront(w, 'plan-dispatch.mjs', payload, { setup }), denyOf(reason), 'plan-dispatch.mjs');
});

/** The PostToolUse payload of a write and of an edit of a plan file, from the trial line t1-write-post-in-agent without its agent_id and agent_type. */
function planFileCalls(w, text) {
  const base = omit(cc('t1-write-post-in-agent'), ['agent_id', 'agent_type']);
  const id8 = base.session_id.slice(0, 8);
  const file = join(w.cwd, 'plan', id8, 'PLAN.md');
  const setup = (work) => {
    mkdirSync(join(work.cwd, 'plan', id8), { recursive: true });
    writeFileSync(join(work.cwd, 'plan', id8, 'PLAN.md'), text);
  };
  const write = {
    ...base, cwd: w.cwd, tool_input: { file_path: file, content: text }, tool_response: { ...base.tool_response, filePath: file, content: text },
  };
  const edit = {
    ...base, cwd: w.cwd, tool_name: 'Edit', tool_input: { file_path: file, old_string: 'x', new_string: 'y', replace_all: false },
    tool_response: { filePath: file, oldString: 'x', newString: 'y', structuredPatch: [], userModified: false, replaceAll: false },
  };
  return { setup, calls: [write, edit] };
}

test('S5 plan-write.mjs: a Write and an Edit of a plan file, through cc-hook.mjs, give the stdout of 15b2fef', async () => {
  const w = mkWork();
  // No trial line writes a plan file (the trial's Write is a child.txt): the file_path and the content of the trial's Write line are replaced.
  const { setup, calls } = planFileCalls(w, '# Work\n\nA line that holds a time: 12:30.\n');
  const text = 'plan-write.mjs (the write went as written):\nPLAN.md: a date or a time in 1 line(s): 3. A line says what holds now, not when it was said or done.';
  for (const payload of calls) assertPrints(await viaFront(w, 'plan-write.mjs', payload, { setup }), hookOutput('PostToolUse', text), `plan-write.mjs, ${payload.tool_name}`);
});

test('S6 scope-words-guard.mjs: a Write and an Edit of a plan file with scope words, through cc-hook.mjs, give the stdout of 15b2fef', async () => {
  const w = mkWork();
  // The same replaced fields as in S5, with a text that holds the words `only` and `all`.
  const { setup, calls } = planFileCalls(w, '# Work\n\nOnly root can do it, and all of the files were read.\n');
  const text = 'scope words: PLAN.md has 1 line(s) with a word that claims a check you did not make: line 3 (only, all). Write those lines again as what holds and where it was seen: "root can do it", not "only root can do it"; the count or the named items in place of "every" and "each"; what was tried in place of "never" and "cannot".';
  for (const payload of calls) assertPrints(await viaFront(w, 'scope-words-guard.mjs', payload, { setup }), hookOutput('PostToolUse', text), `scope-words-guard.mjs, ${payload.tool_name}`);
});

// ============================== C1-C10: each change of the payload ==============================================================

test('C1 tool_name Agent becomes subagent, for each of the six hook scripts', async () => {
  const payload = cc('r1-agent-pre');
  assert.equal(payload.tool_name, 'Agent');
  (await throughAll(payload)).forEach((got, i) => assert.equal(got.tool_name, 'subagent', HOOKS[i]));
});

test('C2 the alias Task becomes subagent too, and its tool_input stays as it came: no reasoning_effort and no provider is added', async () => {
  const payload = { ...cc('t1-agent-pre'), tool_name: 'Task' };
  payload.tool_input = { ...payload.tool_input, effort: 'xhigh' };
  for (const name of ['dispatch-guard.mjs', 'plan-dispatch.mjs']) {
    const got = await through(name, payload);
    assert.equal(got.tool_name, 'subagent', name);
    assert.deepEqual(got.tool_input, payload.tool_input, `${name}: tool_input of a Task call`);
    assert.equal('reasoning_effort' in got.tool_input, false, `${name}: reasoning_effort of a Task call`);
    assert.equal('provider' in got.tool_input, false, `${name}: provider of a Task call`);
  }
});

test('C3 a tool name other than Agent and Task stays as it is, and so does its tool_input', async () => {
  const calls = [
    cc('t3-sendmessage-pre'), cc('t3-bash-pre-in-agent'), cc('t1-write-post-in-agent'),
    { ...cc('t1-write-post-in-agent'), tool_name: 'Edit' }, { ...cc('r1-agent-pre'), tool_name: 'Skill', tool_input: { skill: 'agent-swarm' } },
    { ...cc('r1-agent-pre'), tool_name: 'ToolSearch', tool_input: { query: 'select:Read', max_results: 3 } },
  ];
  await Promise.all(calls.map(async (payload) => {
    const got = await through('plan-write.mjs', payload);
    assert.equal(got.tool_name, payload.tool_name, payload.tool_name);
    assert.deepEqual(got.tool_input, payload.tool_input, `${payload.tool_name}: tool_input`);
  }));
});

test('C4 with no agent_id, session_id becomes session-<session_id>, for each of the six hook scripts', async () => {
  await Promise.all(['r1-user-prompt', 'r1-agent-pre'].map(async (name) => {
    const payload = cc(name);
    assert.equal(payload.agent_id, undefined);
    (await throughAll(payload)).forEach((got, i) => assert.equal(got.session_id, `session-${payload.session_id}`, `${name} to ${HOOKS[i]}`));
  }));
});

test('C5 with an agent_id, session_id becomes that agent_id, also when the payload has no session_id', async () => {
  const noSession = omit(cc('t2-agent-pre-in-agent'), ['session_id']);
  await Promise.all([
    ...['t2-agent-pre-in-agent', 't1-write-post-in-agent', 'r1-subagent-start'].map(async (name) => {
      const payload = cc(name);
      assert.ok(payload.agent_id && payload.session_id !== payload.agent_id, name);
      (await throughAll(payload)).forEach((got, i) => assert.equal(got.session_id, payload.agent_id, `${name} to ${HOOKS[i]}`));
    }),
    (async () => assert.equal((await through('plan-dispatch.mjs', noSession)).session_id, noSession.agent_id, 'no session_id'))(),
  ]);
});

test('C6 in an Agent call, tool_input.effort stays as it came and no reasoning_effort is written beside it, with an effort and with none', async () => {
  // The trial's top-level effort object says `low`; the tool_input's effort is another value, so a reading from the object fails here.
  const withEffort = cc('t1-agent-pre');
  assert.equal(withEffort.effort.level, 'low');
  withEffort.tool_input.effort = 'xhigh';
  const got = (await through('dispatch-guard.mjs', withEffort)).tool_input;
  assert.equal('reasoning_effort' in got, false, 'no reasoning_effort beside the effort');
  assert.equal(got.effort, 'xhigh', 'effort stays as it came');
  const without = cc('r1-agent-pre');
  assert.equal(without.effort.level, 'medium');
  assert.equal(without.tool_input.effort, undefined);
  assert.equal('effort' in (await through('dispatch-guard.mjs', without)).tool_input, false, 'no effort in tool_input, none appears');
  assert.equal('reasoning_effort' in (await through('dispatch-guard.mjs', without)).tool_input, false, 'no effort in tool_input, no reasoning_effort');
});

test('C7 in an Agent call, no provider is written when the key is absent, and a provider the call holds stays as it is', async () => {
  const absent = cc('t1-agent-pre');
  assert.equal('provider' in absent.tool_input, false);
  assert.equal('provider' in (await through('dispatch-guard.mjs', absent)).tool_input, false);
  const present = cc('t1-agent-pre');
  present.tool_input.provider = 'a-provider';
  assert.equal((await through('dispatch-guard.mjs', present)).tool_input.provider, 'a-provider');
});

test('C8 in an Agent call, model and prompt stay as they are, and a missing model stays missing', async () => {
  const payload = cc('t1-agent-pre');
  payload.tool_input.model = 'claude-sonnet-5-5';
  payload.tool_input.prompt = 'agent-swarm: helper\r\nPiece: whole — 桌面 "quoted" \\ back\nTask: line\n\n';
  const got = (await through('dispatch-guard.mjs', payload)).tool_input;
  assert.equal(got.model, 'claude-sonnet-5-5');
  assert.equal(got.prompt, payload.tool_input.prompt);
  assert.equal('model' in (await through('dispatch-guard.mjs', cc('r1-agent-pre'))).tool_input, false, 'no model in, no model out');
});

test('C9 a field the interface does not name stays as it is: top-level fields, the whole tool_input of an Agent call and of another call; `translate` adds no top-level field, no harness among them', async () => {
  // the payloads of the trials carry no `harness` of their own, and `translate` writes none.
  const named = ['session_id', 'tool_name', 'tool_input', 'agent_id'];
  await Promise.all(['t3-agent-pre', 't2-agent-pre-in-agent', 'r1-agent-post'].map(async (name) => {
    const payload = cc(name);
    assert.equal('harness' in payload, false, `${name}: the trial payload has no harness`);
    const got = await through('plan-dispatch.mjs', payload);
    assert.equal('harness' in got, false, `${name}: harness`);
    assert.deepEqual(omit(got, named), omit(payload, named), `${name}: top-level fields`);
    assert.deepEqual(got.tool_input, payload.tool_input, `${name}: tool_input is the call's own`);
  }));
  await Promise.all(['t1-write-post-in-agent', 't3-sendmessage-pre', 't3-bash-pre-in-agent'].map(async (name) => {
    const payload = cc(name);
    assert.equal('harness' in payload, false, `${name}: the trial payload has no harness`);
    const got = await through('plan-write.mjs', payload);
    assert.equal('harness' in got, false, `${name}: harness`);
    assert.deepEqual(omit(got, named), omit(payload, named), `${name}: top-level fields`);
    assert.deepEqual(got.tool_input, payload.tool_input, `${name}: tool_input is the call's own`);
  }));
});

test('C10 a payload with no agent_id and no session_id text keeps its session_id as it came', async () => {
  const noKey = omit(cc('r1-user-prompt'), ['session_id']);
  const got = await through('plan-file.mjs', noKey);
  assert.equal('session_id' in got, false, 'absent stays absent');
  const nullId = { ...cc('r1-user-prompt'), session_id: null };
  assert.equal((await through('plan-file.mjs', nullId)).session_id, null, 'null stays null');
});

// ============================== H1-H2: what the front script hands on ===========================================================

test('H1 stdout, stderr and the exit code of the hook script come back unchanged: the bytes, an exit code other than 0 and 1, and nothing added', async () => {
  const payload = cc('r1-user-prompt');
  const answers = [
    { stdout: 'line one\nline two 桌面, no line break at the end', stderr: 'warn: x\n', exit: 3 },
    { stdout: 'a\r\nb\r\n\r\n', stderr: '', exit: 2 },
    { stdout: '', stderr: 'only an error line, no line break', exit: 0 },
    { stdout: '', stderr: '', exit: 0 },
  ];
  await Promise.all(answers.map(async (answer) => {
    const r = await probe('plan-file.mjs', payload, answer);
    assert.equal(r.ran, 'plan-file.mjs');
    assert.deepEqual(summary(r), { status: answer.exit, stdout: answer.stdout, stderr: answer.stderr }, JSON.stringify(answer));
  }));
});

test('H2 a file name runs the file of that name in the folder of cc-hook.mjs, one per name, with the payload on stdin', async () => {
  const payload = cc('r1-user-prompt');
  await Promise.all(HOOKS.map(async (name) => {
    const r = await probe(name, payload);
    assert.equal(r.status, 0, name);
    assert.equal(r.ran, name, `cc-hook.mjs ${name} ran ${r.ran}`);
    assert.equal(r.received.hook_event_name, 'UserPromptSubmit', name);
    assert.equal(r.received.prompt, payload.prompt, `${name}: the prompt came through`);
  }));
});

// ============================== L1, X1-X3: a large payload; a script that ends by a signal or does not start ===================

/** A text of exactly `length` characters in which every stretch differs, so that a payload cut short or a part repeated shows. */
function longText(length) {
  let text = '';
  for (let i = 0; text.length < length; i++) text += `line ${i} of the text, 桌面 \\ "q"\n`;
  return text.slice(0, length);
}

test('L1 a Write payload with 200,000 characters in tool_input.content, and one with 1,000,000, reach each of the six hook scripts whole, with the exit code the script gave', async () => {
  await Promise.all([200000, 1000000].map(async (length) => {
    const content = longText(length);
    const payload = cc('t1-write-post-in-agent');
    payload.tool_input = { ...payload.tool_input, content };
    payload.tool_response = { ...payload.tool_response, content };
    await Promise.all(HOOKS.map(async (name) => {
      const r = await probe(name, payload, { stdout: 'an answer', stderr: 'a warning', exit: 3 });
      const label = `${name}, ${length} characters`;
      assert.equal(r.ran, name, `${label}: ran ${r.ran}; the front script exited ${r.status}: ${r.stderr.slice(0, 200)}`);
      assert.equal(r.received.tool_input.content.length, length, `${label}: length of tool_input.content`);
      assert.ok(r.received.tool_input.content === content, `${label}: tool_input.content differs from the one sent`);
      assert.ok(r.received.tool_response.content === content, `${label}: tool_response.content differs from the one sent`);
      assert.equal(r.received.tool_input.file_path, payload.tool_input.file_path, `${label}: file_path`);
      assert.deepEqual(summary(r), { status: 3, stdout: 'an answer', stderr: 'a warning' }, label);
    }));
  }));
});

test('X1 a hook script that ends by a signal gives exit code 1', async () => {
  const payload = cc('r1-user-prompt');
  const control = await probe('plan-file.mjs', payload, { exit: 3 });
  assert.equal(control.status, 3, 'control: the same script, ending by itself with exit code 3');
  await Promise.all(['SIGKILL', 'SIGTERM'].map(async (signal) => {
    const r = await probe('plan-file.mjs', payload, { signal, exit: 3 });
    assert.equal(r.ran, 'plan-file.mjs', `${signal}: the script ran`);
    assert.equal(r.status, 1, `${signal}: exit code of the front script`);
  }));
});

test('X2 a hook script whose file is missing from the folder of cc-hook.mjs: exit code 1 and no stdout', async () => {
  const p = probeCopy('missing');
  const file = join(p.scripts, 'plan-file.mjs');
  renameSync(file, `${file}.off`);
  try {
    const r = await probe('plan-file.mjs', cc('r1-user-prompt'), { stdout: 'an answer', exit: 0 }, {}, 'missing');
    assert.equal(r.ran, null, 'no script ran');
    assert.equal(r.status, 1, 'exit code');
    assert.equal(r.stdout, '', 'stdout');
  } finally {
    renameSync(`${file}.off`, file);
  }
  assert.equal((await probe('plan-file.mjs', cc('r1-user-prompt'), { exit: 3 }, {}, 'missing')).status, 3, 'control: the file back in its place');
});

test('X3 with a PATH that holds no node: the exit code is the script\'s when the script ran, and 1 when it could not start', async () => {
  const noNode = tempRoot('cc-hook-nonode-');
  const r = await probe('plan-file.mjs', cc('r1-user-prompt'), { exit: 3 }, { PATH: noNode });
  if (r.ran) {
    assert.equal(r.status, 3, 'the script ran: its exit code');
  } else {
    assert.equal(r.status, 1, 'the script did not start: exit code of the front script');
    assert.equal(r.stdout, '', 'the script did not start: stdout');
  }
});

// ============================== E1-E2: the error case ===========================================================================

const oneLine = (text) => text.endsWith('\n') ? text.slice(0, -1) : text;
function assertError(r, label) {
  assert.equal(r.status, 1, `${label}: exit code`);
  assert.equal(r.stdout, '', `${label}: stdout`);
  assert.ok(oneLine(r.stderr) !== '' && !oneLine(r.stderr).includes('\n'), `${label}: stderr is one line, got ${JSON.stringify(r.stderr)}`);
}

test('E1 an argument that is none of the eight, or no argument: one line on stderr, exit code 1, no stdout, and no hook script runs', async () => {
  const control = await probe('plan-file.mjs', cc('r1-user-prompt'));
  assert.equal(control.status, 0, 'control: a file name of the six');
  assert.equal(control.ran, 'plan-file.mjs', 'control: the script ran');
  const sessionStart = cc('t1-session-start');
  await Promise.all(['plan-make.mjs', 'plan-lib.mjs', 'dispatch-guard', 'agent_type', '--help', '../scripts/plan-file.mjs', 'nothing', '', undefined].map(async (arg) => {
    const r = await probe(arg, sessionStart);
    assertError(r, `argument ${JSON.stringify(arg)}`);
    assert.equal(r.ran, null, `argument ${JSON.stringify(arg)}: a script ran (${r.ran})`);
  }));
});

test('E2 a payload that is no JSON object, with a file name, `agent-type` or `map`: one line on stderr, exit code 1, no stdout, and no hook script runs', async () => {
  const sessionStart = cc('t1-session-start');
  const controlFile = await probe('plan-file.mjs', sessionStart);
  assert.equal(controlFile.status, 0, 'control: a payload of an object, a file name');
  assert.equal(controlFile.ran, 'plan-file.mjs');
  assert.equal((await front('map', sessionStart)).status, 0, 'control: a payload of an object, map');
  assert.equal((await front('agent-type', cc('r1-agent-pre'))).status, 0, 'control: a payload of an object, agent-type');
  const bad = ['not json {', '', '   \n', '{"session_id":', '[]', '[{"session_id":"a"}]', 'null', '42', '"text"', 'true'];
  await Promise.all(bad.map(async (text) => {
    const label = JSON.stringify(text);
    const file = await probe('plan-file.mjs', text);
    assertError(file, `plan-file.mjs, payload ${label}`);
    assert.equal(file.ran, null, `plan-file.mjs, payload ${label}: the script ran`);
    assertError(await front('agent-type', text), `agent-type, payload ${label}`);
    assertError(await front('map', text), `map, payload ${label}`);
  }));
});

// ============================== A1-A8: agent-type ===============================================================================
// Row TI (the hooks design «After the six pieces» :741; the text design row TI and T3): `agent-type` takes the type of an `Agent` call from its
// `subagent_type` alone, and the reading of the prompt's first line `agent-swarm: <type>` leaves. What `agent-type` does with a call whose
// `subagent_type` is one of the seven (the model, the effort, the caller line) is held by B1-B16 below; the helpers `typed`, `run`, `assertAllow`
// and `allOptions` are theirs, declared further down the file and used when a test runs.

/** The PreToolUse payload of the trial line r1-agent-pre with `prompt` (and the `extra` tool_input fields) in its tool_input. */
function dispatchPayload(prompt, extra = {}) {
  const payload = cc('r1-agent-pre');
  payload.tool_input = { ...payload.tool_input, prompt, ...extra };
  return payload;
}
const REST = '\nPiece: whole — a fixture\nTask: do the thing';
const ONLY_LEAD_MODEL = { lead_model: 'sonnet' };

test('A1 agent-type: the first line of the prompt is not read: the Agent call of a trial whose prompt starts `agent-swarm: lead` and whose subagent_type is general-purpose gets no byte, with the options set; the same call with subagent_type agent-swarm:agent-swarm-lead gets the answer', async () => {
  const payload = cc('r1-agent-pre');
  assert.equal(payload.tool_input.subagent_type, 'general-purpose');
  assert.match(payload.tool_input.prompt, /^agent-swarm: lead\n/);
  assertNoByte(await run('agent-type', payload, { options: ONLY_LEAD_MODEL }), 'general-purpose, first line agent-swarm: lead');
  // A call with more fields (model, effort, run_in_background, a name) and the first line of another type: no byte either.
  const rich = cc('t3-agent-pre');
  rich.tool_input.prompt = `agent-swarm: helper${REST}`;
  assert.equal(rich.tool_input.subagent_type, 'general-purpose');
  assertNoByte(await run('agent-type', rich, { options: allOptions() }), 'general-purpose, first line agent-swarm: helper, the 14 options set');
  // control: the type is the call's own
  const typedCall = { ...payload, tool_input: { ...payload.tool_input, subagent_type: 'agent-swarm:agent-swarm-lead' } };
  assertAllow(await run('agent-type', typedCall, { options: ONLY_LEAD_MODEL }), typedCall, { model: 'sonnet' }, undefined, 'control: subagent_type agent-swarm:agent-swarm-lead');
});

test('A2 agent-type: the type is the call\'s subagent_type: for each of the seven types, a call whose prompt starts with the line of another type gets its own type\'s model and effort, and its subagent_type stays as the call has it', async () => {
  const options = allOptions();
  await Promise.all([...TYPES.entries()].map(async ([i, type]) => {
    const other = TYPES[(i + 1) % TYPES.length];
    const payload = typed(type, { prompt: `agent-swarm: ${other}${REST}` });
    assertAllow(await run('agent-type', payload, { options }), payload, { model: SET_MODEL[type], effort: SET_EFFORT[type] }, undefined, `${type}, first line ${other}`);
  }));
});

// The first lines the old reading took (spaces around the colon, any case, `test writer`, text after the type, blank lines before it, a marker
// on a later line) and some it did not take (a word that is no type).
const FIRST_LINES = [
  'agent-swarm: lead extra', 'Agent-Swarm : Test Writer', 'agent-swarm: test_writer', 'agent-swarm: testwriter', 'agent-swarm: trial investigator',
  '  agent-swarm: reviewer', 'AGENT-SWARM:IMPLEMENTER', 'agent-swarm  :  designer', 'agent-swarm: Helper.', 'agent-swarm: trial lead extra',
  '\n\nagent-swarm: reviewer', 'agent-swarm: lead\r', 'agent-swarm: leader', 'agent-swarm: trial main', 'agent-swarm: lead2',
  'Piece: whole — a fixture\nagent-swarm: lead',
];
test('A3 agent-type reads no first line: a prompt that starts with any of 16 first lines, with a subagent_type that is none of the seven or none at all, gets no byte, with the 14 options set apart; control: a subagent_type of the lead\'s agent gets the answer under the same options', async () => {
  const options = allOptions();
  await Promise.all(FIRST_LINES.map(async (first) => {
    for (const subagentType of ['general-purpose', undefined]) {
      const payload = dispatchPayload(`${first}${REST}`, { subagent_type: subagentType });
      assert.equal('subagent_type' in JSON.parse(JSON.stringify(payload.tool_input)), subagentType !== undefined, 'the fixture: subagent_type absent for undefined');
      assertNoByte(await run('agent-type', payload, { options }), `first line ${JSON.stringify(first)}, subagent_type ${subagentType}`);
    }
  }));
  const control = typed('lead', { prompt: `agent-swarm: lead${REST}` });
  assert.notEqual((await run('agent-type', control, { options })).stdout, '', 'control: the same options and the lead\'s agent give an answer');
});

test('A6 agent-type never changes subagent_type: a call whose subagent_type is the agent of a type, with nothing to change and the line of another type first in its prompt, gets no byte', async () => {
  await Promise.all([...TYPES.entries()].map(async ([i, type]) => {
    const other = TYPES[(i + 1) % TYPES.length];
    assertNoByte(await run('agent-type', typed(type, { prompt: `agent-swarm: ${other}${REST}` })), `${type}, first line ${other}`);
  }));
  const caller = typed('implementer', { prompt: `agent-swarm: helper${REST}` }, BY_AGENT);
  const r = await run('agent-type', caller);
  const out = jsonOut(r, 'control: a call by an agent has the caller line to add').hookSpecificOutput;
  assert.equal(out.updatedInput.subagent_type, 'agent-swarm:agent-swarm-implementer', 'subagent_type is the call\'s own');
});

test('A7 agent-type prints no byte for an event other than PreToolUse, and the same call as a PreToolUse gets the answer', async () => {
  const pre = typed('lead');
  assertAllow(await run('agent-type', pre, { options: ONLY_LEAD_MODEL }), pre, { model: 'sonnet' }, undefined, 'control: PreToolUse');
  for (const event of ['PostToolUse', 'UserPromptSubmit', 'SubagentStart', 'SessionStart', 'Stop']) {
    assertNoByte(await run('agent-type', { ...pre, hook_event_name: event }, { options: ONLY_LEAD_MODEL }), event);
  }
  const post = { ...cc('r1-agent-post') };
  post.tool_input = { ...post.tool_input, subagent_type: 'agent-swarm:agent-swarm-lead' };
  assertNoByte(await run('agent-type', post, { options: ONLY_LEAD_MODEL }), 'the PostToolUse payload of a trial, with the lead\'s subagent_type');
});

test('A7t agent-type prints no byte for a tool other than Agent and Task, and the alias Task gets the answer', async () => {
  const pre = typed('lead');
  const task = { ...pre, tool_name: 'Task' };
  assertAllow(await run('agent-type', task, { options: ONLY_LEAD_MODEL }), task, { model: 'sonnet' }, undefined, 'Task');
  for (const tool of ['Bash', 'SendMessage', 'Skill', 'Write', 'subagent']) {
    assertNoByte(await run('agent-type', { ...pre, tool_name: tool }, { options: ONLY_LEAD_MODEL }), tool);
  }
});

test('A8 agent-type: an Agent call made inside a called agent (the payload has agent_id and agent_type) gets the answer with the caller line: its prompt, a blank line, `Your caller\'s agent id: <agent_id>.`, and nothing else changed', async () => {
  const fixture = cc('t2-agent-pre-in-agent');
  assert.ok(fixture.agent_id && fixture.agent_type);
  assert.match(fixture.tool_input.prompt, /^agent-swarm: helper/);
  // The trial line names its agent `agent-swarm-helper`; the form of the plugin is `agent-swarm:agent-swarm-helper` (M2's regular expression).
  const payload = { ...fixture, tool_input: { ...fixture.tool_input, subagent_type: 'agent-swarm:agent-swarm-helper' } };
  assertAllow(await run('agent-type', payload), payload, { prompt: `${payload.tool_input.prompt}\n\n${callerLine(payload.agent_id)}` }, undefined, 'a call by the agent of the trial');
});

// ============================== M0-M2: map ======================================================================================
// Row TI (the hooks design «After the six pieces» :741; the text design row TI): `S\references\claude-code.md` is removed; `map` keeps its
// `systemMessage` of the settings' problems (M3-M8, below) and gives no `additionalContext`, so with no problem it prints no byte.

// What `map` prints after row TI: the spec (:741) says `map` "keeps its `systemMessage` of the settings' problems and gives no `additionalContext`"; the
// caller's ruling after the implementer's run fixes the print: no problem, exit 0 and no byte; a problem,
// `{"systemMessage": "<the problems' line>"}` and no `hookSpecificOutput`; a payload with an agent_id, no byte.

test('M0 the skill has no references/claude-code.md: row TI removes it', async () => {
  assert.ok(existsSync(join(SKILL_DIR, 'references')), 'control: the skill has a references folder');
  assert.ok(existsSync(join(SKILL_DIR, 'references', 'called.md')), 'control: the lookup finds a file of that folder');
  assert.equal(existsSync(join(SKILL_DIR, 'references', 'claude-code.md')), false);
});

test('M1 map: a SessionStart payload with no problem in the settings gets no byte, for each of the sources startup, resume, clear and compact, also in a copy of the scripts folder that has no references folder; with a problem the same payload prints a systemMessage', async () => {
  const p = probeCopy();
  assert.equal(existsSync(join(p.skill, 'references')), false, 'the copy has no references folder');
  await Promise.all([
    ['the repository', (payload) => front('map', payload)],
    ['a copy of the scripts folder', (payload) => node(p.front, ['map'], JSON.stringify(payload), envFor(null), p.root)],
  ].flatMap(([label, run1]) => ['startup', 'resume', 'clear', 'compact'].map(async (source) => {
    assertNoByte(await run1({ ...cc('t1-session-start'), source }), `${label}, source ${source}`);
  })));
  const control = jsonOut(await run('map', cc('t1-session-start'), { options: { lead_model: 'gpt-4' } }), 'control: a problem');
  assert.equal(typeof control.systemMessage, 'string', 'control: the problem is printed');
});

test('M2 map prints no line for an event other than SessionStart, with exit code 0', async () => {
  const control = await run('map', cc('t1-session-start'), { options: { lead_model: 'gpt-4' } });
  assert.equal(control.status, 0);
  assert.notEqual(control.stdout, '', 'control: SessionStart with a problem prints');
  for (const name of ['r1-user-prompt', 'r1-agent-pre', 'r1-subagent-start', 'r1-agent-post', 't1-write-post-in-agent']) {
    const r = await front('map', cc(name));
    assert.equal(r.status, 0, `${name}: exit ${r.status}: ${r.stderr}`);
    assert.equal(r.stdout, '', `${name}: stdout`);
  }
});

// <<<HD-TESTS-BEGIN (rebuilt by the test writer's script: do not edit by hand between the markers; rows HG and TI changed N1, N2, M3, M4 and D1 here by hand and added N4-N6, by a test writer: a rebuild by that script would take them out; ruling D1 of the fix round added D2-D6 and their helpers here by hand, by a test writer)
// ============================== HD: the new arguments, the settings of a type, the rows of hooks.json =============================
// Row HD of the hooks design ("Cut into pieces") and of the settings design ("The cut"): `cc-hook.mjs` routes the five new arguments
// (timer, timer-start, timer-stop, moments, reload), `translate` adds no `harness`, the timer's arguments pass the reader's marks,
// `agent-type` puts the user's model and effort into the call, `map` shows the settings problems, and hooks.json holds the rows of
// shared part 3.
//   W1-W3    no harness in `translate`, the error line, the rows of hooks.json
//   T1-T7    the timer's three arguments against a stand-in of cc-timer.mjs that records its calls (a plugin-shaped copy of the scripts folder)
//   B1-B16   `agent-type`: the model and the effort of a type, the lines of additionalContext, the deny, the caller's line
//   N1-N3    `moments`;  R1-R4  `reload` (the stand-in's readParent);  RE1  `reload` with cc-timer.mjs's own readParent;  M3-M8  `map`
//   D1       the foreign names in the texts the arguments print (`foreignHits`), `map`'s text left out
//   D2-D6    ruling D1 of the fix round: two problems in one deny, the join of reload's two texts, an effort equal to the set one, the prints of timer and timer-stop, exit 0 of moments and reload on an error
// The texts are the words of the hooks design and the settings design, copied into SPEC by a script, not typed. A case of this block runs in an
// environment of its own (`ccEnv`): no CLAUDE_PLUGIN_OPTION_*, CLAUDE_CONFIG_DIR, CLAUDECODE, CLAUDE_PLUGIN_DATA or CLAUDE_PLUGIN_ROOT of the
// machine reaches the script, and CLAUDE_CONFIG_DIR is a folder of the case's own.

// The words of the two spec files, copied by a script (the test writer's extract script), not typed; the comment names the line of each.
const SPEC = Object.freeze({
  CALLER_LINE: "Your caller's agent id: <caller>.", // the hooks design
  CC_RELOAD: "agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan> and, beside it, <specs>. Where the summary above differs from them, they hold.", // the spec of the texts after a compaction, text 1
  CC_RELOAD_NO_SPEC: "agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan>; no spec stands beside it. Where the summary above differs from them, they hold.", // the same spec, text 1 with no spec file beside the plan
  CC_RELOAD_AGENT: "agent-swarm: this compaction dropped the text of the skill agent-swarm that your agent file loaded at your start. Load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.", // the hooks design
  // <<<SPEC1-TEXTS (written by a script from texts.json beside SPEC-1.md; SPEC-1.md of the compaction step; the lines between the markers are the script's)
  CC_SUMMARY: "Do not carry rules into this summary. CLAUDE.md, the memory index, the skill text and the hook texts are loaded again in full after this compaction, and the plan and the specs stay on disk. A copy of a rule here would be a second, shorter version of it. So, in all sections of the summary:\n- Write no list of rules, constraints, standing constraints or preferences, and no line that restates, shortens or explains a rule of CLAUDE.md, the memory index, a skill, a hook text, the plan or a spec.\n- Do not copy the plan or the specs. When the session has a filled-in plan, the session reads the plan and its specs again after this compaction, and they win over the summary. So sections 1 to 5 and 7 to 9 leave out what those files hold: the request, a requirement, a method, a bar, an open item, a piece and its state, a list item of a RETURN, the result of a check. Section 1 gives the paths of the plan and the specs, once, and says that they hold the rest. These sections then hold what the files do not: a result, a decision or a state that came after the last write of its file, with the name of the file it has to go into; a proposal or a question made in chat and not answered; an act in progress. A report, a diff, a table of numbers or a run's output that stands in a file is given by its path and what it answers, without its content. A fact is written in one section, not in two.\n- Section 6 (All user messages) is not a full list. The plan and the specs hold the user's requests, as words or as a [seq]. List there a message that the plan and the specs do not hold and that open work still depends on: an answer, a rejection, or a limit that is not written into them yet. Give it as the user's own words, uncut; that is also how a constraint typed in chat is preserved, and it is not turned into a rule. Leave out go-aheads and questions that were answered. When no message is left, write \"none\". When the session has no filled-in plan, list all user messages, word for word.\n- What the session chose itself (a flag, a workaround, an order of work) is written as what was done and why, not as something to keep doing.\n- When an earlier summary in this conversation holds such a list, leave the list out.",
  CC_SUMMARY_AGENT: "You are an agent that another session called. After this compaction, CLAUDE.md, the memory index and the prompt the calling session sent you are put back word for word, and your agent file was not part of what is compacted. A copy here would be a second, shorter version of them. So, in all sections of the summary:\n- Write no list of rules, constraints, standing constraints or preferences, and no line that restates, shortens or explains a rule of CLAUDE.md, the memory index, a skill, a hook text or your agent file.\n- Do not copy, restate or shorten the prompt: its task, context, acceptance, return form and limits come back with it. Section 1 says that the prompt is put back after this compaction, and no more about it.\n- A plan or a spec that the prompt names belongs to the calling session. Do not write that it has to be read again, or that it holds the rest of your work. A plan is yours when your start text gives it on a line that begins \"Your plan:\". Then section 1 gives its path as the plan to read again, and the summary leaves out what that plan and its specs hold.\n- Section 6 (All user messages): the messages the calling session sent after the prompt are not put back. Copy word for word, uncut, each one that is still open: an answer, a changed task, a finding, a limit. When it stands in an earlier summary, copy it from there. Leave out the ones that are dealt with. When no message is left, write \"none\".\n- The other sections hold your work: which items are done and which are not, what you found with its source, the files you wrote with their paths, the act in progress, the next step. A report, a diff, a table of numbers or a run's output that stands in a file is given by its path and what it answers, without its content. A fact is written in one section, not in two.\n- What you chose yourself (a flag, a workaround, an order of work) is written as what was done and why, not as something to keep doing.\n- When an earlier summary in this conversation holds a list of rules or a copy of the prompt, leave it out.",
  CC_PROMPT_LOST: "agent-swarm: this compaction dropped the prompt the calling session sent you, and it could not be put back. Before your next act, read it: it is the first user message in <log>. When that log holds no such message, ask the calling session for the prompt.",
  // SPEC1-TEXTS>>>
  CC_MOMENTS: "Who does the work. You will want to do the work yourself, and your context runs out: what you read and run stays in it until a compaction drops it. The skill agent-swarm (the Skill tool, agent-swarm:agent-swarm) decides what goes to an agent and how. Load it at these moments, and before your next call write the plan by its sections 1 to 6:\n\n- At the start of a task (a change, a question, a search, an audit, a review), you cannot list the tool calls that finish it. When you can, list them in the todo list.\n- Work you kept needs a call you did not list.\n- A search or a listing returns items that each need reading, a judgment or an edit.\n- Code is to be written beyond a few edits in files you already have open.\n- An approach must trade off two or more of: API contract, storage, failure handling, concurrency, security.\n- A result your checks cannot prove, where a wrong one is costly or hard to undo.\n\n\"I can do it\" and \"it fits my context\" do not skip a moment.", // the hooks design
  MARKS_TEXT: "The timer's check comes at <think> minutes of an agent's run, and its close at <close> minutes. The user changes the two with the settings check_minutes and close_minutes (TUNING.md). The newest line of this kind is the one that holds.", // the hooks design (the span between the backticks, copied by the test writer's extract script)
  MODEL_LINE: "agent-swarm settings: this <type> agent runs on <set model>, the user's setting <key>, not on <named model> as the call named.", // the hooks design
  EFFORT_LINE: "agent-swarm settings: this <type> agent runs at effort <set effort>, the most the user's setting <key> allows, not at <named effort> as the call named.", // the hooks design
  MODEL_LINE_EXAMPLE: "agent-swarm settings: this lead agent runs on sonnet, the user's setting lead_model, not on opus as the call named.", // the settings design
  EFFORT_LINE_EXAMPLE: "agent-swarm settings: this lead agent runs at effort medium, the most the user's setting lead_effort allows, not at high as the call named.", // the hooks design
  MARK_PROBLEM: "agent-swarm settings: close_minutes = \"ten\" is not a number of minutes above 0, so the timer uses check 30, close 60 minutes. Fix: claude plugin configure agent-swarm@x --values-stdin, or /plugin configure agent-swarm; see TUNING.md", // the settings design
  PROBLEM_LINE: "agent-swarm settings: <what>. Fix: <fix>", // the settings design
  FIX: "claude plugin configure <plugin id> --values-stdin, or /plugin configure agent-swarm; see TUNING.md", // the settings design
  FIX_NO_ID: "/plugin configure agent-swarm; see TUNING.md", // the settings design
  MODEL_WHAT: "lead_model = \"gpt-4\" is not opus, sonnet, haiku or fable", // the settings design
  EFFORT_WHAT: "lead_effort = \"huge\" is not low, medium, high, xhigh or max", // the settings design
});
const callerLine = (id) => SPEC.CALLER_LINE.replace('<caller>', id);
/** The log of the called agent of a payload: `<transcript_path without .jsonl>\subagents\agent-<agent_id>.jsonl` (SPEC-1.md M5). The trial payloads name a path of no machine, so no log is there. */
const logOf = (payload) => join(payload.transcript_path.replace(/\.jsonl$/, ''), 'subagents', `agent-${payload.agent_id}.jsonl`);
/** CC_PROMPT_LOST with the log's path of `payload`: what `reload` gives a called agent when it has no prompt to give back (SPEC-1.md M4). */
const lostText = (payload) => SPEC.CC_PROMPT_LOST.replace('<log>', () => logOf(payload));
/** `text` (a print, or its JSON line when `json`) with the log's path taken out: the path holds the word `subagents`, which `foreignHits` counts as a foreign name. */
const withoutLog = (text, payload, json = false) => text.split(json ? JSON.stringify(logOf(payload)).slice(1, -1) : logOf(payload)).join('<log>');
// The filled line of row HG (the hooks design) and the text of `moments` (:736: CC_MOMENTS, `\n\n`, the filled line). The minutes a case
// sets are its own inputs; the defaults are the reader's DEFAULTS, so no mark is a figure of this file's own.
const marksLine = (check, close) => SPEC.MARKS_TEXT.replace('<think>', String(check)).replace('<close>', String(close));
const momentsText = (check, close) => `${SPEC.CC_MOMENTS}\n\n${marksLine(check, close)}`;
const DEFAULT_MOMENTS = momentsText(DEFAULTS.check_minutes, DEFAULTS.close_minutes);
const modelLine = (type, set, key, named) => SPEC.MODEL_LINE.replace('<type>', type).replace('<set model>', set).replace('<key>', key).replace('<named model>', named);
const effortLine = (type, set, key, named) => SPEC.EFFORT_LINE.replace('<type>', type).replace('<set effort>', set).replace('<key>', key).replace('<named effort>', named);
const fixOf = (pluginId) => (pluginId ? SPEC.FIX.replace('<plugin id>', pluginId) : SPEC.FIX_NO_ID);
const problemLine = (what, pluginId) => SPEC.PROBLEM_LINE.replace('<what>', what).replace('<fix>', fixOf(pluginId));
const modelWhat = (key, value) => SPEC.MODEL_WHAT.replace('lead_model', key).replace('"gpt-4"', JSON.stringify(value));
const effortWhat = (key, value) => SPEC.EFFORT_WHAT.replace('lead_effort', key).replace('"huge"', JSON.stringify(value));

const KEY_OF = (type) => type.replace('-', '_'); // test-writer -> test_writer
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']; // low < medium < high < xhigh < max
const AGENT = 'a6000000000000006'; // an agent id of the form Claude Code gives; never equal to a session_id of the fixtures
const PARENT = 'a1b2c3d4e5f60718';
const PROMPT = 'Piece: whole — a fixture\nTask: do the thing';

// ---- the environment of a case ----------------------------------------------------------------------------------------------
const configDirs = new Map();
/** A CLAUDE_CONFIG_DIR of the case's own: an empty folder, or one whose settings.json is `settings`. Cached per content. */
function configDir(settings) {
  const key = settings === undefined ? '' : JSON.stringify(settings);
  if (!configDirs.has(key)) {
    const dir = tempRoot('cc-hook-config-');
    if (settings !== undefined) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings));
    configDirs.set(key, dir);
  }
  return configDirs.get(key);
}
const ENABLED_X = { enabledPlugins: { 'agent-swarm@x': true } };
/** `envFor` without the variables of a Claude Code session of the machine; `options` { lead_model: 'sonnet' } become CLAUDE_PLUGIN_OPTION_LEAD_MODEL. */
function ccEnv({ options = {}, config, data, extra = {} } = {}) {
  const env = envFor(null);
  for (const name of Object.keys(env)) {
    if (/^(CLAUDE_PLUGIN_OPTION_|CLAUDE_CONFIG_DIR$|CLAUDECODE$|CLAUDE_PLUGIN_DATA$|CLAUDE_PLUGIN_ROOT$)/i.test(name)) delete env[name];
  }
  env.CLAUDE_CONFIG_DIR = configDir(config);
  if (data) env.CLAUDE_PLUGIN_DATA = data;
  for (const [key, value] of Object.entries(options)) env[`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`] = value;
  return { ...env, ...extra };
}
/** `node cc-hook.mjs <arg>` of the repository, in the environment of `ccEnv(opts)`. */
const run = once((arg, payload, opts = {}) => {
  requireFront();
  return node(FRONT, [arg], asInput(payload), ccEnv(opts), SKILL_DIR);
});
/** The one line of JSON that a run printed (a line break at its end is allowed); exit 0 asserted. */
function jsonOut(r, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.notEqual(r.stdout, '', `${label}: nothing printed (stderr: ${r.stderr})`);
  assert.equal(oneLine(r.stdout).includes('\n'), false, `${label}: more than one line`);
  return JSON.parse(r.stdout);
}
function assertNoByte(r, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stdout, '', `${label}: stdout`);
}

// ---- the stand-in of cc-timer.mjs: a plugin-shaped copy of the scripts folder whose cc-timer.mjs records its calls -------------
// The four exports and their answers are M5's: startRecord gives undefined, the others the answer of
// the case's config (null by default). The config and the calls are files of the run (CCHOOK_TEST_TIMER_CONFIG, CCHOOK_TEST_TIMER_CALLS).
const TIMER_STAND_IN = String.raw`import { appendFileSync, readFileSync } from 'node:fs';
const config = JSON.parse(readFileSync(process.env.CCHOOK_TEST_TIMER_CONFIG, 'utf8'));
const note = (fn, args) => appendFileSync(process.env.CCHOOK_TEST_TIMER_CALLS, JSON.stringify({
  fn, argc: args.length, payload: args[0], plugin_data: args[1]?.CLAUDE_PLUGIN_DATA ?? null, third: args[2], fourth: args[3],
}) + '\n');
const settings = (fn) => config[fn] ?? {};
const sync = (fn, args) => { note(fn, args); const c = settings(fn); if (c.throw) throw new Error('stand-in ' + fn); return c.answer ?? null; };
export function startRecord(...args) { note('startRecord', args); if (settings('startRecord').throw) throw new Error('stand-in startRecord'); return undefined; }
export function timerAnswer(...args) { return sync('timerAnswer', args); }
export function stopRecord(...args) { return sync('stopRecord', args); }
export function readParent(...args) { return sync('readParent', args); }
`;
let timerFolder = null;
/** `<root>\plugin\`: skills\agent-swarm\scripts\ with the real scripts and the stand-in cc-timer.mjs. */
function timerCopy() {
  requireFront();
  if (timerFolder) return timerFolder;
  const root = tempRoot('cc-hook-timer-');
  const plugin = join(root, 'plugin');
  const scripts = join(plugin, 'skills', 'agent-swarm', 'scripts');
  mkdirSync(scripts, { recursive: true });
  mkdirSync(join(root, 'runs'));
  for (const name of readdirSync(SCRIPTS)) {
    if (statSync(join(SCRIPTS, name)).isFile()) copyFileSync(join(SCRIPTS, name), join(scripts, name));
  }
  writeFileSync(join(scripts, 'cc-timer.mjs'), TIMER_STAND_IN);
  timerFolder = { root, plugin, scripts, runs: join(root, 'runs'), front: join(scripts, 'cc-hook.mjs') };
  return timerFolder;
}
const TIMER_DATA = join(tempRoot('cc-hook-data-'), 'plugin-data');
/** `node <copy>\cc-hook.mjs <arg>` with the stand-in in the environment `env`; `calls` are the calls the stand-in got, in order. */
async function standInRun(arg, payload, config, env) {
  const t = timerCopy();
  const id = (runNumber += 1);
  const configFile = join(t.runs, `${id}-config.json`);
  const callsFile = join(t.runs, `${id}-calls.jsonl`);
  writeFileSync(configFile, JSON.stringify(config));
  const r = await node(t.front, [arg], asInput(payload), { ...env, CCHOOK_TEST_TIMER_CONFIG: configFile, CCHOOK_TEST_TIMER_CALLS: callsFile }, t.plugin);
  const calls = existsSync(callsFile) ? readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  return { ...r, calls };
}
/** `standInRun` in the environment of `ccEnv`; `before` and `after` bound the clock of the run. */
async function timerRunNow(arg, payload, { config = {}, options = {}, configDirSettings } = {}) {
  const t = timerCopy();
  const before = Date.now();
  const r = await standInRun(arg, payload, config, ccEnv({ options, data: TIMER_DATA, config: configDirSettings, extra: { CLAUDE_PLUGIN_ROOT: t.plugin } }));
  return { ...r, before, after: Date.now(), data: TIMER_DATA };
}
const timerRunShared = once(timerRunNow);
const timerRun = (arg, payload, opts = {}) => timerRunShared(arg, payload, opts);

// ---- payloads ---------------------------------------------------------------------------------------------------------------
/** A PostToolUse payload of an agent's Agent call: tool_name Agent, a session_id that is not the agent_id: `translate` would change both. */
const postPayload = () => ({ ...cc('r1-agent-post'), agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-reviewer' });
const startPayload = () => ({ ...cc('r1-subagent-start'), agent_id: AGENT });
const stopPayload = (extra = {}) => ({
  ...cc('r1-subagent-start'), hook_event_name: 'SubagentStop', agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-reviewer', last_assistant_message: 'RETURN done', stop_hook_active: false, ...extra,
});
const sessionStart = (extra = {}) => ({ ...cc('t1-session-start'), source: 'compact', ...extra });
const agentSessionStart = (type, extra = {}) => sessionStart({ agent_id: AGENT, agent_type: `agent-swarm:agent-swarm-${type}`, ...extra });
const startOut = (text) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
/** The SessionStart payload of main (source compact) whose `cwd` holds its plan folder: PLAN.md with a filled title line, and an empty file per name of `specs` beside it. */
function mainWithPlan(specs = ['SPEC-4.md']) {
  const payload = sessionStart({ cwd: join(tempRoot('cc-hook-plan-'), 'work') });
  const dir = join(payload.cwd, 'plan', payload.session_id.slice(0, 8));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'PLAN.md'), '# The work of a fixture\n');
  for (const name of specs) writeFileSync(join(dir, name), '');
  return { payload, planFile: join(dir, 'PLAN.md') };
}
/** `CC_RELOAD` filled as `reload` fills it: the plan's path and the names of the spec files. */
const reloadText = (planFile, specs) => SPEC.CC_RELOAD.replace('<plan>', () => planFile).replace('<specs>', () => specs.join(', '));
/** The PreToolUse payload of an Agent call whose subagent_type names `type` and whose prompt has no `agent-swarm:` line; the session's own effort (low) is not the call's. */
function typed(type, input = {}, extra = {}) {
  const payload = cc('r1-agent-pre');
  payload.effort = { level: 'low' };
  payload.tool_input = { description: 'a kid', prompt: PROMPT, subagent_type: `agent-swarm:agent-swarm-${type}`, run_in_background: true, name: 'kid-1', ...input };
  return { ...payload, ...extra };
}
const BY_AGENT = { agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-lead' };
/** `agent-type`'s allow: the call's whole tool_input with `changes`, and `context` as additionalContext (undefined: no such key). */
function assertAllow(r, payload, changes, context, label) {
  const out = jsonOut(r, label).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse', `${label}: event`);
  assert.equal(out.permissionDecision, 'allow', `${label}: decision`);
  assert.deepEqual(out.updatedInput, { ...payload.tool_input, ...changes }, `${label}: updatedInput`);
  if (context === undefined) assert.equal('additionalContext' in out, false, `${label}: no additionalContext key`);
  else assert.equal(out.additionalContext, context, `${label}: additionalContext`);
  assert.deepEqual(Object.keys(out).sort(), context === undefined ? ['hookEventName', 'permissionDecision', 'updatedInput'] : ['additionalContext', 'hookEventName', 'permissionDecision', 'updatedInput'], `${label}: keys`);
}
const denyOf = (reason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

// ============================== W1-W3: no harness, the error line, the rows of hooks.json =========================================

test('W1 translate: the payload each of the six hook scripts gets has no harness field, for a main payload and an agent\'s, and agent_id stays as it came', async () => {
  await Promise.all(['r1-user-prompt', 't1-write-post-in-agent'].map(async (name) => {
    const payload = cc(name);
    (await throughAll(payload)).forEach((got, i) => {
      assert.equal('harness' in got, false, `${name} to ${HOOKS[i]}`);
      assert.equal(got.agent_id, payload.agent_id, `${name} to ${HOOKS[i]}: agent_id`);
    });
  }));
});

test('W2 the error line of an unknown argument names each of the 14 arguments as a word of its own: the 8 of today, the 5 new ones and summary (SPEC-1.md M1; the spec is silent on the line, this is the rule of the test)', async () => {
  const r = await front('nothing', cc('t1-session-start'));
  assertError(r, 'argument nothing');
  const words = new Set((r.stderr.match(/[A-Za-z0-9._-]+/g) ?? []).map((word) => word.replace(/[.-]+$/, '')));
  for (const name of [...HOOKS, 'agent-type', 'map', 'timer', 'timer-start', 'timer-stop', 'moments', 'reload', 'summary']) {
    assert.ok(words.has(name), `${name} is not in the error line ${JSON.stringify(r.stderr)}`);
  }
});

test('W3 hooks.json: the rows are those of shared part 3 and of SPEC-1.md M1, the PreCompact row (event, matcher, handler arguments in order, timeout 20), and no row runs on after its event (no async, no asyncRewake)', async () => {
  const hooks = JSON.parse(readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(hooks), ['hooks'], 'top-level keys');
  const expectedRows = [
    ['SessionStart', '(none)', ['map']],
    ['SessionStart', 'compact', ['reload', 'called-files.mjs']],
    ['PreCompact', '(none)', ['summary']], // SPEC-1.md M1: one group, no matcher (a matcher "" is no (none)), one command, type command, timeout 20
    ['UserPromptSubmit', '(none)', ['plan-file.mjs']], // the parent's change of shared part 3 (row HE): called-files.mjs leaves this group
    ['PreToolUse', 'Agent', ['dispatch-guard.mjs', 'plan-dispatch.mjs', 'agent-type']],
    // the two scripts, once for a Write and once for an Edit of a .md file in a folder under a `plan` folder (the handler's `if`)
    ['PostToolUse', 'Write|Edit', ['plan-write.mjs if Write(//**/plan/*/*.md)', 'scope-words-guard.mjs if Write(//**/plan/*/*.md)',
      'plan-write.mjs if Edit(//**/plan/*/*.md)', 'scope-words-guard.mjs if Edit(//**/plan/*/*.md)']],
    ['PostToolUse', '(none)', ['timer']],
    ['PostToolUseFailure', '(none)', ['timer']],
    ['SubagentStart', '^agent-swarm:agent-swarm-', ['called-files.mjs']], // the matcher: the seven agent types of the plugin
    ['SubagentStart', '^agent-swarm:agent-swarm-', ['timer-start']],
    ['SubagentStop', '(none)', ['timer-stop']],
  ];
  const actual = new Map(); // `<event>|<matcher>` -> the handlers' arguments, in file order
  for (const [event, groups] of Object.entries(hooks.hooks)) {
    for (const group of groups) {
      assert.deepEqual(Object.keys(group).filter((k) => k !== 'matcher' && k !== 'hooks'), [], `${event}: keys of a group`);
      const key = `${event}|${'matcher' in group ? group.matcher : '(none)'}`;
      for (const handler of group.hooks) {
        const m = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/agent-swarm\/scripts\/cc-hook\.mjs" (\S+)$/.exec(handler.command);
        assert.ok(m, `${key}: the command ${JSON.stringify(handler.command)}`);
        const withIf = key === 'PostToolUse|Write|Edit'; // the only group whose handlers carry an `if`
        assert.deepEqual(Object.keys(handler).sort(), withIf ? ['command', 'if', 'timeout', 'type'] : ['command', 'timeout', 'type'], `${key} ${m[1]}: keys of the handler`);
        assert.equal(handler.type, 'command', `${key} ${m[1]}: type`);
        assert.equal(handler.timeout, 20, `${key} ${m[1]}: timeout`);
        actual.set(key, [...(actual.get(key) ?? []), withIf ? `${m[1]} if ${handler.if}` : m[1]]);
      }
    }
  }
  const expected = new Map();
  for (const [event, matcher, args] of expectedRows) expected.set(`${event}|${matcher}`, [...(expected.get(`${event}|${matcher}`) ?? []), ...args]);
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort(), 'the groups, by event and matcher');
  for (const [key, args] of expected) assert.deepEqual([...actual.get(key)].sort(), [...args].sort(), `${key}: the handlers' arguments`);
  for (const [event, matcher, args] of expectedRows.filter((row) => row[2].length > 1)) { // the order is the table's "Args, in this order" of one row
    const got = actual.get(`${event}|${matcher}`);
    const at = args.map((arg) => got.indexOf(arg));
    assert.deepEqual([...at].sort((a, b) => a - b), at, `${event}|${matcher}: ${args.join(', ')} in this order, got ${got.join(', ')}`);
  }
});

// ============================== T1-T7: the timer's arguments against the stand-in of cc-timer.mjs ================================
const MARKS = (check, close) => ({ thinkMs: check * 60000, closeMs: close * 60000 });
const DEFAULT_MARKS = { thinkMs: 1800000, closeMs: 3600000 };
const callOf = (r, fn) => r.calls.find((c) => c.fn === fn);

test('T1 timer: calls timerAnswer(payload, env, now, marks) once, with the payload as Claude Code gave it (no translate), CLAUDE_PLUGIN_DATA, the time in ms, and the marks of the options in ms', async () => {
  const payload = postPayload();
  for (const [options, marks] of [
    [{ check_minutes: '2', close_minutes: '5' }, MARKS(2, 5)],
    [{ check_minutes: '0.5', close_minutes: '1.5' }, MARKS(0.5, 1.5)],
  ]) {
    const r = await timerRun('timer', payload, { options });
    assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
    assert.deepEqual(r.calls.map((c) => c.fn), ['timerAnswer'], JSON.stringify(options));
    const [call] = r.calls;
    assert.deepEqual(call.payload, payload, 'the payload as Claude Code gave it');
    assert.equal(call.plugin_data, r.data, 'env.CLAUDE_PLUGIN_DATA');
    assert.ok(Number.isInteger(call.third) && call.third >= r.before && call.third <= r.after, `now ${call.third} is not a time in [${r.before}, ${r.after}]`);
    assert.deepEqual(call.fourth, marks, JSON.stringify(options));
  }
});

test('T2 timer passes the reader\'s marks: 30 and 60 minutes in ms with no option or an empty one, and the two defaults when a mark is wrong or the marks do not increase', async () => {
  const cases = [
    ['no option', {}, DEFAULT_MARKS],
    ['an empty check_minutes', { check_minutes: '' }, DEFAULT_MARKS],
    ['close_minutes ten', { check_minutes: '5', close_minutes: 'ten' }, DEFAULT_MARKS],
    ['check 40, close 30', { check_minutes: '40', close_minutes: '30' }, DEFAULT_MARKS],
    ['close_minutes 90 alone', { close_minutes: '90' }, MARKS(30, 90)],
  ];
  for (const [label, options, marks] of cases) {
    const timer = await timerRun('timer', postPayload(), { options });
    assert.deepEqual(callOf(timer, 'timerAnswer')?.fourth, marks, `timer, ${label}`);
  }
});

test('T3 timer and timer-stop print the answer of timerAnswer and stopRecord as one line of JSON; the answer null prints no byte', async () => {
  const answers = [
    { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'a stand-in text\nsecond line, 桌面 "quoted" \\ back' } },
    { decision: 'block', reason: 'a stand-in reason' },
  ];
  for (const [arg, fn, payload] of [['timer', 'timerAnswer', postPayload()], ['timer-stop', 'stopRecord', stopPayload()]]) {
    for (const answer of answers) {
      const r = await timerRun(arg, payload, { config: { [fn]: { answer } } });
      assert.deepEqual(jsonOut(r, `${arg}, ${JSON.stringify(answer).slice(0, 30)}`), answer, arg);
    }
    assertNoByte(await timerRun(arg, payload, { config: { [fn]: { answer: null } } }), `${arg}, answer null`);
  }
});

test('T4 timer-start: calls startRecord(payload, env, now) and nothing after it, prints no byte and ends at once with code 0', async () => {
  const payload = startPayload();
  const r = await timerRun('timer-start', payload);
  assert.deepEqual(r.calls.map((c) => c.fn), ['startRecord']);
  const [start] = r.calls;
  assert.deepEqual(start.payload, payload, 'the payload as Claude Code gave it');
  assert.equal(start.plugin_data, r.data, 'env.CLAUDE_PLUGIN_DATA');
  assert.ok(Number.isInteger(start.third) && start.third >= r.before && start.third <= r.after, `now ${start.third}`);
  assertNoByte(r, 'timer-start');
  assert.equal(r.stderr, '', 'stderr');
});

test('T5 timer-stop: calls stopRecord(payload, env) once, with the payload as Claude Code gave it and CLAUDE_PLUGIN_DATA', async () => {
  const payload = stopPayload();
  const r = await timerRun('timer-stop', payload, { config: { stopRecord: { answer: { decision: 'block', reason: 'a stand-in reason' } } } });
  assert.deepEqual(r.calls.map((c) => c.fn), ['stopRecord']);
  assert.deepEqual(r.calls[0].payload, payload, 'the payload as Claude Code gave it');
  assert.equal(r.calls[0].plugin_data, r.data, 'env.CLAUDE_PLUGIN_DATA');
});

test('T6 timer, timer-start and timer-stop end with exit code 0 and no stdout when the function they call throws', async () => {
  const cases = [
    ['timer', postPayload(), 'timerAnswer'], ['timer-stop', stopPayload(), 'stopRecord'],
    ['timer-start', startPayload(), 'startRecord'],
  ];
  for (const [arg, payload, fn] of cases) {
    const r = await timerRun(arg, payload, { config: { [fn]: { throw: true } } });
    assert.ok(r.calls.some((c) => c.fn === fn), `${arg} did not call ${fn} (stdout ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr.slice(0, 120))})`);
    assertNoByte(r, `${arg}, ${fn} throws`);
  }
});

// ============================== RE1: reload through the real cc-timer.mjs ========================================================

/** The record of shared part 2 (and `.parent`) of an agent, in `<data>\timer\<session_id>\`. */
function writeRecord(data, sessionId, agentId, { type, parent, runStart }) {
  const dir = join(data, 'timer', sessionId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${agentId}.json`), JSON.stringify({ agentId, agentType: type, sessionId, firstStart: runStart, run: 1, runStart, wakes: 0 }));
  if (parent !== undefined) writeFileSync(join(dir, `${agentId}.parent`), parent);
}

test('RE1 reload through cc-timer.mjs: a lead whose .parent file holds an agent id gets CC_RELOAD_AGENT and the caller line of that id', async () => {
  const data = join(tempRoot('cc-hook-data-'), 'plugin-data');
  const payload = agentSessionStart('lead');
  writeRecord(data, payload.session_id, AGENT, { type: payload.agent_type, parent: PARENT, runStart: new Date(Date.now() - 60000).toISOString() });
  const context = jsonOut(await run('reload', payload, { data }), 'lead with a parent').hookSpecificOutput.additionalContext;
  assert.ok(context.startsWith(SPEC.CC_RELOAD_AGENT), 'starts with CC_RELOAD_AGENT');
  assert.ok(context.endsWith(callerLine(PARENT)), `ends with the caller line: ${JSON.stringify(context.slice(-80))}`);
});

// ============================== B1-B16: agent-type, the model and the effort of a type ===========================================

test('B1 agent-type: the option lead_model sonnet puts model sonnet into the call of a lead that names no model; the rest of tool_input stays; no additionalContext', async () => {
  const payload = typed('lead', { isolation: 'worktree', nested: { list: [1, { two: 2 }], text: 'a\r\nb "q" \\ 桌面' } });
  assertAllow(await run('agent-type', payload, { options: { lead_model: 'sonnet' } }), payload, { model: 'sonnet' }, undefined, 'lead_model sonnet');
});

test('B2 agent-type: a model option that is unset (absent or empty) adds no model key and leaves the call\'s own model', async () => {
  for (const [label, options] of [['no model option', { lead_effort: 'medium' }], ['an empty model option', { lead_effort: 'medium', lead_model: '' }]]) {
    const none = typed('lead');
    assertAllow(await run('agent-type', none, { options }), none, { effort: 'medium' }, undefined, `${label}, the call names no model`);
    const named = typed('lead', { model: 'opus' });
    assertAllow(await run('agent-type', named, { options }), named, { effort: 'medium' }, undefined, `${label}, the call names opus`);
  }
});

test('B3 agent-type: a set model goes over the model the call names, and the model line follows in additionalContext', async () => {
  const payload = typed('lead', { model: 'opus' });
  const line = modelLine('lead', 'sonnet', 'lead_model', 'opus');
  assert.equal(line, SPEC.MODEL_LINE_EXAMPLE, 'control: the filled form is the example of the settings design');
  assertAllow(await run('agent-type', payload, { options: { lead_model: 'sonnet' } }), payload, { model: 'sonnet' }, line, 'opus named, sonnet set');
  assert.deepEqual(foreignHits(line), [], 'foreign names in the line');
});

test('B4 agent-type: a call that names the set model gets no byte, also when the option is written Sonnet or with blanks; a call that names another model gets the answer', async () => {
  for (const option of ['sonnet', 'Sonnet', ' sonnet ']) {
    assertNoByte(await run('agent-type', typed('lead', { model: 'sonnet' }), { options: { lead_model: option } }), `option ${JSON.stringify(option)}`);
  }
  const control = typed('lead', { model: 'opus' });
  assertAllow(await run('agent-type', control, { options: { lead_model: 'Sonnet' } }), control, { model: 'sonnet' }, modelLine('lead', 'sonnet', 'lead_model', 'opus'), 'control: opus named');
});

test('B5 agent-type: the option is trimmed and lowercased: Sonnet and " Haiku " give the aliases sonnet and haiku in updatedInput.model', async () => {
  for (const [option, alias] of [['Sonnet', 'sonnet'], [' Haiku ', 'haiku'], ['FABLE', 'fable']]) {
    const payload = typed('lead');
    assertAllow(await run('agent-type', payload, { options: { lead_model: option } }), payload, { model: alias }, undefined, `option ${JSON.stringify(option)}`);
  }
});

const SET_MODEL = { lead: 'opus', designer: 'sonnet', investigator: 'haiku', implementer: 'fable', 'test-writer': 'sonnet', reviewer: 'haiku', helper: 'opus' };
const SET_EFFORT = { lead: 'low', designer: 'medium', investigator: 'high', implementer: 'xhigh', 'test-writer': 'low', reviewer: 'medium', helper: 'high' };
const NAMED_MODEL = { lead: 'haiku', designer: 'opus', investigator: 'sonnet', implementer: 'opus', 'test-writer': 'haiku', reviewer: 'fable', helper: 'sonnet' };
const allOptions = () => Object.fromEntries(TYPES.flatMap((t) => [[`${KEY_OF(t)}_model`, SET_MODEL[t]], [`${KEY_OF(t)}_effort`, SET_EFFORT[t]]]));

test('B6 agent-type: with the 14 model and effort options set apart, a call of each of the seven types gets its own two values, and its two lines name its type and its two keys (test-writer: test_writer_model)', async () => {
  for (const type of TYPES) {
    const payload = typed(type, { model: NAMED_MODEL[type], effort: 'max' });
    const key = KEY_OF(type);
    const context = `${modelLine(type, SET_MODEL[type], `${key}_model`, NAMED_MODEL[type])}\n${effortLine(type, SET_EFFORT[type], `${key}_effort`, 'max')}`;
    assertAllow(await run('agent-type', payload, { options: allOptions() }), payload, { model: SET_MODEL[type], effort: SET_EFFORT[type] }, context, type);
    assert.deepEqual(foreignHits(context), [], `${type}: foreign names in the lines`);
  }
});

test('B7 agent-type: for each of the 25 pairs of an effort option and a named effort, the call runs at the lower of the two by low < medium < high < xhigh < max; no byte when the call\'s own is the lower or equal; the effort line when the option is below', async () => {
  await Promise.all(EFFORTS.flatMap((set, si) => EFFORTS.map(async (named, ni) => {
    const payload = typed('lead', { effort: named });
    const r = await run('agent-type', payload, { options: { lead_effort: set } });
    const label = `option ${set}, call ${named}`;
    if (si >= ni) assertNoByte(r, label);
    else assertAllow(r, payload, { effort: set }, effortLine('lead', set, 'lead_effort', named), label);
  })));
});

test('B7n agent-type: a call that names no effort gets the option\'s effort, for each of the five, with no additionalContext', async () => {
  await Promise.all(EFFORTS.map(async (set) => {
    const payload = typed('lead');
    assertAllow(await run('agent-type', payload, { options: { lead_effort: set } }), payload, { effort: set }, undefined, `option ${set}`);
  }));
});

test('B8 agent-type (spec O15, the first reading: the option is the most a type uses): a call that names effort low under the option medium keeps low', async () => {
  const payload = typed('lead', { effort: 'low' });
  // lead_model makes the answer print; the effort is the call's own
  assertAllow(await run('agent-type', payload, { options: { lead_model: 'sonnet', lead_effort: 'medium' } }), payload, { model: 'sonnet' }, undefined, 'low under medium');
});

test('B9 agent-type: a call that names opus and high, under the options sonnet and medium, gets both values and the two lines in one additionalContext: the model line, a newline, the effort line', async () => {
  const payload = typed('lead', { model: 'opus', effort: 'high' });
  const r = await run('agent-type', payload, { options: { lead_model: 'sonnet', lead_effort: 'medium' } });
  assertAllow(r, payload, { model: 'sonnet', effort: 'medium' }, `${SPEC.MODEL_LINE_EXAMPLE}\n${SPEC.EFFORT_LINE_EXAMPLE}`, 'both lines');
  assert.equal(effortLine('lead', 'medium', 'lead_effort', 'high'), SPEC.EFFORT_LINE_EXAMPLE, 'control: the filled effort line is the example of the hooks design');
  assert.deepEqual(foreignHits(`${SPEC.MODEL_LINE_EXAMPLE}\n${SPEC.EFFORT_LINE_EXAMPLE}`), []);
});

test('B10 agent-type: a model in the type\'s key that is not opus, sonnet, haiku or fable is denied with the line of (3) as permissionDecisionReason; the plugin id is the one settings.json enables, and with none the fix names /plugin configure', async () => {
  const payload = typed('lead', { model: 'opus' });
  const cases = [['gpt-4', ENABLED_X, 'agent-swarm@x'], ['gpt-4', undefined, undefined]];
  for (const [value, config, id] of cases) {
    const r = await run('agent-type', payload, { options: { lead_model: value }, config });
    const reason = problemLine(modelWhat('lead_model', value), id);
    assert.deepEqual(jsonOut(r, `${value}, id ${id}`), denyOf(reason), `${value}, id ${id}`);
    assert.deepEqual(foreignHits(reason), [], `${value}: foreign names in the reason`);
  }
});

test('B11 agent-type: an effort in the type\'s key that is not low, medium, high, xhigh or max (huge, and none in Claude Code) is denied with the line of (3), also with a good model', async () => {
  const payload = typed('lead');
  for (const value of ['huge', 'none']) {
    const r = await run('agent-type', payload, { options: { lead_model: 'sonnet', lead_effort: value }, config: ENABLED_X });
    assert.deepEqual(jsonOut(r, value), denyOf(problemLine(effortWhat('lead_effort', value), 'agent-swarm@x')), value);
  }
});

test('B12 agent-type: a problem in the key of another type, or in a mark, does not deny: the lead gets its model; test-writer\'s problem is the line of test_writer_model', async () => {
  const lead = typed('lead');
  assertAllow(await run('agent-type', lead, { options: { lead_model: 'sonnet', helper_model: 'gpt-4', close_minutes: 'ten' }, config: ENABLED_X }), lead, { model: 'sonnet' }, undefined, 'a problem in helper_model and close_minutes');
  assertNoByte(await run('agent-type', lead, { options: { test_writer_model: 'gpt-4' }, config: ENABLED_X }), 'a problem in test_writer_model, a lead call, nothing to set');
  const writer = typed('test-writer');
  const r = await run('agent-type', writer, { options: { test_writer_model: 'gpt-4' }, config: ENABLED_X });
  assert.deepEqual(jsonOut(r, 'test-writer'), denyOf(problemLine(modelWhat('test_writer_model', 'gpt-4'), 'agent-swarm@x')));
});

test('B13 agent-type: the designer, whose default model is inherit, gets no model key and no inherit when its model is unset, and sonnet when set; with nothing set and nothing to add, no byte', async () => {
  const agent = typed('designer', {}, BY_AGENT);
  const r = await run('agent-type', agent, { options: { designer_effort: 'high' } });
  assertAllow(r, agent, { effort: 'high', prompt: `${PROMPT}\n\n${callerLine(AGENT)}` }, undefined, 'designer, model unset');
  assert.equal(r.stdout.includes('inherit'), false, 'inherit in the answer');
  assertNoByte(await run('agent-type', typed('designer')), 'designer, a main call, nothing set');
  const main = typed('designer');
  assertAllow(await run('agent-type', main, { options: { designer_model: 'sonnet' } }), main, { model: 'sonnet' }, undefined, 'designer_model sonnet');
});

test('B14 agent-type: a call made by a called agent gets its prompt, a blank line and the caller line with the payload\'s agent_id; a main call\'s prompt stays as it came', async () => {
  const agent = typed('implementer', {}, { agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-lead' });
  assert.notEqual(agent.session_id, AGENT);
  assertAllow(await run('agent-type', agent), agent, { prompt: `${PROMPT}\n\n${callerLine(AGENT)}` }, undefined, 'agent call, no option');
  assertAllow(await run('agent-type', agent, { options: { implementer_model: 'haiku' } }), agent, { model: 'haiku', prompt: `${PROMPT}\n\n${callerLine(AGENT)}` }, undefined, 'agent call, a model set');
  const main = typed('implementer');
  assertAllow(await run('agent-type', main, { options: { implementer_model: 'haiku' } }), main, { model: 'haiku' }, undefined, 'main call');
  assert.deepEqual(foreignHits(callerLine(AGENT)), [], 'foreign names in the caller line');
});

test('B15 agent-type: a call whose subagent_type is not one of the seven agent-swarm:agent-swarm-<type>, or has none, gets no byte; the same call with the type of one of the seven gets the answer', async () => {
  const options = allOptions();
  for (const subagentType of ['general-purpose', 'Explore', 'agent-swarm:agent-swarm-leader', 'agent-swarm-lead', 'other-plugin:agent-swarm-lead']) {
    assertNoByte(await run('agent-type', typed('lead', { subagent_type: subagentType, model: 'opus', effort: 'max' }, BY_AGENT), { options }), `subagent_type ${subagentType}`);
  }
  const none = typed('lead', { model: 'opus', effort: 'max' }, BY_AGENT);
  delete none.tool_input.subagent_type;
  assertNoByte(await run('agent-type', none, { options }), 'no subagent_type');
  const control = typed('lead', { model: 'opus', effort: 'max' }, BY_AGENT);
  assert.notEqual((await run('agent-type', control, { options })).stdout, '', 'control: subagent_type agent-swarm:agent-swarm-lead');
});

test('B16 agent-type reads the options from the environment alone: a value in the pluginConfigs of settings.json is not read, and an option beats it', async () => {
  const file = { ...ENABLED_X, pluginConfigs: { 'agent-swarm@x': { options: { lead_model: 'haiku' } } } };
  const payload = typed('lead');
  assertNoByte(await run('agent-type', payload, { config: file }), 'the value of the file, no option');
  assertAllow(await run('agent-type', payload, { config: file, options: { lead_model: 'sonnet' } }), payload, { model: 'sonnet' }, undefined, 'the option and the file');
});

// ============================== N1-N3: moments ================================================================================

test('N1 moments: a SessionStart payload with no agent_id prints CC_MOMENTS, a blank line and the filled line of the timer\'s minutes (the reader\'s defaults, no option set) as additionalContext, for each of the five sources', async () => {
  for (const source of ['startup', 'resume', 'clear', 'compact', 'fork']) {
    assert.deepEqual(jsonOut(await run('moments', { ...cc('t1-session-start'), source }), source), startOut(DEFAULT_MOMENTS), source);
  }
  assert.deepEqual(foreignHits(SPEC.CC_MOMENTS), [], 'foreign names in CC_MOMENTS');
  assert.deepEqual(foreignHits(DEFAULT_MOMENTS), [], 'foreign names in the text with the filled line');
  assert.ok(DEFAULT_MOMENTS.endsWith(`\n\n${marksLine(DEFAULTS.check_minutes, DEFAULTS.close_minutes)}`), 'the fixture: the filled line is the last, after a blank line');
});

test('N2 moments: a SessionStart payload with an agent_id gets no byte, also with the marks set; the same payload with no agent_id prints', async () => {
  assert.deepEqual(jsonOut(await run('moments', sessionStart()), 'control: main'), startOut(DEFAULT_MOMENTS));
  const options = { check_minutes: '10', close_minutes: '20' };
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options }), 'control: main, marks set'), startOut(momentsText(10, 20)));
  await Promise.all(TYPES.map(async (type) => {
    assertNoByte(await run('moments', agentSessionStart(type)), `agent of type ${type}`);
    assertNoByte(await run('moments', agentSessionStart(type), { options }), `agent of type ${type}, marks set`);
  }));
});

test('N3 moments: an event other than SessionStart gets no byte, with or without an agent_id', async () => {
  assert.notEqual((await run('moments', sessionStart())).stdout, '', 'control: SessionStart');
  for (const name of ['r1-user-prompt', 'r1-agent-pre', 'r1-subagent-start', 'r1-agent-post', 't1-write-post-in-agent']) {
    assertNoByte(await run('moments', cc(name)), name);
  }
});

// The marks of the filled line come from the options (`CLAUDE_PLUGIN_OPTION_CHECK_MINUTES`, `..._CLOSE_MINUTES`) through the reader, which
// `moments` calls as `readSettings()` (the hooks design): the text names the minutes the user set, not the defaults.
test('N4 moments: the marks of the options are the minutes in the filled line: check_minutes 10 and close_minutes 20 give "10" and "20"; one option alone gives its minutes and the other\'s default', async () => {
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { check_minutes: '10', close_minutes: '20' } }), '10 and 20'), startOut(momentsText(10, 20)));
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { check_minutes: '10' } }), 'check_minutes 10 alone'), startOut(momentsText(10, DEFAULTS.close_minutes)));
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { close_minutes: '45' } }), 'close_minutes 45 alone'), startOut(momentsText(DEFAULTS.check_minutes, 45)));
  const text = jsonOut(await run('moments', sessionStart(), { options: { check_minutes: '10', close_minutes: '20' } }), 'again').hookSpecificOutput.additionalContext;
  assert.deepEqual(foreignHits(text), [], 'foreign names in the text with the filled line');
});

test('N5 moments: a fraction of a minute is written as it is: check_minutes 0.5 gives "0.5"; check_minutes 0.5 with close_minutes 1.5 gives "0.5" and "1.5"', async () => {
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { check_minutes: '0.5' } }), '0.5 alone'), startOut(momentsText('0.5', DEFAULTS.close_minutes)));
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { check_minutes: '0.5', close_minutes: '1.5' } }), '0.5 and 1.5'), startOut(momentsText('0.5', '1.5')));
});

test('N6 moments: a problem value (close_minutes ten) gives the three defaults, also for the check_minutes that is good (10): the line holds the defaults\' check and close, and the moments text stands; the plugin\'s settings.json is not read for a mark', async () => {
  const problem = { check_minutes: '10', close_minutes: 'ten' };
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: problem }), 'ten'), startOut(DEFAULT_MOMENTS));
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: problem, config: ENABLED_X }), 'ten, a settings.json with the plugin enabled'), startOut(DEFAULT_MOMENTS));
  // the marks do not increase (close 20 under check 30): the reader gives the defaults
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { options: { close_minutes: '20' } }), 'close 20 under the default check'), startOut(DEFAULT_MOMENTS));
  // the reader is called with no settingsFile: a value in the pluginConfigs of settings.json is not read, and an option beats it
  const file = { ...ENABLED_X, pluginConfigs: { 'agent-swarm@x': { options: { check_minutes: 5, close_minutes: 15 } } } };
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { config: file }), 'the value of the file, no option'), startOut(DEFAULT_MOMENTS));
  assert.deepEqual(jsonOut(await run('moments', sessionStart(), { config: file, options: { check_minutes: '10', close_minutes: '20' } }), 'the option and the file'), startOut(momentsText(10, 20)));
});

// ============================== SU1: summary =====================================================================================
// SPEC-1.md M2: on a PreCompact payload the output is plain text, CC_SUMMARY_AGENT for a payload with a non-empty agent_id whose agent_type is not
// fork, CC_SUMMARY for the rest; on another event no byte. One run per row, all at the same time.
const preCompact = (extra = {}) => {
  const { session_id, transcript_path, cwd } = cc('t1-session-start');
  return { session_id, transcript_path, cwd, hook_event_name: 'PreCompact', trigger: 'auto', custom_instructions: null, ...extra };
};

test('SU1 summary: a PreCompact payload prints CC_SUMMARY_AGENT as plain text for an agent_id of each of the seven types and of another type, CC_SUMMARY for main (manual and auto), for a fork and for an empty agent_id; the payload of another event gets no byte, also from an agent', async () => {
  const agent = (agentType) => preCompact({ agent_id: AGENT, agent_type: agentType });
  const rows = [
    ['main, manual, nothing typed', preCompact({ trigger: 'manual', custom_instructions: '' }), SPEC.CC_SUMMARY],
    ['main, auto', preCompact(), SPEC.CC_SUMMARY],
    ...TYPES.map((type) => [`an agent of type ${type}`, agent(`agent-swarm:agent-swarm-${type}`), SPEC.CC_SUMMARY_AGENT]),
    ['an agent of another type', agent('pr-review-toolkit:code-reviewer'), SPEC.CC_SUMMARY_AGENT],
    ['a fork', agent('fork'), SPEC.CC_SUMMARY],
    ['an empty agent_id', preCompact({ agent_id: '', agent_type: 'agent-swarm:agent-swarm-lead' }), SPEC.CC_SUMMARY],
    ['SessionStart (compact) of main', sessionStart(), ''],
    ['SessionStart (compact) of an agent', agentSessionStart('lead'), ''],
    ['PreToolUse of an Agent call', cc('r1-agent-pre'), ''],
  ];
  await Promise.all(rows.map(async ([label, payload, want]) => {
    const r = await run('summary', payload);
    assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
    assert.equal(r.stdout, want, `${label}: stdout`);
  }));
});

// ============================== R1-R4: reload (the stand-in answers readParent) =================================================

const reloadRun = (payload, parent) => timerRun('reload', payload, { config: { readParent: { answer: parent } } });
// D1 starts its runs together: a call through `now` is not awaited where it is made.
const now = { run, reloadRun };
const leadLike = ['lead', 'designer'];
const otherFive = TYPES.filter((type) => !leadLike.includes(type));

test('R1 reload: a SessionStart payload with no agent_id, whose session has a plan with two spec files beside it, prints CC_RELOAD with the plan\'s path and the two names alone, also when readParent has an agent id to give', async () => {
  const { payload, planFile } = mainWithPlan(['SPEC-4.md', 'SPEC-5.md']);
  assert.deepEqual(jsonOut(await reloadRun(payload, PARENT), 'main'), startOut(reloadText(planFile, ['SPEC-4.md', 'SPEC-5.md'])));
  assert.deepEqual(foreignHits(SPEC.CC_RELOAD), [], 'foreign names in CC_RELOAD');
  assert.deepEqual(foreignHits(SPEC.CC_RELOAD_NO_SPEC), [], 'foreign names in CC_RELOAD_NO_SPEC');
});

test('R2 reload: a lead and a designer whose log is not there get CC_RELOAD_AGENT, CC_PROMPT_LOST with the log\'s path and the caller line of the agent id that readParent gives, joined by one newline each; with main or null, the first two alone', async () => {
  for (const type of leadLike) {
    const payload = agentSessionStart(type);
    const r = await reloadRun(payload, PARENT);
    const out = jsonOut(r, `${type}, parent ${PARENT}`);
    assert.deepEqual(Object.keys(out), ['hookSpecificOutput'], type);
    assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart', type);
    const context = out.hookSpecificOutput.additionalContext;
    assert.equal(context, [SPEC.CC_RELOAD_AGENT, lostText(payload), callerLine(PARENT)].join('\n'), `${type}: the three texts`);
    const call = callOf(r, 'readParent');
    assert.ok(call, `${type}: readParent was not called`);
    assert.deepEqual(call.payload, payload, `${type}: readParent gets the payload as Claude Code gave it`);
    assert.equal(call.plugin_data, r.data, `${type}: readParent gets env.CLAUDE_PLUGIN_DATA`);
    assert.deepEqual(foreignHits(withoutLog(context, payload)), [], `${type}: foreign names`);
    for (const parent of ['main', null]) assert.deepEqual(jsonOut(await reloadRun(payload, parent), `${type}, parent ${parent}`), startOut(`${SPEC.CC_RELOAD_AGENT}\n${lostText(payload)}`), `${type}, parent ${parent}`);
  }
  assert.deepEqual(foreignHits(SPEC.CC_RELOAD_AGENT), [], 'foreign names in CC_RELOAD_AGENT');
});

test('R3 reload: each of the other five types whose log is not there gets CC_PROMPT_LOST with the log\'s path and the caller line of the agent id that readParent gives, one newline between; with main or null, CC_PROMPT_LOST alone', async () => {
  await Promise.all(otherFive.map(async (type) => {
    const payload = agentSessionStart(type);
    assert.deepEqual(jsonOut(await reloadRun(payload, PARENT), `${type}, parent ${PARENT}`), startOut(`${lostText(payload)}\n${callerLine(PARENT)}`), type);
    for (const parent of ['main', null]) assert.deepEqual(jsonOut(await reloadRun(payload, parent), `${type}, parent ${parent}`), startOut(lostText(payload)), `${type}, parent ${parent}`);
  }));
});

test('R4 reload: an event other than SessionStart gets no byte, for a main payload and for an agent\'s', async () => {
  assert.notEqual((await reloadRun(mainWithPlan().payload, PARENT)).stdout, '', 'control: SessionStart');
  for (const payload of [cc('r1-user-prompt'), cc('r1-agent-pre'), cc('r1-subagent-start'), { ...cc('r1-agent-post'), agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-lead' }]) {
    assertNoByte(await reloadRun(payload, PARENT), payload.hook_event_name);
  }
});

// ============================== M3-M8: map and the settings problems ============================================================

test('M3 map: a wrong mark in an option is the systemMessage, with the plugin id of settings.json, and the output is that systemMessage alone: no additionalContext, no hookSpecificOutput, no name of references/claude-code.md (row TI: the map text is out)', async () => {
  const r = await run('map', sessionStart({ source: 'startup' }), { options: { close_minutes: 'ten' }, config: ENABLED_X });
  const out = jsonOut(r, 'close_minutes ten');
  assert.equal(out.systemMessage, SPEC.MARK_PROBLEM);
  assert.doesNotMatch(r.stdout, /additionalContext|claude-code\.md/, 'the output names neither an additionalContext nor the map file');
  assert.deepEqual(out, { systemMessage: SPEC.MARK_PROBLEM }, 'the output holds the systemMessage and no other key (the ruling: no hookSpecificOutput)');
  assert.deepEqual(foreignHits(out.systemMessage), []);
});

test('M4 map: with no problem the output is no byte, also with good options; with one problem it prints a systemMessage', async () => {
  assertNoByte(await run('map', sessionStart({ source: 'startup' })), 'no problem');
  assertNoByte(await run('map', sessionStart({ source: 'startup' }), { options: { lead_model: 'sonnet', check_minutes: '5' } }), 'good options');
  assert.equal('systemMessage' in jsonOut(await run('map', sessionStart({ source: 'startup' }), { options: { lead_model: 'gpt-4' } }), 'one problem'), true);
});

test('M5 map: two problems are two lines of the systemMessage, each the line of (3) with the plugin id', async () => {
  const r = await run('map', sessionStart({ source: 'startup' }), { options: { close_minutes: 'ten', lead_model: 'gpt-4' }, config: ENABLED_X });
  const lines = jsonOut(r, 'two problems').systemMessage.split('\n');
  assert.deepEqual([...lines].sort(), [SPEC.MARK_PROBLEM, problemLine(modelWhat('lead_model', 'gpt-4'), 'agent-swarm@x')].sort());
});

test('M6 map: a SessionStart payload with an agent_id gets no byte, with a problem set; the same payload with no agent_id prints the problem', async () => {
  const options = { lead_model: 'gpt-4' };
  assert.equal(typeof jsonOut(await run('map', sessionStart({ source: 'startup' }), { options }), 'control: main').systemMessage, 'string');
  await Promise.all(TYPES.map(async (type) => assertNoByte(await run('map', agentSessionStart(type, { source: 'startup' }), { options }), `agent of type ${type}`)));
});

test('M7 map: an event other than SessionStart gets no byte, with a problem set', async () => {
  const options = { lead_model: 'gpt-4' };
  assert.equal(typeof jsonOut(await run('map', sessionStart({ source: 'startup' }), { options }), 'control: SessionStart').systemMessage, 'string');
  await Promise.all(['r1-user-prompt', 'r1-agent-pre', 'r1-subagent-start', 'r1-agent-post'].map(async (name) => assertNoByte(await run('map', cc(name), { options }), name)));
});

test('M8 map: with no plugin id in settings.json the fix of the line is /plugin configure agent-swarm', async () => {
  const r = await run('map', sessionStart({ source: 'startup' }), { options: { lead_effort: 'huge' } });
  assert.equal(jsonOut(r, 'no id').systemMessage, problemLine(effortWhat('lead_effort', 'huge'), undefined));
});

// ============================== D1: foreign names in what the arguments print ========================================================

test('D1 foreignHits gives [] on each print of moments (with the filled line, marks set or not), reload (the log\'s path of a called agent taken out: it holds the word subagents) and agent-type for a Claude Code payload, and on the systemMessage of map (map has no other text)', async () => {
  const options = { lead_model: 'sonnet', lead_effort: 'medium' };
  const [lead, reviewer] = [agentSessionStart('lead'), agentSessionStart('reviewer')];
  const prints = await Promise.all([
    ['moments, main', now.run('moments', sessionStart())],
    ['moments, main, marks set (10 and 20)', now.run('moments', sessionStart(), { options: { check_minutes: '10', close_minutes: '20' } })],
    ['moments, main, a fraction', now.run('moments', sessionStart(), { options: { check_minutes: '0.5' } })],
    ['reload, main', now.run('reload', mainWithPlan().payload)],
    ['reload, a lead with a caller', now.reloadRun(lead, PARENT), lead],
    ['reload, a reviewer with a caller', now.reloadRun(reviewer, PARENT), reviewer],
    ['agent-type, both lines, an agent\'s call', now.run('agent-type', typed('lead', { model: 'opus', effort: 'high' }, BY_AGENT), { options })],
    ['agent-type, a deny', now.run('agent-type', typed('lead'), { options: { lead_model: 'gpt-4' }, config: ENABLED_X })],
  ].map(async ([label, pending, payload]) => [label, await pending, payload]));
  for (const [label, r, payload] of prints) {
    jsonOut(r, label); // exit 0 and one line of JSON: the print exists
    if (payload) assert.ok(r.stdout.includes(JSON.stringify(logOf(payload)).slice(1, -1)), `${label}: the print names the log (the fixture of the lookup below)`);
    assert.deepEqual(foreignHits(payload ? withoutLog(r.stdout, payload, true) : r.stdout), [], label);
  }
  const map = jsonOut(await run('map', sessionStart({ source: 'startup' }), { options: { lead_model: 'gpt-4', close_minutes: 'ten' }, config: ENABLED_X }), 'map');
  assert.equal(typeof map.systemMessage, 'string', 'map: the systemMessage');
  assert.deepEqual(foreignHits(map.systemMessage), [], 'map, systemMessage');
});

// ============================== D2-D6: the five tests of ruling D1 (the fix round section D) =========================
// What the 42 tests above leave unheld (the marks notes, "Row HD: clause -> test"): D2 the join of two problems in one deny (HD implementer's
// choice C2, open spec point OS4); D3 the join of CC_RELOAD_AGENT and the caller line in `reload` (choice C4, OS3: ruled `\n`); D4 an effort
// equal to the set one beside a set model or the caller line (clause 16); D5 the prints of `timer` and `timer-stop` for the foreign names
// (clause 27); D6 exit 0 of `moments` and `reload` on an error (the hooks design). Not tested: choice C3, an effort word outside the five
// (it waits for spec O15). A run of D2-D6 goes through `sealedEnv`, the rule of section R: HOME, USERPROFILE, PLAN_FILE_STATE_DIR,
// CLAUDE_CONFIG_DIR and CLAUDE_PLUGIN_DATA are temp folders, and no CLAUDE*, AGENT_SWARM* or PLAN_FILE* variable of this PC reaches it.

const SEALED_HOME = tempRoot('cc-hook-home-');
function sealedEnv({ options = {}, config, data, root } = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^(CLAUDE|AGENT_SWARM|PLAN_FILE)/i.test(name)) env[name] = value;
  }
  env.HOME = SEALED_HOME;
  env.USERPROFILE = SEALED_HOME;
  env.PLAN_FILE_STATE_DIR = join(SEALED_HOME, 'state');
  env.CLAUDE_CONFIG_DIR = configDir(config);
  env.CLAUDE_PLUGIN_DATA = data ?? join(SEALED_HOME, 'plugin-data');
  if (root) env.CLAUDE_PLUGIN_ROOT = root; // set where the run reads it: the plugin-shaped copy; a run of the repository's scripts does not
  for (const [key, value] of Object.entries(options)) env[`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`] = value;
  return env;
}
/** `node cc-hook.mjs <arg>` of the repository in `sealedEnv(opts)`; `payload` is an object or the text of stdin. */
const sealedRun = once((arg, payload, opts = {}) => {
  requireFront();
  return node(FRONT, [arg], asInput(payload), sealedEnv(opts), SKILL_DIR);
});
/** `sealedRun` against the stand-in of cc-timer.mjs (`timerCopy`); `config` is what the stand-in answers (`readParent: { answer }` or `{ throw: true }`). */
const sealedTimerRun = once((arg, payload, { config = {} } = {}) => standInRun(arg, payload, config, sealedEnv({ data: TIMER_DATA, root: timerCopy().plugin })));
const brokenCopies = new Map();
/** The front of a plugin-shaped copy of the repository's scripts folder in which `breaks` (a file name; null: none) is a module that does not parse. */
function copyFront(breaks) {
  requireFront();
  if (!brokenCopies.has(breaks)) {
    const scripts = join(tempRoot('cc-hook-copy-'), 'plugin', 'skills', 'agent-swarm', 'scripts');
    mkdirSync(scripts, { recursive: true });
    for (const name of readdirSync(SCRIPTS)) {
      if (statSync(join(SCRIPTS, name)).isFile()) copyFileSync(join(SCRIPTS, name), join(scripts, name));
    }
    if (breaks) writeFileSync(join(scripts, breaks), 'export const broken = ;\n');
    brokenCopies.set(breaks, join(scripts, 'cc-hook.mjs'));
  }
  return brokenCopies.get(breaks);
}

test('D2 agent-type: a type whose model and effort are both wrong is denied once, with one reason that holds the two problem lines, the model line, a newline and the effort line; the problems of other keys stay out of it; map prints the same two lines as its systemMessage', async () => {
  const lines = [problemLine(modelWhat('lead_model', 'gpt-4'), 'agent-swarm@x'), problemLine(effortWhat('lead_effort', 'huge'), 'agent-swarm@x')];
  const reason = lines.join('\n');
  const options = { lead_model: 'gpt-4', lead_effort: 'huge' };
  const payload = typed('lead', { model: 'opus', effort: 'high' });
  assert.deepEqual(jsonOut(await sealedRun('agent-type', payload, { options, config: ENABLED_X }), 'two problems'), denyOf(reason), 'one deny, the two lines joined by a newline');
  assert.deepEqual(foreignHits(reason), [], 'foreign names in the reason');
  const more = { ...options, helper_model: 'gpt-4', close_minutes: 'ten' };
  assert.deepEqual(jsonOut(await sealedRun('agent-type', payload, { options: more, config: ENABLED_X }), 'two problems and two of other keys'), denyOf(reason), 'the problems of helper_model and close_minutes are not in the reason');
  assert.deepEqual(jsonOut(await sealedRun('map', sessionStart({ source: 'startup' }), { options, config: ENABLED_X }), 'map'), { systemMessage: reason }, 'map: the same two lines');
});

test('D3 reload: a lead and a designer whose log is not there get CC_RELOAD_AGENT, CC_PROMPT_LOST with the log\'s path and the caller line of their caller, one newline between each, as one additionalContext, with the caller from a stand-in readParent and from the .parent file of the real cc-timer.mjs', async () => {
  for (const type of leadLike) {
    const payload = agentSessionStart(type);
    const want = startOut(`${SPEC.CC_RELOAD_AGENT}\n${lostText(payload)}\n${callerLine(PARENT)}`);
    assert.deepEqual(jsonOut(await sealedTimerRun('reload', payload, { config: { readParent: { answer: PARENT } } }), `${type}, a stand-in readParent`), want, `${type}: a stand-in readParent`);
    const data = join(tempRoot('cc-hook-data-'), 'plugin-data');
    writeRecord(data, payload.session_id, AGENT, { type: payload.agent_type, parent: PARENT, runStart: new Date(Date.now() - 60000).toISOString() });
    assert.deepEqual(jsonOut(await sealedRun('reload', payload, { data }), `${type}, the real cc-timer.mjs`), want, `${type}: the .parent file`);
  }
});

test('D4 agent-type: a call whose effort equals the option\'s adds no effort line, for the five efforts, beside a set model the call names or does not name and beside the caller line; with the call\'s effort above the option, the same options give the line', async () => {
  await Promise.all(EFFORTS.map(async (effort) => {
    const options = { lead_model: 'sonnet', lead_effort: effort };
    const unnamed = typed('lead', { effort });
    assertAllow(await sealedRun('agent-type', unnamed, { options }), unnamed, { model: 'sonnet' }, undefined, `effort ${effort}, a set model, the call names none`);
    const named = typed('lead', { model: 'opus', effort });
    assertAllow(await sealedRun('agent-type', named, { options }), named, { model: 'sonnet' }, modelLine('lead', 'sonnet', 'lead_model', 'opus'), `effort ${effort}, a set model, the call names opus: the model line alone`);
    const called = typed('lead', { effort }, BY_AGENT);
    assertAllow(await sealedRun('agent-type', called, { options: { lead_effort: effort } }), called, { prompt: `${PROMPT}\n\n${callerLine(AGENT)}` }, undefined, `effort ${effort}, beside the caller line`);
  }));
  const above = typed('lead', { effort: 'high' });
  assertAllow(await sealedRun('agent-type', above, { options: { lead_model: 'sonnet', lead_effort: 'medium' } }), above, { model: 'sonnet', effort: 'medium' }, effortLine('lead', 'medium', 'lead_effort', 'high'), 'control: high under medium');
});

test('D5 timer and timer-stop: what the real cc-timer.mjs prints through the front, five prints (the check, the close of an agent of an agent and of an agent of main, the stopped text, the stop block), holds no foreign name', async () => {
  const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
  const session = 'c0c0c011-0000-4000-8000-000000000011';
  const toolPost = (caller, extra = {}) => ({
    hook_event_name: 'PostToolUse', session_id: session, ...(caller ? { agent_id: caller, agent_type: 'agent-swarm:agent-swarm-reviewer' } : {}),
    tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: '', stderr: '' }, ...extra,
  });
  const taskStop = toolPost(null, { tool_name: 'TaskStop', tool_input: { task_id: AGENT }, tool_response: { message: 'Successfully stopped task', task_id: AGENT, task_type: 'local_agent' } });
  const prints = [
    ['timer, the check: an agent of a lead, 40 minutes into its run (defaults 30, 60)', 'timer', toolPost(AGENT), 40, PARENT],
    ['timer, the close: an agent of a lead, 65 minutes', 'timer', toolPost(AGENT), 65, PARENT],
    ['timer, the close: an agent of main, 65 minutes', 'timer', toolPost(AGENT), 65, 'main'],
    ['timer, the stopped text: main stops an agent of a lead', 'timer', taskStop, 5, PARENT],
    ['timer-stop, the block: an agent of a lead ends with its RETURN', 'timer-stop', stopPayload({ session_id: session }), 5, PARENT],
  ];
  await Promise.all(prints.map(async ([label, arg, payload, minutes, parent]) => {
    const data = join(tempRoot('cc-hook-data-'), 'plugin-data');
    writeRecord(data, session, AGENT, { type: 'agent-swarm:agent-swarm-reviewer', parent, runStart: ago(minutes) });
    const r = await sealedRun(arg, payload, { data });
    const out = jsonOut(r, label);
    const text = out.hookSpecificOutput?.additionalContext ?? out.reason;
    assert.equal(typeof text, 'string', `${label}: a text is printed (${r.stdout.slice(0, 80)})`);
    assert.ok(text.startsWith('Agent timer:'), `${label}: the timer's text, got ${JSON.stringify(text.slice(0, 60))}`);
    assert.deepEqual(foreignHits(text), [], `${label}: foreign names in the text`);
    assert.deepEqual(foreignHits(r.stdout), [], `${label}: foreign names in the line printed`);
  }));
});

test('D6 moments, reload and summary end with exit code 0 and no stdout on an error: a stdin that is no JSON object, a texts module that does not load (summary: a line on stderr), and (reload, a lead) a readParent that throws; the payload with no fault prints', async () => {
  const copy = copyFront(null);
  const broken = copyFront('hook-texts.mjs');
  const brokenPlan = copyFront('plan-lib.mjs');
  const nonObjects = ['not json {', '', '   \n', '{"session_id":', '[]', '[{"session_id":"a"}]', 'null', '42', '"text"', 'true'];
  const main = mainWithPlan().payload; // `reload` of main prints only for a session with a plan
  const payloadOf = { moments: main, reload: main, summary: preCompact() }; // `summary` prints for a PreCompact payload
  await Promise.all(['moments', 'reload', 'summary'].map(async (arg) => {
    const payload = payloadOf[arg];
    assert.notEqual((await sealedRun(arg, payload)).stdout, '', `${arg}: control, the payload of its event`);
    await Promise.all(nonObjects.map(async (text) => assertNoByte(await sealedRun(arg, text), `${arg}, stdin ${JSON.stringify(text)}`)));
    assert.notEqual((await node(copy, [arg], asInput(payload), sealedEnv(), dirname(copy))).stdout, '', `${arg}: control, a copy of the scripts folder as it is`);
    const parseFault = await node(broken, [arg], asInput(payload), sealedEnv(), dirname(broken));
    assertNoByte(parseFault, `${arg}, hook-texts.mjs does not parse`);
    if (arg === 'summary') assert.notEqual(parseFault.stderr.trim(), '', 'summary, hook-texts.mjs does not parse: the line on stderr (SPEC-1.md M6)');
  }));
  assertNoByte(await node(brokenPlan, ['reload'], asInput(main), sealedEnv(), dirname(brokenPlan)), 'reload, plan-lib.mjs does not parse');
  assert.notEqual((await node(brokenPlan, ['moments'], asInput(main), sealedEnv(), dirname(brokenPlan))).stdout, '', 'control: moments does not read plan-lib.mjs');
  const lead = agentSessionStart('lead');
  const gives = await sealedTimerRun('reload', lead, { config: { readParent: { answer: PARENT } } });
  assert.notEqual(gives.stdout, '', 'control: the lead, readParent gives a caller');
  const throws = await sealedTimerRun('reload', lead, { config: { readParent: { throw: true } } });
  assert.ok(throws.calls.some((c) => c.fn === 'readParent'), `reload did not call readParent (stdout ${JSON.stringify(throws.stdout)}, stderr ${JSON.stringify(throws.stderr.slice(0, 120))})`);
  assertNoByte(throws, 'reload, a lead, readParent throws');
});
// HD-TESTS-END>>>

// ============================== FG1-FG6: an Agent call of a type the plugin does not act on =======================================
// The two hook scripts of the row `Agent` that refuse a call (dispatch-guard.mjs, plan-dispatch.mjs) act on a PreToolUse payload of an Agent call
// when its subagent_type is missing, empty, general-purpose, claude or fork, or begins with agent-swarm (read in lower case, with blanks and `_` as `-`).
// For another type cc-hook.mjs ends them at once, with exit code 0 and no byte, and the script does not start. `agent-type` answers for the seven
// types alone. The timer is the same for every type. The FG tests use the helpers of the blocks above (`probe`, `front`, `run`, `timerRun`, `sealedRun`).
//   FG1  other types: the two scripts do not start and `agent-type` prints nothing, all with exit code 0 and no stderr; general-purpose is the control
//   FG2  the types the scripts act on start the script, with the spellings of the three names and of the plugin's, and a type that is not text
//   FG3  the real scripts: other types get no byte and make no plan; the types of FG2 get the refusals of before
//   FG4  the alias Task is read like Agent
//   FG5  keeps: another event, another tool and the other four hook scripts get what they got before
//   FG6  keeps, the timer: the PostToolUse and PostToolUseFailure payload of an Agent call of another type reaches the timer, and its async_launched call writes the .parent file

const OTHER_TYPES = ['pr-review-toolkit:code-reviewer', 'Explore', 'Plan', 'web-fetch', 'my-reviewer', 'claude-code-guide', 'Claude Code Guide',
  'general-purposes', 'forked', 'my-agent-swarm'];
const ACTED_TYPES = [undefined, '', '   ', 'general-purpose', 'General Purpose', 'general_purpose', 'GENERAL-PURPOSE', ' claude ', 'Claude', 'fork', 'FORK',
  'agent-swarm:agent-swarm-reviewer', 'agent-swarm-helper', 'Agent_Swarm:Whatever', 'agent swarm:x', 'agent-swarmer', 5, null, ['claude']];
const GUARDS = ['dispatch-guard.mjs', 'plan-dispatch.mjs'];
const PROBE_ANSWER = { stdout: 'a probe answer', exit: 3 };
const label = (type) => (type === undefined ? 'no subagent_type' : `subagent_type ${JSON.stringify(type)}`);

/** The PreToolUse payload of the trial line r1-agent-pre with `type` as its subagent_type (undefined: no such key), a prompt with no Piece: line, and the top-level fields of `over`. */
function typedCall(type, over = {}) {
  const payload = cc('r1-agent-pre');
  payload.tool_input = { description: 'a kid', prompt: 'Find where the hooks are registered.', run_in_background: true, ...(type === undefined ? {} : { subagent_type: type }) };
  return { ...payload, ...over };
}
/** The probe (see `probe`) started the script and got its answer through cc-hook.mjs. */
async function assertReaches(script, payload, what) {
  const r = await probe(script, payload, PROBE_ANSWER);
  assert.equal(r.ran, script, `${script}, ${what}: the script did not start (exit ${r.status}, stdout ${JSON.stringify(r.stdout)})`);
  assert.deepEqual(summary(r), { status: 3, stdout: 'a probe answer', stderr: '' }, `${script}, ${what}`);
}
/** The probe did not start the script, and cc-hook.mjs ended with exit code 0, no stdout and no stderr. */
async function assertPasses(script, payload, what) {
  const r = await probe(script, payload, PROBE_ANSWER);
  assert.equal(r.ran, null, `${script}, ${what}: the script started`);
  assert.deepEqual(summary(r), { status: 0, stdout: '', stderr: '' }, `${script}, ${what}`);
}

test('FG1 an Agent call of another type (an agent of another plugin, a built-in one, the user\'s own, and near misses of the three names and of the plugin\'s) ends the two hook scripts at once with exit code 0 and no byte, and agent-type prints nothing; general-purpose starts the script', async () => {
  const options = allOptions();
  await Promise.all(OTHER_TYPES.map(async (type) => {
    const payload = typedCall(type);
    for (const script of GUARDS) await assertPasses(script, payload, label(type));
    const r = await run('agent-type', payload, { options });
    assertNoByte(r, `agent-type, ${label(type)}`);
    assert.equal(r.stderr, '', `agent-type, ${label(type)}: stderr`);
  }));
  for (const script of GUARDS) await assertReaches(script, typedCall('general-purpose'), 'control, general-purpose');
  assert.notEqual((await run('agent-type', typed('reviewer'), { options })).stdout, '', 'control: agent-type answers for a type of the plugin under the same options');
});

test('FG2 an Agent call with no type, an empty type, general-purpose, claude, fork (in any case, with blanks or _ for -, and blanks at the ends), a type that begins with agent-swarm, or a type that is not text starts the two hook scripts', async () => {
  await Promise.all([
    ...ACTED_TYPES.map(async (type) => {
      await Promise.all(GUARDS.map((script) => assertReaches(script, typedCall(type), label(type))));
    }),
    ...[undefined, null, 'text', ['claude']].map(async (input) => { // a tool_input that is no object holds no type
      await Promise.all(GUARDS.map((script) => assertReaches(script, { ...typedCall('Explore'), tool_input: input }, `tool_input ${JSON.stringify(input)}`)));
    }),
  ]);
});

test('FG3 through the real scripts: another type gets no byte from dispatch-guard.mjs and plan-dispatch.mjs and no plan is made; no type, general-purpose, General Purpose, claude, fork and a type of the plugin, with no Piece: line, get the refusals of before', async () => {
  const planFilesOf = (w) => readdirSync(join(w.cwd, 'plan'), { recursive: true });
  await Promise.all([
    ...['pr-review-toolkit:code-reviewer', 'Explore', 'web-fetch', 'my-reviewer'].flatMap((type) => GUARDS.map(async (script) => {
      const w = mkWork();
      w.reset();
      const r = await front(script, typedCall(type, { cwd: w.cwd }), { w });
      assert.deepEqual(summary(r), { status: 0, stdout: '', stderr: '' }, `${script}, ${label(type)}`);
      assert.deepEqual(planFilesOf(w), [], `${script}, ${label(type)}: a plan was made`);
    })),
    ...[undefined, 'general-purpose', 'General Purpose', 'claude', 'fork', 'agent-swarm:agent-swarm-reviewer'].map(async (type) => {
      const w = mkWork();
      w.reset();
      const guard = await front('dispatch-guard.mjs', typedCall(type, { cwd: w.cwd }), { w });
      assert.equal(guard.status, 0, `dispatch-guard.mjs, ${label(type)}: exit ${guard.status}: ${guard.stderr}`);
      const refusal = JSON.parse(guard.stdout).hookSpecificOutput;
      assert.equal(refusal.permissionDecision, 'deny', `dispatch-guard.mjs, ${label(type)}`);
      assert.match(refusal.permissionDecisionReason, /^Blocked by dispatch-guard\.mjs: the Agent prompt has no "Piece:" line/, `dispatch-guard.mjs, ${label(type)}`);
      w.reset();
      const plan = await front('plan-dispatch.mjs', typedCall(type, { cwd: w.cwd }), { w });
      assert.equal(plan.status, 0, `plan-dispatch.mjs, ${label(type)}: exit ${plan.status}: ${plan.stderr}`);
      assert.equal(JSON.parse(plan.stdout).hookSpecificOutput.permissionDecision, 'deny', `plan-dispatch.mjs, ${label(type)}`);
      assert.ok(planFilesOf(w).some((name) => name.endsWith('PLAN.md')), `plan-dispatch.mjs, ${label(type)}: the plan of the session is made`);
    }),
  ]);
});

test('FG4 the alias Task is read like Agent: another type ends the two hook scripts at once, general-purpose starts them', async () => {
  for (const script of GUARDS) {
    await assertPasses(script, typedCall('Explore', { tool_name: 'Task' }), 'Task, Explore');
    await assertPasses(script, typedCall('my-reviewer', { tool_name: 'Task' }), 'Task, my-reviewer');
    await assertReaches(script, typedCall('general-purpose', { tool_name: 'Task' }), 'Task, general-purpose');
  }
});

test('FG5 keeps: a payload of another event, of the tool subagent or of another tool, with another type, still starts the two hook scripts; the other four hook scripts still get an Agent call of another type', async () => {
  await Promise.all([
    ...GUARDS.map(async (script) => {
      await assertReaches(script, typedCall('Explore', { hook_event_name: 'PostToolUse' }), 'PostToolUse, Explore');
      await assertReaches(script, typedCall('Explore', { tool_name: 'subagent' }), 'the tool subagent, Explore');
      await assertReaches(script, typedCall('Explore', { tool_name: 'Bash' }), 'the tool Bash, Explore');
    }),
    ...HOOKS.filter((name) => !GUARDS.includes(name)).map((script) => assertReaches(script, typedCall('Explore'), 'Explore')),
  ]);
});

test('FG6 keeps, the timer: the PostToolUse and PostToolUseFailure payload of an Agent call of another type reaches the timer as Claude Code gave it, and its async_launched call writes the launched agent\'s .parent file as the call of a type of the plugin does', async () => {
  await Promise.all(['PostToolUse', 'PostToolUseFailure'].flatMap((event) => ['pr-review-toolkit:code-reviewer', 'Explore', 'my-reviewer'].map(async (type) => {
    const payload = postPayload();
    payload.hook_event_name = event;
    payload.tool_input = { ...payload.tool_input, subagent_type: type };
    const r = await timerRun('timer', payload);
    assert.deepEqual(r.calls.map((c) => c.fn), ['timerAnswer'], `${event}, ${label(type)}`);
    assert.deepEqual(r.calls[0].payload, payload, `${event}, ${label(type)}: the payload as Claude Code gave it`);
  })));
  const session = 'made-up-session-fg6';
  const launched = 'a7000000000000007';
  await Promise.all([['main', {}, 'main'], ['a called agent', { agent_id: AGENT, agent_type: 'agent-swarm:agent-swarm-lead' }, AGENT]].flatMap(([who, callerFields, parent]) => ['agent-swarm:agent-swarm-helper', 'Explore', 'pr-review-toolkit:code-reviewer'].map(async (type) => {
    const data = join(tempRoot('cc-hook-data-'), 'plugin-data');
    const payload = {
      hook_event_name: 'PostToolUse', session_id: session, ...callerFields, tool_name: 'Agent',
      tool_input: { description: 'a kid', prompt: PROMPT, subagent_type: type, run_in_background: true },
      tool_response: { status: 'async_launched', agentId: launched },
    };
    assertNoByte(await sealedRun('timer', payload, { data }), `timer, ${who}, ${label(type)}`);
    const file = join(data, 'timer', session, `${launched}.parent`);
    assert.ok(existsSync(file), `timer, ${who}, ${label(type)}: no .parent file of the launched agent`);
    assert.equal(readFileSync(file, 'utf8'), parent, `timer, ${who}, ${label(type)}: the caller in the .parent file`);
  })));
});

// Every case of the file at the same time (see `node()` for the limit of processes).
suite('cc-hook.mjs', { concurrency: true }, () => {
  for (const [name, fn] of cases) it(name, fn);
});
