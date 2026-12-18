// Tests of the change of ../called-files.mjs made for the Claude Code plugin (the plugin design of the plan folder, "The changes of
// `S\scripts\called-files.mjs`"; spec M3): SubagentStart takes the `agent_type` `agent-swarm:agent-swarm-<type>` (the plugin's name and a
// colon in front) and `agent-swarm-<type>`; a type with another name in front of the colon is not taken. A test whose name starts `A`
// is about that change.
// Every run has a HOME and a working folder of the test's own, so that no result depends on a skill installed on the PC that runs the tests.
// How the cases reach the hook: called-files.mjs exports no function (it runs at import). A case that checks what the hook decides sends its
// payload to a process started with `--batch` (one JSON payload per stdin line, one line out per payload, the same `render` as the stdin form),
// which answers many cases. The cases run at the same time (the suite below). W1 shows that the stdin form prints what the --batch form prints.
// Run: node --test scripts\tests\called-files-own-folder.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (the files beside it are copied with it).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = process.env.CALLED_FILES_HOOK ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'called-files.mjs');
// Cases run at once, and --batch processes per script and environment.
const CONCURRENCY = 40;
const MAX_SERVERS = 2;

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-own-folder-')));
after(async () => {
  await closeServers();
  rmSync(root, { recursive: true, force: true });
});
const folder = (...parts) => { const dir = join(root, ...parts); mkdirSync(dir, { recursive: true }); return dir; };

/** The hook as `dir\called-files.mjs` with the files beside it, and a stub plan-make.mjs when the hook has none beside it. Returns the script's path. */
function putScripts(dir) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dirname(HOOK), { withFileTypes: true })) {
    if (entry.isFile()) copyFileSync(join(dirname(HOOK), entry.name), join(dir, entry.name));
  }
  copyFileSync(HOOK, join(dir, 'called-files.mjs'));
  if (!existsSync(join(dir, 'plan-make.mjs'))) writeFileSync(join(dir, 'plan-make.mjs'), '// stub\n');
  return join(dir, 'called-files.mjs');
}

const EMPTY_HOME = folder('empty-home');      // a HOME with no skill in it
const PROJECT = folder('project');            // the working folder of every run: no skills folder in it
const SCRIPT = putScripts(folder('copy', 'scripts'));

// ---- calls ----------------------------------------------------------------------------------------------------------
/**
 * The environment of a run: the PC's own, with HOME and USERPROFILE as the test says, and
 * PLAN_FILE_CLOCK=node (the local time of a new plan is node's: no powershell.exe is started to read it).
 */
function envOf({ home = EMPTY_HOME } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!['HOME', 'USERPROFILE'].includes(key.toUpperCase())) env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  env.PLAN_FILE_CLOCK = 'node';
  return env;
}

/** One run of `node <script> <args>` as a process, in the working folder PROJECT: { status, stdout, stderr }; `input` goes to stdin. */
const spawnRun = (script, args, { input, env }) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { cwd: PROJECT, env, windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', () => {});
  child.on('error', reject);
  child.on('close', status => resolve({ status, stdout, stderr }));
  child.stdin.end(input);
});

