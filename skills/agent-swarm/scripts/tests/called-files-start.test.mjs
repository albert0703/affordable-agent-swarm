// Tests of the start text of ../called-files.mjs: row HE of the hooks design («Cut into pieces», piece 48 of step 4), by
// «M18: the SubagentStart text», «M6: the compaction row» and «Shared part 4», and by the text design (terms T7, T15, T18, T21).
// A called agent in Claude Code is told, at its SubagentStart and again at its own compaction (SessionStart with an agent_id), who it
// is, its note file, its plan when it is a lead or a designer, and his last 10 messages (lines 1 to 4 of M18). The two events give this
// text with or without a `harness` field in the payload (DSH sends neither of them to this script); `harness: 'claude-code'` is what
// `translate` of cc-hook.mjs adds, and the payloads here carry it. UserPromptSubmit, Compacted and --print are DSH's, as before: a
// UserPromptSubmit payload with `harness: 'claude-code'` gets no byte (the caller's ruling on row HE's clause for `textFor`).
//
// Names of the tests (the case of row HE's cell they hold):
//   K  the harness of this file is sound (the reference dump, the DSH-name check finds a name: K0; the check of the filled line: K1)
//   S  SubagentStart: lines 1 to 4 for the seven types (S1), the agent_type forms and the types outside the seven (S2, S3), the same text
//      with no `harness` field (S4)
//   P  a lead's or designer's plan: made in a temp cwd and left as it is on a second call (P1), two agents (P2), a worktree agent (P3)
//   L  line 3 over 10,000 characters becomes the command (the limit itself L1, a lead L2)
//   V  the missing or failed values of M18: a (V1, V2), b (V3), c (V4, V5, V6), d (V7), the plan's write fault (V8)
//   C  SessionStart at an agent's compaction: the seven types (C1), none with no agent_id (C2), a type outside the seven (C3), the plan stands (C4)
//   T  the texts of called-files.mjs :122, :142, :156 per harness (T122-cc, T122-T156-dsh, T142-dsh, T142-cc). :123 has no case: no input
//      prints it, and its Claude Code form is M18's line 2 on a write fault (V8)
//   D  DSH unchanged: UserPromptSubmit with start fields (D3), Compacted (D4), --print (D5)
//   U  UserPromptSubmit with `harness: 'claude-code'` gives no byte: the seven types (U1), an unknown type and a trial line (U2)
//   W  the way the cases below reach the hook: the stdin form and the --batch form print the same (W1)
//   Z  no file is written outside the temp folders (Z1)
//   Row HG (the hooks design, «After the six pieces», part "The timer's minutes in the start texts"): M18's text ends with the filled
//   line `fill(CLAUDE_CODE.MARKS_TEXT, { think: fmtMin(thinkMs), close: fmtMin(closeMs) })`, for the seven types, at SubagentStart and in the
//   compaction branch, also when lines 3 and 4 are left out; the 10,000-character rule counts the text with it. Every start text below holds
//   it as its last line (`assertStart`, and the whole texts of L1, L2, V4, V5, V6, V8). The marks come from the options of the hook's
//   environment (the defaults of the reader, `DEFAULTS` of ../settings.mjs, when none is set; no mark is a figure of this file's own):
//   G  the filled line for the seven types and both events, for the defaults, 10 and 20, a fraction and a problem value (G1), with no
//      transcript_path (G2), with a reader or a texts module that cannot be loaded (G3), no line in DSH's texts (G4)
//   L3 the 10,000-character rule counts the filled line of the minutes the user set
//   The spec does not say whether a blank line stands between line 4 and the filled line (:737: "its last line"): the cases take either.
// A Claude Code case holds what the spec writes out (M18's lines word for word), `dshHits` giving [] (spec R8), and what each of
// the four lines is for; it holds no wording of its own where part 1 gives none. A DSH case holds the text of `main` word for word.
// Every run has a HOME, a DSH_HOME, a copy of the skill and a working folder of the test's own, in a temp folder.
// How the cases reach the hook: called-files.mjs exports no function (it runs at import), so it runs unmodified as the main module of a
// worker thread (no node start). A case that checks what the hook decides sends its payload to a worker started with `--batch` (one JSON
// payload per stdin line, one line out per payload, the same `render` as the stdin form): one worker answers many cases. A case of the CLI
// (`--print`) and the reader's output run the script as a worker of its own. The cases run at the same time (the suite below). A worker has
// the environment of the case in process.env, but os.homedir() in it is the real one, so the state folder of the plan is set by
// PLAN_FILE_STATE_DIR (envOf), and every copy of the skill here holds its SKILL.md above its scripts, which the hook takes before any home.
// W1 shows that the stdin form (a process) prints what the --batch form prints; W2 that a worker and a process print the same.
// Run: node --test scripts/tests/called-files-start.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (the files beside it are copied with it).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dshHits } from './dsh-names.mjs';
import { DEFAULTS } from '../settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK = process.env.CALLED_FILES_HOOK ?? join(HERE, '..', 'called-files.mjs');
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const PLAN_TYPES = ['lead', 'designer'];
// An agent id is `a` and 16 hex digits (the start notes); each type gets one of its own, so a copied or crossed id shows.
const IDS = {
  lead: 'a1b2c3d4e5f607181', designer: 'a2c3d4e5f6a718292', investigator: 'a3d4e5f6a7b8c9d03', implementer: 'a4e5f6a7b8c9d0e14',
  'test-writer': 'a5f6a7b8c9d0e1f25', reviewer: 'a6a7b8c9d0e1f2a36', helper: 'a7b8c9d0e1f2a3b47',
};
const SESSION_ID = 'c0c0c009-0000-4000-8000-000000000009';
// Cases run at once, runs (worker or process) alive at once, and --batch workers per copy of the hook and environment (see `hook`).
const CONCURRENCY = 40;
const MAX_RUNS = 12;
const MAX_SERVERS = 8;

// What this file looks at before any run, for Z1.
const HOOK_DIR = dirname(HOOK);
const filesOf = dir => readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isFile())
  .map(entry => `${entry.name}:${statSync(join(dir, entry.name)).size}:${statSync(join(dir, entry.name)).mtimeMs}`).sort().join('\n');
const BEFORE = { hookDir: filesOf(HOOK_DIR), cwdHasPlan: existsSync(join(process.cwd(), 'plan')) };

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-start-')));
// The --batch workers are ended before the tree is removed.
after(async () => {
  await closeServers();
  rmSync(root, { recursive: true, force: true });
});
const folder = (...parts) => { const dir = join(root, ...parts); mkdirSync(dir, { recursive: true }); return dir; };
let counter = 0;
const work = () => folder(`work-${++counter}`);
const HOME = folder('home');
const DSH_EMPTY = folder('dsh-home');
const STATE_DIR = join(HOME, '.agent-swarm', 'state'); // where the plan's state file goes: the folder plan-lib.mjs takes under HOME (a worker's os.homedir() is the real one)
const SPAWN_CWD = folder('spawn-cwd'); // the working folder of every process the cases start: no hook writes a file of its own here

/**
 * A copy of the skill's folder: SKILL.md, references\called.md and <type>.md, and every file of the hook's folder in scripts\.
 * `replace` { 'settings.mjs': <source> } writes a file of the copy's scripts\ with that source in place of the real one; `remove` [<name>] leaves the file out.
 */
