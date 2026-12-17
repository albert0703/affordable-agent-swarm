// Tests for the session id of the command ../plan-make.mjs (makeOwnPlan in ../plan-lib.mjs), the part that Claude Code adds:
// the id is `--id <id>`, else the environment variable DSH_SESSION_ID, else `session-` followed by the value of
// CLAUDE_CODE_SESSION_ID (the bare uuid of the main session, in a called agent too). A variable set to an empty text counts as not
// set, for both variables. With none of the three the command ends with exit code 1 and a message that names the three. The value of
// CLAUDE_CODE_SESSION_ID gets no check of its own: `session-` and the value go through the check of an id that `--id` and
// DSH_SESSION_ID have, ^(session-)?([0-9a-f]{8}).
// Each test runs the command in a folder under the temp folder made per test, with a temp state folder (PLAN_FILE_STATE_DIR) and a
// fixed clock (PLAN_FILE_NOW). A run gets exactly the variables the test names: DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID are
// removed from the copy of the environment first, since a run inside a Claude Code session (or a DSH session) has them set.
// The ids of the tests differ in their first 8 characters, so a plan folder tells which source gave the id.
// Cases that hold on the code before the change too (the command read no CLAUDE_CODE_SESSION_ID then): `--id goes before both
// variables` and `DSH_SESSION_ID goes before CLAUDE_CODE_SESSION_ID`; they are `keeps` rows of the order, and the other tests of this
// file fail on that code.
// Run: node --test tests\plan-make-id.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAKE = join(CH, 'plan-make.mjs');
const NOW = '2026-12-03T16:53:00.000Z';

// Four ids with four different first 8 characters (the plan folders): the value of `--id`, the value of DSH_SESSION_ID (the form
// of the human's session and a bare uuid, as a called session has it under DSH), and the bare uuid of CLAUDE_CODE_SESSION_ID.
const AGENT_ID = 'a1b2c3d4e5f6a7b8c'; // 17 hex characters, the form of an agent id in Claude Code
const AGENT8 = 'a1b2c3d4';
const DSH_ID = 'session-bbbb2222-2222-4222-8222-222222222222';
const DSH8 = 'bbbb2222';
const DSH_BARE = 'dddd4444-4444-4444-8444-444444444444';
const DSH_BARE8 = 'dddd4444';
const CC_UUID = '7c3f9e12-5b4a-4d8e-9a61-2f0c8d3b5e47';
const CC8 = '7c3f9e12';
const NAMES_OF_THREE = ['--id', 'DSH_SESSION_ID', 'CLAUDE_CODE_SESSION_ID'];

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

/** The command, started in `w.cwd` with `args`. `dsh` and `cc` are the values of DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID; undefined: the variable is not in the environment; '' : it is there with an empty text. */
function make(w, { args = [], dsh, cc } = {}) {
  const env = { ...process.env, PLAN_FILE_STATE_DIR: w.state, PLAN_FILE_NOW: NOW };
  delete env.DSH_SESSION_ID;
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.CLAUDECODE; // a run inside a Claude Code session has it: with DSH_SESSION_ID not set it picks Claude Code's text, and these tests hold DSH's
  if (dsh !== undefined) env.DSH_SESSION_ID = dsh;
  if (cc !== undefined) env.CLAUDE_CODE_SESSION_ID = cc;
  return spawnSync(process.execPath, [MAKE, ...args], { cwd: w.cwd, env, encoding: 'utf8' });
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
/** The message names `--id`, DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID. */
function assertNamesThree(r, label) {
  for (const name of NAMES_OF_THREE) assert.ok(r.stderr.includes(name), `${label}: the message names ${name}: ${r.stderr}`);
}
/** A variable that a test sets to an empty text reaches the command as an empty text (not dropped by the platform): the precondition of the two tests of an empty value. */
function assertEmptyVariablesReachTheChild() {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify([process.env.DSH_SESSION_ID, process.env.CLAUDE_CODE_SESSION_ID]))'],
    { env: { ...process.env, DSH_SESSION_ID: '', CLAUDE_CODE_SESSION_ID: '' }, encoding: 'utf8' });
  assert.equal(r.stdout, '["",""]');
}

// ---- the order of the sources ---------------------------------------------------------------------------------------

