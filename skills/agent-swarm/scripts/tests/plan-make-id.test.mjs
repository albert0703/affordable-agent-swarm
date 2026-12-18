// Tests for the session id of the command ../plan-make.mjs (makeOwnPlan in ../plan-lib.mjs), the part that Claude Code adds:
// the id is `--id <id>`, else `session-` followed by the value of CLAUDE_CODE_SESSION_ID (the bare uuid of the main session, in a
// called agent too). A variable set to an empty text counts as not set. With neither the command ends with exit code 1 and a message
// that names the two. The value of CLAUDE_CODE_SESSION_ID gets no check of its own: `session-` and the value go through the check of
// an id that `--id` has, ^(session-)?([0-9a-f]{8}).
// Each test runs the command in a folder under the temp folder made per test, with a temp state folder (PLAN_FILE_STATE_DIR), a
// fixed clock (PLAN_FILE_NOW) and node's own local time (PLAN_FILE_CLOCK=node: no powershell.exe is started to read it; no test
// of this file reads the time of Windows). A run gets exactly the variables the test names: CLAUDE_CODE_SESSION_ID and CLAUDECODE
// are removed from the copy of the environment first, since a run inside a Claude Code session has them set.
// The ids of the tests differ in their first 8 characters, so a plan folder tells which source gave the id.
// A case that checks which plan the command makes calls makeOwnPlan of ../plan-lib.mjs in the test (`makeIn`), the function that
// plan-make.mjs runs. Two tests start plan-make.mjs as a process (`make`, in a working folder of its own, which a worker thread
// cannot have): `CLAUDE_CODE_SESSION_ID alone` (its stdout line and exit code 0) and `none of the two` (its exit code 1 and its line on
// stderr). The tests are collected and run at the end of the file in one suite that runs them at the same time.
// Run: node --test tests\plan-make-id.test.mjs
import { test as nodeTest, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeOwnPlan } from '../plan-lib.mjs';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAKE = join(CH, 'plan-make.mjs');
const NOW = '2026-12-03T16:53:00.000Z';
const TEST_SETTINGS = { PLAN_FILE_NOW: NOW, PLAN_FILE_CLOCK: 'node' };

// Two ids with two different first 8 characters (the plan folders): the value of `--id`, and the bare uuid of CLAUDE_CODE_SESSION_ID.
const AGENT_ID = 'a1b2c3d4e5f6a7b8c'; // 17 hex characters, the form of an agent id in Claude Code
const AGENT8 = 'a1b2c3d4';
const CC_UUID = '7c3f9e12-5b4a-4d8e-9a61-2f0c8d3b5e47';
const CC8 = '7c3f9e12';
const NAMES_OF_TWO = ['--id', 'CLAUDE_CODE_SESSION_ID'];

// ---- helpers -------------------------------------------------------------------------------------------------------

const roots = [];
/** A folder per run: `cwd` with an empty `plan\` folder, and the state folder. */
function mkWork() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'plan-make-id-test-'));
  roots.push(root);
  const w = { root, cwd: join(root, 'work'), state: join(root, 'state') };
  mkdirSync(join(w.cwd, 'plan'), { recursive: true });
  return w;
}
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

/** The tests are collected here and run together at the end of the file (a suite that runs them at the same time). */
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

/** The variables of a run: only those the test names, as the command gets them. `cc` is the value of CLAUDE_CODE_SESSION_ID; undefined: the variable is not in the environment; '' : it is there with an empty text. CLAUDECODE is not there: the command reads no such variable. */
function idVariables({ cc }) {
  const env = {};
  if (cc !== undefined) env.CLAUDE_CODE_SESSION_ID = cc;
  return env;
}

/** The command, started as a process in `w.cwd` with `args`: { status, stdout, stderr } (a promise). */
function make(w, { args = [], cc } = {}) {
  const env = { ...process.env, PLAN_FILE_STATE_DIR: w.state, ...TEST_SETTINGS };
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.CLAUDECODE;
  Object.assign(env, idVariables({ cc }));
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [MAKE, ...args], { cwd: w.cwd, env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ status: error ? error.code : 0, stdout, stderr });
    });
  });
}

/**
 * The same run, as the call that plan-make.mjs makes: makeOwnPlan(variables, cwd, args) in this process, with the state folder, the
 * clock and the local time set in this process's environment for the length of the call (a call that gives no chance to another
 * test: it starts no process and waits for nothing). Returns what plan-make.mjs prints and exits with, in the form of `make`:
 * `out` lines and a line end, `err` and a line end, the code.
 */
