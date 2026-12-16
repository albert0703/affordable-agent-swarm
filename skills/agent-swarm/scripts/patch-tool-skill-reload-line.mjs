// patch-tool-skill-reload-line.mjs: cut, from the skill catalog DSH sends every session, the clause
// that forbids a second `skill` call.
//
//   node patch-tool-skill-reload-line.mjs            patch the installed file
//   node patch-tool-skill-reload-line.mjs --check    change nothing; exit 0 when the clause is out, 1 when it is in
//   node patch-tool-skill-reload-line.mjs --file <path to dsh-tool-skill\lib\index.js>   another copy than the global one
//
// Why: a compaction replaces the text of a loaded skill, and sessions read the catalog's
// "Follow it, and do not call the `skill` tool again for that skill." as a ban on loading it again.
// After the patch the sentence is "Follow it."
// Run it after every `npm i -g @deepseek-ai/dsh`: the install puts the clause back. A running
// `dsh web` keeps the text it loaded until the owner restarts it.
// It leaves the sentence of the empty catalog ("do not call the `skill` tool for it") as it is:
// with no skill listed, the tool can load none.
// Built from a description of the patch (not in this repository).
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CLAUSE = ', and do not call the `skill` tool again for that skill';
const KEPT = 'its <skill_content> block then appears in this conversation. Follow it.';

const args = process.argv.slice(2);
const check = args.includes('--check');
const at = args.indexOf('--file');
const file = at !== -1
  ? args[at + 1]
  : path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-tool-skill', 'lib', 'index.js');

function fail(message) { console.error(message); process.exit(2); }
const count = (text, part) => text.split(part).length - 1;

if (!file || !fs.existsSync(file)) fail(`not found: ${file}\nName the file with --file <path to dsh-tool-skill\\lib\\index.js>.`);

let version = 'version not read';
try { version = JSON.parse(fs.readFileSync(path.join(path.dirname(file), '..', 'package.json'), 'utf8')).version; } catch { /* the patch does not need it */ }

const text = fs.readFileSync(file, 'utf8');
const inPlaces = count(text, CLAUSE);
const outPlaces = count(text, KEPT);

if (inPlaces === 0 && outPlaces === 0) {
  fail(`${file} (dsh-tool-skill ${version})\nNeither the clause nor the patched sentence is in this file: DSH changed its catalog text.\nRead renderCatalogMessage and renderCatalogUpdate there, then change CLAUSE and KEPT in this script.`);
}
if (check) {
  console.log(inPlaces === 0
    ? `patched: the clause is out, ${outPlaces} place(s), dsh-tool-skill ${version}\n${file}`
    : `NOT patched: the clause is in ${inPlaces} place(s), dsh-tool-skill ${version}\n${file}`);
  process.exit(inPlaces === 0 ? 0 : 1);
}
if (inPlaces === 0) {
  console.log(`already patched, ${outPlaces} place(s), dsh-tool-skill ${version}\n${file}`);
  process.exit(0);
}

fs.writeFileSync(file, text.split(CLAUSE).join(''));
const left = count(fs.readFileSync(file, 'utf8'), CLAUSE);
if (left !== 0) fail(`the write left the clause in ${left} place(s) of ${file}`);
console.log(`patched ${inPlaces} place(s), dsh-tool-skill ${version}\n${file}\nA running dsh web keeps the old text until it is restarted.`);