test('order, holds on the code before the change too: `--id` goes before DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID: all three set, `--id` with the variable of Claude Code alone (a called agent: its agent id against the main session\'s uuid), `--id` with DSH_SESSION_ID alone', () => {
  const all = mkWork();
  assertMade(all, make(all, { args: ['--id', AGENT_ID], dsh: DSH_ID, cc: CC_UUID }), AGENT8, AGENT_ID, '--id, DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID set');
  const agent = mkWork();
  assertMade(agent, make(agent, { args: ['--id', AGENT_ID], cc: CC_UUID }), AGENT8, AGENT_ID, '--id and CLAUDE_CODE_SESSION_ID set');
  const dshOnly = mkWork();
  assertMade(dshOnly, make(dshOnly, { args: ['--id', AGENT_ID], dsh: DSH_ID }), AGENT8, AGENT_ID, '--id and DSH_SESSION_ID set');
});

test('order, holds on the code before the change too: DSH_SESSION_ID goes before CLAUDE_CODE_SESSION_ID, for the form of the human\'s session and for a bare uuid', () => {
  const human = mkWork();
  assertMade(human, make(human, { dsh: DSH_ID, cc: CC_UUID }), DSH8, DSH_ID, 'DSH_SESSION_ID session-<uuid> and CLAUDE_CODE_SESSION_ID set');
  const bare = mkWork();
  assertMade(bare, make(bare, { dsh: DSH_BARE, cc: CC_UUID }), DSH_BARE8, DSH_BARE, 'DSH_SESSION_ID a bare uuid and CLAUDE_CODE_SESSION_ID set');
});

// ---- CLAUDE_CODE_SESSION_ID alone -----------------------------------------------------------------------------------

test('CLAUDE_CODE_SESSION_ID alone, a bare uuid: the plan is the one of session-<uuid>, in the folder of the uuid\'s first 8 characters, and its Holder line has session-<uuid>', () => {
  const w = mkWork();
  const r = make(w, { cc: CC_UUID });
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
    const r = make(w, { cc: value });
    assert.equal(r.status, 0, `${value}: exit ${r.status}: ${r.stderr}`);
    assert.deepEqual(planFolders(w), [CC8], value);
    assert.equal(holderOf(w, CC8), `session-${value}`, value);
  }
});

test('CLAUDE_CODE_SESSION_ID a value that does not start with 8 lowercase hex characters: exit code 1, no plan; a uuid in the same variable makes the plan (so the value is read, not ignored)', () => {
  for (const value of ['not-a-uuid', 'zzzzzzzz-5b4a-4d8e-9a61-2f0c8d3b5e47', 'a1b2c3']) {
    const w = mkWork();
    assertFailed(w, make(w, { cc: value }), `CLAUDE_CODE_SESSION_ID=${value}`);
  }
  const control = mkWork();
  assertMade(control, make(control, { cc: CC_UUID }), CC8, `session-${CC_UUID}`, 'control: CLAUDE_CODE_SESSION_ID a uuid');
});

// ---- an empty variable counts as not set ----------------------------------------------------------------------------

test('an empty DSH_SESSION_ID counts as not set: with CLAUDE_CODE_SESSION_ID a uuid, the plan is the one of session-<uuid>', () => {
  assertEmptyVariablesReachTheChild();
  const w = mkWork();
  assertMade(w, make(w, { dsh: '', cc: CC_UUID }), CC8, `session-${CC_UUID}`, 'DSH_SESSION_ID empty, CLAUDE_CODE_SESSION_ID a uuid');
});

test('an empty CLAUDE_CODE_SESSION_ID counts as not set: alone, and with an empty DSH_SESSION_ID, it is "none of the three" (exit code 1, the three names), not the id `session-`', () => {
  assertEmptyVariablesReachTheChild();
  for (const [label, vars] of [['CLAUDE_CODE_SESSION_ID empty', { cc: '' }], ['both empty', { dsh: '', cc: '' }]]) {
    const w = mkWork();
    const r = make(w, vars);
    assertFailed(w, r, label);
    assertNamesThree(r, label);
  }
});

// ---- none of the three ----------------------------------------------------------------------------------------------

test('none of the three: exit code 1 as today (nothing on stdout, one line on stderr, no plan folder, no errors.log), and the message names `--id`, DSH_SESSION_ID and CLAUDE_CODE_SESSION_ID', () => {
  const w = mkWork();
  const r = make(w);
  assertFailed(w, r, 'none of the three');
  assert.ok(!existsSync(join(w.state, 'errors.log')), 'no line in errors.log');
  assertNamesThree(r, 'none of the three');
});
