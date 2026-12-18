// Tests for ../make-text.mjs, the script that writes DSH's text of the skill from Claude Code's text (the one source) and the
// items of `dsh/text.md` (the text design part 2; spec M7, B16).
//
// The public surface the tests call (part 2, "The layout", "`S\dsh\text.md`", "`S\scripts\make-text.mjs`"), run in the skill's
// folder S with `node scripts/make-text.mjs`:
//   --check                  reads `dsh/text.md` and the files of S (`dsh/` left out), applies the items in memory, writes nothing;
//                            stdout `ok: <n> items apply to <m> files`; exit 0, or 1 on a fault.
//   --out <folder>           builds as --check does, then per file of S (`dsh/` left out) writes the built bytes to `<folder>/<rel>`,
//                            making folders; a file equal byte for byte is not written; stdout `wrote <rel>`, `left as it was <rel>`,
//                            and `not in the build, left: <rel>` for a file of the folder that the build does not hold (not removed).
//   --check --out <folder>   builds in memory and compares, writes nothing; stdout `ok <rel>`, stderr `<rel>: missing` or
//                            `<rel>: differs`, one line per file; exit 0 when no file is missing or differs, else 1. The caller's
//                            answer to the reviewer's point 6 adds stdout `not in the build: <rel>` for a file of the folder that
//                            the build does not write; test C8 holds that line and its exit code to a run of the prototype.
//   A fault gives one line per fault on stderr, `dsh/text.md:<line>: item "<heading>": <what>` or `<rel>: CR line ends`, writes
//   nothing, exits 1. The CR fault is a file that an item names; a file no item names may hold CR bytes. A bad command prints
//   `make-text.mjs: <what>` and then the usage line on stderr and exits 1. The script finds S as the parent of its own folder.
//
// Where they run: each test builds its own small source folder S in a temp folder (`<tmp>/root/skills/agent-swarm/`): the script
// is copied there (copyFileSync: the tests never read the script's text), plus a few `.md` files, a script, a binary file and the
// `dsh/text.md` that the test writes. HOME, USERPROFILE, DSH_HOME, TEMP, TMP and TMPDIR of the run point at folders of that temp
// folder; the temp folders are removed when the file ends. `TEXT_MD_EOL=crlf` writes every `dsh/text.md` of the file with CRLF line
// ends (the default is LF); the tests pass in both. A test's id (K, O, C, X, F, P, Y, Z) is the row of the behaviour list in
// the test writer's notes (not in this repository). Cases N1 to N6, N8, N9 of part 2 are named in the tests (N7, the compare with commit
// 49b33be, is B16's run in the piece that fills `dsh/text.md`, not a test of this file).
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/)
// Speed: make-text.mjs exports nothing and runs main() when it is loaded, so a case cannot call a function of it. `run` runs the
// script, unmodified, as the main module of a worker_threads Worker in the test process (no node start; its exit code is the
// worker's exit code). A case that needs a working folder (a relative --out folder, an explicit cwd: a worker has no chdir)
// runs it as a process, `{ process: true }` or `{ cwd }`; W1 runs three cases both ways and compares stdout, stderr and exit
// code. The cases are collected by `test` below and registered at the end of the file in one suite that runs CONCURRENCY of them
// at once, and each case has its own temp folder, so no case reads or writes what another one holds.
import { test as nodeTest, suite, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, readdirSync, rmSync, realpathSync, statSync, utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'make-text.mjs'); // copied into each world, never read
const USAGE = 'usage: node make-text.mjs --out <folder> | --check [--out <folder>]';
const EOL = /^crlf$/i.test(process.env.TEXT_MD_EOL ?? '') ? '\r\n' : '\n';
const LONG_AGO = new Date('2001-01-01T00:00:00Z');
const CONCURRENCY = 8; // cases of the file that run at the same time

const cases = [];
const test = (name, fn) => { cases.push([name, fn]); };

// ---- worlds and runs -----------------------------------------------------------------------------------------------------

const temps = [];
after(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
  for (const t of temps) assert.equal(existsSync(t), false, `the temp folder ${t} is gone`);
});

const L = (...lines) => lines.join('\n') + '\n';
function put(s, rel, content) {
  const p = join(s, ...rel.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}
const withEol = (text, eol) => text.replace(/\r?\n/g, eol);

/**
 * A skill folder S in a temp folder. `files`: rel -> text or Buffer (the files of S besides the script). `text`: the text of
 * `dsh/text.md` (written with `eol` line ends), or null for none. `parts`: the folders from the temp folder down to S.
 */
function makeWorld({ files = baseFiles(), text = BASE.text, parts = ['root', 'skills', 'agent-swarm'], eol = EOL } = {}) {
  assert.ok(existsSync(SCRIPT), `${SCRIPT} is not there: scripts/make-text.mjs is not written`);
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), 'mktx-'));
  temps.push(tmp);
  const s = join(tmp, ...parts);
  mkdirSync(join(s, 'scripts'), { recursive: true });
  copyFileSync(SCRIPT, join(s, 'scripts', 'make-text.mjs'));
  for (const [rel, content] of Object.entries(files)) put(s, rel, content);
  if (text !== null) {
    put(s, 'dsh/text.md', withEol(text, eol));
  }
  const home = join(tmp, 'home');
  const scratch = join(tmp, 'scratch');
  mkdirSync(home);
  mkdirSync(scratch);
  return { tmp, s, home, scratch, out: join(tmp, 'out'), put: (rel, content) => put(s, rel, content) };
}

const linesOf = (s) => s.split(/\r?\n/).filter((l) => l.trim() !== '');
const runEnv = (w) => ({ ...process.env, DSH_HOME: w.home, HOME: w.home, USERPROFILE: w.home, TEMP: w.scratch, TMP: w.scratch, TMPDIR: w.scratch });
const LIMIT_MS = 120000;
const result = (status, stdout, stderr) => ({ status, stdout, stderr, out: linesOf(stdout), err: linesOf(stderr) });
/** `node scripts/make-text.mjs ...args` in S, as a process; with `cwd` another folder, the script is named by its full path. */
function runProcess(w, args, cwd) {
  const script = cwd ? join(w.s, 'scripts', 'make-text.mjs') : 'scripts/make-text.mjs';
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: cwd ?? w.s, env: runEnv(w), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: LIMIT_MS });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status, signal) => {
      if (signal) return reject(new Error(`make-text.mjs ${args.join(' ')} was stopped by ${signal} (the 120 s limit)`));
      resolve(result(status, stdout, stderr));
    });
  });
}
/** The copy of the script in S, run as the main module of a Worker with `args` as its arguments; its exit code is the worker's. The working folder is the test process's. */
async function runWorker(w, args) {
  const worker = new Worker(pathToFileURL(join(w.s, 'scripts', 'make-text.mjs')), { argv: args, env: runEnv(w), stdout: true, stderr: true });
  let stdout = '';
  let stderr = '';
  worker.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
  worker.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
  let stopped = false;
  const timer = setTimeout(() => { stopped = true; worker.terminate(); }, LIMIT_MS);
  try {
    const [[status]] = await Promise.all([once(worker, 'exit'), once(worker.stdout, 'end'), once(worker.stderr, 'end')]);
    if (stopped) throw new Error(`make-text.mjs ${args.join(' ')} was stopped (the 120 s limit)`);
    return result(status, stdout, stderr);
  } finally {
    clearTimeout(timer);
  }
}
/** A worker, unless `how` asks for a process: `{ process: true }` (S is the working folder) or `{ cwd }` (another working folder). */
function run(w, args, how = {}) {
  return how.process || how.cwd !== undefined ? runProcess(w, args, how.cwd) : runWorker(w, args);
}
const asProcess = { process: true };
async function mustRun(w, args, how) {
  const r = await run(w, args, how);
  assert.equal(r.status, 0, `make-text.mjs ${args.join(' ')} exit code ${r.status}; stderr: ${r.stderr.slice(0, 600)}`);
  return r;
}

// ---- reading folders -----------------------------------------------------------------------------------------------------