function makeSkill(name, { noCalled = false, replace = {}, remove = [] } = {}) {
  const dir = folder(name);
  const scripts = folder(name, 'scripts');
  writeFileSync(join(dir, 'SKILL.md'), '---\nname: agent-swarm\n---\n');
  mkdirSync(join(dir, 'references'), { recursive: true });
  for (const file of ['called', ...TYPES]) {
    if (!(noCalled && file === 'called')) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  }
  for (const entry of readdirSync(HOOK_DIR, { withFileTypes: true })) {
    if (entry.isFile() && !remove.includes(entry.name)) copyFileSync(join(HOOK_DIR, entry.name), join(scripts, entry.name));
  }
  copyFileSync(HOOK, join(scripts, 'called-files.mjs'));
  for (const [file, source] of Object.entries(replace)) writeFileSync(join(scripts, file), source);
  return { dir, scripts, script: join(scripts, 'called-files.mjs') };
}
const SKILL = makeSkill('skill');
const SKILL_NO_CALLED = makeSkill('skill-no-called', { noCalled: true });

// ---- calls ----------------------------------------------------------------------------------------------------------
/**
 * The environment of a run: the PC's own, without HOME, USERPROFILE, DSH_*, CLAUDE_* and AGENT_SWARM* names, with the test's own HOME and DSH_HOME,
 * the state folder of the plan in HOME, and PLAN_FILE_CLOCK=node (the local time of a new plan is node's: no powershell.exe is started to read it).
 */
function envOf(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(DSH_|CLAUDE_|AGENT_SWARM|HOME$|USERPROFILE$)/i.test(key)) env[key] = value;
  }
  return { ...env, HOME, USERPROFILE: HOME, DSH_HOME: DSH_EMPTY, PLAN_FILE_STATE_DIR: STATE_DIR, PLAN_FILE_CLOCK: 'node', ...extra };
}

// A run (a worker or a process) goes at the same time as others, at most MAX_RUNS of the one-run kind.
let running = 0;
const waiting = [];
async function slot(task) {
  if (running >= MAX_RUNS) await new Promise(resolve => waiting.push(resolve));
  running += 1;
  try { return await task(); } finally { running -= 1; waiting.shift()?.(); }
}
/** One run of `node <script> <args>` as a process: { status, stdout, stderr }; `input` goes to stdin. */
const spawnRun = (script, args, { input, env, cwd = SPAWN_CWD }) => slot(() => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { cwd, env, windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', () => {});
  child.on('error', reject);
  child.on('close', status => resolve({ status, stdout, stderr }));
  child.stdin.end(input);
}));
/**
 * One run of `script` as the main module of a worker, the file as it is (M7): `args` are in process.argv, `env` is process.env, the exit code is
 * the worker's. { status, stdout, stderr, error }: `error` is the error of a script that threw out of its load (a worker has no stderr line for it).
 * It has no stdin and the working folder of this process.
 */
const workerRun = (script, args, { env }) => slot(() => new Promise(resolve => {
  const worker = new Worker(pathToFileURL(script), { argv: args, env, stdout: true, stderr: true });
  let stdout = '';
  let stderr = '';
  let error;
  const ended = [worker.stdout, worker.stderr].map(stream => new Promise(done => stream.on('end', done)));
  worker.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  worker.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  worker.on('error', e => { error = e; });
  worker.on('exit', status => Promise.all(ended).then(() => resolve({ status, stdout, stderr, error })));
}));

