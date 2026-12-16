// settings.mjs - the one reader of a user's settings: the model and the effort of each of the seven agent types and the
// three marks of the timer (spec R18, M25; the settings design sections (1) to (3)). The hook scripts, the doctor, the
// dispatch guard and the DSH timer import it; a user or a session runs it as a command.
//
//   import { KEYS, DEFAULTS, readSettings } from './settings.mjs';
//   readSettings({ harness, env = process.env, settingsFile, root })
//     -> { types: { <type>: { model, provider, effort, modelSet, effortSet } },
//          marks: { thinkMs, closeMs, overdueMs }, marksSet: { thinkMs, closeMs, overdueMs },
//          problems: [{ key, line }], pluginId }
//   node settings.mjs --print cc|dsh      prints the values in force, one line each, then one `problem:` line per problem;
//                                         exit code 1 when there is a problem, else 0
//
// harness 'cc' (Claude Code):
//   - no settingsFile (a hook): the values are env's CLAUDE_PLUGIN_OPTION_<KEY>. No file is opened unless the values hold a
//     problem; then the user's settings.json ($CLAUDE_CONFIG_DIR, else ~/.claude) is read once, for pluginId (the fix line).
//   - settingsFile (the doctor, --print cc): env's options are not read; the install is the key `agent-swarm@...` that
//     enabledPlugins holds true (none enabled: the one such key under pluginConfigs); its pluginConfigs.<id>.options are the
//     values. Two enabled installs give one problem and no values. A settingsFile that is there and cannot be read, is not
//     JSON (also one saved as UTF-16) or is no JSON object gives one problem and no values; one that is not there gives none.
//   - root (the plugin's root): when overdue_minutes is set, its bound is read from the timer-start row of <root>/hooks/hooks.json;
//     with no such row, no file, or a file that is not JSON there is no bound. With no root and no settingsFile, root is env's
//     CLAUDE_PLUGIN_ROOT (a hook's call); a root passed stands before it; with neither there is no bound.
// harness 'dsh': the values are the keys of a JSON file, AGENT_SWARM_SETTINGS or else ~/.agent-swarm/settings.json
//   (settingsFile, when given, in place of both); no file gives the defaults. `provider` is the part before the `/` of a
//   `<provider>/<model>` value and `model` the part after it.
//
// A problem `line` is `<what>. Fix: <fix>`; a caller puts its own prefix before it (the settings design section (3)). A key
// with a problem keeps its default and a problem on a mark gives the three default marks. Importing this file prints no
// line and runs no command: a node that has import.meta.main (v22.18.0 and v24.2.0 added it: nodejs.org/api/esm.html) tells it by
// that; a node without it compares argv[1] with its own path.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(dirname(HERE))); // the plugin's root: scripts/ -> agent-swarm/ -> skills/ -> root