/** rel (forward slashes) -> Buffer for every file under `dir`; empty when `dir` is not there. */
function readTree(dir) {
  const out = new Map();
  if (!existsSync(dir)) return out;
  const walk = (d, base) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const rel = base ? `${base}/${name}` : name;
      if (statSync(p).isDirectory()) walk(p, rel); else out.set(rel, readFileSync(p));
    }
  };
  walk(dir, '');
  return out;
}
function assertTree(got, want, what) {
  assert.deepEqual([...got.keys()].sort(), [...want.keys()].sort(), `${what}: the files`);
  for (const [rel, bytes] of want) {
    // The copy of the script is compared as bytes and never shown as text.
    const shown = (b) => (rel === 'scripts/make-text.mjs' ? `${b.length} bytes` : JSON.stringify(b.toString('utf8').slice(0, 300)));
    assert.ok(got.get(rel).equals(bytes), `${what}: ${rel} has other bytes: ${shown(got.get(rel))} (wanted ${shown(bytes)})`);
  }
}
/** The files of S without `dsh/`, as bytes. */
function sourceTree(w) {
  const m = readTree(w.s);
  for (const k of [...m.keys()]) if (k.startsWith('dsh/')) m.delete(k);
  return m;
}
/** relative path -> { kind, sha, mtimeMs } for every file and folder under `dir`. */
function snapshot(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const rel = relative(dir, p).split(sep).join('/');
      const st = statSync(p);
      if (st.isDirectory()) { out.set(rel, { kind: 'dir' }); walk(p); }
      else out.set(rel, { kind: 'file', sha: createHash('sha256').update(readFileSync(p)).digest('hex'), mtimeMs: st.mtimeMs });
    }
  };
  walk(dir);
  return out;
}
function diffSnapshots(a, b) {
  const added = [...b.keys()].filter((k) => !a.has(k)).sort();
  const removed = [...a.keys()].filter((k) => !b.has(k)).sort();
  const changed = [...a.keys()].filter((k) => b.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k))).sort();
  return { added, removed, changed };
}
const NOTHING = { added: [], removed: [], changed: [] };
function pinTimes(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) pinTimes(p); else utimesSync(p, LONG_AGO, LONG_AGO);
  }
}
/** Runs `args` and asserts that no file or folder under the temp folder was made, changed or removed (times included). */
async function runWritingNothing(w, args, how) {
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  const r = await run(w, args, how);
  assert.deepEqual(diffSnapshots(before, snapshot(w.tmp)), NOTHING, `make-text.mjs ${args.join(' ')} writes no file`);
  return r;
}

// ---- the stdout and stderr lines -----------------------------------------------------------------------------------------

const norm = (p) => p.replace(/\\/g, '/');
function classifyOut(lines) {
  const res = { wrote: [], left: [], extra: [], other: [] };
  for (const l of lines) {
    let m;
    if ((m = /^wrote (.+)$/.exec(l))) res.wrote.push(norm(m[1]));
    else if ((m = /^left as it was (.+)$/.exec(l))) res.left.push(norm(m[1]));
    else if ((m = /^not in the build, left: (.+)$/.exec(l))) res.extra.push(norm(m[1]));
    else res.other.push(l);
  }
  for (const k of Object.keys(res)) res[k].sort();
  return res;
}
const FAULT = /^dsh\/text\.md:(\d+): item "(.*)": (.+)$/;
const faultsOf = (r) => r.err.map((l) => { const m = FAULT.exec(l); return m ? { line: Number(m[1]), heading: m[2], what: m[3] } : { raw: l }; });
const inRange = (n, ranges) => ranges.some(([a, b]) => n >= a && n <= b);

/**
 * `specs`: [{ heading, at: [[first, last], ...] (the line is in one of these ranges), what: RegExp (optional) }]. With `exact`
 * the stderr holds one line per spec, no more; else at least one line per spec heading and no line for another heading.
 */
function expectFaults(r, specs, { exact = true } = {}) {
  assert.equal(r.status, 1, `exit code ${r.status}; stdout: ${r.stdout.slice(0, 300)}; stderr: ${r.stderr.slice(0, 600)}`);
  assert.deepEqual(r.out.filter((l) => /^ok\b/.test(l)), [], 'no ok line on stdout after a fault');
  const got = faultsOf(r);
  for (const g of got) assert.ok(!g.raw, `every stderr line has the form dsh/text.md:<line>: item "<heading>": <what>; got: ${g.raw}`);
  if (exact) {
    assert.equal(got.length, specs.length, `one stderr line per fault; stderr: ${r.stderr.slice(0, 800)}`);
    const sorted = [...got].sort((a, b) => a.line - b.line);
    const want = [...specs].sort((a, b) => a.at[0][0] - b.at[0][0]);
    sorted.forEach((g, i) => {
      assert.equal(g.heading, want[i].heading, `the heading of the line ${JSON.stringify(g)}`);
      assert.ok(inRange(g.line, want[i].at), `the line number of ${JSON.stringify(g)} is in ${JSON.stringify(want[i].at)}`);
      if (want[i].what) assert.match(g.what, want[i].what);
    });
  } else {
    assert.ok(got.length >= specs.length, `at least ${specs.length} stderr lines; stderr: ${r.stderr.slice(0, 800)}`);
    for (const g of got) {
      const s = specs.find((x) => x.heading === g.heading);
      assert.ok(s, `a fault line for the heading ${JSON.stringify(g.heading)}, which no spec names: ${JSON.stringify(g)}`);
      assert.ok(inRange(g.line, s.at), `the line number of ${JSON.stringify(g)} is in ${JSON.stringify(s.at)}`);
    }
    for (const s of specs) assert.ok(got.some((g) => g.heading === s.heading), `a fault line for ${s.heading}`);
  }
}

// ---- the small source folder ---------------------------------------------------------------------------------------------

/** SKILL.md of the source, line by line (numbers in the comments are the lines of the file). Every item below is told apart by a word of its own. */
const SK = [
  '# Skill title', //                          1
  'Intro line one.', //                        2
  '## 1. First section', //                    3
  'Use the Agent tool for each job.', //       4
  'Keep going.', //                            5
  '## 2. Second section', //                   6
  'Models are in the agent file.', //          7
  'Each type has its own file.', //            8
  'Wait for the result.', //                   9
  '## 3. Third section', //                    10
  'Send a SendMessage to the caller.', //      11
  'End of skill.', //                          12
];
const LEAD = ['Lead rule one.', 'After the SendMessage, end the turn.', 'Lead rule three.'];
/** The items of the base world: heading, the Claude Code lines, DSH's lines in their place. */
const I = {
  s4: { h: 'SKILL.md 4', cc: [SK[3]], dsh: ['Use the subagent tool for each job.'] }, // one line for one line
  s5: { h: 'SKILL.md 5, the line after the tool line', cc: [SK[4]], dsh: [SK[4], 'Added DSH line.'] }, // a line added after one that stays
  s7: { h: 'SKILL.md 7', cc: [SK[6], SK[7]], dsh: ['Call list_subagent_models first.', 'Pick a model per job.', 'Note the cost.'] }, // two lines for three
  s11: { h: 'SKILL.md 11', cc: [SK[10]], dsh: [] }, // DSH has no such line
  lead: { h: 'references/lead.md 4', cc: [LEAD[1]], dsh: ['After the send_message, end the turn.'] }, // the label 4 of the first, in another file
};
/** The order of the items in `dsh/text.md`: not the order of their lines in the files, and the lengths of DSH's blocks differ from the Claude Code ones. */
const ORDER = ['lead', 's11', 's7', 's5', 's4'];
const DSH_SK = [SK[0], SK[1], SK[2], 'Use the subagent tool for each job.', 'Keep going.', 'Added DSH line.', SK[5], 'Call list_subagent_models first.', 'Pick a model per job.', 'Note the cost.', SK[8], SK[9], SK[11]];
const DSH_LEAD = [LEAD[0], 'After the send_message, end the turn.', LEAD[2]];
const DATA = Buffer.from([0x00, 0x80, 0xff, 0xfe, 0x41, 0x0a, 0xc3, 0x28, 0x00]); // bytes that no UTF-8 text holds; no CR
function baseFiles() {
  return {
    'SKILL.md': L(...SK),
    'references/lead.md': L(...LEAD),
    'references/helper.md': L('Helper rule.', 'Second line.'),
    'references/deep/more/leaf.md': L('Leaf text.'),
    'scripts/plan-template.md': L('# Plan', '', 'Plan body.'),
    'scripts/tool.mjs': L("console.log('tool one');", "console.log('tool two');"),
    'scripts/data.bin': DATA,
    'notes.txt': 'Notes without a final newline',
    'empty.txt': '',
  };
}