/** The stdout of the stdin form of the hook copy `skill`, as a process of its own; `payload` goes to stdin as JSON (a key whose value is undefined is left out). */
async function viaStdinOf(skill, payload, extraEnv) {
  const r = await spawnRun(skill.script, [], { input: JSON.stringify(payload), env: envOf(extraEnv) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r.stdout;
}
/** The stdout of `--print <args>` of the hook copy `skill`, as a worker. */
async function printOf(skill, args, extraEnv) {
  const r = await workerRun(skill.script, ['--print', ...args], { env: envOf(extraEnv) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr} ${r.error?.stack ?? ''}`);
  return r.stdout;
}

// A --batch worker: one payload per stdin line, the answer of each (the JSON string of what the stdin form prints, '' for nothing) on one stdout line,
// in the order the lines came. A copy of the hook and an environment have up to MAX_SERVERS of them; a payload goes to an idle one, else to a new one
// while there are fewer than MAX_SERVERS, else to the one with the fewest payloads waiting. A start text that has a transcript runs the reader of
// the transcript as a process (called-files.mjs:152) and waits for it, so a few workers answer at the same time.
const pools = new Map();
function startServer(script, env) {
  const worker = new Worker(pathToFileURL(script), { argv: ['--batch'], env, stdin: true, stdout: true, stderr: true });
  const server = { worker, pending: [], buffer: '', stderr: '' };
  worker.stdout.setEncoding('utf8').on('data', chunk => {
    server.buffer += chunk;
    for (let at = server.buffer.indexOf('\n'); at >= 0; at = server.buffer.indexOf('\n')) {
      const line = server.buffer.slice(0, at);
      server.buffer = server.buffer.slice(at + 1);
      server.pending.shift()?.resolve(JSON.parse(line));
    }
  });
  worker.stderr.setEncoding('utf8').on('data', chunk => { server.stderr += chunk; });
  const fail = error => { for (const p of server.pending.splice(0)) p.reject(error); };
  worker.on('error', fail);
  server.exited = new Promise(resolve => worker.on('exit', status => {
    fail(new Error(`the hook (--batch) exited ${status} with answers owing: ${server.stderr}`));
    resolve({ status, stderr: server.stderr });
  }));
  return server;
}
/** What the stdin form of the hook prints for `payload` (a string, '' for nothing), asked of a --batch worker. */
function hook(skill, payload, extraEnv) {
  const key = `${skill.script}\n${JSON.stringify(extraEnv ?? {})}`;
  const pool = pools.get(key) ?? [];
  pools.set(key, pool);
  let server = pool.find(s => s.pending.length === 0);
  if (!server && pool.length < MAX_SERVERS) { server = startServer(skill.script, envOf(extraEnv)); pool.push(server); }
  server ??= pool.reduce((best, s) => (s.pending.length < best.pending.length ? s : best));
  return new Promise((resolve, reject) => {
    server.pending.push({ resolve, reject });
    server.worker.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}
/** Ends every --batch worker (its stdin) and returns how each exited. */
async function closeServers() {
  const all = [...pools.values()].flat();
  pools.clear();
  for (const server of all) server.worker.stdin.end();
  const timer = setTimeout(() => { for (const server of all) server.worker.terminate(); }, 20_000);
  const exits = await Promise.all(all.map(server => server.exited));
  clearTimeout(timer);
  return exits;
}

/** The additionalContext of a run's output, '' when the hook printed none; the shape of the output is held here. */
function context(out, event) {
  if (out === '') return '';
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(parsed.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName']);
  assert.equal(parsed.hookSpecificOutput.hookEventName, event);
  assert.equal(typeof parsed.hookSpecificOutput.additionalContext, 'string');
  return parsed.hookSpecificOutput.additionalContext;
}
const startText = async (skill, payload, extraEnv) => context(await hook(skill, payload, extraEnv), payload.hook_event_name);
const cli = async (skill, args, extraEnv) => (await printOf(skill, args, extraEnv)).replace(/\r?\n$/, '');
/** A text without the whitespace at its end: the spec writes lines, not what follows the last one. */
const body = text => text.replace(/\s+$/, '');

/** A transcript of Claude Code with one typed message per text, in the form of the fixtures of dump-transcript.test.mjs. */
function makeTranscript(name, texts) {
  const row = (text, index) => JSON.stringify({
    type: 'user', timestamp: `2026-03-04T09:${String(Math.floor((index + 1) / 60)).padStart(2, '0')}:${String((index + 1) % 60).padStart(2, '0')}.000Z`,
    message: { role: 'user', content: text }, origin: { kind: 'human' }, turnOrigin: 'human', promptSource: 'sdk', turnPosition: { index },
  });
  const file = join(folder('transcripts'), `${name}.jsonl`);
  writeFileSync(file, `${texts.map(row).join('\n')}\n`);
  return file;
}
const messageTexts = count => Array.from({ length: count }, (_, i) => `HM${String(i + 1).padStart(2, '0')} his message number ${i + 1}`);
const TRANSCRIPT = makeTranscript('twelve', messageTexts(12));

/** The payload of a SubagentStart or a SessionStart (compact) of `type` as `translate` gives it; a key set to undefined is left out. */
function payloadOf(event, type, fields = {}) {
  const base = {
    session_id: SESSION_ID, transcript_path: TRANSCRIPT, cwd: work(), agent_id: IDS[type], agent_type: `agent-swarm:agent-swarm-${type}`,
    hook_event_name: event, harness: 'claude-code',
  };
  if (event === 'SessionStart') base.source = 'compact';
  return { ...base, ...fields };
}

// ---- expected texts: M18's lines, word for word ---------------------------------------------------------------------
const article = type => (/^[aeiou]/.test(type) ? 'an' : 'a');
const line1 = (type, id) => `agent-swarm: you are ${article(type)} ${type}. Your agent id is ${id}. Your note file is ${type}-${id.slice(0, 8)}.md, in the folder of the PLAN.md your Piece: line names.`;
const planFileOf = (cwd, id) => join(cwd, 'plan', id.slice(0, 8), 'PLAN.md');
const line2Plan = planFile => `Your plan: ${planFile}. The spec of a step is a file SPEC-<id>.md beside it, by the template the plan names.`;
const LINE2_NO_ID8 = 'No plan was made: your agent id does not begin with 8 hex digits. Tell your caller in a message that does not begin RETURN, and go on.';
const LINE2_NO_CWD = 'No plan was made: the hook got no working folder. Tell your caller in a message that does not begin RETURN, and go on.';
const HEADER = "The human's last 10 messages, oldest first:";
const line4 = transcript => `The main session's transcript: ${transcript}. Give it to dump-transcript.cjs with --transcript.`;
const commandLine = (skill, transcript) => `The human's last 10 messages: run node "${join(skill.scripts, 'dump-transcript.cjs')}" --transcript "${transcript}" --human --last 10`;
const LIMIT = 10000;
// The filled line of row HG (the hooks design): the span between the backticks of :734 (copied by a script, not typed:
// the test writer's extract script), with the two minutes put in. The minutes are `DEFAULTS` of the reader when no option is set;
// a case that sets options gives its own figures as inputs.
const MARKS_TEXT = "The timer's check comes at <think> minutes of an agent's run, and its close at <close> minutes. The user changes the two with the settings check_minutes and close_minutes (TUNING.md). The newest line of this kind is the one that holds.";
/** The words of MARKS_TEXT before its first minutes: the part of the filled line that is the same for any minutes ("The timer's check comes at "). */
const MARKS_HEAD = MARKS_TEXT.slice(0, MARKS_TEXT.indexOf('<think>'));
const marksLine = (think, close) => MARKS_TEXT.replace('<think>', () => String(think)).replace('<close>', () => String(close));
const DEFAULT_MARKS = marksLine(DEFAULTS.check_minutes, DEFAULTS.close_minutes);
/** The options of the hook's environment (`CLAUDE_PLUGIN_OPTION_<KEY>`, as Claude Code gives them to a hook): { check_minutes: '10' } -> { CLAUDE_PLUGIN_OPTION_CHECK_MINUTES: '10' }. */
const optionsEnv = options => Object.fromEntries(Object.entries(options).map(([key, value]) => [`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`, value]));

/**
 * The stdout of `dump-transcript.cjs --transcript <file> --human --last 10`, the reader line 3 of M18 puts after its header. It depends on the
 * script and the file alone, so a transcript is read once.
 */
const dumps = new Map();
function dumpOf(skill, transcript) {
  const key = `${skill.scripts}\n${transcript}`;
  if (!dumps.has(key)) {
    dumps.set(key, workerRun(join(skill.scripts, 'dump-transcript.cjs'), ['--transcript', transcript, '--human', '--last', '10'], { env: envOf() })
      .then(r => { assert.equal(r.status, 0, r.stderr); return r.stdout; }));
  }
  return dumps.get(key);
}

/**
 * `text` without the whitespace at its end, and without the filled line `marks` that ends it: the filled line is the last line (the hooks design
 * :737); that a blank line stands or not between it and the line before is not held. Fails when the text does not end with `\n<marks>`.
 */
function withoutMarks(text, marks, what) {
  const all = body(text);
  assert.ok(all.endsWith(`\n${marks}`), `${what}: the filled line of the timer's minutes is not the last line (wanted: ${JSON.stringify(marks)}):\n${all}`);
  return all.slice(0, all.length - marks.length).replace(/\s+$/, '');
}
/** The text is `lines` joined by newlines, then the filled line `marks` (the default minutes unless a case gives them). */
function assertLinesThenMarks(text, lines, what, marks = DEFAULT_MARKS) {
  assert.equal(withoutMarks(text, marks, what), lines.join('\n'), what);
}
/**
 * The text of lines 1 to 4 and the filled line: line 1; for a lead or a designer line 2 (`line2`, else the plan's path); the header and the
 * reader's output; line 4; the filled line of `marks` last. The whitespace between the header and the reader's output is not held, the
 * order and the content are.
 */
async function assertStart(text, { type, id = IDS[type], cwd, skill = SKILL, transcript = TRANSCRIPT, line2, marks = DEFAULT_MARKS }) {
  const head = [line1(type, id)];
  if (PLAN_TYPES.includes(type)) head.push(line2 ?? line2Plan(planFileOf(cwd, id)));
  const prefix = `${head.join('\n')}\n`;
  assert.ok(text.startsWith(prefix), `${type}: the text does not begin with line 1${PLAN_TYPES.includes(type) ? ' and line 2' : ''}:\n${prefix}\n--- the text:\n${text}`);
  // `marks` null: a text with no filled line (G3: the reader or the texts module cannot be loaded), which must then hold no part of it
  if (marks === null) assert.ok(!text.includes(MARKS_HEAD), `${type}: the text holds a filled line though none is wanted:\n${text}`);
  const rest = marks === null ? body(text.slice(prefix.length)) : withoutMarks(text.slice(prefix.length), marks, type);
  assert.ok(rest.startsWith(HEADER), `${type}: line 3's header does not follow:\n${rest}`);
  const tail = line4(transcript);
  assert.ok(rest.endsWith(`\n${tail}`), `${type}: line 4 is not the line before the filled line:\n${rest}`);
  const middle = rest.slice(HEADER.length, rest.length - tail.length - 1);
  assert.equal(middle.trim(), (await dumpOf(skill, transcript)).trim(), `${type}: what line 3 holds after its header is not the reader's output`);
}
/** A folder's path is not DSH's: it comes out of a text before `dshHits` (a skill folder under `.dsh`, as this checkout lies). */
const scrubPath = (text, dir) => text.split(dir).join('').split(dir.replaceAll('\\', '/')).join('');
const assertClean = (text, what) => assert.deepEqual(dshHits(scrubPath(text, root)), [], `${what}: a name of DSH in the text:\n${text}`);
/** `task(type, event)` for each pair, all at once; the first failure is the one that shows. */
const eachPair = (types, events, task) => Promise.all(types.flatMap(type => events.map(event => task(type, event))));

describe('called-files.mjs start text', { concurrency: CONCURRENCY }, () => {
// ---- K: the harness of this file ----------------------------------------------------------------------------------------
test('K0 the reference dump holds his last 10 messages of 12, oldest first; `dshHits` finds a name in a text that has one, and the path taken out is the only thing the scrub removes', async () => {
  const dump = await dumpOf(SKILL, TRANSCRIPT);
  assert.ok(!dump.includes('HM01 ') && !dump.includes('HM02 '), 'the first two of 12 messages are left out');
  const at = n => dump.indexOf(`HM${String(n).padStart(2, '0')} `);
  for (let n = 3; n < 12; n += 1) assert.ok(at(n) !== -1 && at(n) < at(n + 1), `HM${n} comes before HM${n + 1}`);
  assert.notDeepEqual(dshHits('Use send_message to wake the agent.'), []);
  const under = 'C:\\x\\.dsh\\skills\\agent-swarm';
  const text = `node "${under}\\scripts\\dump-transcript.cjs" --human`;
  assert.notDeepEqual(dshHits(text), [], 'control: a skill folder under .dsh is a hit');
  assert.deepEqual(dshHits(scrubPath(text, under)), [], 'the folder taken out first');
  assert.notDeepEqual(dshHits(scrubPath('Use send_message to wake the agent.', under)), [], 'a name outside the path stays');
});

test('K1 assertStart takes a text that ends with the filled line of the minutes it is given, and refuses one that ends with other minutes, one with a line after the filled line, and one without it (a text made here, no hook run)', async () => {
  const type = 'investigator';
  const dump = (await dumpOf(SKILL, TRANSCRIPT)).trimEnd();
  const made = marks => `${[line1(type, IDS[type]), HEADER, dump, line4(TRANSCRIPT), marks].join('\n')}\n`;
  const unmarked = `${[line1(type, IDS[type]), HEADER, dump, line4(TRANSCRIPT)].join('\n')}\n`;
  assert.notEqual(marksLine(10, 20), DEFAULT_MARKS, 'the two fillings differ');
  await assertStart(made(DEFAULT_MARKS), { type });
  await assertStart(made(marksLine(10, 20)), { type, marks: marksLine(10, 20) });
  await assertStart(unmarked, { type, marks: null });
  await assert.rejects(assertStart(made(marksLine(10, 20)), { type }), /not the last line/, 'a text with 10 and 20 is not one with the defaults');
  await assert.rejects(assertStart(`${made(DEFAULT_MARKS)}one more line\n`, { type }), /not the last line/, 'a line after the filled line');
  await assert.rejects(assertStart(unmarked, { type }), /not the last line/, 'no filled line');
  await assert.rejects(assertStart(made(DEFAULT_MARKS), { type, marks: null }), /holds a filled line/, 'a filled line where none is wanted');
});

// ---- W: the way the cases reach the hook ------------------------------------------------------------------------------------
test('W1 the stdin form of the hook (a process) prints what its --batch form (a worker) prints, for a payload of each kind below (a text of each event, a text that makes a plan, a DSH text, no byte); the stdin form exits 0', async () => {
  const payloads = [
    payloadOf('SubagentStart', 'investigator'),
    payloadOf('SubagentStart', 'lead'),
    payloadOf('SessionStart', 'designer'),
    upsPayload('reviewer'),
    { hook_event_name: 'Compacted', prompt: dispatchOf('lead'), cwd: work() },
    payloadOf('SubagentStart', 'lead', { agent_type: 'general-purpose' }),
    { hook_event_name: 'PostToolUse', prompt: dispatchOf('lead'), cwd: work() },
  ];
  const viaStdin = await Promise.all(payloads.map(payload => viaStdinOf(SKILL, payload)));
  for (const [index, payload] of payloads.entries()) {
    assert.equal(await hook(SKILL, payload), viaStdin[index], `${payload.hook_event_name} ${payload.agent_type ?? payload.prompt}`);
  }
  for (const index of [0, 1, 2, 3, 4]) assert.notEqual(viaStdin[index], '', `control: payload ${index} gives a text`);
  for (const index of [5, 6]) assert.equal(viaStdin[index], '', `control: payload ${index} gives no byte`);
});

test('W2 a worker runs the script as a process does: `--print lead` (a text, exit 0), `--print wizard` (no byte, exit 0) and a copy of the hook without plan-lib.mjs (exit not 0) give the same stdout, stderr and exit code both ways, and the same load error for the third', async () => {
  const noLib = makeSkill('skill-no-plan-lib', { remove: ['plan-lib.mjs'] });
  const cases = [['lead', SKILL], ['wizard', SKILL], ['lead', noLib]];
  for (const [type, skill] of cases) {
    const asProcess = await spawnRun(skill.script, ['--print', type], { env: envOf() });
    const asWorker = await workerRun(skill.script, ['--print', type], { env: envOf() });
    const what = `--print ${type}, ${skill === noLib ? 'no plan-lib.mjs' : 'the copy'}`;
    assert.equal(asWorker.status, asProcess.status, `${what}: exit code`);
    assert.equal(asWorker.stdout, asProcess.stdout, `${what}: stdout`);
    if (skill === noLib) {
      // the load error: a process prints it on stderr, a worker gives it to its parent (the 'error' event); both name the same code
      assert.notEqual(asProcess.status, 0, `${what}: exits other than 0`);
      assert.match(asProcess.stderr, /ERR_MODULE_NOT_FOUND/, `${what}: the process names the missing module`);
      assert.equal(asWorker.error?.code, 'ERR_MODULE_NOT_FOUND', `${what}: the worker names the missing module`);
    } else {
      assert.equal(asWorker.stderr, asProcess.stderr, `${what}: stderr`);
      assert.equal(asProcess.status, 0, `${what}: exits 0`);
    }
  }
  assert.notEqual((await workerRun(SKILL.script, ['--print', 'lead'], { env: envOf() })).stdout, '', 'control: a text is printed');
});

// ---- S: SubagentStart --------------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`S1 SubagentStart (Claude Code), ${type}: lines 1 to 4 of M18${PLAN_TYPES.includes(type) ? ', with line 2 (the plan\'s path)' : ', no line 2'}; dshHits gives []`, async () => {
    const cwd = work();
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    await assertStart(text, { type, cwd });
    assertClean(text, type);
    assert.equal(existsSync(join(cwd, 'plan')), PLAN_TYPES.includes(type), 'a plan folder is made for a lead and a designer alone');
  });
}

test('S2 SubagentStart: `agent-swarm-<type>` with no prefix gives the same text as `agent-swarm:agent-swarm-<type>`', async () => {
  const cwd = work();
  for (const type of ['investigator', 'test-writer']) {
    const prefixed = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    await assertStart(prefixed, { type, cwd });
    assert.equal(await startText(SKILL, payloadOf('SubagentStart', type, { cwd, agent_type: `agent-swarm-${type}` })), prefixed, type);
  }
});

test('S3 SubagentStart: an agent_type that is none of the seven (another name in front of the colon, another agent, an unknown type) gives no byte; the lead of the same run gives its text', async () => {
  const cwd = work();
  await assertStart(await startText(SKILL, payloadOf('SubagentStart', 'lead', { cwd })), { type: 'lead', cwd });
  for (const agentType of ['general-purpose', 'other:agent-swarm-lead', 'affordable-agent-swarm:agent-swarm-investigator', 'agent-swarm:agent-swarm-wizard', 'Explore']) {
    assert.equal(await hook(SKILL, payloadOf('SubagentStart', 'lead', { cwd, agent_type: agentType })), '', agentType);
  }
});

test('S4 SubagentStart and SessionStart (compact) with no `harness` field in the payload give the same text as with `harness: claude-code`, for a lead (a plan) and an investigator (none): the seven types differ only by that (called-files.mjs:190, 192)', async () => {
  await eachPair(['lead', 'investigator'], ['SubagentStart', 'SessionStart'], async (type, event) => {
    const cwd = work();
    const withField = await startText(SKILL, payloadOf(event, type, { cwd }));
    await assertStart(withField, { type, cwd });
    const without = await startText(SKILL, payloadOf(event, type, { cwd, harness: undefined }));
    assert.equal(without, withField, `${event}, ${type}`);
  });
});

// ---- P: the plan of a lead and a designer -----------------------------------------------------------------------------
for (const type of PLAN_TYPES) {
  test(`P1 ${type}: the plan is made in a temp cwd at the first call, and left as it is at the second (an edit and its time kept); the text is the same`, async () => {
    const cwd = work();
    const payload = payloadOf('SubagentStart', type, { cwd });
    const planFile = planFileOf(cwd, IDS[type]);
    assert.ok(!existsSync(planFile), 'no plan before the first call');
    const first = await startText(SKILL, payload);
    await assertStart(first, { type, cwd });
    assert.ok(existsSync(planFile), `${planFile} was not made`);
    const made = readFileSync(planFile, 'utf8');
    assert.notEqual(made.trim(), '', 'the plan file holds the template');
    const edited = `${made}\nEDITED-BY-THE-AGENT-${type}\n`;
    writeFileSync(planFile, edited);
    const past = new Date('2026-01-02T03:04:05Z');
    utimesSync(planFile, past, past);
    const mtime = statSync(planFile).mtimeMs;
    const planDir = dirname(planFile);
    const folderBefore = readdirSync(planDir).sort();
    const second = await startText(SKILL, payload);
    assert.equal(second, first, 'the second call gives the same text');
    assert.equal(readFileSync(planFile, 'utf8'), edited, 'the plan file is as the agent left it');
    assert.equal(statSync(planFile).mtimeMs, mtime, 'the plan file is not written again');
    assert.deepEqual(readdirSync(planDir).sort(), folderBefore, 'no file is added to the plan folder');
  });
}

test('P2 two leads in one cwd: two ids, two plan folders `plan\\<first 8 characters>`, each text with its own path', async () => {
  const cwd = work();
  const idA = IDS.lead;
  const idB = 'a9e8d7c6b5a493827';
  const [a, b] = await Promise.all([
    startText(SKILL, payloadOf('SubagentStart', 'lead', { cwd, agent_id: idA })),
    startText(SKILL, payloadOf('SubagentStart', 'lead', { cwd, agent_id: idB })),
  ]);
  await assertStart(a, { type: 'lead', id: idA, cwd });
  await assertStart(b, { type: 'lead', id: idB, cwd });
  assert.deepEqual(readdirSync(join(cwd, 'plan')).sort(), [idA.slice(0, 8), idB.slice(0, 8)].sort());
  assert.ok(existsSync(planFileOf(cwd, idA)) && existsSync(planFileOf(cwd, idB)));
});

test('P3 a worktree agent: its cwd differs from CLAUDE_PROJECT_DIR, and the plan is made in its cwd', async () => {
  const project = folder('project-main');
  const worktree = folder('project-worktree');
  const text = await startText(SKILL, payloadOf('SubagentStart', 'lead', { cwd: worktree }), { CLAUDE_PROJECT_DIR: project });
  await assertStart(text, { type: 'lead', cwd: worktree });
  assert.ok(existsSync(planFileOf(worktree, IDS.lead)));
  assert.ok(!existsSync(join(project, 'plan')), 'no plan folder under CLAUDE_PROJECT_DIR');
});

// ---- L: line 3 over 10,000 characters ---------------------------------------------------------------------------------
/**
 * The rule of line 3 at its limit, for the text with the filled line `marks` that the options `extraEnv` give: a text of exactly 10,000
 * characters keeps line 3, a text of 10,001 makes it the command (the filled line is in both counts, the hooks design). The length of
 * the text is calibrated from a run: only the padded last message changes, so the lengths of the lines and of the filled line stay.
 * `tag` is in the names of the case's transcripts: cases that run at the same time write no file of one name.
 */
async function assertLimitRule(type, marks, extraEnv, what, tag) {
  // The transcript's name has one width for every pad, so line 4 has one length: only the last message's length differs.
  const at = async pad => {
    const transcript = makeTranscript(`pad-${tag}-${String(pad).padStart(6, '0')}`, [...messageTexts(9), `HM10${'x'.repeat(pad)}`]);
    return { transcript, text: await startText(SKILL, payloadOf('SubagentStart', type, { transcript_path: transcript }), extraEnv) };
  };
  const base = await at(0);
  await assertStart(base.text, { type, transcript: base.transcript, marks });
  assert.ok(base.text.length < LIMIT, `${what}: the base text is under the limit`);
  const exact = await at(LIMIT - base.text.length);
  assert.equal(exact.text.length, LIMIT, `${what}: the calibration: the padded message is in the text once`);
  await assertStart(exact.text, { type, transcript: exact.transcript, marks });
  const over = await at(LIMIT - base.text.length + 1);
  assert.ok(!over.text.includes('HM10x'), `${what}: over the limit, his last message is not in the text`);
  assertLinesThenMarks(over.text, [line1(type, IDS[type]), commandLine(SKILL, over.transcript), line4(over.transcript)], `${what}: over the limit`, marks);
  assert.ok(!over.text.includes('HM01 '), `${what}: none of his messages is in the text`);
  assertClean(over.text, `${what}: the command form`);
}

test('L1 the whole text of 10,000 characters (the filled line counted) keeps line 3 as it is; 10,001 characters make line 3 the command, lines 1 and 4 and the filled line stay', async () => {
  await assertLimitRule('investigator', DEFAULT_MARKS, undefined, 'no option set', 'l1');
});

test('L3 the 10,000-character rule counts the filled line of the minutes the user set (a fraction: three and four characters against the two and two of the defaults): the text of exactly 10,000 characters keeps line 3, one more makes it the command', async () => {
  assert.ok(65.5 < DEFAULTS.overdue_minutes, 'the fixture: the marks 0.5 < 65.5 stay under the default overdue mark, so the reader takes them');
  await assertLimitRule('investigator', marksLine('0.5', '65.5'), optionsEnv({ check_minutes: '0.5', close_minutes: '65.5' }), 'check_minutes 0.5, close_minutes 65.5', 'l3');
});

test('L2 a lead whose text is over 10,000 characters: lines 1 and 2, the command in place of line 3, line 4, the filled line; the plan is made', async () => {
  const type = 'lead';
  const cwd = work();
  const transcript = makeTranscript('long-ten', Array.from({ length: 10 }, (_, i) => `HL${String(i + 1).padStart(2, '0')} ${'y'.repeat(1500)}`));
  const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd, transcript_path: transcript }));
  assertLinesThenMarks(text, [line1(type, IDS[type]), line2Plan(planFileOf(cwd, IDS[type])), commandLine(SKILL, transcript), line4(transcript)], 'lead, the command form');
  assert.ok(existsSync(planFileOf(cwd, IDS[type])));
  assertClean(text, 'lead, the command form');
});

