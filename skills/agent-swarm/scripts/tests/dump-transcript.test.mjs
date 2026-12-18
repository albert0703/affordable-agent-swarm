// Tests for ../dump-transcript.cjs, the reader of a Claude Code transcript (spec M4, bar B4), by the interface file
// the reader design of the plan folder: the command line, its output form, the table of the lines it tells apart, the
// three rules of `--human`, and the list of tests at the end of "The command".
// Titles name what they hold: `row N` is a row of that table (1 to 10, in its order), `rule N` a rule under it, `item` an item of
// the list of tests, `form` or `reading` a clause of "The command" that the list does not name.
// The reader is run as a child process, as the owner's agents run it. Its input is the fixtures of fixtures\transcripts\, which
// are invented from the interface file and hold no line of a real transcript. Every run sets CLAUDE_CONFIG_DIR (the fixtures' cfg
// folder, or none for the one test of the fallback) and HOME / USERPROFILE (an empty folder of the test), so no run can reach
// the real `~\.claude`. A fixture line may carry a key `_t`: a tag the tests use to find its seq, which no reader looks at.
// The reader exports no function (it runs `main()` when it is loaded). Most cases run the unmodified script as the main module of a
// worker_threads Worker (`run`: its argv, its environment, its stdout and stderr, its exit code from the worker's `exit` event), which
// starts no node process. The cases that need what a worker lacks run it as a child process (`runProc`): the home folder as the
// operating system gives it (`os.homedir()` of a worker does not read the worker's HOME), a time zone (TZ), and a working folder (Node
// gives a worker no chdir). The test `M8` runs 4 cases both ways and compares stdout, stderr and the exit code. The tests are under one
// suite with `concurrency`, so the cases of this file run at the same time and not one after another. A run with the same arguments,
// folders and variables is made once for the whole file (`run`); a test that has to see a run happen (the one that lists the folders
// before and after) uses `runProc`. No test changes a variable of this process or a file another test reads: each test names its own
// folders, and a transcript a test writes has its own name.
// Run: node --test scripts/tests/dump-transcript.test.mjs
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'dump-transcript.cjs');
const FX = join(HERE, 'fixtures', 'transcripts');
const CFG = join(FX, 'cfg');
const F = (name) => join(FX, name);
const ROWS = F('rows.jsonl');
const RULES = F('rules.jsonl');
const LONG = F('long.jsonl'); // 64 lines; every fourth one (seq 4, 8, ... 64) is an assistant line, the other 48 are typed messages
const LONG_BAD = F('long-bad.jsonl'); // 40 lines; seq 37 and seq 40 are not JSON
const BAD = F('bad-lines.jsonl');
const LENGTHS = F('lengths.jsonl');
const TIMES = F('times.jsonl');
const KINDS = F('kinds.jsonl');

const IDA = 'a1b2c3d4-0001-4aaa-8aaa-000000000001'; // cfg\projects\-proj-alpha; has an agent file
const IDB = 'b2c3d4e5-0002-4bbb-8bbb-000000000002'; // cfg\projects\-proj-beta
const IDC1 = 'c3d4e5f6-1111-4ccc-8ccc-000000000001'; // -proj-beta; the start c3d4e5f6 fits this file and the next one
const IDC2 = 'c3d4e5f6-2222-4ccc-8ccc-000000000002'; // -proj-gamma
const AGENT = 'a1b2c3d4e5f6a7b8c'; // agent file of IDA; a second agent file of IDA (agent-0f0f0f0f0f0f0f0f0) is a decoy
// d4e5f6a7-1111-... and d4e5f6a7-2222-... are two files of -proj-alpha with the same start; shortid.jsonl is a file named by 7 characters

// ---- helpers -------------------------------------------------------------------------------------------------------------
const SCRATCH = mkdtempSync(join(realpathSync.native(tmpdir()), 'dump-transcript-test-'));
const HOME = join(SCRATCH, 'home');
const CWD = join(SCRATCH, 'cwd');
mkdirSync(HOME);
mkdirSync(CWD);
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

/**
 * The environment of a run of the reader. `config`: CLAUDE_CONFIG_DIR (null: unset). `env`: more variables (a value undefined removes
 * one). CLAUDE_* and TZ of this process are not passed on. The reader gets an empty HOME, so it cannot read the owner's transcripts.
 */
function envOf(env, config) {
  const e = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|TZ$)/i.test(k)) e[k] = v;
  Object.assign(e, { HOME, USERPROFILE: HOME }, config ? { CLAUDE_CONFIG_DIR: config } : {}, env);
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  return e;
}
/** Starts the reader as a child process and gives a promise of { status, stdout, stderr, error }. */
function runProc(args, { env = {}, cwd = CWD, config = CFG } = {}) {
  assert.ok(existsSync(SCRIPT), `scripts/dump-transcript.cjs does not exist (${SCRIPT})`);
  const e = envOf(env, config);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: e, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', (error) => resolve({ status: null, stdout, stderr, error }));
    child.on('close', (status) => resolve({ status, stdout: stdout.replace(/\r\n/g, '\n'), stderr, error: undefined }));
  });
}
/**
 * Runs the reader, unmodified, as the main module of a Worker and gives a promise of { status, stdout, stderr, error }, the status
 * being the worker's exit code. The worker has the working folder of this process (Node gives a worker no chdir), and no `os.homedir()`
 * of the `env` it is given: a run with no CLAUDE_CONFIG_DIR and no --transcript would read the real home folder, so it is refused.
 */
function runWorker(args, { env = {}, config = CFG } = {}) {
  assert.ok(existsSync(SCRIPT), `scripts/dump-transcript.cjs does not exist (${SCRIPT})`);
  assert.ok(config || args.includes('--transcript'), 'a worker run with no CLAUDE_CONFIG_DIR and no --transcript would reach the real home folder: use runProc');
  const e = envOf(env, config);
  return new Promise((resolve) => {
    const worker = new Worker(pathToFileURL(SCRIPT), { argv: args, env: e, stdout: true, stderr: true });
    let stdout = '';
    let stderr = '';
    let status = null;
    let error;
    let waiting = 3; // the exit and the end of the two streams
    const part = () => { if (--waiting === 0) resolve({ status, stdout: stdout.replace(/\r\n/g, '\n'), stderr, error }); };
    worker.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; }).on('end', part);
    worker.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; }).on('end', part);
    worker.on('error', (err) => { error = err; stderr += String(err.stack ?? err); });
    worker.on('exit', (code) => { status = code; part(); });
  });
}
/** `runWorker`, once per distinct (args, env, config): the tests that ask for the same run share its result. */
const runs = new Map();
function run(args, opts = {}) {
  const key = JSON.stringify([args, opts.env ?? {}, opts.config === undefined ? CFG : opts.config]);
  if (!runs.has(key)) runs.set(key, runWorker(args, opts));
  return runs.get(key);
}
/** A run (the promise of `run`) that must succeed. */
async function ok(p) {
  const r = await p;
  assert.equal(r.status, 0, `exit ${r.status}; stderr: ${r.stderr}`);
  return r;
}
/** A run that must succeed, as its stdout. */
const outOf = async (args, opts) => (await ok(run(args, opts))).stdout;
/** A shared piece of work done once, by the first test that asks; a promise that failed fails each test that awaits it. */
const memo = (fn) => { let p; return () => (p ??= fn()); };