function makeIn(w, { args = [], cc } = {}) {
  const set = { PLAN_FILE_STATE_DIR: w.state, ...TEST_SETTINGS };
  const had = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  Object.assign(process.env, set);
  try {
    const r = makeOwnPlan(idVariables({ cc }), w.cwd, args);
    return { status: r.code, stdout: r.out.length > 0 ? `${r.out.join('\n')}\n` : '', stderr: r.err ? `${r.err}\n` : '' };
  } finally {
    for (const [k, v] of Object.entries(had)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

const planFolders = (w) => readdirSync(join(w.cwd, 'plan')).sort();
const planFile = (w, id8) => join(w.cwd, 'plan', id8, 'PLAN.md');
/** The id in the Holder line of the plan of `id8`: the text between `Holder: ` and `, since `. */
const holderOf = (w, id8) => readFileSync(planFile(w, id8), 'utf8').match(/^Holder: (.*?), since /m)?.[1];

/** The run made the plan of the folder `id8` and no other: exit 0, the one line of the command, PLAN.md and its .gitignore, the holder `holder`. */
function assertMade(w, r, id8, holder, label) {
  assert.equal(r.status, 0, `${label}: exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stdout, `Plan of this session: ${planFile(w, id8)} (made now).\n`, label);
  assert.equal(r.stderr, '', label);
  assert.deepEqual(planFolders(w), [id8], `${label}: the plan folders`);
  assert.deepEqual(readdirSync(join(w.cwd, 'plan', id8)).sort(), ['.gitignore', 'PLAN.md'], label);
  assert.equal(holderOf(w, id8), holder, `${label}: the Holder line`);
}
/** The run made no plan and failed: exit 1, nothing on stdout, a line on stderr, no plan folder. */
function assertFailed(w, r, label) {
  assert.equal(r.status, 1, `${label}: exit ${r.status}, stdout ${JSON.stringify(r.stdout)}`);
  assert.equal(r.stdout, '', label);
  assert.equal(r.stderr.trim().split('\n').length, 1, `${label}: one line on stderr: ${r.stderr}`);
  assert.deepEqual(planFolders(w), [], `${label}: no plan folder`);
}
/** The message names `--id` and CLAUDE_CODE_SESSION_ID. */
function assertNamesTwo(r, label) {
  for (const name of NAMES_OF_TWO) assert.ok(r.stderr.includes(name), `${label}: the message names ${name}: ${r.stderr}`);
}
// ---- the order of the sources ---------------------------------------------------------------------------------------

test('order: `--id` goes before CLAUDE_CODE_SESSION_ID: `--id` with the variable of Claude Code set (a called agent: its agent id against the main session\'s uuid)', () => {
  const agent = mkWork();
  assertMade(agent, makeIn(agent, { args: ['--id', AGENT_ID], cc: CC_UUID }), AGENT8, AGENT_ID, '--id and CLAUDE_CODE_SESSION_ID set');
});

// ---- CLAUDE_CODE_SESSION_ID alone -----------------------------------------------------------------------------------

test('CLAUDE_CODE_SESSION_ID alone, a bare uuid: the plan is the one of session-<uuid>, in the folder of the uuid\'s first 8 characters, and its Holder line has session-<uuid>', async () => {
  const w = mkWork();
  const r = await make(w, { cc: CC_UUID });
  assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  assert.deepEqual(planFolders(w), [CC8], 'the folder is named by the first 8 characters of the uuid');
  assert.equal(r.stdout, `Plan of this session: ${planFile(w, CC8)} (made now).\n`);
  assert.equal(r.stderr, '');
  assert.deepEqual(readdirSync(join(w.cwd, 'plan', CC8)).sort(), ['.gitignore', 'PLAN.md']);
  assert.equal(holderOf(w, CC8), `session-${CC_UUID}`, 'the Holder line has session- in front of the bare uuid');
});

test('CLAUDE_CODE_SESSION_ID has no check of its own: a value that starts with 8 lowercase hex characters and is no uuid (a char short, a non-hex last char) still makes the plan of that folder', () => {
  for (const value of ['7c3f9e12-5b4a-4d8e-9a61-2f0c8d3b5e4', '7c3f9e12-5b4a-4d8e-9a61-2f0c8d3b5e4g']) {
    const w = mkWork();
    const r = makeIn(w, { cc: value });
    assert.equal(r.status, 0, `${value}: exit ${r.status}: ${r.stderr}`);
    assert.deepEqual(planFolders(w), [CC8], value);
    assert.equal(holderOf(w, CC8), `session-${value}`, value);
  }
});

test('CLAUDE_CODE_SESSION_ID a value that does not start with 8 lowercase hex characters: exit code 1, no plan; a uuid in the same variable makes the plan (so the value is read, not ignored)', () => {
  for (const value of ['not-a-uuid', 'zzzzzzzz-5b4a-4d8e-9a61-2f0c8d3b5e47', 'a1b2c3']) {
    const w = mkWork();
    assertFailed(w, makeIn(w, { cc: value }), `CLAUDE_CODE_SESSION_ID=${value}`);
  }
  const control = mkWork();
  assertMade(control, makeIn(control, { cc: CC_UUID }), CC8, `session-${CC_UUID}`, 'control: CLAUDE_CODE_SESSION_ID a uuid');
});

// ---- an empty variable counts as not set ----------------------------------------------------------------------------

test('CLAUDE_CODE_SESSION_ID a uuid, the function the command runs: the plan is the one of session-<uuid>', () => {
  const w = mkWork();
  assertMade(w, makeIn(w, { cc: CC_UUID }), CC8, `session-${CC_UUID}`, 'CLAUDE_CODE_SESSION_ID a uuid');
});

test('an empty CLAUDE_CODE_SESSION_ID counts as not set: it is "none of the two" (exit code 1, the two names), not the id `session-`', () => {
  const w = mkWork();
  const r = makeIn(w, { cc: '' });
  assertFailed(w, r, 'CLAUDE_CODE_SESSION_ID empty');
  assertNamesTwo(r, 'CLAUDE_CODE_SESSION_ID empty');
});

// ---- none of the two ----------------------------------------------------------------------------------------------

test('none of the two: exit code 1 as today (nothing on stdout, one line on stderr, no plan folder, no errors.log), and the message names `--id` and CLAUDE_CODE_SESSION_ID', async () => {
  const w = mkWork();
  const r = await make(w);
  assertFailed(w, r, 'none of the two');
  assert.ok(!existsSync(join(w.state, 'errors.log')), 'no line in errors.log');
  assertNamesTwo(r, 'none of the two');
});

// ---- the tests run at the same time ---------------------------------------------------------------------------------------

describe('plan-make.mjs, the session id', { concurrency: true }, () => {
  for (const [name, fn] of cases) nodeTest(name, fn);
});