// ---- V: the missing or failed values of M18 ----------------------------------------------------------------------------
test('V1 (a) agent_id absent, empty, or outside ^[A-Za-z0-9._-]+$: no byte, for a lead and an investigator, and no plan; the same payload with its id gives the text (control)', async () => {
  for (const type of ['lead', 'investigator']) {
    const cwd = work();
    await assertStart(await startText(SKILL, payloadOf('SubagentStart', type, { cwd })), { type, cwd });
    assert.equal(existsSync(join(cwd, 'plan')), type === 'lead', 'control: the plan of the lead is made, none for the investigator');
    for (const bad of [undefined, '', 'a 0123456789abcdef', 'a1b2c3d4/e5f6', 'a1b2c3d4e5f6;rm', 'a1b2c3d4e5f6\\x', `${IDS[type]} `]) {
      const cwdBad = work();
      assert.equal(await hook(SKILL, payloadOf('SubagentStart', type, { cwd: cwdBad, agent_id: bad })), '', `${type}, id ${JSON.stringify(bad)}`);
      assert.ok(!existsSync(join(cwdBad, 'plan')), `${type}, id ${JSON.stringify(bad)}: a plan was made`);
    }
  }
});

test('V2 (a) an id that matches the pattern and does not begin with 8 hex digits (`agent-abc123`, `a012345-xyz`): lines 1, 3 and 4; for a lead and a designer line 2 says no plan was made; no plan folder', async () => {
  await eachPair(['agent-abc123', 'a012345-xyz'], ['lead', 'designer', 'investigator'], async (id, type) => {
    const cwd = work();
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd, agent_id: id }));
    await assertStart(text, { type, id, cwd, line2: LINE2_NO_ID8 });
    assertClean(text, `${type}, id ${id}`);
    assert.ok(!existsSync(join(cwd, 'plan')), `${type}, id ${id}: a plan folder was made`);
  });
});