const FREE = ['Why the two differ: T0.'];
/** The lines of one item. */
const item = (heading, cc, dsh, free = FREE) => [`## ${heading}`, ...free, 'Claude Code:', '~~~~', ...cc, '~~~~', 'DSH:', '~~~~', ...dsh, '~~~~'];
const itemOf = (key, free) => item(I[key].h, I[key].cc, I[key].dsh, free);
const HEAD = ['# DSH items of the skill', '', 'Head text, not read.', ''];
/** `dsh/text.md` of the parts (arrays of lines, one per item) with its head; `spans[i]` = [first line, last line] of part i; the first heading is on line 5. */
function textOf(parts, head = HEAD) {
  const lines = [...head];
  const spans = [];
  parts.forEach((p, i) => {
    if (i) lines.push('');
    const first = lines.length + 1;
    lines.push(...p);
    spans.push([first, lines.length]);
  });
  return { text: lines.join('\n') + '\n', spans };
}
const BASE = textOf(ORDER.map((k) => itemOf(k)));
const spanOf = (t, key) => t.spans[ORDER.indexOf(key)];
/** The tree that a build of the base world must give. */
function expectedBase(w) {
  const m = sourceTree(w);
  m.set('SKILL.md', Buffer.from(L(...DSH_SK)));
  m.set('references/lead.md', Buffer.from(L(...DSH_LEAD)));
  return m;
}
/** A base world whose files and text are changed by `change` ({ files, parts }). */
function worldWith(parts, files = baseFiles(), opts = {}) {
  const t = textOf(parts);
  return { w: makeWorld({ files, text: t.text, ...opts }), t };
}
const baseParts = () => ORDER.map((k) => itemOf(k));
const skillWith = (lineNo, text) => L(...SK.map((l, i) => (i === lineNo - 1 ? text : l)));

// ---- --check -----------------------------------------------------------------------------------------------------------------

test('K1 --check on a source and an items file that are in step: stdout is the one line "ok: 5 items apply to 2 files" (5 items, 2 files with items, 10 files in S), stderr is empty, exit 0; it writes nothing (no file or folder of the temp folder is made, changed or removed, no out folder appears); the headings "SKILL.md 4" and "references/lead.md 4" end with one label and are two items, not one heading used twice', async () => {
  const w = makeWorld();
  assert.equal(I.s4.h.split(' ').pop(), I.lead.h.split(' ').pop(), 'the base headings end with one label');
  const r = await runWritingNothing(w, ['--check']);
  assert.equal(r.status, 0, `make-text.mjs --check exit code ${r.status}; stderr: ${r.stderr.slice(0, 600)}`);
  assert.deepEqual(r.out, ['ok: 5 items apply to 2 files']);
  assert.equal(r.stderr, '');
  assert.equal(existsSync(w.out), false);
});

test('K3 the script finds the skill\'s folder as the parent of its own folder, not from the working folder: run from another folder (outside S) by the script\'s full path, --check gives the same line, --out <full path> builds the same files, --check --out is in step, and an out folder inside S is still a bad command', async () => {
  const w = makeWorld();
  assert.notEqual(w.scratch, w.s);
  const c = await run(w, ['--check'], { cwd: w.scratch });
  assert.equal(c.status, 0, `exit code ${c.status}; stderr: ${c.stderr.slice(0, 400)}`);
  assert.deepEqual(c.out, ['ok: 5 items apply to 2 files']);
  const b = await run(w, ['--out', w.out], { cwd: w.scratch });
  assert.equal(b.status, 0, `exit code ${b.status}; stderr: ${b.stderr.slice(0, 400)}`);
  assert.equal(classifyOut(b.out).wrote.length, 10);
  assertTree(readTree(w.out), expectedBase(w), 'the built folder');
  assert.equal(readdirSync(w.scratch).length, 0, 'the working folder holds no file');
  const k = await run(w, ['--check', '--out', w.out], { cwd: w.scratch });
  assert.equal(k.status, 0, `exit code ${k.status}; stderr: ${k.stderr.slice(0, 400)}`);
  assert.equal(okLines(k).length, 10);
  const bad = await run(w, ['--out', join(w.s, 'references')], { cwd: w.scratch });
  assert.equal(bad.status, 1);
  assert.equal(bad.err[1], USAGE);
});

// ---- --out -------------------------------------------------------------------------------------------------------------------

test('O1 --out <folder that does not exist, two levels deep> makes the folders and writes every file of S but dsh/: the items applied (DSH\'s lines in place), every other file with the bytes of the source (a binary file, an empty file, a file with no final newline, a nested folder, the script itself), no dsh/ and no other file', async () => {
  const w = makeWorld();
  const out = join(w.out, 'level1', 'level2');
  const r = await mustRun(w, ['--out', out]);
  assert.equal(r.stderr, '');
  assertTree(readTree(out), expectedBase(w), 'the built folder'); // the 8 files no item names have the bytes of the source, the 2 others the items applied
  assert.equal(readFileSync(join(out, 'empty.txt')).length, 0);
  assert.ok(readFileSync(join(out, 'scripts', 'data.bin')).equals(DATA));
  assert.equal(existsSync(join(out, 'dsh')), false, 'no dsh/ in the built folder');
});

test('O2 --out prints on stdout one line "wrote <rel>" per file and no other line when the folder is new (10 files), each rel relative to S', async () => {
  const w = makeWorld();
  const r = await mustRun(w, ['--out', w.out]);
  const c = classifyOut(r.out);
  assert.deepEqual(c.wrote, [...sourceTree(w).keys()].sort());
  assert.equal(c.wrote.length, 10);
  assert.deepEqual([c.left, c.extra, c.other], [[], [], []], 'no line but "wrote <rel>"');
});

test('O3 --out leaves S as it was (no file of S is changed, made or removed, times included) and makes nothing but the out folder', async () => {
  const w = makeWorld();
  pinTimes(w.tmp);
  const before = snapshot(w.tmp);
  await mustRun(w, ['--out', w.out]);
  const d = diffSnapshots(before, snapshot(w.tmp));
  assert.deepEqual(d.removed, []);
  assert.deepEqual(d.changed, []);
  assert.ok(d.added.every((p) => p === 'out' || p.startsWith('out/')), `only the out folder is new: ${d.added.join(', ')}`);
});

test('O4 (N8) a second --out into the same folder writes no file: every file "left as it was <rel>", no "wrote" line, the files keep their time, exit 0', async () => {
  const w = makeWorld();
  await mustRun(w, ['--out', w.out]);
  pinTimes(w.out);
  const r = await mustRun(w, ['--out', w.out]);
  const c = classifyOut(r.out);
  assert.deepEqual(c.left, [...sourceTree(w).keys()].sort());
  assert.deepEqual([c.wrote, c.extra, c.other], [[], [], []]);
  for (const [rel] of expectedBase(w)) assert.equal(statSync(join(w.out, ...rel.split('/'))).mtimeMs, LONG_AGO.getTime(), `${rel} was not written again`);
  assertTree(readTree(w.out), expectedBase(w), 'the built folder');
});

test('O5 --out writes again a file that differs and a file that is gone, and leaves the rest as it was', async () => {
  const w = makeWorld();
  await mustRun(w, ['--out', w.out]);
  writeFileSync(join(w.out, 'references', 'lead.md'), 'stale text of another version\n');
  writeFileSync(join(w.out, 'scripts', 'tool.mjs'), Buffer.concat([readFileSync(join(w.s, 'scripts', 'tool.mjs')), Buffer.from('x')]));
  rmSync(join(w.out, 'SKILL.md'));
  pinTimes(w.out);
  const r = await mustRun(w, ['--out', w.out]);
  const c = classifyOut(r.out);
  assert.deepEqual(c.wrote, ['SKILL.md', 'references/lead.md', 'scripts/tool.mjs'].sort());
  assert.equal(c.left.length, 7);
  assert.deepEqual([c.extra, c.other], [[], []]);
  assertTree(readTree(w.out), expectedBase(w), 'the built folder');
});

test('O6 --out into a folder that holds files the build does not hold prints "not in the build, left: <rel>" for each (one in a nested folder), removes none of them, and exits 0', async () => {
  const w = makeWorld();
  put(w.out, 'old-file.md', 'an old file\n');
  put(w.out, 'old/deep/old-too.txt', 'another old file\n');
  put(w.out, 'dsh/text.md', 'not a file of the build\n');
  const r = await mustRun(w, ['--out', w.out]);
  const c = classifyOut(r.out);
  assert.deepEqual(c.extra, ['dsh/text.md', 'old-file.md', 'old/deep/old-too.txt']);
  assert.equal(c.wrote.length, 10);
  assert.deepEqual([c.left, c.other], [[], []]);
  assert.equal(readFileSync(join(w.out, 'old-file.md'), 'utf8'), 'an old file\n');
  assert.equal(readFileSync(join(w.out, 'old', 'deep', 'old-too.txt'), 'utf8'), 'another old file\n');
  assert.equal(readFileSync(join(w.out, 'dsh', 'text.md'), 'utf8'), 'not a file of the build\n');
});

