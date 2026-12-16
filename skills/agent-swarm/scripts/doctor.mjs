// doctor.mjs: names the faults of an install of the plugin agent-swarm in Claude Code, one fix per fault
// (spec M17; the plugin design, "The doctor").
//   node doctor.mjs      checks the install this file lies in: the plugin whose root is two folders above the skill's folder.
// It prints one line per check on stdout, in this order, and nothing else:
//   ok <check>
//   fault <check>: <what is wrong>. Fix: <the fix>          (a check with several faults prints one such line per fault)
// The checks: "Hook scripts" (hooks/hooks.json is there and is JSON; the script that each command in it names under
// ${CLAUDE_PLUGIN_ROOT} is a file, and so is the script that cc-hook.mjs is given as its argument when that argument ends
// .mjs), "Agent files" (what `make-agents.mjs --check` finds), "State folder" (the folder of plan-lib.mjs's stateDir(),
// or, when it is not there, the nearest folder above it, takes a file and gives it back), "Settings" (the user's values of
// the plugin's options, read by settings.mjs's readSettings from the user's settings.json, the file settings.mjs's ccFilePath
// names: `settings.json` in the folder CLAUDE_CONFIG_DIR names, else in `.claude` of the home folder; a --settings file and
// managed settings are not read). "Settings" prints, per problem the reader finds, `fault Settings: <the problem's line>`,
// which is `<what>. Fix: <fix>` word for word (the settings design section (3)), and one fault line per type whose model, set or
// default, the file's availableModels does not permit: the list permits an alias (opus, sonnet, haiku or fable) when an entry,
// lowercased, is the alias or holds it with the entry's end or a character outside a-z on each side (`claude-opus-4-6`, not
// `opusplan`); `[]` permits none. With two or more installs enabled it makes no availableModels line, and keeps the line on the
// installs. With no problem it prints `ok Settings`.
// Exit code 0 when no check has a fault, else 1. A check that fails does not stop the checks after it. An argument is an
// unknown argument: one line on stderr, exit code 1, no check run.
// It changes no file of the install. The one file it writes is a probe file in the state folder (or in the nearest folder
// above it), and it removes that file in the same check; the state folder is not made. "Settings" only reads.
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const S = dirname(HERE); // the skill's folder
const ROOT = dirname(dirname(S)); // the plugin's root

// The fix of a missing script: the install line has one home, README.md, and this file holds no copy of it.
const INSTALL_FIX = 'install the plugin again with the install line of README.md';
// The fix of a differing or missing agent file: the command of make-agents.mjs with the skill's folder of this install.
const agentsFix = () => `run \`node "${join(S, 'scripts', 'make-agents.mjs')}"\``;

const CHECK_HOOKS = 'Hook scripts';
const CHECK_AGENTS = 'Agent files';
const CHECK_STATE = 'State folder';
const CHECK_SETTINGS = 'Settings';

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();
const fromRoot = (path) => relative(ROOT, path).split(sep).join('/');
/** A fault: what is wrong and its fix. */
const fault = (what, fix) => ({ what: oneLine(what).replace(/\.$/, ''), fix: oneLine(fix) });
/** A fault whose whole line, `<what>. Fix: <fix>`, comes from settings.mjs: only a line break in it is made a space. */
const faultLine = (line) => ({ line: String(line).replace(/\s*[\r\n]+\s*/g, ' ') });

// ---- check 1: the scripts hooks/hooks.json names --------------------------------------------------------------------

/** Every string value of a `command` key anywhere in the parsed hooks.json, in file order. */
function commandsOf(value, out = []) {
  if (Array.isArray(value)) for (const v of value) commandsOf(v, out);
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key === 'command' && typeof v === 'string') out.push(v);
      else commandsOf(v, out);
    }
  }
  return out;
}