const HEAD = /^\[seq (\d+)\] (\S+) (\S+)[ \t]*$/;
const ONE = /^\[seq (\d+)\] (\S+) (\S+) \|(?: (.*))?$/;
/** The seq of every head or one-line row of an output, in order, in either form. */
const seqs = (out) => [...out.matchAll(/^\[seq (\d+)\]/gm)].map((m) => Number(m[1]));
/** The three-part form (a head line, the text, an empty line) as a Map seq -> { time, kind, text }. Blocks start at head lines. */
function blocks(out) {
  const res = new Map();
  let cur = null;
  for (const line of out.split('\n')) {
    const m = HEAD.exec(line);
    if (m) { cur = { seq: Number(m[1]), time: m[2], kind: m[3], lines: [] }; res.set(cur.seq, cur); } else if (cur) cur.lines.push(line);
  }
  for (const b of res.values()) { while (b.lines.length && b.lines[b.lines.length - 1] === '') b.lines.pop(); b.text = b.lines.join('\n'); }
  return res;
}
/** The one-line form `[seq n] time kind | text` as a Map seq -> { time, kind, text }; every non-empty line must have that form. */
function oneLines(out) {
  const res = new Map();
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const m = ONE.exec(line);
    assert.ok(m, `not a row of the one-line form: ${JSON.stringify(line)}`);
    res.set(Number(m[1]), { time: m[2], kind: m[3], text: m[4] ?? '' });
  }
  return res;
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const norm = (s) => s.replace(/\\/g, '/').toLowerCase();
const fixtureLines = (file) => readFileSync(file, 'utf8').split('\n').slice(0, -1);
/** tag -> seq (the number of the line) of the fixture lines that carry a key `_t`. */
function tagsOf(file) {
  const m = new Map();
  fixtureLines(file).forEach((l, i) => { try { const o = JSON.parse(l); if (o && o._t) m.set(o._t, i + 1); } catch { /* not JSON */ } });
  return m;
}
const lineObj = (file, tag) => fixtureLines(file).map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((o) => o && o._t === tag);
const textOf = (file, tag) => { const c = lineObj(file, tag).message.content; return typeof c === 'string' ? c : c.find((b) => b.type === 'text').text; };
const CUT = (n) => ` … (${n} characters; --full shows all)`;

const rows = tagsOf(ROWS);
const rules = tagsOf(RULES);
const humanRows = memo(async () => blocks(await outOf(['--transcript', ROWS, '--human'])));
const humanRules = memo(async () => blocks(await outOf(['--transcript', RULES, '--human'])));
const rowSeq = (tag) => { assert.ok(rows.has(tag), `fixture has no line ${tag}`); return rows.get(tag); };
const ruleSeq = (tag) => { assert.ok(rules.has(tag), `fixture has no line ${tag}`); return rules.get(tag); };

/** The lines `tags` of `file` are not in the printed set; the control line is, so the run is no empty one. */
function assertNotPrinted(printed, seqOf, tags, control) {
  assert.ok(printed.has(seqOf(control)), `control: the line ${control}, which is printed, is missing from the output`);
  for (const t of tags) assert.ok(!printed.has(seqOf(t)), `the line ${t} (seq ${seqOf(t)}) is printed: ${JSON.stringify(printed.get(seqOf(t)))}`);
}
function assertPrinted(printed, seqOf, tag, kind, text) {
  const b = printed.get(seqOf(tag));
  assert.ok(b, `the line ${tag} (seq ${seqOf(tag)}) is not printed`);
  assert.equal(b.kind, kind, `kind of ${tag}`);
  assert.equal(b.text, text, `text of ${tag}`);
}

// ---- a message typed while work was running (M4), slash commands (M5), other text of the harness (M11) -------------------------
// These tests write their transcripts into the scratch folder: line k of the array given to `transcript` has seq k + 1, and every word in
// them is made up, in the form Claude Code writes (attachment lines of type queued_command; command lines with <command-name>,
// <command-message>, <command-args>).

let made = 0;
function transcript(lines) {
  const file = join(SCRATCH, `made-${++made}.jsonl`);
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  return file;
}
const stamp = (n) => `2026-04-05T10:00:${String(n).padStart(2, '0')}.000Z`;
const userLine = (n, content) => ({ type: 'user', timestamp: stamp(n), message: { role: 'user', content } });
const assistantLine = (n) => ({ type: 'assistant', timestamp: stamp(n), message: { role: 'assistant', content: [{ type: 'text', text: `A${n} reply` }] } });
const queuedLine = (n, prompt, origin = { kind: 'human' }) => ({ type: 'attachment', timestamp: stamp(n), attachment: { type: 'queued_command', prompt, commandMode: 'prompt', origin } });
const textBlock = (text) => ({ type: 'text', text });
const IMAGE = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } };
const CLAUDE_COMMAND = (name, args) => `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>${args}</command-args>`;
const SKILL_COMMAND = (name, args) => `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`;
const REMINDER = (text) => `<system-reminder>\n${text}\n</system-reminder>`;
/** The `--human` list of a transcript made of `lines`, as a Map seq -> { time, kind, text }. */
const listOf = async (lines, ...flags) => blocks(await outOf(['--transcript', transcript(lines), '--human', ...flags]));
const seqsOf = (p) => [...p.keys()];