test('V3 (b) cwd absent or empty: no plan is made, line 2 says the hook got no working folder (lead, designer); lines 1, 3 and 4 stay; nothing is written in the hook\'s folders', async () => {
  const hookFolders = () => [readdirSync(SKILL.scripts).sort(), readdirSync(SKILL.dir).sort(), readdirSync(SPAWN_CWD).sort()];
  const before = hookFolders();
  await eachPair([undefined, ''], ['lead', 'designer', 'investigator'], async (cwd, type) => {
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    await assertStart(text, { type, line2: LINE2_NO_CWD });
    assertClean(text, `${type}, cwd ${JSON.stringify(cwd)}`);
  });
  assert.deepEqual(hookFolders(), before, 'no plan folder appears beside the hook, in the skill folder or in the working folder of the process');
});

test('V4 (c) transcript_path absent or empty: lines 3 and 4 are left out (line 1, and line 2 for a lead and a designer, stay), and the filled line is the last line (:737 "it stands also when lines 3 and 4 are left out")', async () => {
  await eachPair([undefined, ''], ['lead', 'investigator'], async (transcript, type) => {
    const cwd = work();
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd, transcript_path: transcript }));
    const lines = [line1(type, IDS[type])];
    if (type === 'lead') lines.push(line2Plan(planFileOf(cwd, IDS[type])));
    assertLinesThenMarks(text, lines, `${type}, transcript_path ${JSON.stringify(transcript)}`);
    assertClean(text, type);
  });
});