test('O7 --out takes a relative folder from the working folder (S), and a folder next to S whose name starts with S\'s name is not "inside S": both are built, exit 0', async () => {
  const w = makeWorld();
  await mustRun(w, ['--out', '../agent-swarm-out'], asProcess);
  await mustRun(w, ['--out', '../built/deeper'], asProcess);
  assertTree(readTree(join(w.s, '..', 'agent-swarm-out')), expectedBase(w), '../agent-swarm-out');
  assertTree(readTree(join(w.s, '..', 'built', 'deeper')), expectedBase(w), '../built/deeper');
});

test('O8 --out whose folder is a file that exists is a write error: exit 1, a message on stderr, the file keeps its bytes', async () => {
  const w = makeWorld();
  writeFileSync(w.out, 'I am a file, not a folder\n');
  const r = await run(w, ['--out', w.out]);
  assert.equal(r.status, 1, `exit code ${r.status}`);
  assert.ok(r.err.length >= 1, 'a message on stderr');
  assert.equal(readFileSync(w.out, 'utf8'), 'I am a file, not a folder\n');
});

/** A source whose last file (zz-last.md, last in any order of names) holds the fault; the other files and items are good. */
const LAST_FAULTS = {
  'an item whose Claude Code line is not in its file': () => worldWith([...baseParts(), item('zz-last.md 1', ['not a line of the file'], ['x'])], { ...baseFiles(), 'zz-last.md': L('zz line one', 'zz line two') }).w,
  'a .md source file that an item names, with a CR on its last line only: the only fault': () => worldWith([...baseParts(), item('zz-last.md 1', ['zz line one'], ['x'])], { ...baseFiles(), 'zz-last.md': 'zz line one\nzz line two\r\n' }).w,
};
for (const [what, make] of Object.entries(LAST_FAULTS)) {
  test(`O9 --out writes nothing when there is a fault anywhere (${what}, in the last file): exit 1, a folder that is not there is not made, a folder that is there keeps its files`, async () => {
    const w = make();
    const fresh = await runWritingNothing(w, ['--out', w.out]);
    assert.equal(fresh.status, 1);
    assert.equal(existsSync(w.out), false, 'the out folder is not made');
    assert.deepEqual(fresh.out.filter((l) => /^(wrote|left as it was)/.test(l)), [], 'no "wrote" line');
    put(w.out, 'SKILL.md', 'an old SKILL.md\n');
    put(w.out, 'keep.txt', 'kept\n');
    const there = await runWritingNothing(w, ['--out', w.out]);
    assert.equal(there.status, 1);
    assert.deepEqual([...readTree(w.out).keys()].sort(), ['SKILL.md', 'keep.txt']);
  });
}

// ---- --check --out -----------------------------------------------------------------------------------------------------------

/** A world and its built folder (`w.out`), `--check --out` of which is in step: the folder is written from expectedBase, the tree that O1 holds a real --out to. */
function builtWorld(opts) {
  const w = makeWorld(opts);
  for (const [rel, bytes] of expectedBase(w)) put(w.out, rel, bytes);
  return w;
}
const okLines = (r) => r.out.map((l) => /^ok (.+)$/.exec(l)).filter(Boolean).map((m) => norm(m[1])).sort();

test('C1 --check --out on a folder equal to the build: exit 0, stdout "ok <rel>" for each of the 10 files and nothing else, stderr empty, no file written', async () => {
  const w = builtWorld();
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 400)}`);
  assert.equal(r.stderr, '');
  assert.deepEqual(okLines(r), [...sourceTree(w).keys()].sort());
  assert.equal(r.out.length, 10, `no other stdout line: ${JSON.stringify(r.out)}`);
});

test('C2 (N2) --check --out when one file of the folder is one byte off (the length stays): exit 1, the one stderr line "references/lead.md: differs", the other 9 files "ok", nothing written', async () => {
  const w = builtWorld();
  const p = join(w.out, 'references', 'lead.md');
  const b = Buffer.from(readFileSync(p));
  b[3] = b[3] === 0x58 ? 0x59 : 0x58;
  writeFileSync(p, b);
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.err, ['references/lead.md: differs']);
  assert.equal(okLines(r).length, 9);
  assert.ok(!okLines(r).includes('references/lead.md'));
});

test('C3 --check --out: a file with one byte added at its end, one with its last byte removed, and one with every \\n written \\r\\n each give one "differs" line and exit 1', async () => {
  const w = builtWorld();
  const p = join(w.out, 'references', 'helper.md');
  const original = readFileSync(p);
  const variants = {
    'a byte added at the end': Buffer.concat([original, Buffer.from('x')]),
    'the last byte removed': original.subarray(0, original.length - 1),
    '\\n written \\r\\n': Buffer.from(original.toString('utf8').replace(/\n/g, '\r\n')),
  };
  for (const [what, bytes] of Object.entries(variants)) {
    writeFileSync(p, bytes);
    const r = await runWritingNothing(w, ['--check', '--out', w.out]);
    assert.equal(r.status, 1, `${what}: exit code ${r.status}`);
    assert.deepEqual(r.err, ['references/helper.md: differs'], what);
  }
  writeFileSync(p, original);
  assert.equal((await run(w, ['--check', '--out', w.out])).status, 0, 'exit 0 with the bytes put back');
});

test('C4 --check --out when a file of the folder is missing: exit 1, the one stderr line "<rel>: missing", the file is not made', async () => {
  const w = builtWorld();
  rmSync(join(w.out, 'references', 'deep', 'more', 'leaf.md'));
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.err, ['references/deep/more/leaf.md: missing']);
  assert.equal(existsSync(join(w.out, 'references', 'deep', 'more', 'leaf.md')), false);
});

test('C5 --check --out on a folder that is not there: exit 1, one "<rel>: missing" line per file (10), and the folder is not made', async () => {
  const w = makeWorld();
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.err.map((l) => /^(.+): missing$/.exec(l)?.[1]).sort(), [...sourceTree(w).keys()].sort());
  assert.equal(existsSync(w.out), false);
});

test('C6 --check --out gives one line per file that is missing or differs: one missing and one differing make two lines, not one and not ten', async () => {
  const w = builtWorld();
  rmSync(join(w.out, 'scripts', 'plan-template.md'));
  writeFileSync(join(w.out, 'notes.txt'), 'Notes without a final newline!');
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 1);
  assert.deepEqual([...r.err].sort(), ['notes.txt: differs', 'scripts/plan-template.md: missing']);
});

test('C7 --check --out compares with the built text, not with the source: a folder that is a copy of the source (no items applied) differs in the two files that hold items, and only in those', async () => {
  const w = makeWorld();
  for (const [rel, bytes] of sourceTree(w)) put(w.out, rel, bytes);
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 1);
  assert.deepEqual([...r.err].sort(), ['SKILL.md: differs', 'references/lead.md: differs']);
});

test('C8 --check --out: a file of the folder that the build does not write (one in a nested folder, and dsh/text.md) gets the stdout line "not in the build: <rel>", is not "missing" and does not "differ", and does not change the exit code: 0 on a folder in step, 1 with a file that differs (the line and the exit codes are taken from a run of the prototype, reviewer point 6)', async () => {
  const w = builtWorld();
  put(w.out, 'an-old-file.md', 'old\n');
  put(w.out, 'old/deep/old-too.txt', 'another old file\n');
  put(w.out, 'dsh/text.md', 'not a file of the build\n');
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r.status, 0, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 400)}`);
  assert.equal(r.stderr, '');
  const extra = r.out.map((l) => /^not in the build: (.+)$/.exec(l)).filter(Boolean).map((m) => norm(m[1])).sort();
  assert.deepEqual(extra, ['an-old-file.md', 'dsh/text.md', 'old/deep/old-too.txt']);
  assert.deepEqual(okLines(r), [...sourceTree(w).keys()].sort(), 'an "ok <rel>" line for each of the 10 files of the build, none for the extra files');
  assert.equal(r.out.length, 13, `no other stdout line: ${JSON.stringify(r.out)}`);
  writeFileSync(join(w.out, 'references', 'lead.md'), 'off\n');
  const r2 = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(r2.status, 1);
  assert.deepEqual(r2.err, ['references/lead.md: differs']);
  assert.equal(r2.out.filter((l) => /^not in the build: /.test(l)).length, 3);
});