/** The script paths a command names under ${CLAUDE_PLUGIN_ROOT}, and, for cc-hook.mjs, the script it is given. */
function scriptsOfCommand(command) {
  const paths = [];
  for (const m of command.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}([\\/][^\s"']*)/g)) {
    const script = join(ROOT, m[1].replace(/\\/g, '/'));
    paths.push(script);
    if (basename(script) !== 'cc-hook.mjs') continue;
    const arg = command.slice(m.index + m[0].length).replace(/^["']/, '').trim().split(/\s+/)[0].replace(/^["']|["']$/g, '');
    if (arg.endsWith('.mjs')) paths.push(join(dirname(script), arg));
  }
  return paths;
}

function checkHookScripts() {
  const file = join(ROOT, 'hooks', 'hooks.json');
  const shown = fromRoot(file);
  let text;
  try {
    if (!statSync(file).isFile()) return [fault(`${shown} is not a file`, INSTALL_FIX)];
    text = readFileSync(file, 'utf8');
  } catch (e) {
    return [fault(`${shown} ${e.code === 'ENOENT' ? 'is missing' : `cannot be read (${e.code || e.name})`}`, INSTALL_FIX)];
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return [fault(`${shown} is not JSON (${e.message})`, INSTALL_FIX)];
  }
  const faults = [];
  const seen = new Set();
  for (const command of commandsOf(json)) {
    for (const path of scriptsOfCommand(command)) {
      if (seen.has(path)) continue;
      seen.add(path);
      let problem = null;
      try {
        if (!statSync(path).isFile()) problem = 'is not a file';
      } catch (e) {
        problem = e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'is missing' : `cannot be read (${e.code || e.name})`;
      }
      if (problem) faults.push(fault(`${fromRoot(path)} ${problem}: a command of ${shown} runs it`, INSTALL_FIX));
    }
  }
  return faults;
}

// ---- check 2: the agent files, as `make-agents.mjs --check` finds them -----------------------------------------------

function checkAgentFiles() {
  const script = join(HERE, 'make-agents.mjs');
  let present = false;
  try {
    present = statSync(script).isFile();
  } catch { /* absent */ }
  if (!present) return [fault(`${fromRoot(script)} is missing, so the agent files cannot be checked`, INSTALL_FIX)];
  const r = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
  // A failure that names no file: the fix is the command, and the install line when the command fails again.
  const otherFix = () => `${agentsFix()}, and when it fails the same way, ${INSTALL_FIX}`;
  if (r.error) return [fault(`make-agents.mjs --check did not start (${r.error.code || r.error.name})`, otherFix())];
  if (r.status === 0) return [];
  const stderr = String(r.stderr || '').replace(/\r\n?/g, '\n');
  // One stderr line per file it names: `agents/agent-swarm-<type>.md: missing` or `...: differs`.
  const named = [...stderr.matchAll(/^(\S+): (missing|differs)$/gm)];
  if (named.length) {
    return named.map((m) => fault(`${m[1]} ${m[2] === 'missing' ? 'is missing' : 'differs from what make-agents.mjs writes'}`, agentsFix()));
  }
  const lines = stderr.split('\n').filter((l) => l.trim());
  const said = lines.find((l) => l.startsWith('make-agents.mjs:')) || lines.find((l) => /^\w*Error\b/.test(l)) || lines[0];
  const why = r.signal ? `ended by ${r.signal}` : `exit code ${r.status}`;
  return [fault(`make-agents.mjs --check failed (${why}${said ? `: ${said}` : ''})`, otherFix())];
}

// ---- check 3: the state folder takes a file ---------------------------------------------------------------------------

/** Writes a probe file in `folder`, reads it back and removes it. Returns null when it took the file and gave it back. */
function probe(folder) {
  const file = join(folder, `.doctor-probe-${process.pid}-${randomBytes(6).toString('hex')}`);
  const token = randomBytes(16).toString('hex');
  let problem = null;
  try {
    writeFileSync(file, token, { flag: 'wx' });
    if (readFileSync(file, 'utf8') !== token) problem = 'gave back other bytes than it was given';
  } catch (e) {
    problem = `takes no file (${e.code || e.name})`;
  }
  try {
    rmSync(file, { force: true });
  } catch (e) {
    problem = problem || `took a probe file but did not let it be removed (${e.code || e.name}): ${file}`;
  }
  return problem;
}

async function checkStateFolder() {
  const planLib = join(HERE, 'plan-lib.mjs');
  let dir;
  try {
    dir = resolve((await import(pathToFileURL(planLib).href)).stateDir());
  } catch (e) {
    return [fault(`${fromRoot(planLib)} cannot be loaded (${e.code || e.name}), so the state folder is not known`, INSTALL_FIX)];
  }
  const fix = `make ${dir} a folder that takes a file, or set PLAN_FILE_STATE_DIR to another folder`;
  // The folder itself, else the nearest folder above it that is there; the folder is not made.
  let at = dir;
  for (;;) {
    let stat = null;
    try {
      stat = statSync(at);
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return [fault(`${at} cannot be examined (${e.code || e.name})`, fix)];
    }
    if (stat && stat.isDirectory()) break;
    if (stat) {
      const what = at === dir ? `${dir} is a file, not a folder` : `${dir} cannot be made: ${at} is a file, not a folder`;
      return [fault(what, fix)];
    }
    const up = dirname(at);
    if (up === at) return [fault(`${dir} cannot be made: no folder above it is there`, fix)];
    at = up;
  }
  const problem = probe(at);
  if (!problem) return [];
  return [fault(at === dir ? `${dir} ${problem}` : `${dir} is not there and the nearest folder above it, ${at}, ${problem}`, fix)];
}

// ---- check 4: the user's settings of the plugin's options -------------------------------------------------------------------

/** The four aliases a call's model takes, in the order of the fix lines. settings.mjs holds the same four and does not export them. */
const ALIASES = ['opus', 'sonnet', 'haiku', 'fable'];

/**
 * The `availableModels` of that file as a list of its text entries, trimmed. `[]` is a list with no entry: it permits none of the
 * aliases. null (no judgment) when the file is not there or is not JSON, when availableModels is absent or is no array, and when
 * it is an array with entries of which none is text.
 */
function availableModelsOf(file) {
  let json;
  try {
    json = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!json || !Array.isArray(json.availableModels)) return null;
  if (json.availableModels.length === 0) return [];
  const list = json.availableModels.filter((entry) => typeof entry === 'string' && entry.trim()).map((entry) => entry.trim());
  return list.length ? list : null;
}

/**
 * The one place that says what a list permits: the aliases, in the order of ALIASES, that an entry names. An entry, lowercased,
 * names an alias when it is the alias or holds it with the entry's end or a character outside a-z on each side
 * (`claude-opus-4-6`, `anthropic.claude-opus-4-6-v1`; not `opusplan`).
 */
const permittedAliases = (list) => ALIASES.filter((alias) => {
  const names = new RegExp(`(^|[^a-z])${alias}($|[^a-z])`);
  return list.some((entry) => names.test(entry.toLowerCase()));
});

/** `a`, `a or b`, `a, b or c`. */
const choice = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`);

async function checkSettings() {
  const script = join(HERE, 'settings.mjs');
  let reader;
  try {
    reader = await import(pathToFileURL(script).href);
  } catch (e) {
    return [fault(`${fromRoot(script)} cannot be loaded (${e.code || e.name}), so the settings are not checked`, INSTALL_FIX)];
  }
  const file = reader.ccFilePath(process.env); // the file the reader reads, so the doctor holds no second rule for its place
  const { types, problems, pluginId } = reader.readSettings({ harness: 'cc', env: process.env, settingsFile: file, root: ROOT });
  const faults = problems.map((p) => faultLine(p.line));
  // Two or more installs enabled: the reader's problem on enabledPlugins with no pluginId (an unknown key of that name in one
  // install's options comes with a pluginId). No value of any install was read, so no availableModels line is made.
  const manyInstalls = pluginId === undefined && problems.some((p) => p.key === 'enabledPlugins');
  // Each type's model as the reader gives it, set or default, against availableModels.
  const list = manyInstalls ? null : availableModelsOf(file);
  if (list !== null) {
    const permitted = permittedAliases(list);
    const fix = (key) => (permitted.length ? `set ${key} to one of ${choice(permitted)}` : `availableModels permits none of ${choice(ALIASES)}: change the list`);
    for (const [type, t] of Object.entries(types)) {
      if (t.model === 'inherit' || permitted.includes(t.model)) continue; // `inherit` is main's model, which this plugin does not set
      faults.push(fault(`${type} runs on ${t.model}, which availableModels leaves out; Claude Code runs another model`, fix(`${type.replace('-', '_')}_model`)));
    }
  }
  return faults;
}

// ---- main ------------------------------------------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  if (args.length) {
    process.stderr.write(`doctor.mjs: unknown argument ${args[0]}; it takes no argument\n`);
    process.exitCode = 1;
    return;
  }
  let failed = false;
  for (const [name, run] of [[CHECK_HOOKS, checkHookScripts], [CHECK_AGENTS, checkAgentFiles], [CHECK_STATE, checkStateFolder], [CHECK_SETTINGS, checkSettings]]) {
    let faults;
    try {
      faults = await run();
    } catch (e) {
      faults = [fault(`the check stopped on an error (${e.code || e.name})`, INSTALL_FIX)];
    }
    if (!faults.length) process.stdout.write(`ok ${name}\n`);
    for (const f of faults) {
      failed = true;
      process.stdout.write(`fault ${name}: ${f.line ?? `${f.what}. Fix: ${f.fix}`}\n`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  process.stderr.write(`doctor.mjs: ${e.message}\n`);
  process.exitCode = 1;
});