// A --batch process: one payload per stdin line, the answer of each (the JSON string of what the stdin form prints, '' for
// nothing) on one stdout line, in the order the lines came. A script and an environment have up to MAX_SERVERS of them; a payload goes to an idle one,
// else to a new one while there are fewer than MAX_SERVERS, else to the one with the fewest payloads waiting.
const pools = new Map();
function startServer(script, env) {
  const unit = spawn(process.execPath, [script, '--batch'], { cwd: PROJECT, env, windowsHide: true });
  const server = { unit, pending: [], buffer: '', stderr: '' };
  unit.stdout.setEncoding('utf8').on('data', chunk => {
    server.buffer += chunk;
    for (let at = server.buffer.indexOf('\n'); at >= 0; at = server.buffer.indexOf('\n')) {
      const line = server.buffer.slice(0, at);
      server.buffer = server.buffer.slice(at + 1);
      server.pending.shift()?.resolve(JSON.parse(line));
    }
  });
  unit.stderr.setEncoding('utf8').on('data', chunk => { server.stderr += chunk; });
  unit.stdin.on('error', () => {});
  const fail = error => { for (const p of server.pending.splice(0)) p.reject(error); };
  unit.on('error', fail);
  server.exited = new Promise(resolve => unit.on('close', status => {
    fail(new Error(`the hook (--batch) exited ${status} with answers owing: ${server.stderr}`));
    resolve({ status, stderr: server.stderr });
  }));
  return server;
}
/** What the stdin form of `script` prints for `payload` ('' for nothing), asked of a --batch process. */
function hookOut(script, payload, options) {
  const key = `${script}\n${JSON.stringify(options ?? {})}`;
  const pool = pools.get(key) ?? [];
  pools.set(key, pool);
  let server = pool.find(s => s.pending.length === 0);
  if (!server && pool.length < MAX_SERVERS) { server = startServer(script, envOf(options)); pool.push(server); }
  server ??= pool.reduce((best, s) => (s.pending.length < best.pending.length ? s : best));
  return new Promise((resolve, reject) => {
    server.pending.push({ resolve, reject });
    server.unit.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}
/** Ends every --batch process (its stdin) and returns how each exited. */
async function closeServers() {
  const all = [...pools.values()].flat();
  pools.clear();
  for (const server of all) server.unit.stdin.end();
  const timer = setTimeout(() => { for (const server of all) server.unit.kill(); }, 20_000);
  const exits = await Promise.all(all.map(server => server.exited));
  clearTimeout(timer);
  return exits;
}

describe('called-files.mjs agent_type', { concurrency: CONCURRENCY }, () => {
// ---- the way the cases reach the hook -------------------------------------------------------------------------------------
test('W1 the stdin form of the hook (a process) prints what its --batch form prints, for a SubagentStart text, a SessionStart (compact) text and no byte; the stdin form exits 0', async () => {
  const payloads = [
    startPayload('agent-swarm:agent-swarm-investigator', 'a1b2c3d4e5f607182'),
    { ...startPayload('agent-swarm:agent-swarm-designer', 'a1b2c3d4e5f607184'), hook_event_name: 'SessionStart', source: 'compact' },
    startPayload('other:agent-swarm-lead', 'a1b2c3d4e5f607183'),
  ];
  const viaStdin = await Promise.all(payloads.map(async payload => {
    const r = await spawnRun(SCRIPT, [], { input: JSON.stringify(payload), env: envOf() });
    assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
    return r.stdout;
  }));
  for (const [index, payload] of payloads.entries()) {
    assert.equal(await hookOut(SCRIPT, payload), viaStdin[index], `${payload.hook_event_name} ${payload.agent_type}`);
  }
  for (const index of [0, 1]) assert.notEqual(viaStdin[index], '', `control: payload ${index} gives a text`);
  assert.equal(viaStdin[2], '', 'control: another name in front of the colon gives no byte');
});

// ---- SubagentStart takes `agent-swarm:agent-swarm-<type>` --------------------------------------------------------
// The payload of a SubagentStart of Claude Code 2.1.325 (a run of the trial plugin; the paths are made neutral).
const startPayload = (agentType, agentId) => ({
  session_id: 'c0c0c009-0000-4000-8000-000000000009',
  transcript_path: join(root, '.claude', 'projects', 'project', 'c0c0c009-0000-4000-8000-000000000009.jsonl'),
  cwd: PROJECT,
  prompt_id: 'c0c0c010-0000-4000-8000-000000000010',
  agent_id: agentId,
  agent_type: agentType,
  hook_event_name: 'SubagentStart',
});
/** The raw stdout of the hook on a SubagentStart of `agentType`; '' when it prints none. */
const startOut = (agentType, agentId) => hookOut(SCRIPT, startPayload(agentType, agentId));
// What the hook prints at SubagentStart for each of the seven types (lines 1 to 4 of M18, the hooks design) is held in
// called-files-start.test.mjs, which also holds the `agent-swarm:agent-swarm-<type>` and `agent-swarm-<type>` forms and the five
// types with no plan. Here only which `agent_type` the hook takes is held: a control must see an answer, and an answer
// (M18's lines) names the agent's id.
/** The output is a SubagentStart answer of the hook whose text names the agent's id. */
function assertStartAnswer(out, agentId, what) {
  assert.notEqual(out, '', `${what}: the hook printed no output`);
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed), ['hookSpecificOutput'], what);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SubagentStart', what);
  const text = parsed.hookSpecificOutput.additionalContext;
  assert.equal(typeof text, 'string', what);
  assert.ok(text.includes(agentId), `${what}: the text does not name the agent id ${agentId}:\n${text}`);
}
const AGENT_IDS = { lead: 'a0000000000000005', designer: 'a0f9e8d7c6b5a4938', other: 'a1b2c3d4e5f607182' };

test('A6 SubagentStart with another name in front of the colon, or none of the skill\'s agents, gives no line: other:agent-swarm-lead, other:agent-swarm-designer, affordable-agent-swarm:agent-swarm-lead, general-purpose', async () => {
  assertStartAnswer(await startOut('agent-swarm-lead', AGENT_IDS.lead), AGENT_IDS.lead, 'control: the lead');
  assertStartAnswer(await startOut('agent-swarm-designer', AGENT_IDS.designer), AGENT_IDS.designer, 'control: the designer');
  for (const agentType of ['other:agent-swarm-lead', 'other:agent-swarm-designer', 'affordable-agent-swarm:agent-swarm-lead', 'general-purpose']) {
    assert.equal(await startOut(agentType, AGENT_IDS.other), '', agentType);
  }
});
});

// It stands after the suite above (a test at this level starts when the one before it, the suite, has ended) and ends the --batch processes, which the cases
// above asked for the text of the stdin form: each exits 0 with nothing on stderr, as the exit code of every run was held before.
test('Z1 every --batch worker or process of the cases above exited 0 with nothing on stderr', async () => {
  const exits = await closeServers();
  assert.ok(exits.length > 0, 'the --batch processes ran');
  for (const exit of exits) assert.deepEqual(exit, { status: 0, stderr: '' });
});
