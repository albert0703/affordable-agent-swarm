// make-text.mjs: writes DSH's copy of the skill's text from the skill's folder S (the folder above scripts/), whose text
// is Claude Code's, and S/dsh/text.md, the items where DSH's text differs (spec M7, B16).
//   node make-text.mjs --check                 reads dsh/text.md and the files of S (dsh/ left out), applies the items in
//                                              memory, writes no file; stdout "ok: <n> items apply to <m> files"
//   node make-text.mjs --out <folder>          the same build, then writes the built bytes of a file of S to <folder>/<rel>,
//                                              making folders; a file already equal byte for byte is not written; stdout
//                                              "wrote <rel>" or "left as it was <rel>" per file, and "not in the build, left:
//                                              <rel>" for a file of the folder that the build does not hold (not removed)
//   node make-text.mjs --check --out <folder>  builds in memory and compares, writes no file; stdout "ok <rel>" and "not in
//                                              the build: <rel>" for a file of the folder that the build does not hold;
//                                              stderr "<rel>: missing" or "<rel>: differs", as make-agents.mjs --check
// Exit 0 when done or in step; 1 on a fault in the files, a write error, or a fault in the command.
// dsh/text.md is UTF-8, CRLF read as LF. The lines before its first line that begins "## " are free text. An item is a
// heading "## <file> <label>" (<file>: a .md file of S, relative to S, with /; the heading is unique), free lines, a line
// "Claude Code:" and a block, a line "DSH:" and a block. A block is the lines between a line "~~~~" and the next line "~~~~".
// The Claude Code block must be found once in <file> as lines in a row; the DSH block (0 lines or more) takes their place.
// A fault in the files gives one stderr line per fault, "dsh/text.md:<line>: item "<heading>": <what>" or "<rel>: CR line
// ends" (a file that holds an item has a CR), and no file is written: the build is made in memory first.
// The script reads the files of S and the files it compares in the out folder, and writes inside the out folder: a path
// it builds is <out folder>/<rel>, <rel> comes from the walk of S, and a link in the out folder is not followed.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const S = dirname(dirname(fileURLToPath(import.meta.url)));
const ITEMS = 'dsh/text.md';
const FENCE = '~~~~';
const LABELS = ['Claude Code:', 'DSH:'];
const HEAD_FILE_FAULT_ALONE = true;
const USAGE = 'usage: node make-text.mjs --out <folder> | --check [--out <folder>]';

class Usage extends Error {}
class Fault extends Error {
  constructor(lines) { super(lines.join('\n')); this.lines = lines; }
}

function parseArgs(argv) {
  const o = { check: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') {
      if (o.check) throw new Usage('argument --check is given twice');
      o.check = true;
    } else if (a === '--out') {
      if (o.out !== null) throw new Usage('argument --out is given twice');
      const v = argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) throw new Usage('--out needs a folder');
      o.out = v;
    } else throw new Usage(`unknown argument ${a}`);
  }
  if (!o.check && o.out === null) throw new Usage('give --out <folder>, --check, or both');
  return o;
}

// The real path of p: its nearest folder that exists, resolved through links, plus the rest of the path.
function real(p) {
  let head = resolve(p);
  const rest = [];
  while (!existsSync(head)) {
    const up = dirname(head);
    if (up === head) break;
    rest.unshift(basename(head));
    head = up;
  }
  let r = head;
  try { r = realpathSync.native(head); } catch { /* the path as resolved */ }
  return join(r, ...rest);
}
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const inside = (child, parent) => {
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
};

// The out folder is a folder that is not S, inside S, or above S, compared by real paths.
function checkOut(out) {
  const o = real(out), s = real(S);
  if (inside(o, s) || inside(s, o)) throw new Usage(`the out folder ${out} is the skill's folder, inside it, or above it`);
  if (existsSync(o) && !statSync(o).isDirectory()) throw new Usage(`the out folder ${out} is not a folder`);
}

// The files under dir, relative with '/', sorted; a link is not followed. skip(rel) leaves out an entry. soft: a folder that
// is not readable is left out of the list.
function walk(dir, skip = () => false, soft = false) {
  const found = [];
  const go = (d) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch (e) { if (soft) return; throw e; }
    for (const e of entries) {
      const full = join(d, e.name);
      const rel = relative(dir, full).split(sep).join('/');
      if (skip(rel)) continue;
      if (e.isDirectory()) go(full);
      else if (e.isFile()) found.push(rel);
    }
  };
  go(dir);
  return found.sort();
}