test('V5 (c) dump-transcript.cjs exits other than 0 (a transcript_path of a file that is not there): line 3 in its command form, line 4 stays, the filled line is last', async () => {
  await Promise.all(['lead', 'investigator'].map(async type => {
    const cwd = work();
    const missing = join(root, 'transcripts', 'not-there.jsonl');
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd, transcript_path: missing }));
    const lines = [line1(type, IDS[type])];
    if (type === 'lead') lines.push(line2Plan(planFileOf(cwd, IDS[type])));
    lines.push(commandLine(SKILL, missing), line4(missing));
    assertLinesThenMarks(text, lines, type);
    assertClean(text, type);
  }));
});

test('V6 (c) dump-transcript.cjs prints nothing (a transcript with no message of his): line 3 in its command form, line 4 stays, the filled line is last', async () => {
  const assistantOnly = join(folder('transcripts'), 'assistant-only.jsonl');
  writeFileSync(assistantOnly, `${JSON.stringify({ type: 'assistant', timestamp: '2026-03-04T09:00:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'a reply' }] } })}\n`);
  assert.equal((await dumpOf(SKILL, assistantOnly)).trim(), '', 'the fixture: the reader prints nothing');
  const type = 'reviewer';
  const text = await startText(SKILL, payloadOf('SubagentStart', type, { transcript_path: assistantOnly }));
  assertLinesThenMarks(text, [line1(type, IDS[type]), commandLine(SKILL, assistantOnly), line4(assistantOnly)], type);
});

test('V7 (d) line 2 is `Your plan: <cwd>\\plan\\<id8>\\PLAN.md.` with the template sentence: the path is the plan\'s, not the line the plan maker prints', async () => {
  await Promise.all(PLAN_TYPES.map(async type => {
    const cwd = work();
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    await assertStart(text, { type, cwd });
    assert.ok(text.split('\n')[1].startsWith(`Your plan: ${join(cwd, 'plan', IDS[type].slice(0, 8), 'PLAN.md')}. `), type);
    assert.ok(!/Plan of this session|made now|it was there|plan-make\.mjs/.test(text), `${type}: the plan maker's own line is in the text`);
  }));
});

test('V8 the plan cannot be written (the cwd is a file): line 2 is the plan maker\'s write fault, then `Tell your caller in a message that does not begin RETURN, and go on.`; lines 1, 3 and 4 stay', async () => {
  await Promise.all(PLAN_TYPES.map(async type => {
    const cwd = join(folder('faults'), `a-file-${type}`);
    writeFileSync(cwd, 'not a folder');
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    const head = `${line1(type, IDS[type])}\n`;
    assert.ok(text.startsWith(head), `${type}: line 1:\n${text}`);
    const rest = text.slice(head.length);
    const at = rest.indexOf(`\n${HEADER}`);
    assert.ok(at > 0, `${type}: line 3's header follows line 2:\n${text}`);
    assert.match(rest.slice(0, at), /^plan-make\.mjs: cannot write in \S.*\S\s+Tell your caller in a message that does not begin RETURN, and go on\.$/, `${type}: line 2`);
    assert.ok(withoutMarks(rest, DEFAULT_MARKS, type).endsWith(`\n${line4(TRANSCRIPT)}`), `${type}: line 4, then the filled line`);
    assertClean(text, `${type}, the write fault`);
  }));
});

// ---- C: SessionStart at an agent's compaction -------------------------------------------------------------------------
for (const type of TYPES) {
  test(`C1 SessionStart (compact) with agent_id, ${type}: lines 1 to 4 again, the same text as its SubagentStart; dshHits gives []`, async () => {
    const cwd = work();
    const atStart = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    await assertStart(atStart, { type, cwd });
    const atCompaction = await startText(SKILL, payloadOf('SessionStart', type, { cwd }));
    await assertStart(atCompaction, { type, cwd });
    assert.equal(atCompaction, atStart);
    assertClean(atCompaction, type);
  });
}

test('C2 SessionStart (compact) with no agent_id (main\'s compaction): no byte; the same payload with an agent_id gives its text (control)', async () => {
  const cwd = work();
  await assertStart(await startText(SKILL, payloadOf('SessionStart', 'investigator', { cwd })), { type: 'investigator', cwd });
  assert.equal(await hook(SKILL, payloadOf('SessionStart', 'investigator', { cwd, agent_id: undefined })), '', 'agent_type but no agent_id');
  assert.equal(await hook(SKILL, payloadOf('SessionStart', 'investigator', { cwd, agent_id: undefined, agent_type: undefined })), '', 'neither');
  assert.equal(await hook(SKILL, payloadOf('SessionStart', 'lead', { cwd, agent_id: undefined, agent_type: undefined })), '');
  assert.ok(!existsSync(join(cwd, 'plan')), 'no plan is made for main');
});

