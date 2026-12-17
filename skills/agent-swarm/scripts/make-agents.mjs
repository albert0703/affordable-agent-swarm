// make-agents.mjs: writes the seven Claude Code agent files agents/agent-swarm-<type>.md of the plugin
// (spec M3; spec M3, R12; the hooks design, "M3: the agent files").
//   node make-agents.mjs            writes the seven files into <repository root>/agents/ (the root is two folders above
//                                   the skill's folder), one line per file: "wrote <path>" or "left as it was <path>"; exit 0.
//   node make-agents.mjs --check    writes nothing; exit 0 when the seven files are there and each equals what the script
//                                   would write; else exit 1 and one line on stderr per file that is missing or differs.
// A file is a frontmatter and a body. The frontmatter: name; description (the type and its job, held in DESCRIPTIONS below);
// model and effort, which are the type's defaults in settings.mjs's DEFAULTS (the file holds no value a user set: a user's value
// reaches a call by the plugin's agent-type hook, so a change of his writes no agent file again); `background: true`, the same
// line in each file, after the effort line; and, for a lead and a designer, skills: [agent-swarm:agent-swarm]. The body is the
// system prompt of the agent: references/called.md, one blank line, and references/<type>.md, each whole with its own heading.
// The two files are read as they are, so the body holds the type's rules and no line that tells the agent to fetch them. Two
// rewrites apply to the two texts: the skill's folder of the PC the script runs on, with the rest of its path, and
// ${CLAUDE_SKILL_DIR}, become ${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm (forward slashes).
// The script stops with exit code 1 and writes no file when a reference file is missing or empty, when settings.mjs holds no
// default for a type, or when a body still holds the skill's folder or a drive path after the rewrite. The text holds no path of
// the PC the script runs on, uses "\n" for line ends, and is the same in any folder of the repository.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from './settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const S = dirname(HERE); // the skill's folder
const ROOT = dirname(dirname(S)); // the repository's root
const OUT = join(ROOT, 'agents');
const SKILL = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const PRELOADED = ['lead', 'designer']; // the types whose file preloads the skill
const PLUGIN_ROOT = '${CLAUDE_PLUGIN_ROOT}/skills/' + SKILL;

// What main reads when it picks a type: the type and its job (SKILL.md section 4). One line each, no `agent-swarm:` first-line text.
const DESCRIPTIONS = {
  lead: 'A lead for one piece whose parts cannot be named before reading: it reads, cuts its piece, runs its own agents, checks what they return and sends its caller one RETURN.',
  designer: 'A designer for a decision that trades off two or more of API contract, storage, failure handling, concurrency and security: it maps what is there, writes candidates against a bar and returns a pick with its runs.',
  investigator: 'An investigator for a missing fact that takes reading and a judgment (how an area works, why something fails, what files or logs show): it returns what it found, each claim with its source.',
  implementer: 'An implementer for code whose complete spec exists: it changes the files of its piece, runs the tests and returns what it changed.',
  'test-writer': 'A test writer for a piece whose behaviour changes: it writes the tests from the spec, without opening the code they check.',
  reviewer: 'A reviewer of a finished product: it pins the version it judges, checks each claim against its source and returns findings with the lines that show them.',
  helper: 'A helper for mechanical work over a list of items: it returns a verdict per item with the line that shows it.',
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The skill's folder of this PC, with the rest of the path up to a space, a quote or the line's end.
const SKILL_PATH = new RegExp(`${escapeRe(S)}(?=[\\\\/\\s"]|$)([^\\s"]*)`, 'g');
const SKILL_DIR_VAR = /\$\{CLAUDE_SKILL_DIR\}([^\s"]*)/g;
const toPluginRoot = (_, rest) => PLUGIN_ROOT + rest.replace(/\\/g, '/');

// A file of references/, with \n line ends and no line end at its end; throws when it is missing or empty.
function reference(name) {
  const path = join(S, 'references', `${name}.md`);
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  const text = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trimEnd();
  if (!text) throw new Error(`${path} is empty`);
  return text;
}

// The body of a type: called.md, one blank line, the type's file, with the two rewrites.
function body(type) {
  const text = [reference('called'), reference(type)].join('\n\n').replace(SKILL_PATH, toPluginRoot).replace(SKILL_DIR_VAR, toPluginRoot);
  if (text.includes(S) || /[A-Za-z]:\\/.test(text)) {
    throw new Error(`the text of references/called.md and references/${type}.md still holds the skill's folder of this PC or a drive path after the rewrite to ${PLUGIN_ROOT}`);
  }
  return text;
}

function fileText(type) {
  const key = type.replace('-', '_');
  const model = DEFAULTS[`${key}_model`];
  const effort = DEFAULTS[`${key}_effort`];
  if (typeof model !== 'string' || typeof effort !== 'string') throw new Error(`settings.mjs's DEFAULTS holds no ${key}_model or ${key}_effort`);
  return [
    '---',
    `name: ${SKILL}-${type}`,
    `description: '${DESCRIPTIONS[type].replace(/'/g, "''")}'`,
    `model: ${model}`,
    `effort: ${effort}`,
    'background: true',
    ...(PRELOADED.includes(type) ? [`skills: [${SKILL}:${SKILL}]`] : []),
    '---',
    body(type),
    '',
  ].join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const bad = args.filter((a) => a !== '--check');
  if (bad.length) {
    process.stderr.write(`make-agents.mjs: unknown argument ${bad[0]}; use no argument, or --check\n`);
    process.exitCode = 1;
    return;
  }
  const files = TYPES.map((type) => ({ rel: `agents/${SKILL}-${type}.md`, path: join(OUT, `${SKILL}-${type}.md`), text: fileText(type) }));
  let failed = false;
  if (!check) mkdirSync(OUT, { recursive: true });
  for (const f of files) {
    const have = existsSync(f.path) ? readFileSync(f.path) : null;
    const same = have !== null && have.equals(Buffer.from(f.text, 'utf8'));
    if (check) {
      if (same) process.stdout.write(`ok ${f.rel}\n`);
      else {
        failed = true;
        process.stderr.write(`${f.rel}: ${have === null ? 'missing' : 'differs'}\n`);
      }
    } else if (same) {
      process.stdout.write(`left as it was ${f.rel}\n`);
    } else {
      writeFileSync(f.path, f.text, 'utf8');
      process.stdout.write(`wrote ${f.rel}\n`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}

try {
  main();
} catch (e) {
  process.stderr.write(`make-agents.mjs: ${e.message}\n`);
  process.exitCode = 1;
}