function sameLines(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// The fault in the file a heading names, or null.
function fileFault(file, files) {
  if (!file || file.includes('\\') || file.startsWith('/') || /^[A-Za-z]:/.test(file) || file.split('/').some((p) => p === '' || p === '.' || p === '..')) {
    return `"${file}" is not a path relative to the skill's folder, written with /`;
  }
  if (file.endsWith('.md') && files.includes(file)) return null;
  const script = files.includes(file) && /\.[cm]?js$/.test(file);
  return script ? `${file} is not a .md file; a script's text for a harness is chosen in the script` : `${file} is not a .md file of the skill's folder`;
}

// The text of dsh/text.md -> [{ key, file, line, cc: [lines], dsh: [lines] }]; a fault is pushed to errs, one line per fault,
// and an item with a fault is left out of the list: its lines are not searched in its file. An item whose heading names a
// file that is not a .md file of S gives that one line (HEAD_FILE_FAULT_ALONE; false: its block faults follow it).
function parseItems(raw, files, errs) {
  const lines = raw.replace(/^\uFEFF/, '').split('\n').map((l) => l.replace(/\r$/, ''));
  const items = [];
  const headings = new Map(); // heading -> line of its first item
  let cur = null;
  let state = 'free'; // 'label': a label waits for its ~~~~ line; 'block': a block is open
  let open = null; // { which: 0 for Claude Code, 1 for DSH, null for a label out of place; label; line; text }
  const bad = (n, what, broken = false) => {
    if (!cur.alone) errs.push(`${ITEMS}:${n}: item "${cur.key}": ${what}`);
    cur.ok = false;
    if (broken) cur.broken = true; // a fault of the block lines; the missing-block fault would repeat it
  };
  const finish = () => {
    if (!cur) return;
    const [cc, dsh] = cur.blocks;
    if (!cur.broken) {
      if (!cc) bad(cur.line, 'no "Claude Code:" block'); // an item with no block gives this one line
      else if (!dsh) bad(cur.line, 'no "DSH:" block');
    }
    if (cc && cc.length === 0) bad(cur.line, 'the Claude Code block is empty');
    else if (cc && dsh && sameLines(cc, dsh)) bad(cur.line, 'the two blocks are equal; the lines stand once in the source');
    if (cur.ok) items.push({ key: cur.key, file: cur.file, line: cur.line, cc, dsh });
  };
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1, l = lines[i];
    if (state === 'block') {
      if (l !== FENCE) open.text.push(l);
      else {
        if (open.which !== null) cur.blocks[open.which] = open.text;
        state = 'free';
      }
      continue;
    }
    if (state === 'label') {
      if (l === FENCE) {
        open.line = n;
        open.text = [];
        state = 'block';
        continue;
      }
      if (open.which !== null) bad(open.line, `"${open.label}" is not followed by a ${FENCE} line`, true); // a label out of place has its line
      state = 'free'; // this line is read as a free line below
    }
    if (l.startsWith('## ')) {
      finish();
      const key = l.slice(3).trim();
      cur = { key, file: key.split(/\s+/)[0], line: n, blocks: [null, null], next: 0, ok: true, broken: false, alone: false };
      if (headings.has(key)) bad(n, `a second item with this heading; the first is at ${ITEMS}:${headings.get(key)}`);
      else headings.set(key, n);
      const fault = fileFault(cur.file, files);
      if (fault) {
        bad(n, fault);
        cur.alone = HEAD_FILE_FAULT_ALONE;
      }
      continue;
    }
    if (!cur) continue; // the head of the file
    if (LABELS.includes(l)) {
      const which = LABELS.indexOf(l);
      if (which === cur.next) {
        cur.next++;
        open = { which, label: l, line: n, text: null };
      } else {
        bad(n, `"${l}" is out of place; an item holds one "Claude Code:" block, then one "DSH:" block`, true);
        open = { which: null, label: l, line: n, text: null };
      }
      state = 'label';
    } else if (l === FENCE) {
      bad(n, `a ${FENCE} line that no "Claude Code:" or "DSH:" line opens`, true);
    }
  }
  if (state === 'block') bad(open.line, `a ${FENCE} block is not closed`, true);
  else if (state === 'label' && open.which !== null) bad(open.line, `"${open.label}" is not followed by a ${FENCE} line`, true);
  finish();
  return items;
}

