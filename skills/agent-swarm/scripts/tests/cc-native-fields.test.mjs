// Tests of the three parts of the plugin that Claude Code's own fields do (SPEC-9 of step 9: bars B1, B2, B3 and B8):
//   the field `background: true` in the frontmatter of the seven agent files (B1), the `if` of the two plan-file checks in the
//   Write|Edit group of hooks.json (B2), the matcher of the SubagentStart group (B3), and the one sentence on the background in
//   SKILL.md that replaces the refusal of the guard (B8).
//
// What they read or run:
//   B1  `agents/agent-swarm-<type>.md` of the plugin's root (the frontmatter between the two `---` lines), and
//       `node skills/agent-swarm/scripts/make-agents.mjs` on a copy of the plugin in a temp folder.
//   B2, B3  `hooks/hooks.json`.
//   B8  the lines of `skills/agent-swarm/SKILL.md` that begin `7.1.` and `10.6.`, and `node scripts/cc-hook.mjs dispatch-guard.mjs`
//       with the PreToolUse payload of an `Agent` call on stdin: a refusal is Claude Code's JSON decision `deny` on stdout, a pass
//       is no refusal.
// The tests that `keep` (they pass before and after the change, because the spec says the behaviour stays) say so in their name.
// Not here: B5a to B5e (a run of Claude Code), B6, B7.
//
// Where they run: the checks of B1's builder work in a copy made in a temp folder (the worktree is only read; HOME and USERPROFILE
// of the run point at an empty folder); the guard runs from the worktree and writes no file. The temp folders are removed at the end.
// Run: node --test scripts/tests/cc-native-fields.test.mjs   (in skills/agent-swarm/)
import { describe, test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = resolve(HERE, '..');
const SKILL_DIR = resolve(SCRIPTS, '..'); // skills/agent-swarm
const ROOT = realpathSync.native(resolve(SKILL_DIR, '..', '..')); // the plugin's root: tests/ -> scripts/ -> agent-swarm/ -> skills/ -> root
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const agentFile = (type) => `agent-swarm-${type}.md`;
const ccType = (type) => `agent-swarm:agent-swarm-${type}`;

// The tests of the file run at the same time, and so do the node processes of the cases that start one (at most SPAWN_LIMIT at once):
// `test` collects the tests, and the describe at the end of the file runs them with a concurrency. A case waits for its own process
// only, and no case reads a folder or a variable that another one changes.
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const SPAWN_LIMIT = 2;
let running = 0;
const waiting = [];
/** `node file args` with `input` on stdin: { status, signal, stdout, stderr, error }; the run starts when fewer than SPAWN_LIMIT of this file's runs are going. */
async function runNode(args, { input, env, cwd, timeout }) {
  if (running >= SPAWN_LIMIT) await new Promise((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await new Promise((resolve) => {
      const out = { stdout: '', stderr: '' };
      const child = spawn(process.execPath, args, { env, cwd, timeout, windowsHide: true });
      child.stdout.setEncoding('utf8').on('data', (chunk) => { out.stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { out.stderr += chunk; });
      child.stdin.on('error', () => {});
      child.on('error', (error) => resolve({ ...out, status: null, signal: null, error }));
      child.on('close', (status, signal) => resolve({ ...out, status, signal }));
      child.stdin.end(input);
    });
  } finally {
    const next = waiting.shift();
    if (next) next(); else running -= 1;
  }
}

const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
function tempRoot() {
  const root = realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), 'ccnf-')));
  roots.push(root);
  return root;
}

// ---- B1: the seven agent files ----------------------------------------------------------------------------------------------

/** The lines of a file's frontmatter: those between the first line `---` and the next one. */
function frontmatter(text, what) {
  const lines = text.split(/\r?\n/);
  assert.equal(lines[0], '---', `${what}: the file does not start with the frontmatter fence`);
  const end = lines.indexOf('---', 1);
  assert.ok(end > 0, `${what}: the frontmatter has no closing fence`);
  return lines.slice(1, end);
}
/** The files of `dir` among the seven that do not hold the line `background: true` exactly once in their frontmatter: `name: how many`. */
function lackingBackground(dir) {
  const lacking = [];
  for (const type of TYPES) {
    const file = join(dir, agentFile(type));
    if (!existsSync(file)) { lacking.push(`${agentFile(type)}: the file is missing`); continue; }
    const count = frontmatter(readFileSync(file, 'utf8'), agentFile(type)).filter((line) => line.trimEnd() === 'background: true').length;
    if (count !== 1) lacking.push(`${agentFile(type)}: ${count} lines "background: true" in the frontmatter`);
  }
  return lacking;
}

test('B1 the seven agent files of the plugin hold the line `background: true` in their frontmatter, once each', () => {
  assert.deepEqual(lackingBackground(join(ROOT, 'agents')), []);
});

