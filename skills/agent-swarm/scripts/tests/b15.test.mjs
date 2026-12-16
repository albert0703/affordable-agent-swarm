// B15 (spec): what a session or an agent in Claude Code reads names nothing of DSH.
//
//   "A test over `SKILL.md`, the seven agent files and what the hook scripts print for a Claude Code payload, against the DSH names
//    `TL` lists | 0 lines hold a name of the list. The test fails on a folder that holds one such line"
//
// This file is the first and the last half of that: the files of the repository (below), and the proof that the check fails on a folder
// that holds one such line. What the hook scripts print is tested by the tests of the hooks, with `dshHits` of ./dsh-names.mjs.
//
// The set of files, from the repository's root: `agents/*.md`, and the `.md` files under `skills/agent-swarm/` apart from its folders
// `dsh/` (DSH's own lines, spec M7) and `scripts/tests/`. The names and the rule: ./dsh-names.mjs.
//
// Test (a) is red until the wording pieces (TC to TG) have written Claude Code's text; its message lists each line as
// `<path from the root>:<line>: <names>`, one line per hit, with `/` in the path. Test (b) passes on any tree: it works in a copy of the
// repository in a temp folder, and the worktree is only read.
// Run: node --test "scripts/tests/b15.test.mjs"  (in skills/agent-swarm/)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dshHits } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = realpathSync.native(join(HERE, '..', '..', '..', '..')); // the repository's root: tests/ -> scripts/ -> agent-swarm/ -> skills/ -> root
const SKILL = 'skills/agent-swarm';
const SKIPPED_FOLDERS = [`${SKILL}/dsh`, `${SKILL}/scripts/tests`];
const SEVEN = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'].map((t) => `agents/agent-swarm-${t}.md`);

// ---- the check ---------------------------------------------------------------------------------------------------------------

/** The `.md` files under `rel` (a folder of `root`, as `a/b`), the skipped folders left out, as paths from `root` with `/`. */
function mdFilesUnder(root, rel, out) {
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.includes(path)) mdFilesUnder(root, path, out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(path);
    }
  }
  return out;
}

/** The files B15 reads in a repository whose root is `root`: paths from the root with `/`, sorted. */
function b15Files(root) {
  const agents = readdirSync(join(root, 'agents'), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => `agents/${e.name}`);
  return [...agents, ...mdFilesUnder(root, SKILL, [])].sort();
}

/** Every line of those files that holds a name of the DSH list: { path, line, names }, in the order of the sorted files and their lines. */
function b15Hits(root) {
  const hits = [];
  for (const path of b15Files(root)) {
    for (const hit of dshHits(readFileSync(join(root, ...path.split('/')), 'utf8'))) hits.push({ path, line: hit.line, names: hit.names });
  }
  return hits;
}

const formatHit = (h) => `${h.path}:${h.line}: ${h.names.join(', ')}`;

/** The check itself: fails with a message that lists each hit line, one line per hit, when the folder at `root` holds a line with a name. */
function assertNoDshNames(root) {
  const hits = b15Hits(root);
  if (hits.length === 0) return;
  const files = new Set(hits.map((h) => h.path)).size;
  assert.fail(`${hits.length} lines in ${files} files hold a name of the DSH list:\n${hits.map(formatHit).join('\n')}`);
}

// ---- the copy of the repository ----------------------------------------------------------------------------------------------

const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

/** A copy of the repository (without its `.git` and `node_modules`) in a new temp folder; returns the copy's root. */
function copyOfRepo() {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), 'b15-'));
  temps.push(tmp);
  const copy = join(tmp, 'repo');
  cpSync(REPO, copy, {
    recursive: true,
    filter: (src) => !['.git', 'node_modules'].includes(relative(REPO, src).split(sep)[0]),
  });
  return copy;
}

const byPathThenLine = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line);
const ADDED = 'Added by the B15 test: send_message.';

// ---- the tests ---------------------------------------------------------------------------------------------------------------

test('B15 (a): the repository holds 0 lines with a name of the DSH list, over SKILL.md, the other .md files of the skill and the seven agent files', () => {
  const files = b15Files(REPO);
  for (const must of [`${SKILL}/SKILL.md`, ...SEVEN]) {
    assert.ok(files.includes(must), `the set of files holds no ${must}; it holds: ${files.join(', ')}`);
  }
  assertNoDshNames(REPO);
});

test('B15 (b): the check fails on a folder that holds one such line: the copy\'s hits are the repository\'s hits and that one line', () => {
  const repoHits = b15Hits(REPO);
  const copy = copyOfRepo();
  const files = b15Files(copy);
  assert.deepStrictEqual(files, b15Files(REPO), 'the copy has the repository\'s set of files');
  assert.deepStrictEqual(b15Hits(copy), repoHits, 'the copy as made has the repository\'s hits (control)');

  // Files outside the set hold a line with `send_message` and change no hit: the folders `dsh/` and `scripts/tests/`, a file of another
  // kind in the skill's folder and in `agents/`, and a `.md` file in a folder the set does not reach.
  const outside = [
    `${SKILL}/dsh/text.md`, `${SKILL}/scripts/tests/notes.md`, `${SKILL}/references/not-text.txt`, 'agents/not-an-agent.txt',
    'README.md', 'skills/other-skill/SKILL.md', '.claude-plugin/notes.md',
  ];
  for (const path of outside) {
    mkdirSync(dirname(join(copy, ...path.split('/'))), { recursive: true });
    writeFileSync(join(copy, ...path.split('/')), `A line outside the set: send_message.\n`);
  }
  assert.deepStrictEqual(b15Files(copy), files, 'a file outside the set is not in the set');
  assert.deepStrictEqual(b15Hits(copy), repoHits, 'a line with send_message in a file outside the set is no hit');

  // One line with `send_message` added at the end of one file of the set, each file in turn.
  for (const path of files) {
    const file = join(copy, ...path.split('/'));
    const original = readFileSync(file);
    const text = original.toString('utf8');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const body = text.endsWith('\n') ? text : text + eol; // ends with a line end
    const addedLine = body.split(/\r?\n/).length; // the lines of `body`, and the one after its last line end
    writeFileSync(file, body + ADDED + eol);
    try {
      const expected = [...repoHits, { path, line: addedLine, names: ['send_message'] }].sort(byPathThenLine);
      assert.deepStrictEqual(b15Hits(copy), expected, `${path}: the copy's hits are the repository's hits and the added line ${addedLine}`);
      assert.throws(
        () => assertNoDshNames(copy),
        (e) => e.name === 'AssertionError' && e.message.split('\n').includes(formatHit({ path, line: addedLine, names: ['send_message'] })),
        `${path}: the check fails, and its message lists ${path}:${addedLine}: send_message`,
      );
    } finally {
      writeFileSync(file, original);
    }
  }
  assert.deepStrictEqual(b15Hits(copy), repoHits, 'with every added line taken out, the copy has the repository\'s hits again');
});