const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const MODELS = ['opus', 'sonnet', 'haiku', 'fable'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const DSH_EFFORTS = [...EFFORTS, 'none']; // the words `<type>_effort` takes in DSH
const MARKS = [['check_minutes', 'thinkMs'], ['close_minutes', 'closeMs'], ['overdue_minutes', 'overdueMs']];
const MIN = 60_000;
const DSH_MAX_MS = 2_147_483_647; // the longest timer DSH holds (cordis/subagent-timer.mjs, MAX_TIMEOUT_MS)
const KEEPER_MARGIN_S = 300; // the timer-start row's timeout less this is the longest the keeper waits
const OPTION_PREFIX = 'CLAUDE_PLUGIN_OPTION_';
const PLUGIN_NAME = 'agent-swarm';

const base = (type) => type.replace('-', '_'); // the key part of a type: test-writer -> test_writer

/** The 17 keys: the seven models, the seven efforts (types in the order of TYPES), then the three marks. */
export const KEYS = Object.freeze([
  ...TYPES.map((t) => `${base(t)}_model`),
  ...TYPES.map((t) => `${base(t)}_effort`),
  ...MARKS.map(([key]) => key),
]);

/** The default of each key. A mark is minutes; designer_model `inherit` is main's model (Claude Code) or the session's (DSH). */
export const DEFAULTS = Object.freeze({
  designer_model: 'inherit',
  lead_model: 'opus',
  investigator_model: 'opus',
  implementer_model: 'sonnet',
  test_writer_model: 'sonnet',
  reviewer_model: 'opus',
  helper_model: 'sonnet',
  designer_effort: 'xhigh',
  lead_effort: 'xhigh',
  investigator_effort: 'xhigh',
  implementer_effort: 'xhigh',
  test_writer_effort: 'xhigh',
  reviewer_effort: 'xhigh',
  helper_effort: 'xhigh',
  check_minutes: 30,
  close_minutes: 60,
  overdue_minutes: 70,
});

const DEFAULTS_TEXT = `check ${DEFAULTS.check_minutes}, close ${DEFAULTS.close_minutes}, overdue ${DEFAULTS.overdue_minutes} minutes`;
const DSH_FILE_TEXT = '%USERPROFILE%\\.agent-swarm\\settings.json';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isUnset = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const shown = (v) => JSON.stringify(v);
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim(); // a line break or a control character (NUL) becomes a space
const wordList = (items) => `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
const homeOf = (env) => env.USERPROFILE || env.HOME || homedir();
const dshFilePath = (env) => (env.AGENT_SWARM_SETTINGS ? env.AGENT_SWARM_SETTINGS : join(homeOf(env), '.agent-swarm', 'settings.json'));
export const ccFilePath = (env) => join(env.CLAUDE_CONFIG_DIR ? env.CLAUDE_CONFIG_DIR : join(homeOf(env), '.claude'), 'settings.json');
/** The DSH file as a fix line names it: the path given, else `%USERPROFILE%\...` when USERPROFILE is set, else the file the reader used under HOME or the system's home folder. */
export const dshWhere = (settingsFile, env) => settingsFile || env.AGENT_SWARM_SETTINGS || (env.USERPROFILE ? DSH_FILE_TEXT : dshFilePath(env));

const ccFix = (id) => (id
  ? `claude plugin configure ${id} --values-stdin, or /plugin configure ${PLUGIN_NAME}; see TUNING.md`
  : `/plugin configure ${PLUGIN_NAME}; see TUNING.md`);
const dshFix = (where) => `edit ${where}; see TUNING.md`;

// ---- files ------------------------------------------------------------------------------------------------------------

/** The UTF-16 a file's first bytes show (a byte order mark, or an ASCII first character beside a NUL byte), else undefined. */
function utf16Of(bytes) {
  if (bytes.length < 2) return undefined;
  const ascii = (b) => b > 0 && b < 0x80;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'UTF-16LE';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'UTF-16BE';
  if (ascii(bytes[0]) && bytes[1] === 0) return 'UTF-16LE';
  if (bytes[0] === 0 && ascii(bytes[1])) return 'UTF-16BE';
  return undefined;
}

/** { json } for a file that is JSON, { missing: true } for one that is not there, else { error: <what is wrong>, utf16? }. */
function readJsonFile(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (e) {
    return e.code === 'ENOENT' ? { missing: true } : { error: `cannot be read (${e.code || e.name})` };
  }
  // A UTF-16 file is named by its encoding: the JSON parser's message for it would hold NUL characters.
  const utf16 = utf16Of(bytes);
  if (utf16) return { error: `is not JSON (it is saved as ${utf16}, not UTF-8)`, utf16 };
  try {
    return { json: JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) };
  } catch (e) {
    return { error: `is not JSON (${oneLine(e.message)})` };
  }
}

/**
 * The problem of a settings file that is there and cannot be used. `cause` follows the path, `tail` follows the cause (DSH: ", so the
 * defaults act"), `where` is the path as the fix line names it; a UTF-16 file's fix is to save it as UTF-8.
 */
const fileProblem = (path, cause, tail, where, utf16) => ({
  key: 'settings.json',
  what: `${path} ${cause}${tail}`,
  fix: utf16 ? `save ${where} as UTF-8; see TUNING.md` : `edit ${where}; see TUNING.md`,
});

/** The install in a user's settings.json (the settings design (1)): { id }, { two: [ids] } or {} for no id. */
function findInstall(json) {
  if (!isObject(json)) return {};
  const mine = (key) => key.startsWith(`${PLUGIN_NAME}@`);
  const enabled = Object.entries(isObject(json.enabledPlugins) ? json.enabledPlugins : {})
    .filter(([key, on]) => mine(key) && on === true).map(([key]) => key);
  if (enabled.length === 1) return { id: enabled[0] };
  if (enabled.length > 1) return { two: enabled };
  const configured = Object.keys(isObject(json.pluginConfigs) ? json.pluginConfigs : {}).filter(mine);
  return configured.length === 1 ? { id: configured[0] } : {};
}

/** The keeper's bound for overdue: { file, boundMs } from the timer-start row of <root>/hooks/hooks.json; boundMs is undefined with no such row. */
function keeperBound(root) {
  const file = join(root, 'hooks', 'hooks.json');
  const read = readJsonFile(file);
  if (!('json' in read)) return { file };
  let timeout;
  const walk = (value) => {
    if (timeout !== undefined) return;
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value)) {
      const last = typeof value.command === 'string' ? value.command.trim().split(/\s+/).pop().replace(/^["']|["']$/g, '') : '';
      if (last === 'timer-start' && typeof value.timeout === 'number') timeout = value.timeout;
      else Object.values(value).forEach(walk);
    }
  };
  walk(read.json);
  return { file, boundMs: timeout === undefined ? undefined : Math.max(0, timeout - KEEPER_MARGIN_S) * 1000 };
}

// ---- the checks of a value --------------------------------------------------------------------------------------------

/** A model value: { model, provider } when it is good, else { what } (the settings design (2) checks, (3) rows). */
function checkModel(key, value, harness) {
  const typeBase = key.slice(0, -'_model'.length);
  if (typeof value === 'string') {
    const text = value.trim();
    const alias = text.toLowerCase();
    if (MODELS.includes(alias)) return { model: alias, provider: undefined };
    if (harness === 'dsh') {
      // `<model>:<effort>`: the part after the last colon, trimmed and lower-cased, is one of the words `<type>_effort` takes in DSH; the
      // two parts are written as typed. Any other text after a colon (`foo:bar`, `sonnet:`) gets the model-list line below.
      const colon = text.lastIndexOf(':');
      if (colon > 0 && DSH_EFFORTS.includes(text.slice(colon + 1).trim().toLowerCase())) {
        return { what: `${key} = ${shown(value)} holds an effort: put ${text.slice(0, colon)} in ${key} and ${text.slice(colon + 1)} in ${typeBase}_effort` };
      }
      const named = /^([^/:\s]+)\/([^:\s]+)$/.exec(text);
      if (named) return { model: named[2], provider: named[1] };
    }
  }
  const tail = harness === 'dsh' ? ', or a <provider>/<model> that list_subagent_models prints' : '';
  return { what: `${key} = ${shown(value)} is not ${wordList(MODELS)}${tail}` };
}

/** An effort value: { effort } when it is good, else { what }. `none` is a DSH value; in Claude Code it is a problem. */
function checkEffort(key, value, harness) {
  const list = harness === 'dsh' ? DSH_EFFORTS : EFFORTS;
  const alias = typeof value === 'string' ? value.trim().toLowerCase() : undefined;
  if (alias !== undefined && list.includes(alias)) return { effort: alias };
  return { what: `${key} = ${shown(value)} is not ${wordList(list)}` };
}

/**
 * A mark: { minutes } for a number, or a string of one, above 0 that rounds to 1 ms or more; { zeroMs: true } for one above 0 that
 * rounds to 0 ms; else {}.
 */
function toMinutes(value) {
  let minutes = NaN;
  if (typeof value === 'number') minutes = value;
  else if (typeof value === 'string' && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value.trim())) minutes = Number(value.trim());
  if (!Number.isFinite(minutes) || minutes <= 0) return {};
  return Math.round(minutes * MIN) > 0 ? { minutes } : { zeroMs: true };
}

/**
 * The values in force from the given values (key -> value, KEYS only), and the problems found: { types, marks, marksSet, found },
 * a found item is { key, what, fix? }. The bound for overdue comes from `root` (Claude Code) or is DSH's.
 */
function evaluate(given, harness, root) {
  const found = [];
  const types = {};
  for (const type of TYPES) {
    types[type] = {
      model: DEFAULTS[`${base(type)}_model`], provider: undefined,
      effort: DEFAULTS[`${base(type)}_effort`], modelSet: false, effortSet: false,
    };
  }
  for (const type of TYPES) {
    const key = `${base(type)}_model`;
    if (isUnset(given[key])) continue;
    const r = checkModel(key, given[key], harness);
    if (r.what) found.push({ key, what: r.what });
    else Object.assign(types[type], { model: r.model, provider: r.provider, modelSet: true });
  }
  for (const type of TYPES) {
    const key = `${base(type)}_effort`;
    if (isUnset(given[key])) continue;
    const r = checkEffort(key, given[key], harness);
    if (r.what) found.push({ key, what: r.what });
    else Object.assign(types[type], { effort: r.effort, effortSet: true });
  }

  const minutes = {};
  const set = {};
  let defaultsAct = false;
  for (const [key, mark] of MARKS) {
    minutes[mark] = DEFAULTS[key];
    set[mark] = false;
    if (isUnset(given[key])) continue;
    const parsed = toMinutes(given[key]);
    if (parsed.minutes === undefined) {
      defaultsAct = true;
      const cause = parsed.zeroMs ? 'rounds to 0 milliseconds' : 'is not a number of minutes above 0';
      found.push({ key, what: `${key} = ${shown(given[key])} ${cause}, so the timer uses ${DEFAULTS_TEXT}` });
    } else {
      minutes[mark] = parsed.minutes;
      set[mark] = true;
    }
  }
  const ms = (mark) => Math.round(minutes[mark] * MIN);
  if (!defaultsAct && !(ms('thinkMs') < ms('closeMs') && ms('closeMs') < ms('overdueMs'))) {
    defaultsAct = true;
    found.push({
      key: 'check_minutes',
      what: `check_minutes ${minutes.thinkMs}, close_minutes ${minutes.closeMs} and overdue_minutes ${minutes.overdueMs} do not increase, so the timer uses ${DEFAULTS_TEXT}`,
    });
  }
  if (set.overdueMs) { // a set and valid overdue_minutes, against the longest wait the timer can hold
    let bound; // { ms, limit }
    if (harness === 'dsh') bound = { ms: DSH_MAX_MS, limit: `the most the DSH timer holds (${DSH_MAX_MS} ms)` };
    else if (root !== undefined) {
      const keeper = keeperBound(root);
      if (keeper.boundMs !== undefined) bound = { ms: keeper.boundMs, limit: `the most the timer-start row of ${keeper.file} holds (its timeout less ${KEEPER_MARGIN_S / 60} minutes)` };
    }
    if (bound && ms('overdueMs') > bound.ms) {
      defaultsAct = true;
      found.push({
        key: 'overdue_minutes',
        what: `overdue_minutes = ${minutes.overdueMs} is past ${Math.floor(bound.ms / MIN)}, ${bound.limit}, so the timer uses ${DEFAULTS_TEXT}`,
      });
    }
  }
  if (defaultsAct) for (const [key, mark] of MARKS) { minutes[mark] = DEFAULTS[key]; set[mark] = false; }
  const marks = { thinkMs: ms('thinkMs'), closeMs: ms('closeMs'), overdueMs: ms('overdueMs') };
  return { types, marks, marksSet: set, found };
}

// ---- the reader -------------------------------------------------------------------------------------------------------

const unknownKey = (key) => ({ key, what: `${key} is no key of ${PLUGIN_NAME}`, fix: 'remove it, or use a key of TUNING.md' });

/** The given values (known keys) and the unknown keys of an object of options. */
function sortKeys(options) {
  const given = {};
  const unknown = [];
  for (const [key, value] of Object.entries(options)) {
    if (KEYS.includes(key)) given[key] = value;
    else unknown.push(unknownKey(key));
  }
  return { given, unknown: unknown.sort((a, b) => (a.key < b.key ? -1 : 1)) };
}

/**
 * readSettings and the facts the print needs: { settings, path, state, installs }.
 * state is set where a later line reads it: cc 'hook' (env alone; the file is read for the id when there is a problem),
 * 'values' (one install, its values read), 'two' (two or more enabled installs, `installs` of them, no values read) and
 * 'bad' (the settings file is there and is not JSON, or no JSON object); dsh 'missing' (no file). Every other case leaves it
 * undefined, and the print's first line is then the plain one.
 */
function load({ harness, env = process.env, settingsFile, root } = {}) {
  if (harness !== 'cc' && harness !== 'dsh') throw new TypeError(`settings.mjs: harness is 'cc' or 'dsh', not ${shown(harness)}`);
  let given = {};
  let extra = [];
  let pluginId;
  let path;
  let state;
  let installs = 0;
  const early = []; // problems of the file or the install, which come before the problems of a value
  // A hook's call passes no root and no settingsFile: its plugin root is env's CLAUDE_PLUGIN_ROOT. A root passed stands before it.
  const planRoot = root ?? (harness === 'cc' && settingsFile === undefined && env.CLAUDE_PLUGIN_ROOT ? env.CLAUDE_PLUGIN_ROOT : undefined);

  if (harness === 'dsh') {
    path = settingsFile || dshFilePath(env);
    const read = readJsonFile(path);
    const where = dshWhere(settingsFile, env);
    if ('missing' in read) state = 'missing';
    else if ('error' in read) early.push(fileProblem(path, read.error, ', so the defaults act', where, read.utf16));
    else if (!isObject(read.json)) early.push(fileProblem(path, 'is not a JSON object', ', so the defaults act', where));
    else ({ given, unknown: extra } = sortKeys(read.json));
  } else if (settingsFile !== undefined) {
    path = settingsFile;
    const read = readJsonFile(path);
    let install = {};
    // A file that is there and is not JSON, or no JSON object, gives no id and no value, and one problem (a file not there gives none).
    if ('error' in read) {
      state = 'bad';
      early.push(fileProblem(path, read.error, '', path, read.utf16));
    } else if ('json' in read && !isObject(read.json)) {
      state = 'bad';
      early.push(fileProblem(path, 'is not a JSON object', '', path));
    } else if ('json' in read) install = findInstall(read.json);
    if (install.two) {
      state = 'two';
      const names = install.two;
      installs = names.length;
      early.push({
        key: 'enabledPlugins',
        what: `${names.length === 2 ? 'two' : names.length} installs of ${PLUGIN_NAME} are enabled, ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`,
        fix: 'disable one: claude plugin disable <id>',
      });
    } else if (install.id) {
      state = 'values';
      pluginId = install.id;
      const options = isObject(read.json.pluginConfigs) && isObject(read.json.pluginConfigs[install.id]) ? read.json.pluginConfigs[install.id].options : undefined;
      if (isObject(options)) ({ given, unknown: extra } = sortKeys(options));
    }
  } else {
    state = 'hook';
    for (const [name, value] of Object.entries(env)) {
      if (!name.startsWith(OPTION_PREFIX) || name.length === OPTION_PREFIX.length) continue;
      const key = name.slice(OPTION_PREFIX.length).toLowerCase();
      if (KEYS.includes(key)) given[key] = value;
      else extra.push(unknownKey(key));
    }
    extra.sort((a, b) => (a.key < b.key ? -1 : 1));
  }

  const { types, marks, marksSet, found } = evaluate(given, harness, planRoot);
  const items = [...early, ...found, ...extra];
  if (state === 'hook' && items.length) {
    const read = readJsonFile(ccFilePath(env)); // a hook reads the file for the id of the fix line, and for no value
    const install = 'json' in read ? findInstall(read.json) : {};
    pluginId = install.id;
  }
  const usual = harness === 'dsh' ? dshFix(dshWhere(settingsFile, env)) : ccFix(pluginId);
  const problems = items.map((item) => ({ key: item.key, line: `${item.what}. Fix: ${item.fix ?? usual}` }));
  return { settings: { types, marks, marksSet, problems, pluginId }, path, state, installs };
}

/** The user's values, checked: see the head of this file. */
export function readSettings(options) {
  return load(options).settings;
}

// ---- the command ------------------------------------------------------------------------------------------------------

const USAGE = 'usage: node settings.mjs --print cc|dsh';

function printLines(harness) {
  const env = process.env;
  const { settings, path, state, installs } = harness === 'cc'
    ? load({ harness, env, settingsFile: ccFilePath(env), root: ROOT })
    : load({ harness, env });
  const lines = [];
  if (harness === 'cc') {
    if (state === 'values') lines.push(`agent-swarm settings of ${settings.pluginId} in ${path} (a --settings file and managed settings are not read)`);
    else if (state === 'two') lines.push(`agent-swarm settings: ${installs === 2 ? 'two' : installs} installs enabled in ${path}; the defaults are shown`);
    else if (state === 'bad') lines.push(`agent-swarm settings: ${path} cannot be used; the defaults are shown`);
    else lines.push(`agent-swarm settings: no enabled install in ${path}; the defaults are shown`);
  } else if (state === 'missing') lines.push(`agent-swarm settings: no file at ${path}; the defaults are shown`);
  else lines.push(`agent-swarm settings in ${path}`);

  for (const type of TYPES) {
    const t = settings.types[type];
    let model = t.provider ? `${t.provider}/${t.model}` : t.model;
    if (!t.modelSet && t.model === 'inherit') model = harness === 'cc' ? "main's model" : "the session's model";
    const effort = t.effort === 'none' ? 'none (set; no reasoning_effort)' : `${t.effort} (${t.effortSet ? 'set' : 'default'})`;
    lines.push(`${type}: model ${model} (${t.modelSet ? 'set' : 'default'}), effort ${effort}`);
  }
  const m = settings.marks;
  const s = settings.marksSet;
  const kind = (mark) => (s[mark] ? 'set' : 'default');
  lines.push(`marks: check ${m.thinkMs / MIN} (${kind('thinkMs')}), close ${m.closeMs / MIN} (${kind('closeMs')}), overdue ${m.overdueMs / MIN} (${kind('overdueMs')}) minutes`);
  for (const p of settings.problems) lines.push(`problem: ${p.line}`);
  return { lines, failed: settings.problems.length > 0 };
}

function main(args) {
  if (args.length !== 2 || args[0] !== '--print' || (args[1] !== 'cc' && args[1] !== 'dsh')) {
    process.stderr.write(`settings.mjs: ${args.length ? `cannot use ${args.join(' ')}; ` : ''}${USAGE}\n`);
    process.exitCode = 1;
    return;
  }
  const { lines, failed } = printLines(args[1]);
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exitCode = failed ? 1 : 0;
}

/** True when node started this file as its script (import.meta.main where node has it, else the path of argv[1]). */
function startedAsScript() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return process.argv[1] !== undefined && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (startedAsScript()) main(process.argv.slice(2));