/** relative path (forward slashes) -> sha-256 of the bytes, for every file under `dir`. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p).split(sep).join('/')] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

test('B1 make-agents.mjs, run on a copy of the plugin with no agents/ folder, writes `background: true` into the frontmatter of the seven files; a second run changes no file (the second-run part keeps)', async () => {
  const tmp = tempRoot();
  const repo = join(tmp, 'repo');
  const home = join(tmp, 'home');
  mkdirSync(home);
  cpSync(ROOT, repo, {
    recursive: true,
    filter: (src) => !['.git', 'node_modules', 'agents'].includes(relative(ROOT, src).split(sep)[0]),
  });
  const skill = join(repo, 'skills', 'agent-swarm');
  const env = { ...process.env, DSH_HOME: home, HOME: home, USERPROFILE: home };
  for (const name of Object.keys(env)) if (/^(CLAUDE_PLUGIN_OPTION_|CLAUDE_CONFIG_DIR$|AGENT_SWARM_SETTINGS$)/i.test(name)) delete env[name];
  const build = async (label) => {
    const r = await runNode([join(skill, 'scripts', 'make-agents.mjs')], { cwd: skill, env, timeout: 120000 });
    assert.equal(r.status, 0, `${label}: make-agents.mjs exited ${r.status}: ${r.error ?? r.stderr}`);
  };
  await build('first run');
  assert.deepEqual(readdirSync(join(repo, 'agents')).sort(), TYPES.map(agentFile).sort(), 'the files the first run wrote');
  assert.deepEqual(lackingBackground(join(repo, 'agents')), [], 'the files the first run wrote');
  const afterFirst = snapshot(repo);
  await build('second run');
  assert.deepEqual(snapshot(repo), afterFirst, 'the second run changed a file');
});

// ---- B2, B3: hooks.json -----------------------------------------------------------------------------------------------------

const hooksJson = () => JSON.parse(readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
/** The command of a handler of hooks.json that runs the front script with `arg`. */
const CMD = (arg) => `node "\${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm/scripts/cc-hook.mjs" ${arg}`;

test('B2 hooks.json, PostToolUse, matcher Write|Edit: four handlers, plan-write.mjs and scope-words-guard.mjs, each once with the `if` of a Write and once with the `if` of an Edit of a .md file in a folder under plan/', () => {
  const groups = hooksJson().PostToolUse.filter((group) => group.matcher === 'Write|Edit');
  assert.equal(groups.length, 1, 'the groups with the matcher Write|Edit');
  const expected = [];
  for (const script of ['plan-write.mjs', 'scope-words-guard.mjs']) {
    for (const tool of ['Write', 'Edit']) expected.push({ type: 'command', command: CMD(script), if: `${tool}(//**/plan/*/*.md)` });
  }
  const got = groups[0].hooks.map((handler) => ({ type: handler.type, command: handler.command, if: handler.if }));
  const byText = (a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b));
  assert.deepEqual(got.sort(byText), expected.sort(byText));
});

test('B3 hooks.json, SubagentStart: one group, and its matcher is ^agent-swarm:agent-swarm-', () => {
  assert.deepEqual(hooksJson().SubagentStart.map((group) => group.matcher), ['^agent-swarm:agent-swarm-']);
});

test('B3 keeps: the handlers of SubagentStart are the two of today, called-files.mjs and then timer-start, timeout 20', () => {
  const handler = (arg) => ({ type: 'command', command: CMD(arg), timeout: 20 });
  assert.deepEqual(hooksJson().SubagentStart.flatMap((group) => group.hooks), [handler('called-files.mjs'), handler('timer-start')]);
});

// ---- B8: SKILL.md and the guard ---------------------------------------------------------------------------------------------

/** The one line of SKILL.md that begins `prefix`, without the blanks at its end. */
function skillLine(prefix) {
  const hits = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8').split(/\r?\n/).filter((line) => line.startsWith(prefix));
  assert.equal(hits.length, 1, `the lines of SKILL.md that begin ${prefix}`);
  return hits[0].trimEnd();
}

test('B8 SKILL.md 7.1 ends after its first sentence: the sentence on run_in_background is gone', () => {
  assert.equal(
    skillLine('7.1.'),
    '7.1. The agents of the pieces that start now go in this one message, with a reviewer that a piece\'s Shown done by starts now.',
  );
});

test('B8 SKILL.md 10.6 says "The agent runs in the background." where the sentence on run_in_background stood', () => {
  assert.equal(
    skillLine('10.6.'),
    '10.6. A dispatch is an `Agent` call with `subagent_type: agent-swarm:agent-swarm-<type>`, `<type>` being designer, lead, investigator, implementer, test-writer, reviewer or helper. '
    + 'The agent runs in the background. '
    + 'Its prompt has no `agent-swarm:` line; it has these seven lines, in this order:',
  );
});