test('C10 --check --out with a fault in the source or the items: exit 1, the fault line on stderr, no "ok <rel>" line, nothing written', async () => {
  const w = builtWorld();
  writeFileSync(join(w.s, 'SKILL.md'), skillWith(4, 'Use the Agent tool for every job.'));
  const r = await runWritingNothing(w, ['--check', '--out', w.out]);
  expectFaults(r, [{ heading: I.s4.h, at: [spanOf(BASE, 's4')] }]);
  assert.deepEqual(r.out, []);
});

// ---- a bad command -----------------------------------------------------------------------------------------------------------

function expectBadCommand(r, what) {
  assert.equal(r.status, 1, `${what}: exit code ${r.status}; stdout: ${r.stdout.slice(0, 200)}; stderr: ${r.stderr.slice(0, 400)}`);
  assert.equal(r.err.length, 2, `${what}: two lines on stderr; got ${JSON.stringify(r.err)}`);
  assert.match(r.err[0], /^make-text\.mjs: \S/, `${what}: the first line is "make-text.mjs: <what>"`);
  assert.equal(r.err[1], USAGE, `${what}: the second line is the usage line`);
  assert.deepEqual(r.out, [], `${what}: nothing on stdout`);
}

const BAD_COMMANDS = {
  'no argument (N3)': () => [],
  'an unknown flag': () => ['--bogus'],
  'an unknown flag with --check': () => ['--check', '--bogus'],
  '--check given twice': () => ['--check', '--check'],
  '--out given twice with two folders': (w) => ['--out', w.out, '--out', join(w.tmp, 'out2')],
  '--out given twice with one folder': (w) => ['--out', w.out, '--out', w.out],
  '--out with no folder': () => ['--out'],
  '--check --out with no folder': () => ['--check', '--out'],
  'a word after the folder of --out': (w) => ['--out', w.out, 'extra'],
  'a word after --check': () => ['--check', 'extra'],
  'a folder without --out': (w) => [w.out],
};
for (const [what, args] of Object.entries(BAD_COMMANDS)) {
  test(`X1 a bad command (${what}): exit 1, stderr "make-text.mjs: <what>" then the usage line, nothing on stdout, nothing written`, async () => {
    const w = makeWorld();
    expectBadCommand(await runWritingNothing(w, args(w)), what);
  });
}

/** The forms of an out folder that is S, inside S, or above S (cwd = S; S is `<tmp>/root/skills/agent-swarm`). */
const BAD_OUTS = {
  'S, absolute': (w) => w.s,
  'S with a separator at its end': (w) => w.s + sep,
  'S as "."': () => '.',
  'S as "references/.." (a path through a folder of S)': () => 'references/..',
  'S as "../agent-swarm" (a path through the parent)': () => '../agent-swarm',
  'a folder of S that exists (N4)': (w) => join(w.s, 'references'),
  'a folder of S that exists, relative': () => 'references',
  'a folder of S that does not exist yet': (w) => join(w.s, 'new-folder'),
  'a folder two levels inside S that does not exist yet': (w) => join(w.s, 'new-folder', 'deeper'),
  'the folder dsh of S': (w) => join(w.s, 'dsh'),
  'the parent of S, ".."': () => '..',
  'two folders above S, "../.."': () => '../..',
  'three folders above S, "../../.." (the temp folder)': () => '../../..',
};
for (const [form, folderOf] of Object.entries(BAD_OUTS)) {
  for (const withCheck of [false, true]) {
    test(`X2 --out ${withCheck ? 'with --check ' : ''}naming ${form} is a bad command: exit 1, "make-text.mjs: <what>" and the usage line, nothing written`, async () => {
      const w = makeWorld();
      const folder = folderOf(w);
      expectBadCommand(await runWritingNothing(w, withCheck ? ['--check', '--out', folder] : ['--out', folder], isAbsolute(folder) ? undefined : asProcess), form); // a relative folder is read from the working folder: a process
    });
  }
}

// ---- the faults ---------------------------------------------------------------------------------------------------------------

test('F1 (N1) a Claude Code line that an item holds, edited in the source: --check exits 1 with the one line dsh/text.md:<heading line>: item "<heading>": ... not found ... SKILL.md', async () => {
  const { w, t } = worldWith(baseParts(), { ...baseFiles(), 'SKILL.md': skillWith(4, 'Use the Agent tool for every job.') });
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s4.h, at: [[spanOf(t, 's4')[0], spanOf(t, 's4')[0]]], what: /not found.*SKILL\.md|SKILL\.md.*not found/ }]);
});

test('F2 a Claude Code block that stands twice in its file is a fault (one line, for that heading); the first match is not taken', async () => {
  const { w, t } = worldWith(baseParts(), { ...baseFiles(), 'SKILL.md': L(...SK, SK[10]) });
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s11.h, at: [spanOf(t, 's11')] }]);
});

test('F3 a Claude Code line is a whole line of the source, not the start of one: an item whose line is the first words of a source line is a fault (one line, for that heading)', async () => {
  const parts = ORDER.map((k) => (k === 's4' ? item(I.s4.h, ['Use the Agent tool'], I.s4.dsh) : itemOf(k)));
  const { w, t } = worldWith(parts);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s4.h, at: [spanOf(t, 's4')] }]);
});

for (const [what, text] of [['one space more at its end', `${SK[3]} `], ['two spaces more at its start', `  ${SK[3]}`], ['another letter case', SK[3].toUpperCase()]]) {
  test(`F4 the lines are taken as they are: a source line with ${what} is not the line of the item (a fault, one line)`, async () => {
    const { w, t } = worldWith(baseParts(), { ...baseFiles(), 'SKILL.md': skillWith(4, text) });
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s4.h, at: [spanOf(t, 's4')] }]);
  });
}

test('F5 the lines of a block are found in a row: two lines of the source with another line between them are not the block (a fault, one line)', async () => {
  const parts = ORDER.map((k) => (k === 's7' ? item(I.s7.h, [SK[6], SK[8]], I.s7.dsh) : itemOf(k)));
  const { w, t } = worldWith(parts);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s7.h, at: [spanOf(t, 's7')] }]);
});

test('F7 two items that share a line are a fault: exit 1, one line on stderr that starts "dsh/text.md:<line>: item \\"" with the line number in one of the two items and the heading of one of them in it; two items on lines that touch are not a fault (control: the base world, items on lines 4 and 5, builds)', async () => {
  const parts = [...baseParts(), item('SKILL.md 8-9', [SK[7], SK[8]], ['Another DSH line.'])]; // shares line 8 with the item "SKILL.md 7"
  const { w, t } = worldWith(parts);
  const r = await runWritingNothing(w, ['--check']);
  assert.equal(r.status, 1, `exit code ${r.status}; stderr: ${r.stderr.slice(0, 500)}`);
  assert.equal(r.err.length, 1, `one line for the one fault; stderr: ${r.stderr.slice(0, 500)}`);
  const m = /^dsh\/text\.md:(\d+): item "/.exec(r.err[0]);
  assert.ok(m, `the line starts dsh/text.md:<line>: item "; got: ${r.err[0]}`);
  assert.ok(inRange(Number(m[1]), [spanOf(t, 's7'), t.spans[5]]), `the line number is in one of the two items: ${r.err[0]}`);
  assert.ok(r.err[0].includes(`"${I.s7.h}"`) || r.err[0].includes('"SKILL.md 8-9"'), `the line names one of the two headings: ${r.err[0]}`);
  assert.deepEqual(r.out.filter((l) => /^ok\b/.test(l)), []);
  const touching = await runWritingNothing(makeWorld(), ['--check']); // s4 (line 4) and s5 (line 5) touch
  assert.equal(touching.status, 0);
});

test('F8 a heading used twice is a fault: one line, for that heading', async () => {
  const parts = [...baseParts(), item(I.s4.h, [SK[1]], ['Another DSH line.'])];
  const { w, t } = worldWith(parts);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: I.s4.h, at: [spanOf(t, 's4'), t.spans[5]] }]);
});