/** A snapshot of a folder tree: path -> size, mtime and hash. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { out[p] = 'dir'; walk(p); } else { const s = statSync(p); out[p] = `${s.size} ${s.mtimeMs} ${createHash('sha1').update(readFileSync(p)).digest('hex')}`; }
    }
  };
  walk(dir);
  return out;
}

const kinds = memo(async () => oneLines(await outOf(['--transcript', KINDS])));

// 16 cases at a time: a case waits for a free place, not for the one before it.
describe('dump-transcript.cjs', { concurrency: 16 }, () => {
  // ---- the table: one test per row -------------------------------------------------------------------------------------------

  test('row 1 (his typed message, desktop): a string, a list with an image, and a list that starts with a system-reminder are printed as human, the blocks joined by a line end, the image as [image] and the leading system-reminder cut (M11)', async () => {
    const p = await humanRows();
    assertPrinted(p, rowSeq, 'r1a', 'human', 'R1a: list the open items of the plan');
    assertPrinted(p, rowSeq, 'r1b', 'human', 'R1b: first block of his message\n[image]\nR1b: block after the image');
    assertPrinted(p, rowSeq, 'r1c', 'human', 'R1c: his words after the note');
    assert.ok(![...p.values()].some((b) => b.text.includes('IMAGEDATA')), 'the image data is printed');
  });

  test('row 2 (his prompt, -p run): a string with promptSource sdk, turnOrigin sdk and no origin is printed as human', async () => {
    assertPrinted(await humanRows(), rowSeq, 'r2a', 'human', 'R2a: the prompt of a print run');
  });

  test('row 3 (his answer to a question box): printed as answer; per key of answers the question, a line end, "-> " and the answer, an answer that is no string as JSON, the entries joined by a line end', async () => {
    const p = await humanRows();
    assertPrinted(p, rowSeq, 'r3a', 'answer', 'Which store keeps the plan state?\n-> Folder');
    const b = p.get(rowSeq('r3b'));
    assert.ok(b, 'the line r3b is not printed');
    assert.equal(b.kind, 'answer');
    const t = b.text.split('\n');
    assert.equal(t.length, 4, `text of r3b: ${JSON.stringify(b.text)}`);
    assert.equal(t[0], 'Which readers are in scope?');
    assert.deepEqual(JSON.parse(t[1].replace(/^-> /, '')), lineObj(ROWS, 'r3b').toolUseResult.answers['Which readers are in scope?']);
    assert.ok(t[1].startsWith('-> '));
    assert.equal(t[2], 'How many runs?');
    assert.equal(t[3], '-> 3');
    assert.ok(!b.text.includes('not-for-output'), 'the text of the tool_result block is printed');
  });

  test('row 4 (a tool result, toolUseResult present with no answers key): an object and a string toolUseResult are not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r4a', 'r4b', 'r4c'], 'r1a');
  });

  test('row 4 (a tool result, toolUseResult absent): a line whose content is a tool_result block and that has no mark is not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r4d'], 'r1a');
  });

  test("row 5 (an agent's end notice): a <task-notification> string with origin.kind task-notification, with and without turnOrigin, is not printed", async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r5a', 'r5b'], 'r1a');
  });

  test('row 6 (a message from another session): origin.kind peer, turnOrigin peer and isMeta true is not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r6a'], 'r1a');
  });

  test('row 7 (a compaction summary): isCompactSummary with turnOrigin human, task_notification and peer is not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r7a', 'r7b', 'r7c'], 'r1a');
  });

  test('row 8 (a line Claude Code adds): isMeta true with no origin, a string and a list of text, is not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r8a', 'r8b'], 'r1a');
  });

  test('row 9 (an interrupt): a list of one text block that starts [Request interrupted, with no mark, is not printed', async () => {
    assertNotPrinted(await humanRows(), rowSeq, ['r9a', 'r9b'], 'r1a');
  });

  test('row 10 (a typed message with none of the marks): a string and a list of text blocks are printed as human', async () => {
    const p = await humanRows();
    assertPrinted(p, rowSeq, 'r10a', 'human', 'R10a: typed in the terminal');
    const b = p.get(rowSeq('r10b'));
    assert.ok(b, 'the line r10b is not printed');
    assert.equal(b.kind, 'human');
    assert.ok(b.text.includes('R10b: first block typed in the terminal') && b.text.includes('R10b: second block typed in the terminal'), b.text);
  });

  // ---- the rules under the table ---------------------------------------------------------------------------------------------

  test('rule 1: a line with toolUseResult is printed when toolUseResult.answers is an object (questions or not), and not when answers is a string or absent', async () => {
    const p = await humanRules();
    assert.ok(p.has(ruleSeq('q1a')), 'the line q1a (an answers object, no questions) is not printed');
    assertNotPrinted(p, ruleSeq, ['q1b', 'q1c'], 'sctl');
  });

  const RULE2 = (title, tags) => test(`rule 2: ${title}`, async () => assertNotPrinted(await humanRules(), ruleSeq, tags, 'sctl'));
  RULE2('isMeta true is not printed, whatever else the line carries', ['s2meta']);
  RULE2('isCompactSummary true is not printed', ['s2compact']);
  RULE2('isSidechain true is not printed', ['s2side']);
  RULE2('origin.kind task-notification alone is not printed', ['s2origtn']);
  RULE2('origin.kind peer alone is not printed', ['s2origpeer']);
  RULE2('turnOrigin task_notification alone is not printed', ['s2turntn']);
  RULE2('turnOrigin peer alone is not printed', ['s2turnpeer']);
  RULE2('a text that starts [Request interrupted is not printed, with the marks of a typed message and a string content', ['s2interrupt']);
  RULE2('a content with a tool_result block is not printed, after a text block and with the marks of a typed message', ['s2trsecond', 's2trhuman']);

  test('rule 2: a text that has [Request interrupted later in it is a typed message and is printed', async () => {
    assertPrinted(await humanRules(), ruleSeq, 's2later', 'human', 'S2later: I saw [Request interrupted by user] on the screen after I pressed stop');
  });

  test('rule 2: isMeta, isCompactSummary and isSidechain with the value false do not exclude a line', async () => {
    assertPrinted(await humanRules(), ruleSeq, 'sfalse', 'human', 'Sfalse: marks that are false');
  });

  test('rule 3: a typed line with other marks than the first two rows (another origin.kind; another turnOrigin and promptSource) is printed', async () => {
    const p = await humanRules();
    assertPrinted(p, ruleSeq, 's3a', 'human', 'S3a: typed in the terminal, origin of another kind');
    assertPrinted(p, ruleSeq, 's3b', 'human', 'S3b: typed in the terminal, other turnOrigin and promptSource');
  });

  test('form: the reader looks at lines of type user: an assistant line and a system line are not printed by --human', async () => {
    assertNotPrinted(await humanRules(), ruleSeq, ['sassist', 'ssystem'], 'sctl');
  });

  // ---- a message typed while work was running (M4), slash commands (M5), other text of the harness (M11) -----------------------

  test('M4: a message typed while work was running (attachment line, queued_command, origin human) is listed as human with its prompt as the text, a list of blocks as for a typed message, and keeps its seq', async () => {
    const p = await listOf([
      userLine(1, 'T1 first message'),
      queuedLine(2, 'T2 typed while work ran'),
      assistantLine(3),
      queuedLine(4, [textBlock('T4 first block'), textBlock('T4 second block')]),
      queuedLine(5, [IMAGE, textBlock('T5 words after the image')]),
      userLine(6, 'T6 last message'),
    ]);
    assert.deepEqual(seqsOf(p), [1, 2, 4, 5, 6]);
    assert.deepEqual([...p.values()].map((b) => b.kind), ['human', 'human', 'human', 'human', 'human']);
    assert.equal(p.get(2).text, 'T2 typed while work ran');
    assert.equal(p.get(2).time, stamp(2));
    assert.equal(p.get(4).text, 'T4 first block\nT4 second block');
    assert.equal(p.get(5).text, '[image]\nT5 words after the image');
    assert.equal(p.get(6).text, 'T6 last message');
  });

  test('M4: a message typed while work was running with an image and no text stays listed, as [image]', async () => {
    const p = await listOf([userLine(1, 'T1 first message'), queuedLine(2, [IMAGE]), userLine(3, [IMAGE])]);
    assert.deepEqual(seqsOf(p), [1, 2, 3]);
    assert.equal(p.get(2).text, '[image]');
    assert.equal(p.get(3).text, '[image]');
  });

  test('M4: --from <seq> --to <seq> --full prints the words of such a message, with and without --human; a prompt over 300 characters is whole under --full', async () => {
    const long = `T2 ${'long words '.repeat(40)}end`;
    const file = transcript([userLine(1, 'T1 first message'), queuedLine(2, 'T2 typed while work ran'), queuedLine(3, long)]);
    await Promise.all([[], ['--human']].map(async (flags) => {
      const [two, three] = await Promise.all([
        outOf(['--transcript', file, ...flags, '--from', '2', '--to', '2', '--full']),
        outOf(['--transcript', file, ...flags, '--from', '3', '--to', '3', '--full']),
      ]);
      const one = blocks(two);
      assert.deepEqual(seqsOf(one), [2], flags.join(' '));
      assert.equal(one.get(2).text, 'T2 typed while work ran', flags.join(' '));
      assert.equal(one.get(2).time, stamp(2));
      assert.equal(blocks(three).get(3).text, long, flags.join(' '));
    }));
    assert.ok(long.length > 300);
  });

  test('M4: in the one-line form such a line shows its prompt', async () => {
    const o = oneLines(await outOf(['--transcript', transcript([userLine(1, 'T1 first message'), queuedLine(2, 'T2 typed while work ran')])]));
    assert.equal(o.get(2).text, 'T2 typed while work ran');
  });

  test('M4 (stays): in the one-line form an attachment line of another origin or type keeps an empty text', async () => {
    const file = transcript([
      queuedLine(1, '<task-notification>T1 notice</task-notification>', { kind: 'task-notification' }),
      { type: 'attachment', timestamp: stamp(2), attachment: { type: 'hook_success', content: 'T2 hook text' } },
    ]);
    const o = oneLines(await outOf(['--transcript', file]));
    assert.equal(o.get(1).text, '');
    assert.equal(o.get(2).text, '');
  });

  test('M4 (stays): an attachment line of another origin (task-notification, peer, unclassified, coordinator, none) or of another type, and a line of another type that carries one, are not listed as his', async () => {
    const p = await listOf([
      userLine(1, 'N1 control'),
      queuedLine(2, '<task-notification>N2 an agent ended</task-notification>', { kind: 'task-notification', producer: 'session-task' }),
      queuedLine(3, '<agent-message from="a0a0">N3 a peer wrote</agent-message>', { kind: 'peer', from: 'a0a0' }),
      queuedLine(4, 'N4 words of another origin', { kind: 'unclassified' }),
      queuedLine(5, 'N5 words of a coordinator', { kind: 'coordinator' }),
      { type: 'attachment', timestamp: stamp(6), attachment: { type: 'queued_command', prompt: 'N6 words with no origin', commandMode: 'prompt' } },
      { type: 'attachment', timestamp: stamp(7), attachment: { type: 'hook_additional_context', prompt: 'N7 words of another type', origin: { kind: 'human' } } },
      { type: 'system', timestamp: stamp(8), attachment: { type: 'queued_command', prompt: 'N8 words on a line of another type', origin: { kind: 'human' } } },
      { type: 'attachment', timestamp: stamp(9) },
      { type: 'attachment', timestamp: stamp(10), attachment: 'N10 an attachment that is no object' },
      { type: 'attachment', timestamp: stamp(11), attachment: { type: 'queued_command', prompt: 'N11 words with an origin that is no object', origin: null } },
    ]);
    assert.deepEqual(seqsOf(p), [1]);
  });

  test('M4: --last counts such a message with the others (the last two of the list are the last two typed)', async () => {
    const lines = [userLine(1, 'L1 typed'), queuedLine(2, 'L2 typed while work ran'), assistantLine(3), queuedLine(4, 'L4 typed while work ran'), assistantLine(5)];
    assert.deepEqual(seqsOf(await listOf(lines, '--last', '2')), [2, 4]);
  });

  test('M5: a command of Claude Code itself (<command-name> first) leaves no line, its arguments included: /clear, /effort xhigh, /compact with words after it', async () => {
    const out = await outOf(['--transcript', transcript([
      userLine(1, 'C1 before the commands'),
      userLine(2, CLAUDE_COMMAND('clear', '')),
      userLine(3, CLAUDE_COMMAND('effort', 'xhigh')),
      userLine(4, CLAUDE_COMMAND('compact', 'C4 words of the compact command')),
      userLine(5, 'C5 after the commands'),
    ]), '--human']);
    assert.deepEqual(seqs(out), [1, 5]);
    assert.ok(!out.includes('xhigh') && !out.includes('C4 words') && !out.includes('command-name'), out);
  });

  test("M5: a skill's or a plugin's command (<command-message> first) leaves the text of its <command-args> alone, as it stands, a line end and angle brackets in it included", async () => {
    const p = await listOf([
      userLine(1, 'S1 control'),
      userLine(2, SKILL_COMMAND('demo-tools:check-plan', 'alpha beta')),
      userLine(3, SKILL_COMMAND('demo-tools:check-plan', 'check <item> twice')),
      userLine(4, SKILL_COMMAND('demo-tools:check-plan', 'line one\nline two')),
    ]);
    assert.deepEqual(seqsOf(p), [1, 2, 3, 4]);
    assert.equal(p.get(2).kind, 'human');
    assert.equal(p.get(2).text, 'alpha beta');
    assert.equal(p.get(3).text, 'check <item> twice');
    assert.equal(p.get(4).text, 'line one\nline two');
  });

  test("M5: a skill's command with empty <command-args>, blanks in it, or no <command-args> leaves no line", async () => {
    const p = await listOf([
      userLine(1, 'E1 control'),
      userLine(2, SKILL_COMMAND('demo-tools:check-plan', '')),
      userLine(3, SKILL_COMMAND('demo-tools:check-plan', '  \n ')),
      userLine(4, '<command-message>demo-tools:check-plan</command-message>\n<command-name>/demo-tools:check-plan</command-name>'),
    ]);
    assert.deepEqual(seqsOf(p), [1]);
  });

  test('M11: leading <system-reminder> blocks are cut from a human line, one or several, in a string and in the first blocks of a list; his words stay', async () => {
    const p = await listOf([
      userLine(1, `${REMINDER('R1 note')}\nR1 his words`),
      userLine(2, `${REMINDER('R2 first note')}\n${REMINDER('R2 second note')}\nR2 his words\nR2 second line`),
      userLine(3, [textBlock(REMINDER('R3 note')), textBlock(REMINDER('R3 second note')), textBlock('R3 his words')]),
      userLine(4, [textBlock(REMINDER('R4 note')), IMAGE, textBlock('R4 his words')]),
    ]);
    assert.deepEqual(seqsOf(p), [1, 2, 3, 4]);
    assert.equal(p.get(1).text, 'R1 his words');
    assert.equal(p.get(2).text, 'R2 his words\nR2 second line');
    assert.equal(p.get(3).text, 'R3 his words');
    assert.equal(p.get(4).text, '[image]\nR4 his words');
  });

  test('M11: a <system-reminder> that is not leading stays in the text: in the middle of a line, after a first block of words, and after a leading one with his words between', async () => {
    const mid = `R5 words before ${REMINDER('R5 inner')} and words after`;
    const p = await listOf([userLine(1, mid), userLine(2, [textBlock('R6 first words'), textBlock(REMINDER('R6 inner'))]), userLine(3, `${REMINDER('R7 leading')}\nR7 his words\n${REMINDER('R7 later')}`)]);
    assert.equal(p.get(1).text, mid);
    assert.equal(p.get(2).text, `R6 first words\n${REMINDER('R6 inner')}`);
    assert.equal(p.get(3).text, `R7 his words\n${REMINDER('R7 later')}`);
  });

  test('M11: a human line with a <system-reminder> and no words is not listed; with an image it is, as [image]', async () => {
    const p = await listOf([
      userLine(1, 'Q1 control'),
      userLine(2, REMINDER('Q2 note')),
      userLine(3, [textBlock(REMINDER('Q3 note'))]),
      userLine(4, [textBlock(REMINDER('Q4 note')), IMAGE]),
    ]);
    assert.deepEqual(seqsOf(p), [1, 4]);
    assert.equal(p.get(4).text, '[image]');
  });

  test('M11: a line that begins <local-command-stdout> or <local-command-caveat> is not listed, with or without isMeta; the same tag in the middle of his message stays', async () => {
    const inner = 'P5 words before <local-command-stdout>P5 output</local-command-stdout> and after';
    const p = await listOf([
      userLine(1, 'P1 control'),
      userLine(2, '<local-command-stdout>P2 output of a command</local-command-stdout>'),
      userLine(3, '<local-command-caveat>P3 caveat of the harness</local-command-caveat>'),
      { ...userLine(4, '<local-command-caveat>P4 caveat of the harness</local-command-caveat>'), isMeta: true },
      userLine(5, inner),
    ]);
    assert.deepEqual(seqsOf(p), [1, 5]);
    assert.equal(p.get(5).text, inner);
  });

  test('M11: a human line with no text left (an empty string, blanks, an empty text block) is not listed, a message typed while work was running too; an image keeps a line', async () => {
    const p = await listOf([
      userLine(1, 'Z1 control'),
      userLine(2, ''),
      userLine(3, ' \n  '),
      userLine(4, [textBlock('')]),
      queuedLine(5, ''),
      queuedLine(6, '  '),
      userLine(7, [textBlock(''), IMAGE]),
    ]);
    assert.deepEqual(seqsOf(p), [1, 7]);
    assert.equal(p.get(7).text.trim(), '[image]');
  });

  // ---- the list of tests of "The command", one per item ----------------------------------------------------------------------

  test('item: the id comes from CLAUDE_CODE_SESSION_ID when no id is given (a file in the second folder and one in the third), by default and with --human', async () => {
    await Promise.all([[IDB, 'FILE-B', 'FILE-C'], [IDC2, 'FILE-C2', 'FILE-B']].map(async ([id, tag, other]) => {
      const env = { CLAUDE_CODE_SESSION_ID: id };
      const [d, h] = await Promise.all([ok(run([], { env })), outOf(['--human'], { env })]);
      assert.deepEqual(seqs(d.stdout), [1, 2, 3], `default mode of ${tag}`);
      assert.ok(d.stdout.includes(`${tag} second reply`), d.stdout);
      assert.ok(!d.stdout.includes(other), `${other} is in the output of ${tag}`);
      assert.equal(blocks(h).get(1)?.text, `${tag} typed`, `--human of ${tag}`);
    }));
  });

  test('item: a start of an id that fits one file names that file: 8 characters, longer, and the whole id, in each of the three folders', async () => {
    const cases = [['b2c3d4e5', 'FILE-B'], ['b2c3d4e5-0002', 'FILE-B'], [IDB, 'FILE-B'], ['a1b2c3d4', 'FILE-A'], ['c3d4e5f6-2', 'FILE-C2'], ['c3d4e5f6-1', 'FILE-C1']];
    await Promise.all(cases.map(async ([start, tag]) => {
      const r = await ok(run([start]));
      assert.deepEqual(seqs(r.stdout), [1, 2, 3], `start ${start}`);
      assert.ok(r.stdout.includes(`${tag} second reply`), `start ${start}: ${r.stdout}`);
    }));
  });

  test('item: a start of an id that fits two files (in two folders, and in one folder) is an error: exit 1, stderr names the start and the folder, nothing on stdout', async () => {
    await Promise.all(['c3d4e5f6', 'd4e5f6a7'].map(async (start) => {
      const r = await run([start]);
      assert.equal(r.status, 1, `start ${start}: exit ${r.status}`);
      assert.equal(r.stdout, '', `start ${start}: stdout`);
      assert.ok(r.stderr.includes(start), `stderr does not name the start ${start}: ${r.stderr}`);
      assert.ok(norm(r.stderr).includes(norm(CFG)), `stderr does not name where it looked (${CFG}): ${r.stderr}`);
    }));
    // control: a longer start of the same two ids fits one file each
    const [c1, d2] = await Promise.all([outOf(['c3d4e5f6-1111']), outOf(['d4e5f6a7-2222'])]);
    assert.ok(c1.includes('FILE-C1 reply'));
    assert.ok(d2.includes('FILE-D2 reply'));
  });

  test('item: a start of an id that fits no file is an error: exit 1, stderr names the start and the folder, nothing on stdout', async () => {
    await Promise.all(['e5f6a7b8', '99999999-9999-4999-8999-999999999999'].map(async (start) => {
      const r = await run([start]);
      assert.equal(r.status, 1, `start ${start}: exit ${r.status}`);
      assert.equal(r.stdout, '', `start ${start}: stdout`);
      assert.ok(r.stderr.includes(start), `stderr does not name the start ${start}: ${r.stderr}`);
      assert.ok(norm(r.stderr).includes(norm(CFG)), `stderr does not name where it looked (${CFG}): ${r.stderr}`);
    }));
  });

  test('item: --transcript names the file, before an id given and before CLAUDE_CODE_SESSION_ID, and with no id and no config folder at all', async () => {
    const [viaEnv, viaArg, bare] = await Promise.all([
      ok(run(['--transcript', KINDS], { env: { CLAUDE_CODE_SESSION_ID: IDA } })),
      ok(run([IDB, '--transcript', KINDS])),
      ok(run(['--transcript', KINDS], { config: null })),
    ]);
    assert.ok(viaEnv.stdout.includes('K1 before the call'), viaEnv.stdout);
    assert.ok(!viaEnv.stdout.includes('FILE-A'));
    assert.ok(viaArg.stdout.includes('K1 before the call'), viaArg.stdout);
    assert.ok(!viaArg.stdout.includes('FILE-B'));
    assert.ok(bare.stdout.includes('K1 before the call'), bare.stdout);
  });

  test("item: --agent reads the called agent's file (<session folder>\\<id>\\subagents\\agent-<agent id>.jsonl) in place of the session's, with the id by argument and by CLAUDE_CODE_SESSION_ID", async () => {
    for (const r of await Promise.all([ok(run([IDA, '--agent', AGENT])), ok(run(['--agent', AGENT], { env: { CLAUDE_CODE_SESSION_ID: IDA } }))])) {
      assert.deepEqual(seqs(r.stdout), [1, 2]);
      assert.ok(r.stdout.includes('AGENT-A reply'), r.stdout);
      assert.ok(!r.stdout.includes('FILE-A'), 'the session file is printed');
      assert.ok(!r.stdout.includes('AGENT-DECOY'), 'the other agent file is printed');
    }
  });

  test("item: --agent with --transcript looks for the agent's file beside the transcript file (reading fixed 2026-12-14)", async () => {
    const r = await ok(run(['--transcript', join(CFG, 'projects', '-proj-alpha', `${IDA}.jsonl`), '--agent', AGENT], { config: null }));
    assert.deepEqual(seqs(r.stdout), [1, 2]);
    assert.ok(r.stdout.includes('AGENT-A reply'), r.stdout);
    assert.ok(!r.stdout.includes('AGENT-DECOY'));
  });

  test('item: --last N prints the last N of what the other flags select: of the file, of the typed lines under --human, of a range', async () => {
    const [l3, l1, l100, h2, to20] = await Promise.all([
      outOf(['--transcript', LONG, '--last', '3']),
      outOf(['--transcript', LONG, '--last', '1']),
      outOf(['--transcript', LONG, '--last', '100']),
      outOf(['--transcript', LONG, '--human', '--last', '2']),
      outOf(['--transcript', LONG, '--to', '20', '--last', '3']),
    ]);
    assert.deepEqual(seqs(l3), [62, 63, 64]);
    assert.deepEqual(seqs(l1), [64]);
    assert.deepEqual(seqs(l100), range(1, 64), 'N over the count of lines');
    assert.deepEqual(seqs(h2), [62, 63], 'the last two typed lines, seq 64 being an assistant line');
    assert.deepEqual(seqs(to20), [18, 19, 20]);
  });

  test('item: --from N --to N print the lines from seq N to seq N, both ends included, and --human filters inside the range with the lines\' own seq', async () => {
    const [a, b, c] = await Promise.all([
      outOf(['--transcript', LONG, '--from', '10', '--to', '13']),
      outOf(['--transcript', LONG, '--from', '7', '--to', '7']),
      outOf(['--transcript', LONG, '--human', '--from', '10', '--to', '13']),
    ]);
    assert.deepEqual(seqs(a), [10, 11, 12, 13]);
    assert.deepEqual(seqs(b), [7]);
    assert.deepEqual(seqs(c), [10, 11, 13]);
  });

  test('item: --from N alone prints from seq N to the end of the file, over 30 lines too', async () => {
    const [a, b] = await Promise.all([outOf(['--transcript', LONG, '--from', '60']), outOf(['--transcript', LONG, '--from', '5'])]);
    assert.deepEqual(seqs(a), [60, 61, 62, 63, 64]);
    assert.deepEqual(seqs(b), range(5, 64));
  });

  test('item: --to N alone prints from the first line to seq N, over 30 lines too', async () => {
    const [a, b] = await Promise.all([outOf(['--transcript', LONG, '--to', '3']), outOf(['--transcript', LONG, '--to', '50'])]);
    assert.deepEqual(seqs(a), [1, 2, 3]);
    assert.deepEqual(seqs(b), range(1, 50));
  });

  test('item: a line that is not JSON keeps its number and is not printed, and the line after it has the next number (default mode and --human)', async () => {
    // bad-lines.jsonl: seq 3 text, 5 empty, 6 and 9 cut off JSON; 1, 2, 4, 7, 8 are JSON
    const [d, hOut] = await Promise.all([ok(run(['--transcript', BAD])), outOf(['--transcript', BAD, '--human'])]);
    assert.deepEqual(seqs(d.stdout), [1, 2, 4, 7, 8]);
    assert.ok(!d.stdout.includes('not json'), d.stdout);
    assert.ok(!d.stdout.includes('cut off'), d.stdout);
    const h = blocks(hOut);
    assert.deepEqual([...h.keys()], [1, 4, 8]);
    assert.equal(h.get(4).text, 'B4 typed after the bad line');
    assert.equal(h.get(8).text, 'B8 typed after three bad lines');
  });

  test('item: the cut at 300 characters: 299 and 300 characters are whole, 301 and 450 are cut to the first 300 and end with the length', async () => {
    const o = oneLines(await outOf(['--transcript', LENGTHS]));
    const t = (tag) => textOf(LENGTHS, tag);
    assert.equal(o.get(1).text, t('len299'));
    assert.equal(o.get(2).text, t('len300'));
    assert.equal(o.get(3).text, t('len301').slice(0, 300) + CUT(301));
    assert.equal(o.get(4).text, t('len450').slice(0, 300) + CUT(450));
  });

  test('item: --full prints each text whole, 301 and 450 characters, with no cut mark', async () => {
    const out = await outOf(['--transcript', LENGTHS, '--full']);
    assert.ok(out.includes(textOf(LENGTHS, 'len301')), 'the 301 characters are not whole');
    assert.ok(out.includes(textOf(LENGTHS, 'len450')), 'the 450 characters are not whole');
    assert.ok(!out.includes('--full shows all'), 'a cut mark is printed under --full');
  });

  test('item: --top changes no output: first, last, before the id and with the id from the environment', async () => {
    const base = ['--transcript', LONG];
    await Promise.all([[], ['--human', '--from', '10', '--to', '14'], ['--from', '10', '--to', '12']].map(async (mode) => {
      const plain = await ok(run([...base, ...mode]));
      assert.notEqual(plain.stdout, '');
      await Promise.all([['--top', ...base, ...mode], [...base, ...mode, '--top'], ['--top', ...mode, ...base]].map(async (args) => {
        const r = await run(args);
        assert.equal(r.status, 0, `${args.join(' ')}: exit ${r.status}: ${r.stderr}`);
        assert.equal(r.stdout, plain.stdout, args.join(' '));
        assert.equal(r.stderr, plain.stderr, `${args.join(' ')}: stderr`);
      }));
    }));
    const env = { CLAUDE_CODE_SESSION_ID: IDB };
    const [plainEnv, topEnv, plainArg, topArg] = await Promise.all([
      ok(run(['--human'], { env })), ok(run(['--top', '--human'], { env })), ok(run([IDB, '--human'])), ok(run([IDB, '--top', '--human'])),
    ]);
    assert.notEqual(plainEnv.stdout, '');
    assert.equal(topEnv.stdout, plainEnv.stdout, '--top first, the id from the environment');
    assert.notEqual(plainArg.stdout, '');
    assert.equal(topArg.stdout, plainArg.stdout, '--top after the id');
  });

  test('item: the first line of the file is seq 1', async () => {
    const [kindsOut, badHuman] = await Promise.all([outOf(['--transcript', KINDS]), outOf(['--transcript', BAD, '--human'])]);
    assert.equal(seqs(kindsOut)[0], 1);
    assert.equal([...blocks(badHuman).keys()][0], 1, 'the first line of bad-lines.jsonl is a typed message');
  });

  // ---- clauses of "The command" that the list does not name ------------------------------------------------------------------

  test('form: with no flag the last 30 lines, one row per line `[seq n] <time> <kind> | <text>`, oldest first; a file of fewer lines is printed whole', async () => {
    const [out, kindsOut] = await Promise.all([outOf(['--transcript', LONG]), outOf(['--transcript', KINDS])]);
    const o = oneLines(out);
    assert.deepEqual([...o.keys()], range(35, 64));
    const last = lineObj(LONG, 'l64');
    assert.ok(out.split('\n').includes(`[seq 64] ${last.timestamp} assistant | L64 reply`), out);
    assert.deepEqual(seqs(kindsOut), range(1, 8));
  });

  test('reading: the default 30 and --last N count the lines that are JSON (a bad line is not one of the 30, and not one of the N)', async () => {
    // long-bad.jsonl: 40 lines, seq 37 and 40 are not JSON, so 38 lines are JSON
    const [a, b] = await Promise.all([outOf(['--transcript', LONG_BAD]), outOf(['--transcript', LONG_BAD, '--last', '3'])]);
    assert.deepEqual(seqs(a), [...range(9, 36), 38, 39]);
    assert.deepEqual(seqs(b), [36, 38, 39]);
  });

  test('form: --last N with no other flag prints the one-line form', async () => {
    const o = oneLines(await outOf(['--transcript', LONG, '--last', '2']));
    assert.ok(o.size > 0, 'nothing is printed');
  });

  test('form: a line end in the text is written as " ⏎ ", the text cut first (a line end in the first 300 characters) and the row stays one line', async () => {
    const [lengthsOut, kindsOut] = await Promise.all([outOf(['--transcript', LENGTHS]), outOf(['--transcript', KINDS])]);
    const o = oneLines(lengthsOut);
    const t = textOf(LENGTHS, 'len320');
    assert.equal(t.length, 320);
    assert.equal(o.get(6).text, t.slice(0, 300).replace(/\n/g, ' ⏎ ') + CUT(320));
    assert.equal(oneLines(kindsOut).get(6).text, 'K6 alpha ⏎ K6 beta');
  });

  test('form: --human prints a head line, the text whole, then an empty line', async () => {
    const out = await outOf(['--transcript', ROWS, '--human']);
    const a = lineObj(ROWS, 'r1a');
    assert.ok(out.includes(`[seq ${rowSeq('r1a')}] ${a.timestamp} human\nR1a: list the open items of the plan\n\n`), out);
  });

  test('form: --from, --to and --full each, without --human, print the three-part form: a head line, the text, an empty line', async () => {
    const noTime = (out) => out.replace(/^(\[seq \d+\]) \S+ /gm, '$1 T '); // the <time> has its own test
    const t1 = '[seq 1] T assistant\nT1 offset form\n\n';
    const t2 = '[seq 2] T assistant\nT2 z form\n\n';
    const t3 = '[seq 3] T assistant\nT3 no timestamp\n\n';
    const [to1, from3, fullOut] = await Promise.all([
      outOf(['--transcript', TIMES, '--to', '1']), outOf(['--transcript', TIMES, '--from', '3']), outOf(['--transcript', TIMES, '--full']),
    ]);
    assert.equal(noTime(to1), t1);
    assert.ok(noTime(from3).startsWith(t3));
    const full = noTime(fullOut);
    assert.ok(full.startsWith(t1 + t2 + t3), full);
  });

  test('form: a text over 300 characters is cut to its first 300 in the three-part form too (--from without --full)', async () => {
    const t = textOf(LENGTHS, 'len301');
    assert.equal(blocks(await outOf(['--transcript', LENGTHS, '--from', '3'])).get(3).text, t.slice(0, 300) + CUT(301));
  });

  test('form: under --human a text over 300 characters is whole', async () => {
    const p = blocks(await outOf(['--transcript', LENGTHS, '--human']));
    assert.equal(p.get(5).text, textOf(LENGTHS, 'lenh450'));
  });

  test('form: --human with no --last has no limit of 30: it prints every typed line, 48 of them', async () => {
    const typed = range(1, 64).filter((k) => k % 4 !== 0);
    assert.equal(typed.length, 48);
    assert.deepEqual(seqs(await outOf(['--transcript', LONG, '--human'])), typed);
  });

  test('form: <time> is the timestamp as it stands in the file (an offset form, a Z form), and - for a line with none', async () => {
    const [oneOut, humanOut] = await Promise.all([outOf(['--transcript', TIMES]), outOf(['--transcript', TIMES, '--human'])]);
    const o = oneLines(oneOut);
    assert.deepEqual([...o.values()].map((r) => r.time), ['2031-02-03T04:05:06.789+05:30', '2026-03-04T05:06:07.890Z', '-', '2026-03-04T23:59:59.999Z']);
    assert.equal(blocks(humanOut).get(4).time, '2026-03-04T23:59:59.999Z');
  });

  test('form: the output is the same on a PC of another time zone (TZ Asia/Tokyo and America/Los_Angeles)', async () => {
    // a process: the time zone of a worker is the one of this process, whatever `env` says
    const [ra, rb] = await Promise.all([
      ok(runProc(['--transcript', TIMES], { env: { TZ: 'Asia/Tokyo' } })),
      ok(runProc(['--transcript', TIMES], { env: { TZ: 'America/Los_Angeles' } })),
    ]);
    assert.equal(ra.stdout, rb.stdout);
    assert.ok(ra.stdout.includes('2026-03-04T05:06:07.890Z'), ra.stdout);
  });

  test('form: for a line that is not a typed message or an answer, the kind is the line\'s type as it stands', async () => {
    const k = await kinds();
    assert.equal(k.get(1).kind, 'assistant');
    assert.equal(k.get(2).kind, 'user');
    assert.equal(k.get(3).kind, 'system');
    assert.equal(k.get(4).kind, 'file-history-snapshot');
  });

  test('form: a tool_use block is written [tool_use <name>] and a tool_result block [tool_result], the blocks joined by a line end, and their content is not printed', async () => {
    const k = await kinds();
    assert.equal(k.get(1).text, 'K1 before the call ⏎ [tool_use Read] ⏎ K1 after the call');
    assert.equal(k.get(2).text, '[tool_result]');
    assert.equal(k.get(5).text, '[tool_use Bash]');
    const all = [...k.values()].map((r) => r.text).join('\n');
    for (const hidden of ['K1-INPUT-PATH', 'K2-INNER-RESULT', 'K5-INPUT-CMD']) assert.ok(!all.includes(hidden), `${hidden} is printed`);
  });

  test('form: a line with no message has an empty text, and the row ends with "| "', async () => {
    const out = (await outOf(['--transcript', KINDS])).split('\n');
    const k = await kinds();
    assert.equal(k.get(3).text, '');
    assert.equal(k.get(4).text, '');
    assert.ok(out.some((l) => l.startsWith('[seq 3] ') && l.endsWith(' | ')), JSON.stringify(out.slice(0, 5)));
    assert.ok(!out.join('\n').includes('K3-system-content'), 'the content of a system line is printed');
  });

  test('reading: a line with no type has the kind -, and a block that is no text, tool_use, tool_result or image is written [<its type>]', async () => {
    const k = await kinds();
    assert.equal(k.get(7).kind, '-');
    assert.equal(k.get(7).text, 'K7 line with no type');
    assert.ok(k.get(8).text.startsWith('[thinking]') && k.get(8).text.endsWith('K8 spoken words'), k.get(8).text);
    assert.ok(![...k.values()].some((r) => r.text.includes('K8-HIDDEN-THOUGHT')), 'the thinking text is printed');
  });

  test('reading: when no line is selected nothing is printed and the exit code is 0', async () => {
    await Promise.all([['--from', '999'], ['--human', '--from', '4', '--to', '4']].map(async (args) => {
      const r = await run(['--transcript', LONG, ...args]);
      assert.equal(r.status, 0, `${args.join(' ')}: exit ${r.status}: ${r.stderr}`);
      assert.equal(r.stdout, '', args.join(' '));
    }));
  });

  test('reading: a start of an id under 8 characters fits a whole file name alone (7 characters of an id fit no file; a file named by 7 characters is found)', async () => {
    const [none, named] = await Promise.all([run(['b2c3d4e']), ok(run(['shortid']))]);
    assert.equal(none.status, 1, `exit ${none.status}`);
    assert.equal(none.stdout, '');
    assert.ok(none.stderr.includes('b2c3d4e'), none.stderr);
    assert.ok(named.stdout.includes('FILE-SHORT reply'), named.stdout);
  });

  test('form: an id given as the first argument is used before CLAUDE_CODE_SESSION_ID', async () => {
    const r = await ok(run([IDB], { env: { CLAUDE_CODE_SESSION_ID: IDA } }));
    assert.ok(r.stdout.includes('FILE-B reply'), r.stdout);
    assert.ok(!r.stdout.includes('FILE-A'));
  });

  test('form: the config folder is CLAUDE_CONFIG_DIR, or .claude under the home folder when it is not set', async () => {
    const home = join(SCRATCH, 'home-with-claude');
    const dir = join(home, '.claude', 'projects', '-proj-home');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${IDB}.jsonl`), JSON.stringify({ type: 'assistant', timestamp: '2026-03-04T09:00:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'FILE-HOME reply' }] } }) + '\n');
    const homeEnv = { HOME: home, USERPROFILE: home };
    // a process: the home folder is the one the operating system gives the process, which a worker does not take from its `env`
    const [unset, set] = await Promise.all([ok(runProc([IDB], { config: null, env: homeEnv })), ok(runProc([IDB], { env: homeEnv }))]);
    assert.ok(unset.stdout.includes('FILE-HOME reply'), 'not set: the file under the home folder');
    assert.ok(set.stdout.includes('FILE-B reply') && !set.stdout.includes('FILE-HOME'), `set: the file of CLAUDE_CONFIG_DIR, not the home folder's: ${set.stdout}`);
  });

  test('form: it changes no file: the transcripts, the config folder, the working folder and the home folder are the same after the runs', async () => {
    const cfg = join(SCRATCH, 'cfg-copy');
    const cwd = join(SCRATCH, 'cwd-copy');
    const home = join(SCRATCH, 'home-copy');
    cpSync(CFG, cfg, { recursive: true });
    mkdirSync(cwd);
    mkdirSync(home);
    const before = [snapshot(cfg), snapshot(cwd), snapshot(home)];
    const opts = { config: cfg, cwd, env: { HOME: home, USERPROFILE: home } };
    // processes: the working folder and the home folder are those of the process
    const results = await Promise.all([
      runProc([IDA], opts),
      runProc([IDA, '--human', '--last', '5'], opts),
      runProc([IDA, '--agent', AGENT, '--full'], opts),
      runProc(['e5f6a7b8'], opts),
    ]);
    for (const r of results.slice(0, 3)) assert.equal(r.status, 0, `exit ${r.status}; stderr: ${r.stderr}`);
    assert.equal(results[3].status, 1);
    assert.deepEqual([snapshot(cfg), snapshot(cwd), snapshot(home)], before);
  });

  test('M8: the reader run as a worker and as a process gives the same stdout, stderr and exit code: a long text, a text with the line-end mark, nothing printed, an error, a usage error', async () => {
    const cases = [['--transcript', LONG, '--last', '100'], ['--transcript', KINDS], ['--transcript', LONG, '--from', '999'], ['e5f6a7b8'], ['--transcript', LONG, '--last', 'x']];
    const both = await Promise.all(cases.map(async (args) => ({ args, w: await runWorker(args), p: await runProc(args) })));
    for (const { args, w, p } of both) {
      assert.deepEqual({ status: w.status, stdout: w.stdout, stderr: w.stderr }, { status: p.status, stdout: p.stdout, stderr: p.stderr }, args.join(' '));
    }
    // the cases are of the three kinds: an exit 0 with text, an exit 0 with none, and an exit that is not 0 with a message in stderr
    const [long, kindsRun, none, bad, usage] = both.map(({ p }) => p);
    assert.ok(long.status === 0 && seqs(long.stdout).length === 64, 'the first case prints the 64 lines');
    assert.ok(kindsRun.status === 0 && kindsRun.stdout.includes(' ⏎ '), 'the second case prints text with the line-end mark');
    assert.ok(none.status === 0 && none.stdout === '', 'the third case prints nothing and exits 0');
    assert.ok(bad.status === 1 && bad.stdout === '' && bad.stderr.includes('e5f6a7b8'), 'the fourth case exits 1 with a message in stderr');
    assert.ok(usage.status === 1 && usage.stderr.includes('--last takes a whole number'), 'the fifth case exits 1 with the usage');
  });
});
