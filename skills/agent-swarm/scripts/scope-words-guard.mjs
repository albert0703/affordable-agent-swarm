// scope-words-guard.mjs - PostToolUse command hook (write, edit) in Claude Code's format, run by DSH through its Claude
// Code hooks bridge (~\.dsh\hooks\hooks.json).
//
// After a write or an edit of a plan or a spec of the skill agent-swarm (a file PLAN.md or SPEC-<id>.md in a
// folder plan\<name>\) it reads the file and answers with the lines that hold a word of WORDS: a word that claims a
// check the session did not make ("only root can do it" says that every other way was tried). The model gets the lines
// as `additionalContext` under the tool result. Text in code fences, in backticks and in double quotes is not read.
// With no such line, and on an error, it prints no byte and exits 0.
//
//   node scope-words-guard.mjs <file> [<file> ...]   prints the same message per file named, for a check by hand
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const WORDS = ['only', 'every', 'each', 'never', 'always', 'all', 'none', 'nothing', 'nobody', 'everything', 'everyone',
  'everywhere', 'nowhere', 'any', 'cannot', 'impossible', 'entire', 'whole', 'fully', 'completely'];
const RE = new RegExp(`(?<![\\p{L}\\p{N}_-])(${WORDS.join('|')})(?![\\p{L}\\p{N}_-])`, 'giu');
const MAX_LINES = 12;

const isPlanFile = (p) => /^(PLAN|SPEC-[^\\/]+)\.md$/iu.test(basename(p)) && /^plan$/iu.test(basename(dirname(dirname(p))));

function hits(text) {
  const out = [];
  let fence = false;
  text.split(/\r?\n/u).forEach((line, i) => {
    if (/^\s*(```|~~~)/u.test(line)) { fence = !fence; return; }
    if (fence) return;
    const bare = line.replace(/`[^`]*`/gu, ' ').replace(/"[^"]*"/gu, ' ').replace(/\u201C[^\u201D]*\u201D/gu, ' ');
    const found = [...new Set([...bare.matchAll(RE)].map((m) => m[1].toLowerCase()))];
    if (found.length > 0) out.push(`${i + 1} (${found.join(', ')})`);
  });
  return out;
}

function message(path, list) {
  if (list.length === 0) return '';
  const more = list.length > MAX_LINES ? `; and ${list.length - MAX_LINES} more` : '';
  return `scope words: ${basename(path)} has ${list.length} line(s) with a word that claims a check you did not make: line ${list.slice(0, MAX_LINES).join('; ')}${more}. `
    + 'Write those lines again as what holds and where it was seen: "root can do it", not "only root can do it"; the count or the named items in place of "every" and "each"; what was tried in place of "never" and "cannot".';
}

try {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    for (const f of args) { const m = message(f, hits(readFileSync(f, 'utf8'))); if (m) console.log(m); }
  } else {
    const input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/u, ''));
    const ti = input.tool_input !== null && typeof input.tool_input === 'object' ? input.tool_input : {};
    const given = ti.file_path ?? ti.path;
    if (typeof given === 'string') {
      const path = resolve(typeof input.cwd === 'string' ? input.cwd : process.cwd(), given);
      if (isPlanFile(path)) {
        const m = message(path, hits(readFileSync(path, 'utf8')));
        if (m) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: m } }));
      }
    }
  }
} catch { /* no byte */ }