test('C3 SessionStart (compact) with an agent_id and an agent_type that is none of the seven: no byte; a lead of the same run gives its text (control)', async () => {
  const cwd = work();
  await assertStart(await startText(SKILL, payloadOf('SessionStart', 'lead', { cwd })), { type: 'lead', cwd });
  for (const agentType of ['general-purpose', 'other:agent-swarm-lead', 'Explore']) {
    assert.equal(await hook(SKILL, payloadOf('SessionStart', 'lead', { cwd, agent_type: agentType })), '', agentType);
  }
});

test('C4 a lead\'s plan stands at its compaction: the edited plan file is kept, line 2 names it again', async () => {
  const cwd = work();
  const first = await startText(SKILL, payloadOf('SubagentStart', 'lead', { cwd }));
  const planFile = planFileOf(cwd, IDS.lead);
  const edited = `${readFileSync(planFile, 'utf8')}\nEDITED-BEFORE-THE-COMPACTION\n`;
  writeFileSync(planFile, edited);
  const past = new Date('2026-01-02T03:04:05Z');
  utimesSync(planFile, past, past);
  const again = await startText(SKILL, payloadOf('SessionStart', 'lead', { cwd }));
  assert.equal(again, first);
  assert.equal(readFileSync(planFile, 'utf8'), edited);
  assert.equal(statSync(planFile).mtimeMs, past.getTime());
});

// ---- T: the lines :122, :142, :156, per harness ----------------------------------------------------------------------------
// The DSH texts are those `main` prints (runs, with the scratch copy's paths). Claude Code: :122 is M18's line 2, by T15 (the hook
// makes the plan, the line gives its path); :142 and :156 have no Claude Code text, by the caller's ruling on row HE (in Claude Code a
// session's type is its `subagent_type`: the agent file gives it `called.md` and the type's file, its start gives it M18's lines).
const dshPlanStep = skill => `Make your plan, PLAN.md: node "${join(skill.scripts, 'plan-make.mjs')}", run in the folder your dispatch names for it, else in your working folder. The spec of a step is a file SPEC-<id>.md beside it, by the template the plan names.`;
function dshOrder(skill, type) {
  const lines = [`agent-swarm: you are ${article(type)} ${type}. Before your first act on the Task, in this order:`];
  let n = 1;
  if (PLAN_TYPES.includes(type)) lines.push(`${n++}. ${dshPlanStep(skill)}`);
  lines.push(`${n++}. Read ${join(skill.dir, 'references', 'called.md')}`, `${n++}. Read ${join(skill.dir, 'references', `${type}.md`)}`);
  if (type === 'lead') lines.push(`${n}. Load the skill agent-swarm.`);
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}
function dshCompacted(skill, type) {
  const lines = ["agent-swarm: a compaction removed your type's files from your context. Before your next act, in this order:", `1. Read ${join(skill.dir, 'references', 'called.md')}`, `2. Read ${join(skill.dir, 'references', `${type}.md`)}`];
  if (type === 'lead') lines.push('3. Load the skill agent-swarm.');
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}
const dshMissingCalled = (skill, type) => `agent-swarm: you are ${article(type)} ${type}, and the copy of the skill at ${skill.dir} has no ${join('references', 'called.md')}. Tell your caller in a message that does not begin RETURN, and go on with the Task.`;
const dispatchOf = type => `agent-swarm: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;
const upsPayload = (type, extra = {}) => ({ hook_event_name: 'UserPromptSubmit', prompt: dispatchOf(type), cwd: work(), ...extra });
const CC = { harness: 'claude-code' };

test('T122-cc SubagentStart (Claude Code): the plan is made, not given as a command: line 2 is M18\'s sentence and holds no plan command', async () => {
  await Promise.all(PLAN_TYPES.map(async type => {
    const cwd = work();
    const text = await startText(SKILL, payloadOf('SubagentStart', type, { cwd }));
    assert.equal(text.split('\n')[1], line2Plan(planFileOf(cwd, IDS[type])), type);
    assert.ok(!/plan-make\.mjs|Make your plan, PLAN\.md: node/.test(text), `${type}: the plan command of DSH's :122 is in the text`);
    assert.ok(existsSync(planFileOf(cwd, IDS[type])), `${type}: the plan was not made`);
    assertClean(text, type);
  }));
});

for (const type of TYPES) {
  test(`T122-T156-dsh UserPromptSubmit, DSH payload (no harness), ${type}: the reading order of :156${PLAN_TYPES.includes(type) ? ' with the plan step of :122' : ''}, word for word`, async () => {
    assert.equal(context(await hook(SKILL, upsPayload(type)), 'UserPromptSubmit'), dshOrder(SKILL, type));
  });
}

test('T142-dsh UserPromptSubmit and --print, DSH, a copy of the skill that lacks references\\called.md: the sentence of :142 word for word (a lead and an investigator)', async () => {
  await Promise.all(['lead', 'investigator'].map(async type => {
    assert.equal(context(await hook(SKILL_NO_CALLED, upsPayload(type)), 'UserPromptSubmit'), dshMissingCalled(SKILL_NO_CALLED, type), type);
    assert.equal(await cli(SKILL_NO_CALLED, [type]), dshMissingCalled(SKILL_NO_CALLED, type), `--print ${type}`);
  }));
});

test('T142-cc UserPromptSubmit with harness claude-code, a copy of the skill that lacks references\\called.md: no byte; the same payload without `harness` gives the sentence of :142 (control)', async () => {
  for (const type of ['lead', 'investigator']) {
    assert.equal(context(await hook(SKILL_NO_CALLED, upsPayload(type)), 'UserPromptSubmit'), dshMissingCalled(SKILL_NO_CALLED, type), `control, ${type}`);
    assert.equal(await hook(SKILL_NO_CALLED, upsPayload(type, CC)), '', type);
  }
});

// ---- D: DSH unchanged ------------------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`D4 Compacted, DSH payload, ${type}: the text of main`, async () => {
    assert.equal(context(await hook(SKILL, { hook_event_name: 'Compacted', prompt: dispatchOf(type), cwd: work() }), 'Compacted'), dshCompacted(SKILL, type));
  });
  test(`D5 --print ${type} and --print ${type} --compacted: the text of main`, async () => {
    assert.equal(await cli(SKILL, [type]), dshOrder(SKILL, type));
    assert.equal(await cli(SKILL, [type, '--compacted']), dshCompacted(SKILL, type));
  });
}

test('D3 a UserPromptSubmit payload that also holds the fields of a start (agent_id, agent_type, transcript_path) and no harness: the text of main, nothing of M18', async () => {
  const type = 'investigator';
  const plain = context(await hook(SKILL, upsPayload(type)), 'UserPromptSubmit');
  const extra = context(await hook(SKILL, upsPayload(type, { agent_id: IDS[type], agent_type: `agent-swarm:agent-swarm-${type}`, transcript_path: TRANSCRIPT })), 'UserPromptSubmit');
  assert.equal(extra, plain);
  assert.equal(plain, dshOrder(SKILL, type));
});

// ---- U: UserPromptSubmit with harness claude-code ---------------------------------------------------------------------------
for (const type of TYPES) {
  test(`U1 UserPromptSubmit with harness claude-code and the first line \`agent-swarm: ${type}\`: no byte; the same payload without \`harness\` gives main's text (control)`, async () => {
    assert.equal(context(await hook(SKILL, upsPayload(type)), 'UserPromptSubmit'), dshOrder(SKILL, type), 'control');
    assert.equal(await hook(SKILL, upsPayload(type, CC)), '');
  });
}

test('U2 UserPromptSubmit with harness claude-code and the first line of a trial (`agent-swarm: trial lead`) or of an unknown type (`agent-swarm: wizard`): no byte; the trial line without `harness` gives a text (control)', async () => {
  const trial = { prompt: 'agent-swarm: trial lead\nTask: a trial' };
  assert.notEqual(await hook(SKILL, upsPayload('lead', trial)), '', 'control: the trial line gives a text in DSH');
  assert.equal(await hook(SKILL, upsPayload('lead', { ...trial, ...CC })), '', 'trial line');
  assert.equal(await hook(SKILL, upsPayload('wizard', CC)), '', 'unknown type');
});