// The bytes of one file of S with its items applied; a fault is pushed to errs.
function applyItems(file, buf, its, errs) {
  if (buf.includes(13)) {
    errs.push(`${file}: CR line ends`);
    return buf;
  }
  const text = buf.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(buf)) {
    errs.push(`${file}: not valid UTF-8`);
    return buf;
  }
  const nl = text.endsWith('\n');
  const lines = text === '' ? [] : (nl ? text.slice(0, -1) : text).split('\n');
  const ranges = [];
  for (const it of its) {
    const hits = [];
    for (let i = 0; i + it.cc.length <= lines.length; i++) if (sameLines(it.cc, lines.slice(i, i + it.cc.length))) hits.push(i);
    if (hits.length !== 1) {
      // Not found: the editor changed the source's lines, or the block. Found more than once: the block is too short.
      // Either way the line names both blocks of the item, as one edit.
      const what = hits.length === 0 ? 'not found' : `found ${hits.length} times`;
      const next = hits.length === 0
        ? `change the item's "Claude Code:" block to the new lines of ${file}, and its "DSH:" block for the same change, in one edit`
        : `add neighbouring lines of ${file} to the item's "Claude Code:" block until it is found once, and the same lines to its "DSH:" block, in one edit`;
      errs.push(`${ITEMS}:${it.line}: item "${it.key}": its Claude Code lines are ${what} in ${file}; ${next}`);
      continue;
    }
    ranges.push({ from: hits[0], to: hits[0] + it.cc.length, it });
  }
  for (let a = 0; a < ranges.length; a++) {
    for (let b = a + 1; b < ranges.length; b++) {
      if (ranges[a].from < ranges[b].to && ranges[b].from < ranges[a].to) {
        errs.push(`${ITEMS}:${ranges[b].it.line}: item "${ranges[b].it.key}": it and item "${ranges[a].it.key}" share lines of ${file}`);
      }
    }
  }
  const parts = [];
  let at = 0;
  for (const r of [...ranges].sort((p, q) => p.from - q.from)) {
    parts.push(lines.slice(at, r.from), r.it.dsh);
    at = r.to;
  }
  parts.push(lines.slice(at));
  const out = parts.flat();
  return Buffer.from(out.length === 0 ? '' : out.join('\n') + (nl ? '\n' : ''), 'utf8');
}

// { out: Map rel -> built bytes, items: n, files: m }; throws a Fault, with one line per fault, before anything is written.
function build() {
  const files = walk(S, (rel) => rel === 'dsh');
  const itemsPath = join(S, 'dsh', 'text.md');
  if (!existsSync(itemsPath) || !statSync(itemsPath).isFile()) throw new Fault([`${ITEMS}: missing`]);
  const errs = [];
  const items = parseItems(readFileSync(itemsPath, 'utf8'), files, errs);
  const byFile = new Map();
  for (const it of items) byFile.set(it.file, [...(byFile.get(it.file) ?? []), it]);
  const out = new Map();
  for (const rel of files) {
    const buf = readFileSync(join(S, ...rel.split('/')));
    out.set(rel, byFile.has(rel) ? applyItems(rel, buf, byFile.get(rel), errs) : buf);
  }
  if (errs.length) throw new Fault(errs);
  return { out, items: items.length, files: byFile.size };
}

// The bytes of the file at p in the out folder; undefined: no file there; null: not a regular file, or its folder leads out of
// the out folder through a link.
function readOut(p, realOut) {
  if (!inside(real(dirname(p)), realOut)) return null;
  const st = lstatSync(p, { throwIfNoEntry: false });
  if (!st) return undefined;
  return st.isFile() ? readFileSync(p) : null;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.out !== null) checkOut(o.out);
  const b = build();
  if (o.out === null) {
    process.stdout.write(`ok: ${b.items} items apply to ${b.files} files\n`);
    return 0;
  }
  const dir = resolve(o.out);
  const realOut = real(dir);
  const there = existsSync(dir) ? walk(dir, () => false, true) : [];
  let failed = false;
  for (const [rel, buf] of b.out) {
    const p = join(dir, ...rel.split('/'));
    try {
      const have = readOut(p, realOut);
      const same = have !== undefined && have !== null && have.equals(buf);
      if (o.check) {
        if (same) process.stdout.write(`ok ${rel}\n`);
        else {
          failed = true;
          process.stderr.write(`${rel}: ${have === undefined ? 'missing' : 'differs'}\n`);
        }
      } else if (same) {
        process.stdout.write(`left as it was ${rel}\n`);
      } else {
        if (have === null) throw new Error('it is not a regular file in the out folder, or its folder is a link');
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, buf);
        process.stdout.write(`wrote ${rel}\n`);
      }
    } catch (e) {
      failed = true;
      process.stderr.write(`${rel}: ${o.check ? 'read' : 'write'} failed: ${e.message}\n`);
    }
  }
  for (const rel of there) if (!b.out.has(rel)) process.stdout.write(`not in the build${o.check ? '' : ', left'}: ${rel}\n`); // no fault: the exit code is not set by it
  return failed ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (e) {
  if (e instanceof Fault) process.stderr.write(`${e.lines.join('\n')}\n`);
  else process.stderr.write(`make-text.mjs: ${e.message}\n${e instanceof Usage ? `${USAGE}\n` : ''}`);
  process.exitCode = 1;
}