test('F9 (N6) a heading used twice with two equal blocks gives two lines on stderr (one per fault), both for that heading, and exit 1', async () => {
  const parts = [...baseParts(), item(I.s4.h, [SK[1]], [SK[1]])];
  const { w, t } = worldWith(parts);
  expectFaults(await runWritingNothing(w, ['--check']), [
    { heading: I.s4.h, at: [spanOf(t, 's4'), t.spans[5]] },
    { heading: I.s4.h, at: [spanOf(t, 's4'), t.spans[5]] },
  ]);
});

test('F10 an item whose two blocks are equal is a fault (one line, for that heading), with one line and with two lines in the blocks', async () => {
  for (const block of [[SK[1]], [SK[5], SK[6]]]) {
    const { w, t } = worldWith([...baseParts().slice(0, 2), item('SKILL.md 2', block, block)]);
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md 2', at: [t.spans[2]] }]);
  }
});

test('F20 a heading with no label ("## SKILL.md") stands once in dsh/text.md like any heading: the same heading twice (two different items) is a fault with one line, for that heading; "SKILL.md" and "SKILL.md 4" are two headings', async () => {
  const unlabeled = (cc, dsh) => item('SKILL.md', [cc], [dsh]);
  const { w, t } = worldWith([...baseParts(), unlabeled(SK[0], 'First DSH title'), unlabeled(SK[1], 'Second DSH intro')]);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md', at: [t.spans[5], t.spans[6]] }]);
  const ok = worldWith([...baseParts(), unlabeled(SK[0], 'First DSH title')]).w;
  assert.equal((await runWritingNothing(ok, ['--check'])).status, 0, 'the one item "SKILL.md" beside "SKILL.md 4" is no fault');
});

for (const [what, line] of [['a line the file does not hold (the case of N9: "x" in a script)', 'x'], ['a line the file holds exactly once', "console.log('tool one');"]]) {
  test(`F11 (N9) an item on a file that is not a .md file (a script; its Claude Code block is ${what}) is a fault with one line on stderr: the heading's line number and "not a .md file"; its lines are not searched in the file, so no second line`, async () => {
    const parts = [...baseParts(), item('scripts/tool.mjs 1', [line], ["console.log('DSH tool');"])];
    const { w, t } = worldWith(parts);
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'scripts/tool.mjs 1', at: [t.spans[5]], what: /not a \.md file/ }]);
  });
}

test('F12 an item on a file that has no .md name, on a .md file that is not in S, on a .md file outside S (../outside.md, a file that exists), and on a .md file under dsh/ is a fault: one line on stderr, for that heading, each', async () => {
  const cases = [
    ['scripts/noext 1', 'scripts/noext', 'no extension line'],
    ['references/missing.md 1', null, 'a line of no file'],
    ['../outside.md 1', '../outside.md', 'outside line'],
    ['dsh/other.md 1', 'dsh/other.md', 'dsh only line'],
  ];
  for (const [heading, file, line] of cases) {
    const files = baseFiles();
    const { w, t } = worldWith([...baseParts(), item(heading, [line], ['x'])], files);
    if (file) w.put(file, L(line));
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading, at: [t.spans[5]] }]);
  }
});

/** The lines of an item as a range in which a fault line may stand: its first line to the line after its last (where a missing line would be). */
const upTo = ([a, b]) => [a, b + 1];

test('F13 an item with no block (a heading and free lines only) is a fault, with lines for that heading alone', async () => {
  const { w, t } = worldWith([...baseParts(), ['## SKILL.md 2', 'Only free lines here.', 'More free lines.']]);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md 2', at: [upTo(t.spans[5])] }], { exact: false });
});

test('F14 an item with an empty Claude Code block is a fault (one line); the empty DSH block of the base item "SKILL.md 11" is not', async () => {
  const { w, t } = worldWith([...baseParts(), ['## SKILL.md 2', 'Free.', 'Claude Code:', '~~~~', '~~~~', 'DSH:', '~~~~', 'Some DSH line.', '~~~~']]);
  expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md 2', at: [upTo(t.spans[5])] }]);
});

const BAD_LABELS = {
  'the label Claude Code: followed by a line that is not ~~~~': ['## SKILL.md 2', 'Free.', 'Claude Code:', 'not a fence', 'DSH:', '~~~~', 'x', '~~~~'],
  'the label DSH: followed by a line that is not ~~~~': ['## SKILL.md 2', 'Free.', 'Claude Code:', '~~~~', SK[1], '~~~~', 'DSH:', 'not a fence'],
  'the label DSH: as the last line of the file': ['## SKILL.md 2', 'Free.', 'Claude Code:', '~~~~', SK[1], '~~~~', 'DSH:'],
  'the label Claude Code: as the last line of the file': ['## SKILL.md 2', 'Free.', 'Claude Code:'],
};
for (const [what, lines] of Object.entries(BAD_LABELS)) {
  test(`F15 a label that is not followed by ~~~~ is a fault (${what}): exit 1, lines for that heading alone`, async () => {
    const { w, t } = worldWith([...baseParts(), lines]);
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md 2', at: [upTo(t.spans[5])] }], { exact: false });
  });
}

const UNCLOSED = {
  'the DSH block, at the end of the file': ['## SKILL.md 2', 'Free.', 'Claude Code:', '~~~~', SK[1], '~~~~', 'DSH:', '~~~~', 'a DSH line that never closes'],
  'the Claude Code block, at the end of the file': ['## SKILL.md 2', 'Free.', 'Claude Code:', '~~~~', SK[1]],
};
for (const [what, lines] of Object.entries(UNCLOSED)) {
  test(`F16 a block that is not closed is a fault (${what}): exit 1, lines for that heading alone`, async () => {
    const { w, t } = worldWith([...baseParts(), lines]);
    expectFaults(await runWritingNothing(w, ['--check']), [{ heading: 'SKILL.md 2', at: [upTo(t.spans[5])] }], { exact: false });
  });
}

const CR_IN_NAMED = {
  'a CR on the last line only (lines 4, 5, 7, 8 and 11 that the items hold are LF lines)': () => L(...SK).replace('End of skill.\n', 'End of skill.\r\n'),
  'one CR inside a line that no item holds, with no LF after it': () => L(...SK).replace('Intro line one.', 'Intro line\rone.'),
  'CRLF line ends on every line': () => L(...SK).replace(/\n/g, '\r\n'),
};
/** A stderr line of the CR fault of `rel`: it starts "<rel>: CR line ends" (the whole line is held by F17c alone). */
const crLine = (r, rel) => r.err.some((l) => l.startsWith(`${rel}: CR line ends`));
for (const [what, make] of Object.entries(CR_IN_NAMED)) {
  test(`F17 a file that an item names, with a CR in it (${what}), is a fault: a stderr line "SKILL.md: CR line ends", exit 1, no ok line, nothing written`, async () => {
    const w = makeWorld({ files: { ...baseFiles(), 'SKILL.md': make() } });
    const r = await runWritingNothing(w, ['--check']);
    assert.equal(r.status, 1, `exit code ${r.status}; stdout: ${r.stdout.slice(0, 300)}; stderr: ${r.stderr.slice(0, 500)}`);
    assert.ok(crLine(r, 'SKILL.md'), `stderr: ${r.stderr.slice(0, 500)}`);
    assert.deepEqual(r.out.filter((l) => /^ok\b/.test(l)), []);
  });
}

test('F17 a file that an item names, with a CR in it, is a fault under --out and --check --out too, and with two such files (SKILL.md and references/lead.md) there is a line for each: "<rel>: CR line ends"', async () => {
  const w = makeWorld({ files: { ...baseFiles(), 'SKILL.md': L(...SK).replace('End of skill.\n', 'End of skill.\r\n'), 'references/lead.md': L(...LEAD).replace('Lead rule three.\n', 'Lead rule three.\r\n') } });
  for (const args of [['--check'], ['--out', w.out], ['--check', '--out', w.out]]) {
    const r = await runWritingNothing(w, args);
    assert.equal(r.status, 1, `${args.join(' ')}: exit code ${r.status}`);
    assert.ok(crLine(r, 'SKILL.md') && crLine(r, 'references/lead.md'), `${args.join(' ')}: stderr: ${r.stderr.slice(0, 500)}`);
  }
  assert.equal(existsSync(w.out), false);
});