// ---- G: the filled line of the timer's minutes (row HG, the hooks design) ----------------------------------------------------
// The default minutes are held by S1, C1 and the cases above (assertStart with the reader's DEFAULTS); here the minutes come from the options
// of the hook's environment. `filledLine(...)`'s figures are the cases' own inputs; a case whose answer is the defaults takes them from DEFAULTS.
const MARK_CASES = [
  { what: 'check_minutes 10 and close_minutes 20', env: optionsEnv({ check_minutes: '10', close_minutes: '20' }), marks: marksLine(10, 20) },
  { what: 'check_minutes 0.5 (a fraction), close_minutes not set', env: optionsEnv({ check_minutes: '0.5' }), marks: marksLine('0.5', DEFAULTS.close_minutes) },
  { what: 'close_minutes ten (a problem value) with a check_minutes 10 that is good: the three defaults', env: optionsEnv({ check_minutes: '10', close_minutes: 'ten' }), marks: DEFAULT_MARKS },
];
for (const c of MARK_CASES) {
  test(`G1 ${c.what}: the filled line of those minutes is the last line of the text, for a lead and an investigator (the seven types with the defaults: S1 and C1), at SubagentStart and at SessionStart (compact) with an agent_id`, async () => {
    await eachPair(['lead', 'investigator'], ['SubagentStart', 'SessionStart'], async (type, event) => {
      const cwd = work();
      const text = await startText(SKILL, payloadOf(event, type, { cwd }), c.env);
      await assertStart(text, { type, cwd, marks: c.marks });
      assertClean(text, `${type}, ${event}`);
    });
  });
}

test('G2 transcript_path absent or empty, for each of the seven types, at SubagentStart and at SessionStart (compact): lines 3 and 4 are left out and the filled line of check_minutes 10 and close_minutes 20 is the last line', async () => {
  const env = optionsEnv({ check_minutes: '10', close_minutes: '20' });
  await eachPair(TYPES, ['SubagentStart', 'SessionStart'], async (type, event) => {
    for (const transcript of [undefined, '']) {
      const cwd = work();
      const text = await startText(SKILL, payloadOf(event, type, { cwd, transcript_path: transcript }), env);
      const lines = [line1(type, IDS[type])];
      if (PLAN_TYPES.includes(type)) lines.push(line2Plan(planFileOf(cwd, IDS[type])));
      assertLinesThenMarks(text, lines, `${type}, ${event}, transcript_path ${JSON.stringify(transcript)}`, marksLine(10, 20));
      assertClean(text, `${type}, ${event}`);
    }
  });
});

// the hooks design: when the reader or the texts module cannot be loaded, the line is left out and the rest of the text stands. A copy of
// the skill whose scripts\ folder has no such file, or has one that throws when it is loaded, stands for a module that cannot be loaded.
const UNLOADABLE = [
  ['a settings.mjs that is not there', { remove: ['settings.mjs'] }],
  ['a settings.mjs that throws when it is loaded', { replace: { 'settings.mjs': 'throw new Error("settings.mjs cannot be loaded");\n' } }],
  ['a hook-texts.mjs that is not there', { remove: ['hook-texts.mjs'] }],
  ['a hook-texts.mjs that throws when it is loaded', { replace: { 'hook-texts.mjs': 'throw new Error("hook-texts.mjs cannot be loaded");\n' } }],
];
test('G3 the reader or the texts module cannot be loaded: the text is lines 1 to 4 with no filled line, for a lead and an investigator, at SubagentStart and at SessionStart (compact); control: the same payload with the modules there ends with the filled line', async () => {
  const env = optionsEnv({ check_minutes: '10', close_minutes: '20' });
  const control = Promise.all(['lead', 'investigator'].map(async type => {
    const cwd = work();
    await assertStart(await startText(SKILL, payloadOf('SubagentStart', type, { cwd }), env), { type, cwd, marks: marksLine(10, 20) });
  }));
  const variants = UNLOADABLE.map(async ([what, change], index) => {
    const skill = makeSkill(`skill-unloadable-${index}`, change);
    await eachPair(['lead', 'investigator'], ['SubagentStart', 'SessionStart'], async (type, event) => {
      const cwd = work();
      const text = await startText(skill, payloadOf(event, type, { cwd }), env);
      await assertStart(text, { type, cwd, skill, marks: null });
      assertClean(text, `${what}, ${type}, ${event}`);
    });
  });
  await Promise.all([control, ...variants]);
});

test('G4 DSH\'s texts hold no filled line: the UserPromptSubmit text, the Compacted text and --print, with the two minutes set, for the seven types (the text of main stays); control: the Claude Code start text of the same type holds it', async () => {
  const env = optionsEnv({ check_minutes: '10', close_minutes: '20' });
  assert.ok(MARKS_HEAD.length > 20, 'the fixture: the words of the filled line before its minutes');
  await Promise.all(TYPES.map(async type => {
    assert.ok((await startText(SKILL, payloadOf('SubagentStart', type), env)).includes(MARKS_HEAD), `control: the Claude Code start text of ${type} holds the filled line`);
    // each of the four texts is made once; it holds no part of the filled line, and it is the text of main
    const [ups, compacted, printed, printedCompacted] = await Promise.all([
      hook(SKILL, upsPayload(type), env).then(out => context(out, 'UserPromptSubmit')),
      hook(SKILL, { hook_event_name: 'Compacted', prompt: dispatchOf(type), cwd: work() }, env).then(out => context(out, 'Compacted')),
      printOf(SKILL, [type], env),
      printOf(SKILL, [type, '--compacted'], env),
    ]);
    for (const text of [ups, compacted, printed, printedCompacted]) assert.ok(!text.includes(MARKS_HEAD), `${type}: a DSH text holds the filled line:\n${text}`);
    assert.equal(ups, dshOrder(SKILL, type), `${type}: UserPromptSubmit`);
    assert.equal(compacted, dshCompacted(SKILL, type), `${type}: Compacted`);
    assert.equal(printed.replace(/\r?\n$/, ''), dshOrder(SKILL, type), `${type}: --print`);
    assert.equal(printedCompacted.replace(/\r?\n$/, ''), dshCompacted(SKILL, type), `${type}: --print --compacted`);
  }));
});
});

// ---- Z: no file outside the temp folders -------------------------------------------------------------------------------------
// Every run had a HOME, a DSH_HOME, a skill copy and a cwd of its own in the temp tree, so a write outside it comes through a path the
// payload or the code names: the places a relative path or the checkout's own folders would reach are looked at here; the real HOME is not.
// It stands after the suite above (a test at this level starts when the one before it, the suite, has ended), and ends the --batch workers: each exits 0.
test('Z1 after all runs: the folder of the hook and the working folder of this process hold what they held; the hook\'s own working folder is empty; every --batch worker exited 0 with nothing on stderr', async () => {
  const exits = await closeServers();
  assert.ok(exits.length > 0, 'the --batch processes ran');
  for (const exit of exits) assert.deepEqual(exit, { status: 0, stderr: '' });
  assert.equal(filesOf(HOOK_DIR), BEFORE.hookDir, 'a file of the hook\'s folder changed');
  assert.equal(existsSync(join(process.cwd(), 'plan')), BEFORE.cwdHasPlan, 'a plan folder appeared in the working folder of this process');
  assert.deepEqual(readdirSync(SPAWN_CWD), [], 'a file was written in the working folder the hook ran in');
});