// The Agent call of a Claude Code session as the hook gets it. The ids are made up; the folder is an empty temp one.
const FAKE_SESSION = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const FAKE_AGENT = 'a0000000000000001';
const PIECE_PROMPT = 'Piece: 2 of 3 \u2014 the others read docs\nHis request: a test for x (seq 12); this piece adds it\nTask: add the test\n'
  + 'Context: tests/test_x.py\nOpened: tests/test_x.py \u2014 test_x\nAcceptance: pytest passes\nReturn: diff + gate output\nDo not: touch app/';
let guardWork = null;
/** The `tool_input` of an Agent call that no check of the guard refuses; `over` changes fields. */
const agentCall = (over = {}) => ({ description: 'a kid', prompt: PIECE_PROMPT, subagent_type: ccType('implementer'), run_in_background: true, ...over });
/** `node cc-hook.mjs dispatch-guard.mjs` with the PreToolUse payload of an Agent call; `top` adds fields at the payload's top (a called agent's call has agent_id and agent_type). */
async function runGuard(toolInput, top = {}) {
  if (!guardWork) {
    const tmp = tempRoot();
    mkdirSync(join(tmp, 'work', 'plan'), { recursive: true });
    mkdirSync(join(tmp, 'home'));
    guardWork = { tmp, cwd: join(tmp, 'work'), home: join(tmp, 'home'), state: join(tmp, 'state') };
  }
  const env = { ...process.env, DSH_HOME: ROOT, PLAN_FILE_STATE_DIR: guardWork.state, HOME: guardWork.home, USERPROFILE: guardWork.home };
  for (const name of ['DSH_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA']) delete env[name];
  for (const name of Object.keys(env)) if (/^(CLAUDE_PLUGIN_OPTION_|CLAUDE_CONFIG_DIR$|AGENT_SWARM_SETTINGS$)/i.test(name)) delete env[name];
  const payload = {
    session_id: FAKE_SESSION, cwd: guardWork.cwd, permission_mode: 'default', hook_event_name: 'PreToolUse',
    tool_name: 'Agent', tool_input: toolInput, tool_use_id: 'toolu_000000000000000000000001', ...top,
  };
  const r = await runNode([join(SCRIPTS, 'cc-hook.mjs'), 'dispatch-guard.mjs'], {
    input: JSON.stringify(payload), env, cwd: guardWork.cwd, timeout: 60000,
  });
  if (r.error) throw r.error;
  return r;
}
/** The text of the guard's refusal, or null when the guard let the call pass (exit 0, and no decision `deny` on stdout). */
function refusalOf(r) {
  assert.equal(r.status, 0, `cc-hook.mjs dispatch-guard.mjs exited ${r.status}: ${r.stderr}`);
  if (r.stdout.trim() === '') return null;
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  return out.permissionDecision === 'deny' ? out.permissionDecisionReason : null;
}
const refusal = async (toolInput, top) => refusalOf(await runGuard(toolInput, top));

test('B8 guard: an Agent call with a Piece: line, one of the seven types and run_in_background false (or the text "false") is not refused, from a main session and from a called agent', async () => {
  // Controls: the same call with run_in_background true passes (so the call is right in every other check), and the call with no
  // Piece: line is refused in this run (so a refusal shows when there is one).
  assert.equal(await refusal(agentCall()), null, 'control: the call with run_in_background true');
  assert.match(await refusal(agentCall({ prompt: 'Task: add the test', run_in_background: false })) ?? '', /no "Piece:" line/, 'control: a refusal shows in this run');
  const CALLED = { agent_id: FAKE_AGENT, agent_type: ccType('lead') };
  const cases = TYPES.map((type) => ({ label: `${type}, main session, false`, input: agentCall({ subagent_type: ccType(type), run_in_background: false }), top: {} }));
  cases.push(
    { label: 'implementer, called agent, false', input: agentCall({ run_in_background: false }), top: CALLED },
    { label: 'implementer, main session, text "false"', input: agentCall({ run_in_background: 'false' }), top: {} },
    { label: 'implementer, called agent, text "false"', input: agentCall({ run_in_background: 'false' }), top: CALLED },
  );
  const reasons = await Promise.all(cases.map(({ input, top }) => refusal(input, top)));
  const refused = [];
  cases.forEach(({ label }, i) => { if (reasons[i] !== null) refused.push(`${label}: ${reasons[i].slice(0, 90)}`); });
  assert.deepEqual(refused, []);
});

test('B8 keeps: the guard still refuses an Agent call with no Piece: line and an Agent call of a type outside the seven (general-purpose), also when run_in_background is false', async () => {
  assert.match(await refusal(agentCall({ prompt: 'Task: add the test\nAcceptance: pytest passes', run_in_background: false })) ?? '', /the Agent prompt has no "Piece:" line/, 'no Piece: line');
  assert.match(await refusal(agentCall({ subagent_type: 'general-purpose', run_in_background: false })) ?? '', /the Agent call names subagent_type "general-purpose"/, 'type general-purpose');
});

describe('cc-native-fields', { concurrency: 16 }, () => { for (const [name, fn] of tests) nodeTest(name, fn); });