test('F17c the CR fault line is exactly "<rel>: CR line ends" (part 2, the lines of a fault), and it is the one line for a file with a CR on its last line only, the only fault', async () => {
  const w = makeWorld({ files: { ...baseFiles(), 'SKILL.md': CR_IN_NAMED['a CR on the last line only (lines 4, 5, 7, 8 and 11 that the items hold are LF lines)']() } });
  const r = await runWritingNothing(w, ['--check']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.err, ['SKILL.md: CR line ends']);
});

test('F17b a file that no item names may hold CR bytes and is no fault (6 files of the copy do): a .md file with CRLF, a .md file with one lone CR, and a script with CRLF give "ok: 5 items apply to 2 files", exit 0, no stderr; --out copies them byte for byte (their CRs kept); --check --out is in step', async () => {
  const files = {
    ...baseFiles(),
    'references/helper.md': 'Helper rule.\r\nSecond line.\r\n',
    'references/deep/more/leaf.md': 'Leaf\rtext.\n',
    'scripts/win.bat': '@echo off\r\necho hi\r\n',
  };
  const w = makeWorld({ files });
  const c = await runWritingNothing(w, ['--check']);
  assert.equal(c.status, 0, `exit code ${c.status}; stderr: ${c.stderr.slice(0, 500)}`);
  assert.deepEqual(c.out, ['ok: 5 items apply to 2 files']);
  assert.equal(c.stderr, '');
  await mustRun(w, ['--out', w.out]);
  const want = expectedBase(w);
  assertTree(readTree(w.out), want, 'the built folder');
  for (const rel of ['references/helper.md', 'references/deep/more/leaf.md', 'scripts/win.bat']) {
    assert.ok(readFileSync(join(w.out, ...rel.split('/'))).includes(0x0d), `${rel} keeps its CR`);
  }
  assert.equal((await run(w, ['--check', '--out', w.out])).status, 0);
});

test('F18 no dsh/text.md is a fault: --check and --out exit 1 with a message on stderr, nothing on stdout that says ok, nothing written', async () => {
  const w = makeWorld({ text: null });
  for (const args of [['--check'], ['--out', w.out], ['--check', '--out', w.out]]) {
    const r = await runWritingNothing(w, args);
    assert.equal(r.status, 1, `${args.join(' ')}: exit code ${r.status}`);
    assert.ok(r.err.length >= 1, `${args.join(' ')}: a message on stderr`);
    assert.deepEqual(r.out.filter((l) => /^(ok|wrote|left)/.test(l)), [], `${args.join(' ')}: no ok or wrote line`);
  }
  assert.equal(existsSync(w.out), false);
});

test('F19 the faults are all told, one line each, and a good item after a bad one is not blamed: three bad items (not found, not a .md file, equal blocks) among good ones give three lines, one per bad heading, each inside its own item', async () => {
  const parts = [
    itemOf('s4'),
    item('SKILL.md bad-notfound', ['No such line anywhere.'], ['x']),
    itemOf('s7'),
    item('scripts/tool.mjs bad-script', ['a line the script does not hold'], ["console.log('DSH two');"]),
    itemOf('s11'),
    item('SKILL.md bad-equal', [SK[8]], [SK[8]]),
    itemOf('lead'),
  ];
  const { w, t } = worldWith(parts);
  const r = await runWritingNothing(w, ['--check']);
  expectFaults(r, [
    { heading: 'SKILL.md bad-notfound', at: [t.spans[1]] },
    { heading: 'scripts/tool.mjs bad-script', at: [t.spans[3]] },
    { heading: 'SKILL.md bad-equal', at: [t.spans[5]] },
  ]);
});

// ---- the format of dsh/text.md --------------------------------------------------------------------------------------------------

/** The base world with its text changed to `text`: --out must give the base build. */
async function expectBuildsBase(w, what) {
  const check = await mustRun(w, ['--check']);
  assert.deepEqual(check.out, ['ok: 5 items apply to 2 files'], `${what}: --check`);
  await mustRun(w, ['--out', w.out]);
  assertTree(readTree(w.out), expectedBase(w), `${what}: the built folder`);
}

test('P1 the head is not read: lines before the first "## " that look like labels, a fence and a heading do not change the build', async () => {
  const head = ['# DSH items', 'Claude Code:', '~~~~', 'a stray fence above', 'DSH:', '### a smaller heading', '- a list', ''];
  const t = textOf(ORDER.map((k) => itemOf(k)), head);
  await expectBuildsBase(makeWorld({ text: t.text }), 'a head with labels and a fence');
});

test('P2 the free lines of an item are not read: lines that hold the words "Claude Code:" and "DSH:" (in the middle of a line, and at its start before more words) and markdown do not change the build', async () => {
  const free = [
    'A free line that says Claude Code: and DSH: in the middle.',
    'Claude Code: a free line that starts with the label and goes on.',
    'DSH: a free line that starts with the other label and goes on.',
    '- a list item',
    '> a quote',
    '### a smaller heading',
  ];
  await expectBuildsBase(makeWorld({ text: textOf(ORDER.map((k) => itemOf(k, free))).text }), 'free lines with the labels in them');
});

test('P3 a line that starts with "## " inside a block is a line of the block, not the heading of an item: items on the section-heading lines of the source build, and the next item is still read', async () => {
  const parts = [
    item('SKILL.md 3', [SK[2]], ['## 1. First section for DSH', '## 1b. A section that DSH adds']),
    item('SKILL.md 6', [SK[5]], [SK[5], '## 2b. Another added section']),
    ...baseParts(),
  ];
  const t = textOf(parts);
  const w = makeWorld({ text: t.text });
  assert.deepEqual((await mustRun(w, ['--check'])).out, ['ok: 7 items apply to 2 files']);
  await mustRun(w, ['--out', w.out]);
  const want = expectedBase(w);
  want.set('SKILL.md', Buffer.from(L(SK[0], SK[1], '## 1. First section for DSH', '## 1b. A section that DSH adds', ...DSH_SK.slice(3, 6), SK[5], '## 2b. Another added section', ...DSH_SK.slice(7))));
  assertTree(readTree(w.out), want, 'the built folder');
});

test('P4 (N5) dsh/text.md with CRLF line ends reads as one with LF: the same output for both, the same --check line, and no CR in a built file', async () => {
  const trees = [];
  for (const eol of ['\n', '\r\n']) {
    const w = makeWorld({ eol });
    assert.ok(readFileSync(join(w.s, 'dsh', 'text.md'), 'utf8').includes(eol === '\n' ? '\n' : '\r\n'));
    await expectBuildsBase(w, `text.md with ${JSON.stringify(eol)}`);
    trees.push(readTree(w.out));
    for (const rel of ['SKILL.md', 'references/lead.md']) assert.ok(!readFileSync(join(w.out, ...rel.split('/'))).includes(0x0d), `${rel} holds no CR`);
  }
  assertTree(trees[0], trees[1], 'LF against CRLF');
});

test('P6 the lines of a block are text, not a pattern and not a replacement: a Claude Code line with regex characters is found as it stands, and DSH\'s lines with $&, $1, $$, $`, $\' and ${X} come out as they were written', async () => {
  const cc = '(x|y)+[z]*.\\d?^$|{2}';
  const dsh = ['$& $1 $$ $` $\' ${HOME} $env:X \\1 \\n', '$&'];
  const files = { ...baseFiles(), 'special.md': L('before line', cc, 'after line') };
  const t = textOf([...baseParts(), item('special.md 1', [cc], dsh)]);
  const w = makeWorld({ files, text: t.text });
  assert.deepEqual((await mustRun(w, ['--check'])).out, ['ok: 6 items apply to 3 files']);
  await mustRun(w, ['--out', w.out]);
  assert.equal(readFileSync(join(w.out, 'special.md'), 'utf8'), L('before line', ...dsh, 'after line'));
});

test('P7 non-ASCII text in the source, in the blocks of an item and in the files that no item touches comes out with the same bytes', async () => {
  const files = { ...baseFiles(), 'unicode.md': L('桌面 é 🙂 line', 'Ünïcode target 桌面', 'last line é'), 'references/zh.md': L('只有中文。') };
  const t = textOf([...baseParts(), item('unicode.md 1', ['Ünïcode target 桌面'], ['DSH 的 line 🙂', 'ça va'])]);
  const w = makeWorld({ files, text: t.text });
  await mustRun(w, ['--out', w.out]);
  assert.equal(readFileSync(join(w.out, 'unicode.md'), 'utf8'), L('桌面 é 🙂 line', 'DSH 的 line 🙂', 'ça va', 'last line é'));
  assert.ok(readFileSync(join(w.out, 'references', 'zh.md')).equals(readFileSync(join(w.s, 'references', 'zh.md'))));
});

test('P8 blank lines and a line of two spaces are lines of a block like any other: a Claude Code block with both is found, and DSH\'s block with a blank line comes out with it', async () => {
  const files = { ...baseFiles(), 'blank.md': L('alpha line', '', 'beta line', '  ', 'gamma line', 'tail line') };
  const t = textOf([...baseParts(), item('blank.md 1', ['alpha line', '', 'beta line', '  ', 'gamma line'], ['one line', '', 'two line'])]);
  const w = makeWorld({ files, text: t.text });
  await mustRun(w, ['--out', w.out]);
  assert.equal(readFileSync(join(w.out, 'blank.md'), 'utf8'), L('one line', '', 'two line', 'tail line'));
});

test('P9 only a line that is exactly ~~~~ closes a block: lines of 3 and of 5 tildes stand in a block as text', async () => {
  const files = { ...baseFiles(), 'tilde.md': L('before line', '~~~', '~~~~~', 'after line') };
  const t = textOf([...baseParts(), item('tilde.md 1', ['~~~', '~~~~~'], ['~~~~~~', 'a DSH line', '~~~'])]);
  const w = makeWorld({ files, text: t.text });
  await mustRun(w, ['--out', w.out]);
  assert.equal(readFileSync(join(w.out, 'tilde.md'), 'utf8'), L('before line', '~~~~~~', 'a DSH line', '~~~', 'after line'));
});

test('P11 the items may stand in any order in dsh/text.md and the DSH blocks may be longer, shorter or empty: the base world (5 items in the reverse of their lines) and the same items in the order of their lines build the same folder', async () => {
  const forward = [...ORDER].reverse();
  const a = makeWorld();
  const b = makeWorld({ text: textOf(forward.map((k) => itemOf(k))).text });
  await mustRun(a, ['--out', a.out]);
  await mustRun(b, ['--out', b.out]);
  assertTree(readTree(a.out), expectedBase(a), 'the order of the base');
  assertTree(readTree(b.out), expectedBase(b), 'the order of the lines');
});

test('P13 a heading is "## <file>" or "## <file> <label>": items with no label ("## SKILL.md", "## references/helper.md") are read and applied beside the labelled ones (--check: 7 items, 3 files; the build holds each DSH block)', async () => {
  const parts = [
    ...baseParts(),
    item('SKILL.md', [SK[0]], ['# Skill title for DSH']),
    item('references/helper.md', ['Helper rule.'], ['Helper rule for DSH.', 'Another DSH line.']),
  ];
  const w = makeWorld({ text: textOf(parts).text });
  assert.deepEqual((await mustRun(w, ['--check'])).out, ['ok: 7 items apply to 3 files']);
  await mustRun(w, ['--out', w.out]);
  const want = expectedBase(w);
  want.set('SKILL.md', Buffer.from(L('# Skill title for DSH', ...DSH_SK.slice(1))));
  want.set('references/helper.md', Buffer.from(L('Helper rule for DSH.', 'Another DSH line.', 'Second line.')));
  assertTree(readTree(w.out), want, 'the built folder');
});

// ---- bytes -----------------------------------------------------------------------------------------------------------------

test('Y1 the last line end of a file is kept as it is: an item on the last line of a file with its line end, of one with no line end at its end, and of one with a blank line after it, and an item on the first line', async () => {
  const files = {
    ...baseFiles(),
    'lastnl.md': 'first line\nlast line\n',
    'lastnonl.md': 'first line\nlast line',
    'twonl.md': 'first line\nlast line\n\n',
    'firstline.md': 'alpha line\nbeta line\n',
  };
  const parts = [
    ...baseParts(),
    item('lastnl.md 1', ['last line'], ['DSH last', 'DSH last two']),
    item('lastnonl.md 1', ['last line'], ['DSH last', 'DSH last two']),
    item('twonl.md 1', ['last line'], ['DSH last', 'DSH last two']),
    item('firstline.md 1', ['alpha line'], ['ALPHA']),
  ];
  const w = makeWorld({ files, text: textOf(parts).text });
  await mustRun(w, ['--out', w.out]);
  const got = (rel) => readFileSync(join(w.out, rel), 'utf8');
  assert.equal(got('lastnl.md'), 'first line\nDSH last\nDSH last two\n');
  assert.equal(got('lastnonl.md'), 'first line\nDSH last\nDSH last two');
  assert.equal(got('twonl.md'), 'first line\nDSH last\nDSH last two\n\n');
  assert.equal(got('firstline.md'), 'ALPHA\nbeta line\n');
});

// ---- the same on any PC ------------------------------------------------------------------------------------------------------

test('Z1 S in a folder whose name has a space and a non-ASCII character: --check, --out and --check --out give what they give in a plain folder, and --out naming a folder of S is still a bad command', async () => {
  const w = makeWorld({ parts: ['work dir 桌面', 'skills', 'agent-swarm'] });
  assert.deepEqual((await mustRun(w, ['--check'])).out, ['ok: 5 items apply to 2 files']);
  const built = await mustRun(w, ['--out', w.out]);
  assert.equal(classifyOut(built.out).wrote.length, 10);
  assertTree(readTree(w.out), expectedBase(w), 'the built folder');
  const chk = await runWritingNothing(w, ['--check', '--out', w.out]);
  assert.equal(chk.status, 0);
  assert.equal(okLines(chk).length, 10);
  expectBadCommand(await runWritingNothing(w, ['--out', join(w.s, 'references')]), 'a folder of S');
  expectBadCommand(await runWritingNothing(w, ['--out', '..'], asProcess), 'the parent of S');
  await mustRun(w, ['--out', '../agent-swarm-out'], asProcess);
  assertTree(readTree(join(w.s, '..', 'agent-swarm-out')), expectedBase(w), '../agent-swarm-out');
});

test('Z2 two worlds in folders of other names and depths give the same built bytes', async () => {
  const a = makeWorld({ parts: ['root', 'skills', 'agent-swarm'] });
  const b = makeWorld({ parts: ['some', 'deeper', 'nested', 'folder-of-another-length', 'skill folder'] });
  await mustRun(a, ['--out', a.out]);
  await mustRun(b, ['--out', b.out]);
  assertTree(readTree(a.out), readTree(b.out), 'the two built folders');
});

// ---- a worker runs the script as a process does -------------------------------------------------------------------------------

test('W1 a worker runs make-text.mjs as a process does: three cases (--check in step, exit 0, the ok line; --check with a Claude Code line that is not in its file, exit 1, a fault line; --out into a new folder, exit 0, ten "wrote <rel>" lines) give the same stdout, stderr and exit code as a worker and as a process', async () => {
  const trio = [
    { what: '--check in step', make: () => makeWorld(), args: () => ['--check'], status: 0, shows: (r) => r.stdout === 'ok: 5 items apply to 2 files\n' },
    { what: '--check with a fault', make: () => worldWith(baseParts(), { ...baseFiles(), 'SKILL.md': skillWith(4, 'Use the Agent tool for every job.') }).w, args: () => ['--check'], status: 1, shows: (r) => r.err.length === 1 && /not found/.test(r.err[0]) },
    { what: '--out into a new folder', make: () => makeWorld(), args: (w) => ['--out', w.out], status: 0, shows: (r) => r.out.length === 10 && r.out.every((l) => l.startsWith('wrote ')) },
  ];
  await Promise.all(trio.map(async (c) => {
    const [a, b] = [c.make(), c.make()]; // two worlds with the same files, so neither run sees what the other made
    const [viaWorker, viaProcess] = await Promise.all([runWorker(a, c.args(a)), runProcess(b, c.args(b))]);
    const bytes = (r) => ({ status: r.status, stdout: r.stdout, stderr: r.stderr });
    assert.equal(viaProcess.status, c.status, `${c.what}: the process exit code; stderr: ${viaProcess.stderr.slice(0, 300)}`);
    assert.ok(c.shows(viaProcess), `${c.what}: the process printed what the case is for: ${JSON.stringify(bytes(viaProcess))}`);
    assert.deepEqual(bytes(viaWorker), bytes(viaProcess), `${c.what}: a worker and a process give the same stdout, stderr and exit code`);
  }));
});

// ---- the cases run at the same time ------------------------------------------------------------------------------------------

suite('make-text.mjs', { concurrency: CONCURRENCY }, () => {
  for (const [name, fn] of cases) nodeTest(name, fn);
});
