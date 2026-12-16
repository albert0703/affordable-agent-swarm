// Tests for ../settings.mjs, the settings reader (piece UA of the settings design, «The cut», row UA; spec R18, M25, O15).
//
// The public surface the tests call, as the dispatch quotes it from the settings design section (2), :141-152:
//   KEYS             the 17 keys, in the order of the table of (1)
//   DEFAULTS         the table's last column of (2), frozen
//   readSettings({ harness: 'cc' | 'dsh', env = process.env, settingsFile, root })
//                    -> { types: { <type>: { model, provider, effort, modelSet, effortSet } }, marks: { thinkMs, closeMs, overdueMs },
//                         marksSet, problems: [{ key, line }], pluginId }
//   node settings.mjs --print cc|dsh      its lines stand at :148-152; exit 1 when there is a problem.
// The spec's texts (the `<what>` words of (3), the print lines) are written out below as literals, word for word; a test never
// builds an expected text with the code it checks.
//
// Where the module comes from: `../settings.mjs`, or the file `SETTINGS_MJS` names (a copy of the module with one check, one
// default or one line changed). The `--print` tests copy the module into a plugin root of their own (`<tmp>/plugin/skills/
// agent-swarm/scripts/settings.mjs`, `<tmp>/plugin/hooks/hooks.json`), so the module never reads this repository's files.
//
// What the tests read and write: temp folders only. At the top of this file HOME and USERPROFILE of the process point at a temp
// folder, and every `CLAUDE_*` and `AGENT_SWARM_*` variable is deleted, so that a reader that ignores its `env` argument or
// falls back to `~` meets an empty folder: no test reads the user's own `~/.claude/settings.json` or `%USERPROFILE%/.agent-swarm/`.
// The values of a run come through `env` (`CLAUDE_PLUGIN_OPTION_<KEY>`, `CLAUDE_CONFIG_DIR`, `AGENT_SWARM_SETTINGS`), `settingsFile`
// and `root`.
//
// Choices the spec leaves open, which the tests take in both readings (each is listed in the RETURN of the test writer):
//   - `problems[].line` is `<what>. Fix: <fix>`, with or without the prefix `agent-swarm settings: `;
//   - `marksSet` is a boolean or an object of booleans: the tests ask only whether some mark is set;
//   - for a DSH value `<provider>/<model>` the tests want `provider` and a `model` that is `<model>` or the whole value;
//   - an unknown `CLAUDE_PLUGIN_OPTION_` name is named in `key` and `line` by its suffix in either case or by its whole name.
// Line references: `:NNN` in a test's name are lines of the settings design as the first pass read it (418 lines, 00F4B81E); `block :NNN`
// are lines of the block "As built by row UA" in the 433-line form (2042B2AA), section (2), :153-167. The block decides some of the
// choices above (the line without a prefix, `marksSet` as three booleans, `provider` and `model` of a provider value): the tests of the
// first pass keep both readings, the tests at the end of this file (ids Wa to Wi and Wx, pass 2) hold the block's.
// Pass 3 (ids Y, at the end of the file) holds the rulings U1, U2, U3 (a to d) and U5 of the fix round section U; they change what
// the block :158-:161 and the reader's lines say for: a hook call's root (U1), a mark that rounds to 0 ms (U2), the holds-an-effort
// line (U3a, Wx16), a UTF-16LE DSH file (U3b), a Claude Code settings.json that is not JSON (U3c, Wx12) and the DSH fix of a run with
// no USERPROFILE (U3d).
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/); one file: node --test scripts/tests/settings.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import nodeFs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dshHits } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = process.env.SETTINGS_MJS ? resolve(process.env.SETTINGS_MJS) : join(HERE, '..', 'settings.mjs');

// ---- temp folders and the process's own environment -------------------------------------------------------------------------

const TMP = realpathSync.native(tmpdir());
const temps = [];
function mk(tag) {
  const d = mkdtempSync(join(TMP, `ua-settings-${tag}-`));
  temps.push(d);
  return d;
}
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
  for (const d of temps) assert.equal(existsSync(d), false, `the temp folder ${d} is gone`);
});

const HOME = mk('home'); // the `~` of every run: empty
for (const name of Object.keys(process.env)) if (/^(CLAUDE_|AGENT_SWARM)/i.test(name)) delete process.env[name];
process.env.USERPROFILE = HOME;
process.env.HOME = HOME;

function put(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const once = (fn) => {
  let p;
  return () => (p ??= Promise.resolve().then(fn));
};
async function withHome(dir, fn) {
  const before = { u: process.env.USERPROFILE, h: process.env.HOME };
  process.env.USERPROFILE = dir;
  process.env.HOME = dir;
  try {
    return await fn();
  } finally {
    process.env.USERPROFILE = before.u;
    process.env.HOME = before.h;
  }
}

// ---- the module -----------------------------------------------------------------------------------------------------------

let loaded;
async function api() {
  assert.ok(existsSync(MODULE), `${MODULE} is not there: scripts/settings.mjs is not written (the settings design)`);
  loaded ??= await import(pathToFileURL(MODULE).href);
  return loaded;
}
async function read(opts) {
  const { readSettings } = await api();
  return await readSettings(opts);
}

// ---- the spec's words -----------------------------------------------------------------------------------------------------

const KEYS17 = [
  'designer_model', 'lead_model', 'investigator_model', 'implementer_model', 'test_writer_model', 'reviewer_model', 'helper_model',
  'designer_effort', 'lead_effort', 'investigator_effort', 'implementer_effort', 'test_writer_effort', 'reviewer_effort',
  'helper_effort', 'check_minutes', 'close_minutes', 'overdue_minutes',
];
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const MODEL_DEFAULT = { lead: 'opus', investigator: 'opus', reviewer: 'opus', implementer: 'sonnet', 'test-writer': 'sonnet', helper: 'sonnet' };
const MINUTE = 60000;
const DEFAULT_MARKS = { thinkMs: 30 * MINUTE, closeMs: 60 * MINUTE, overdueMs: 70 * MINUTE };
const DEFAULTS_TEXT = 'check 30, close 60, overdue 70 minutes';
const keyOf = (type, field) => `${type.replace('-', '_')}_${field}`;
const splitKey = (key) => {
  const field = key.endsWith('_model') ? 'model' : 'effort';
  return { type: key.slice(0, -(field.length + 1)).replace('_', '-'), field };
};
const FIX_DSH_DEFAULT = 'edit %USERPROFILE%\\.agent-swarm\\settings.json; see TUNING.md';
const fixDsh = (path) => (path ? `edit ${path}; see TUNING.md` : FIX_DSH_DEFAULT);
const fixCc = (id) => (id ? `claude plugin configure ${id} --values-stdin, or /plugin configure agent-swarm; see TUNING.md` : '/plugin configure agent-swarm; see TUNING.md');
const FIX_UNKNOWN = 'remove it, or use a key of TUNING.md';

const whatModel = (key, value, harness) =>
  `${key} = "${value}" is not opus, sonnet, haiku or fable` + (harness === 'dsh' ? ', or a <provider>/<model> that list_subagent_models prints' : '');
const whatEffort = (key, value, harness) =>
  `${key} = "${value}" is not low, medium, high, ` + (harness === 'dsh' ? 'xhigh, max or none' : 'xhigh or max');
const whatNotNumber = (key, value) => `${key} = "${value}" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`;
const whatOrder = (c, cl, o) => `check_minutes ${c}, close_minutes ${cl} and overdue_minutes ${o} do not increase, so the timer uses ${DEFAULTS_TEXT}`;
const whatBoundCc = (n, bound, root) =>
  `overdue_minutes = ${n} is past ${bound}, the most the timer-start row of ${join(root, 'hooks', 'hooks.json')} holds (its timeout less 5 minutes), so the timer uses ${DEFAULTS_TEXT}`;
const whatBoundDsh = (n) =>
  `overdue_minutes = ${n} is past 35791, the most the DSH timer holds (2147483647 ms), so the timer uses ${DEFAULTS_TEXT}`;
const whatUnknown = (name) => `${name} is no key of agent-swarm`;
const whatTwo = (a, b) => `two installs of agent-swarm are enabled, ${a} and ${b}`;
const whatProviderEffort = (key, value) => {
  const [model, effort] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)];
  const { type } = splitKey(key);
  return `${key} = "${value}" holds an effort: put ${model} in ${key} and ${effort} in ${keyOf(type, 'effort')}`;
};
const whatNotJson = (path, text) => {
  let message;
  try {
    JSON.parse(text);
  } catch (e) {
    message = e.message;
  }
  assert.ok(message, 'the fixture text is not JSON');
  return `${path} is not JSON (${message}), so the defaults act`;
};

// ---- fixtures -------------------------------------------------------------------------------------------------------------

/** A folder that holds `settings.json`: `content` an object (JSON), a string (raw text) or null (no file). */
function cfgDir(content) {
  const d = mk('cfg');
  if (content !== null) put(join(d, 'settings.json'), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return d;
}
const cfgFile = (d) => join(d, 'settings.json');
/** The user's `settings.json` as Claude Code keeps it: `on` ids enabled, `off` ids disabled, `configs` id -> options. */
const plug = ({ on = [], off = [], configs = {} } = {}) => ({
  enabledPlugins: { ...Object.fromEntries(on.map((id) => [id, true])), ...Object.fromEntries(off.map((id) => [id, false])) },
  pluginConfigs: Object.fromEntries(Object.entries(configs).map(([id, options]) => [id, { options }])),
});
const X_CFG = once(() => cfgDir(plug({ on: ['agent-swarm@x'] })));

/** hooks.json of a plugin root: the `timer-start` row has `timeout` seconds, the other rows 20 (the form of the hooks design shared part 3). */
function hooksJson(timerStartTimeout) {
  const row = (arg, extra = {}) => ({ type: 'command', command: `node "\${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm/scripts/cc-hook.mjs" ${arg}`, timeout: 20, ...extra });
  return {
    hooks: {
      SessionStart: [{ hooks: [row('map')] }],
      PreToolUse: [{ matcher: 'Agent', hooks: [row('agent-type')] }],
      PostToolUse: [{ hooks: [row('timer')] }],
      SubagentStart: [{ hooks: [row('called-files.mjs'), row('timer-start', { async: true, asyncRewake: true, timeout: timerStartTimeout })] }],
      SubagentStop: [{ hooks: [row('timer-stop')] }],
    },
  };
}
function rootDir(timeoutSec = 86400) {
  const r = mk('root');
  put(join(r, 'hooks', 'hooks.json'), JSON.stringify(hooksJson(timeoutSec), null, 2));
  return r;
}
/** A plugin root that also holds a copy of the module, for the `--print` runs. */
const PLUGIN = once(() => {
  assert.ok(existsSync(MODULE), `${MODULE} is not there: scripts/settings.mjs is not written (the settings design)`);
  const r = rootDir(86400);
  const script = join(r, 'skills', 'agent-swarm', 'scripts', 'settings.mjs');
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(MODULE, script);
  return { root: r, script };
});

/** A DSH settings file in a temp folder. */
function dshFile(content) {
  const d = mk('dsh');
  const f = join(d, 'settings.json');
  if (content !== null) put(f, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return f;
}

const optEnv = (options) => Object.fromEntries(Object.entries(options).map(([k, v]) => [`CLAUDE_PLUGIN_OPTION_${k.toUpperCase()}`, v]));
/** A Claude Code hook's call: the options in `env`, no `settingsFile`. */
async function hook(options = {}, { cfg, root, env = {} } = {}) {
  return read({ harness: 'cc', env: { USERPROFILE: HOME, HOME, ...optEnv(options), CLAUDE_CONFIG_DIR: cfg ?? (await X_CFG()), ...env }, root });
}
/** The doctor's and the print's call: `settingsFile`. */
async function fromFile(cfg, { root, env = {} } = {}) {
  return read({ harness: 'cc', env: { USERPROFILE: HOME, HOME, ...env }, settingsFile: cfgFile(cfg), root });
}
/** The DSH call: the file named by `AGENT_SWARM_SETTINGS`. */
async function dsh(file, { env = {}, root } = {}) {
  return read({ harness: 'dsh', env: { USERPROFILE: HOME, HOME, AGENT_SWARM_SETTINGS: file, ...env }, root });
}
const baseline = once(() => hook({}));

// ---- checks -----------------------------------------------------------------------------------------------------------------

const marksSetAny = (r) => (r.marksSet !== null && typeof r.marksSet === 'object' ? Object.values(r.marksSet).some(Boolean) : Boolean(r.marksSet));
const lineOf = (what, fix) => [`${what}. Fix: ${fix}`, `agent-swarm settings: ${what}. Fix: ${fix}`];
/** One problem, with its `<what>` and `<fix>` word for word. `key` undefined: the key is not asserted. A Claude Code line holds no DSH name (spec B15). */
function expectProblem(r, { key, what, fix, harness }) {
  assert.equal(r.problems.length, 1, `one problem, got ${JSON.stringify(r.problems)}`);
  const p = r.problems[0];
  if (key !== undefined) assert.equal(p.key, key);
  assert.ok(lineOf(what, fix).includes(p.line), `the line is\n  ${p.line}\nwanted\n  ${lineOf(what, fix)[0]}`);
  if (harness === 'cc') assert.deepEqual(dshHits(p.line), [], `no DSH name in a Claude Code line: ${p.line}`);
}
function expectDefaultTypes(r, except = []) {
  for (const t of TYPES) {
    if (except.includes(t)) continue;
    assert.equal(r.types[t].modelSet, false, `${t} model is the default`);
    assert.equal(r.types[t].effortSet, false, `${t} effort is the default`);
    assert.equal(r.types[t].effort, 'xhigh');
    if (t !== 'designer') assert.equal(r.types[t].model, MODEL_DEFAULT[t]);
  }
}
const expectDefaultMarks = (r) => {
  assert.deepEqual(r.marks, DEFAULT_MARKS);
  assert.equal(marksSetAny(r), false, 'no mark is set');
};

// ---- K: KEYS and DEFAULTS (:96-114, :122-131, :141-142) ----------------------------------------------------------------------

test('K1 KEYS is the 17 keys in the order of the table of (1) (:96-114, :142)', async () => {
  const { KEYS } = await api();
  assert.deepEqual([...KEYS], KEYS17);
});

test('K2 DEFAULTS is frozen (:142)', async () => {
  const { DEFAULTS } = await api();
  assert.equal(Object.isFrozen(DEFAULTS), true);
  assert.throws(() => {
    DEFAULTS.lead_model = 'haiku';
  }, TypeError);
});

const DEFAULTS_ROWS = {
  designer_model: 'inherit', lead_model: 'opus', investigator_model: 'opus', implementer_model: 'sonnet', test_writer_model: 'sonnet',
  reviewer_model: 'opus', helper_model: 'sonnet', designer_effort: 'xhigh', lead_effort: 'xhigh', investigator_effort: 'xhigh',
  implementer_effort: 'xhigh', test_writer_effort: 'xhigh', reviewer_effort: 'xhigh', helper_effort: 'xhigh',
  check_minutes: 30, close_minutes: 60, overdue_minutes: 70,
};
for (const key of KEYS17) {
  test(`K3 DEFAULTS.${key} is ${DEFAULTS_ROWS[key]} (:122-131; the shape of DEFAULTS is read as an object keyed by KEYS)`, async () => {
    const { DEFAULTS } = await api();
    if (typeof DEFAULTS_ROWS[key] === 'number') assert.equal(Number(DEFAULTS[key]), DEFAULTS_ROWS[key]);
    else assert.equal(DEFAULTS[key], DEFAULTS_ROWS[key]);
  });
}

// ---- N: no value, the shape of a result (:143, «The cut», row UA, first case) -------------------------------------------------------

test('N1 no option in env -> no problem, no id, the seven types and the marks as the shape of (2) (:143)', async () => {
  const r = await hook({});
  assert.deepEqual(r.problems, []);
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(Object.keys(r.types).sort(), [...TYPES].sort());
  for (const t of TYPES) {
    const v = r.types[t];
    if (t !== 'designer') assert.equal(typeof v.model, 'string', `${t}.model`);
    assert.equal(typeof v.effort, 'string', `${t}.effort`);
    assert.equal(typeof v.modelSet, 'boolean', `${t}.modelSet`);
    assert.equal(typeof v.effortSet, 'boolean', `${t}.effortSet`);
    assert.equal(v.provider, undefined, `${t}.provider`);
  }
  for (const m of ['thinkMs', 'closeMs', 'overdueMs']) assert.equal(typeof r.marks[m], 'number', m);
  assert.ok('marksSet' in r, 'marksSet is a field of the result');
});

for (const t of TYPES) {
  test(`N2 default of ${t}: ${t === 'designer' ? 'model not set' : `model ${MODEL_DEFAULT[t]}`}, effort xhigh, neither set (:124-127)`, async () => {
    const r = await hook({});
    assert.equal(r.types[t].modelSet, false);
    assert.equal(r.types[t].effortSet, false);
    assert.equal(r.types[t].effort, 'xhigh');
    if (t !== 'designer') assert.equal(r.types[t].model, MODEL_DEFAULT[t]);
  });
}
for (const [name, ms] of [['thinkMs', 30], ['closeMs', 60], ['overdueMs', 70]]) {
  test(`N3 default of ${name} is ${ms} minutes, in ms (:128-130, :138)`, async () => {
    const r = await hook({});
    assert.equal(r.marks[name], ms * MINUTE);
    assert.equal(marksSetAny(r), false);
  });
}

// ---- V: the values of a model and an effort, Claude Code hook (:133, :135-137, :144) -------------------------------------------------

test('V1 CLAUDE_PLUGIN_OPTION_LEAD_MODEL=sonnet -> lead sonnet, modelSet, nothing else changes («The cut»)', async () => {
  const r = await hook({ lead_model: 'sonnet' });
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.types.lead.effortSet, false);
  assert.deepEqual(r.problems, []);
  expectDefaultTypes(r, ['lead']);
  expectDefaultMarks(r);
});

for (const key of KEYS17.slice(0, 14)) {
  const { type, field } = splitKey(key);
  test(`V2 ${key} set alone changes only ${type}'s ${field} and its flag (:137, :143-144)`, async () => {
    const value = field === 'model' ? 'haiku' : 'low';
    const r = await hook({ [key]: value });
    const base = await baseline();
    assert.equal(r.types[type][field], value);
    assert.equal(r.types[type][`${field}Set`], true);
    const other = field === 'model' ? 'effort' : 'model';
    assert.equal(r.types[type][other], base.types[type][other]);
    assert.equal(r.types[type][`${other}Set`], false);
    for (const t of TYPES) if (t !== type) assert.deepEqual(r.types[t], base.types[t], `${t} is as the default`);
    assert.deepEqual(r.marks, base.marks);
    assert.deepEqual(r.problems, []);
  });
}

for (const [key, field, value] of [['lead_model', 'model', ''], ['lead_effort', 'effort', ''], ['designer_model', 'model', '']]) {
  test(`V3 ${key}="" is an unset key: the default, not set, no problem (:135)`, async () => {
    const r = await hook({ [key]: value });
    const base = await baseline();
    const { type } = splitKey(key);
    assert.deepEqual(r.types[type], base.types[type]);
    assert.equal(r.types[type][`${field}Set`], false);
    assert.deepEqual(r.problems, []);
  });
}

for (const [given, want] of [['Sonnet', 'sonnet'], ['SONNET', 'sonnet'], ['  sonnet  ', 'sonnet'], ['\thaiku\n', 'haiku'], [' Opus ', 'opus'], ['FaBle', 'fable']]) {
  test(`V4 lead_model ${JSON.stringify(given)} is trimmed and lowercased -> ${want}, set, no problem (:133)`, async () => {
    const r = await hook({ lead_model: given });
    assert.equal(r.types.lead.model, want);
    assert.equal(r.types.lead.modelSet, true);
    assert.deepEqual(r.problems, []);
  });
}
for (const [given, want] of [['HIGH', 'high'], [' low ', 'low'], ['XHigh', 'xhigh'], ['\tMax\n', 'max']]) {
  test(`V4 helper_effort ${JSON.stringify(given)} is trimmed and lowercased -> ${want}, set, no problem (:133)`, async () => {
    const r = await hook({ helper_effort: given });
    assert.equal(r.types.helper.effort, want);
    assert.equal(r.types.helper.effortSet, true);
    assert.deepEqual(r.problems, []);
  });
}

for (const m of ['opus', 'sonnet', 'haiku', 'fable']) {
  test(`V5 the model ${m} is in the list of Claude Code (:124)`, async () => {
    const r = await hook({ reviewer_model: m });
    assert.equal(r.types.reviewer.model, m);
    assert.equal(r.types.reviewer.modelSet, true);
    assert.deepEqual(r.problems, []);
  });
}
for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) {
  test(`V5 the effort ${e} is in the list of Claude Code (:127)`, async () => {
    const r = await hook({ implementer_effort: e });
    assert.equal(r.types.implementer.effort, e);
    assert.equal(r.types.implementer.effortSet, true);
    assert.deepEqual(r.problems, []);
  });
}

test('V6 lead_model=gpt-4 -> default, a problem with key lead_model, pluginId from the temp CLAUDE_CONFIG_DIR that enables agent-swarm@x («The cut»; :216, :144)', async () => {
  const r = await hook({ lead_model: 'gpt-4' });
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.pluginId, 'agent-swarm@x');
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('V6 the same file with no problem -> pluginId undefined: no file read (review N3; «The cut»; :144)', async () => {
  const r = await hook({ lead_model: 'sonnet' });
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems, []);
});

for (const bad of ['gpt-4', 'sonnet4', 'claude-sonnet-5-5', 'inherit', 'opusx', 'xopus', 'sonnet-4']) {
  test(`V7 the model ${JSON.stringify(bad)} is not in the list: the default stays, one problem on the key (:133, :216)`, async () => {
    const r = await hook({ investigator_model: bad });
    assert.equal(r.types.investigator.model, 'opus');
    assert.equal(r.types.investigator.modelSet, false);
    expectProblem(r, { key: 'investigator_model', what: whatModel('investigator_model', bad, 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}
for (const bad of ['huge', 'none', 'extra-high', 'maxx', 'highh', 'xhigh1']) {
  test(`V8 the effort ${JSON.stringify(bad)} is not in the list of Claude Code${bad === 'none' ? ' (none is DSH only)' : ''}: the default stays, one problem on the key (:133, :219)`, async () => {
    const r = await hook({ test_writer_effort: bad });
    assert.equal(r.types['test-writer'].effort, 'xhigh');
    assert.equal(r.types['test-writer'].effortSet, false);
    expectProblem(r, { key: 'test_writer_effort', what: whatEffort('test_writer_effort', bad, 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}

test('V9 a model that is bad after trimming and lowercasing stays a problem: " GPT-4 " (:133)', async () => {
  const r = await hook({ lead_model: ' GPT-4 ' });
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'lead_model');
});

test('V10 a <provider>/<model> value is a problem in Claude Code (:133, :217)', async () => {
  const r = await hook({ lead_model: 'claude-plan/sonnet' });
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.lead.provider, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'claude-plan/sonnet', 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('V11 effort none in Claude Code -> a problem; the effort keeps its default («The cut»; :133, :219)', async () => {
  const r = await hook({ lead_effort: 'none' });
  assert.equal(r.types.lead.effort, 'xhigh');
  assert.equal(r.types.lead.effortSet, false);
  expectProblem(r, { key: 'lead_effort', what: whatEffort('lead_effort', 'none', 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('V12 a problem on one key leaves the other keys as they are set, also the same type\'s other field (:136)', async () => {
  const r = await hook({ lead_model: 'gpt-4', lead_effort: 'low', helper_model: 'haiku', reviewer_effort: 'max', close_minutes: '45' });
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.lead.effort, 'low');
  assert.equal(r.types.lead.effortSet, true);
  assert.equal(r.types.helper.model, 'haiku');
  assert.equal(r.types.helper.modelSet, true);
  assert.equal(r.types.reviewer.effort, 'max');
  assert.equal(r.marks.closeMs, 45 * MINUTE);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'lead_model');
});

test('V13 a bad effort leaves the same type\'s set model (:136)', async () => {
  const r = await hook({ lead_model: 'sonnet', lead_effort: 'huge' });
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.types.lead.effort, 'xhigh');
  assert.equal(r.types.lead.effortSet, false);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'lead_effort');
});

test('V14 two bad values give two problems, one per key (:136)', async () => {
  const r = await hook({ lead_model: 'gpt-4', helper_effort: 'huge' });
  assert.deepEqual(r.problems.map((p) => p.key).sort(), ['helper_effort', 'lead_model']);
});

test('V15 the defaults of an effort and a model hold for a key set to its own default value: set stays true (:127, :143)', async () => {
  const r = await hook({ lead_model: 'opus', lead_effort: 'xhigh' });
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.types.lead.effortSet, true);
});

// ---- M: the marks (:134, :136, :138; «The cut») ------------------------------------------------------------------------------

test('M1 CHECK_MINUTES=0.5 -> thinkMs 30000 (":0.5 is 30 s"; :134; «The cut»)', async () => {
  const r = await hook({ check_minutes: '0.5' });
  assert.equal(r.marks.thinkMs, 30000);
  assert.equal(r.marks.closeMs, 60 * MINUTE);
  assert.equal(r.marks.overdueMs, 70 * MINUTE);
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), true);
});

for (const [key, value, field, ms] of [['check_minutes', '29', 'thinkMs', 29 * MINUTE], ['close_minutes', '45', 'closeMs', 45 * MINUTE], ['overdue_minutes', '100', 'overdueMs', 100 * MINUTE], ['check_minutes', '1.5', 'thinkMs', 90000]]) {
  test(`M2 ${key}=${value} alone -> ${field} ${ms}, the other two marks default, marksSet (:138)`, async () => {
    const r = await hook({ [key]: value });
    assert.equal(r.marks[field], ms);
    for (const f of ['thinkMs', 'closeMs', 'overdueMs']) if (f !== field) assert.equal(r.marks[f], DEFAULT_MARKS[f], f);
    assert.deepEqual(r.problems, []);
    assert.equal(marksSetAny(r), true);
  });
}

test('M3 the three marks 10, 20, 30 -> 600000, 1200000, 1800000 ms (:134, :138)', async () => {
  const r = await hook({ check_minutes: '10', close_minutes: '20', overdue_minutes: '30' });
  assert.deepEqual(r.marks, { thinkMs: 10 * MINUTE, closeMs: 20 * MINUTE, overdueMs: 30 * MINUTE });
  assert.deepEqual(r.problems, []);
});

test('M4 a mark is trimmed: " 40 " -> 40 minutes (:134)', async () => {
  const r = await hook({ check_minutes: ' 40 ' });
  assert.equal(r.marks.thinkMs, 40 * MINUTE);
  assert.deepEqual(r.problems, []);
});

test('M5 CHECK_MINUTES="" -> 30 minutes, no problem: what a hook gets after `configure` with "" (:135; «The cut»)', async () => {
  const r = await hook({ check_minutes: '' });
  assert.equal(r.marks.thinkMs, 30 * MINUTE);
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), false);
});

test('M6 CHECK_MINUTES="" with CLOSE_MINUTES=45 -> check 30 (default), close 45; "" does not spoil the others (:135)', async () => {
  const r = await hook({ check_minutes: '', close_minutes: '45' });
  assert.deepEqual(r.marks, { thinkMs: 30 * MINUTE, closeMs: 45 * MINUTE, overdueMs: 70 * MINUTE });
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), true);
});

for (const bad of ['ten', '-5', '0', '12abc', 'NaN', '1,5', 'one']) {
  test(`M7 CLOSE_MINUTES=${JSON.stringify(bad)} is no number above 0 -> the three marks default, one problem on close_minutes (:134, :136, :223)`, async () => {
    const r = await hook({ close_minutes: bad });
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumber('close_minutes', bad), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}

test('M8 a bad mark takes the other two marks back to their defaults, though they are good: CHECK 10, CLOSE ten, OVERDUE 100 (:136)', async () => {
  const r = await hook({ check_minutes: '10', close_minutes: 'ten', overdue_minutes: '100' });
  expectDefaultMarks(r);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'close_minutes');
});

for (const key of ['check_minutes', 'overdue_minutes']) {
  test(`M9 ${key}="-5" names ${key} in the problem (:223)`, async () => {
    const r = await hook({ [key]: '-5' });
    expectDefaultMarks(r);
    expectProblem(r, { key, what: whatNotNumber(key, '-5'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}

test('M10 the problem line of a mark with the id of the enabled install, word for word (the hooks design row HD; :223, :210)', async () => {
  const r = await hook({ close_minutes: 'ten' });
  assert.equal(
    r.problems[0].line.replace(/^agent-swarm settings: /, ''),
    'close_minutes = "ten" is not a number of minutes above 0, so the timer uses check 30, close 60, overdue 70 minutes. Fix: claude plugin configure agent-swarm@x --values-stdin, or /plugin configure agent-swarm; see TUNING.md',
  );
});

test('M11 CHECK_MINUTES=40, CLOSE_MINUTES=30 -> the three marks default, one problem, its <what> word for word («The cut»; :224)', async () => {
  const r = await hook({ check_minutes: '40', close_minutes: '30' });
  expectDefaultMarks(r);
  expectProblem(r, { what: whatOrder(40, 30, 70), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

for (const [name, options, c, cl, o] of [
  ['check equals close (CHECK 60, close default 60)', { check_minutes: '60' }, 60, 60, 70],
  ['close equals overdue (CLOSE 70, overdue default 70)', { close_minutes: '70' }, 30, 70, 70],
  ['check above close (CHECK 65, close default 60)', { check_minutes: '65' }, 65, 60, 70],
  ['overdue below close (OVERDUE 50, close default 60)', { overdue_minutes: '50' }, 30, 60, 50],
  ['check equals close, both set (20, 20, 90)', { check_minutes: '20', close_minutes: '20', overdue_minutes: '90' }, 20, 20, 90],
  ['all three equal (10, 10, 10)', { check_minutes: '10', close_minutes: '10', overdue_minutes: '10' }, 10, 10, 10],
]) {
  test(`M12 marks that do not increase: ${name} -> defaults, one problem with the three as they act (:134, :224)`, async () => {
    const r = await hook(options);
    expectDefaultMarks(r);
    expectProblem(r, { what: whatOrder(c, cl, o), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}

test('M13 a mark in a problem is written as String(n): CHECK 40.50, CLOSE 30.0 -> "check_minutes 40.5, close_minutes 30" (:211, :224)', async () => {
  const r = await hook({ check_minutes: '40.50', close_minutes: '30.0' });
  expectProblem(r, { what: whatOrder(40.5, 30, 70), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('M14 fractions that increase are good: CHECK 0.25, CLOSE 0.5, OVERDUE 0.75 -> 15000, 30000, 45000 ms (:134)', async () => {
  const r = await hook({ check_minutes: '0.25', close_minutes: '0.5', overdue_minutes: '0.75' });
  assert.deepEqual(r.marks, { thinkMs: 15000, closeMs: 30000, overdueMs: 45000 });
  assert.deepEqual(r.problems, []);
});

test('M15 a mark that is a number in a file: the number 40 -> 40 minutes (DSH file) («The cut»; :134)', async () => {
  const r = await dsh(dshFile({ check_minutes: 40 }));
  assert.equal(r.marks.thinkMs, 40 * MINUTE);
  assert.deepEqual(r.problems, []);
});

test('M16 a mark that is a number in the settings file of Claude Code: close_minutes 45 -> 45 minutes (:134, :145)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { close_minutes: 45 } } }));
  const r = await fromFile(cfg);
  assert.equal(r.marks.closeMs, 45 * MINUTE);
  assert.deepEqual(r.problems, []);
});

test('M17 a mark that is a string in the settings file of Claude Code: "40" -> 40 minutes, "" -> default (:134, :145)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: '40', close_minutes: '' } } }));
  const r = await fromFile(cfg);
  assert.deepEqual(r.marks, { thinkMs: 40 * MINUTE, closeMs: 60 * MINUTE, overdueMs: 70 * MINUTE });
  assert.deepEqual(r.problems, []);
});

test('M18 a number in a file that is not above 0: close_minutes 0 and -5 (numbers) -> the three marks default, a problem on close_minutes (:134, :223)', async () => {
  for (const bad of [0, -5]) {
    const r = await dsh(dshFile({ check_minutes: 10, close_minutes: bad }));
    expectDefaultMarks(r);
    assert.equal(r.problems.length, 1);
    assert.equal(r.problems[0].key, 'close_minutes');
  }
});

// ---- B: the keeper's bound (:147, :225; «The cut») -----------------------------------------------------------------------------

test('B1 OVERDUE_MINUTES=2000 with a hooks.json whose timer-start timeout is 86400 -> defaults, one problem, word for word («The cut»; :225)', async () => {
  const root = rootDir(86400);
  const r = await hook({ overdue_minutes: '2000' }, { root });
  expectDefaultMarks(r);
  expectProblem(r, { key: 'overdue_minutes', what: whatBoundCc(2000, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('B2 the bound is the timeout less 300 s, in minutes: 1435 is good, 1436 is past (:147, :225)', async () => {
  const root = rootDir(86400);
  const good = await hook({ overdue_minutes: '1435' }, { root });
  assert.deepEqual(good.problems, []);
  assert.equal(good.marks.overdueMs, 1435 * MINUTE);
  const bad = await hook({ overdue_minutes: '1436' }, { root });
  expectDefaultMarks(bad);
  expectProblem(bad, { key: 'overdue_minutes', what: whatBoundCc(1436, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('B3 the bound comes from the timer-start row of the root\'s hooks.json, not a fixed number: timeout 3600 -> 55 (:147)', async () => {
  const root = rootDir(3600);
  const good = await hook({ check_minutes: '5', close_minutes: '10', overdue_minutes: '55' }, { root });
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.marks, { thinkMs: 5 * MINUTE, closeMs: 10 * MINUTE, overdueMs: 55 * MINUTE });
  const bad = await hook({ check_minutes: '5', close_minutes: '10', overdue_minutes: '56' }, { root });
  expectDefaultMarks(bad);
  expectProblem(bad, { key: 'overdue_minutes', what: whatBoundCc(56, 55, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('B4 the bound reads the file of the root it is given: two roots, two bounds (:147)', async () => {
  const a = rootDir(3600);
  const b = rootDir(7500); // (7500 - 300) / 60 = 120
  const opts = { check_minutes: '5', close_minutes: '10', overdue_minutes: '100' };
  const inA = await hook(opts, { root: a });
  assert.equal(inA.problems.length, 1, 'past 55 in root a');
  const inB = await hook(opts, { root: b });
  assert.deepEqual(inB.problems, []);
  assert.equal(inB.marks.overdueMs, 100 * MINUTE);
});

test('B5 the bound applies to the settings file too (the doctor, with settingsFile and root) (:145, :147, :225)', async () => {
  const root = rootDir(86400);
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { overdue_minutes: '2000' } } }));
  const r = await fromFile(cfg, { root });
  expectDefaultMarks(r);
  expectProblem(r, { key: 'overdue_minutes', what: whatBoundCc(2000, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('B6 a hook\'s call with no root and OVERDUE_MINUTES=2000 does not throw and gives a problems list of lines (:144, :147; whether it is a problem is not decided)', async () => {
  const r = await hook({ overdue_minutes: '2000' });
  assert.equal(Array.isArray(r.problems), true);
  assert.ok(r.problems.every((p) => typeof p.line === 'string'));
});

test('B7 with a root, marks set to the default values 30, 60, 70 are set and no problem (:147)', async () => {
  const root = rootDir(86400);
  const r = await hook({ check_minutes: '30', close_minutes: '60', overdue_minutes: '70' }, { root });
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), true);
});

test('B8 DSH: the bound is 2147483647 ms, not the hooks.json of a root: overdue 100 with a root of timeout 3600 is good (:147)', async () => {
  const root = rootDir(3600);
  const r = await dsh(dshFile({ check_minutes: 5, close_minutes: 10, overdue_minutes: 100 }), { root });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 100 * MINUTE);
});

test('B9 DSH: overdue_minutes 40000 is past 35791 -> defaults, one problem, word for word (:225, :231)', async () => {
  const file = dshFile({ overdue_minutes: 40000 });
  const r = await dsh(file);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'overdue_minutes', what: whatBoundDsh(40000), fix: fixDsh(file), harness: 'dsh' });
});

test('B10 DSH: 35791 is good, 35792 is past (2147483647 ms in whole minutes) (:147, :231)', async () => {
  const good = await dsh(dshFile({ overdue_minutes: '35791' }));
  assert.deepEqual(good.problems, []);
  assert.equal(good.marks.overdueMs, 35791 * MINUTE);
  const file = dshFile({ overdue_minutes: '35792' });
  const bad = await dsh(file);
  expectDefaultMarks(bad);
  expectProblem(bad, { key: 'overdue_minutes', what: whatBoundDsh(35792), fix: fixDsh(file), harness: 'dsh' });
});

// ---- U: unknown keys and names (:144-145, :226) --------------------------------------------------------------------------------

test('U1 an unknown CLAUDE_PLUGIN_OPTION_X in env is a problem and the known values still read («The cut»; :144, :226)', async () => {
  const r = await hook({ x: 'whatever', lead_model: 'sonnet' });
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.problems.length, 1);
  const p = r.problems[0];
  assert.match(p.key, /x$/i);
  assert.match(p.line, /x is no key of agent-swarm\. Fix: /i);
  assert.ok(p.line.endsWith(`Fix: ${FIX_UNKNOWN}`), p.line);
  assert.deepEqual(dshHits(p.line), []);
  assert.equal(r.pluginId, 'agent-swarm@x');
});

test('U2 CLAUDE_PLUGIN_OPTION_LEAD_MODLE names lead_modle: "lead_modle is no key of agent-swarm", fix "remove it, or use a key of TUNING.md" (:226)', async () => {
  const r = await hook({ lead_modle: 'sonnet' });
  assert.equal(r.problems.length, 1);
  const p = r.problems[0];
  assert.match(p.key, /lead_modle$/i);
  assert.match(p.line, /lead_modle is no key of agent-swarm\. Fix: /i);
  assert.ok(p.line.endsWith(`Fix: ${FIX_UNKNOWN}`), p.line);
  assert.equal(r.types.lead.modelSet, false, 'the misspelled key sets nothing');
});

test('U3 env names that are not CLAUDE_PLUGIN_OPTION_* are no problem: CLAUDE_PLUGIN_ROOT, CLAUDE_PLUGIN_DATA, CLAUDE_CONFIG_DIR, PATH (:144)', async () => {
  const r = await hook({}, { env: { CLAUDE_PLUGIN_ROOT: HOME, CLAUDE_PLUGIN_DATA: HOME, CLAUDE_PLUGIN_OPTIONS: 'x', PATH: 'x', CLAUDE_PLUGIN_OPTION: 'x' } });
  assert.deepEqual(r.problems, []);
});

test('U4 an unknown key in the settings file of Claude Code: "lead_modle is no key of agent-swarm", the known keys still read (:145, :226)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_modle: 'sonnet', helper_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.types.helper.model, 'haiku');
  expectProblem(r, { key: 'lead_modle', what: whatUnknown('lead_modle'), fix: FIX_UNKNOWN, harness: 'cc' });
});

test('U5 an unknown key in the DSH file: the same <what> and fix (:226)', async () => {
  const r = await dsh(dshFile({ lead_modle: 'sonnet', helper_model: 'haiku' }));
  assert.equal(r.types.helper.model, 'haiku');
  expectProblem(r, { key: 'lead_modle', what: whatUnknown('lead_modle'), fix: FIX_UNKNOWN, harness: 'dsh' });
});

// ---- H: the hook reads env, the file only for the id (:144; review N3) -------------------------------------------------------------

test('H1 with a problem and no CLAUDE_CONFIG_DIR, the id comes from ~/.claude/settings.json (:144)', async () => {
  const home = mk('home2');
  put(join(home, '.claude', 'settings.json'), JSON.stringify(plug({ on: ['agent-swarm@h'] })));
  const r = await withHome(home, () => read({ harness: 'cc', env: { USERPROFILE: home, HOME: home, ...optEnv({ lead_model: 'gpt-4' }) } }));
  assert.equal(r.pluginId, 'agent-swarm@h');
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc('agent-swarm@h'), harness: 'cc' });
});

test('H2 CLAUDE_CONFIG_DIR is the folder of settings.json when it is set; ~/.claude is not read then (:144)', async () => {
  const home = mk('home3');
  put(join(home, '.claude', 'settings.json'), JSON.stringify(plug({ on: ['agent-swarm@h'] })));
  const cfg = cfgDir(plug({ on: ['agent-swarm@c'] }));
  const r = await withHome(home, () => read({ harness: 'cc', env: { USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: cfg, ...optEnv({ lead_model: 'gpt-4' }) } }));
  assert.equal(r.pluginId, 'agent-swarm@c');
});

test('H3 a problem and no settings.json at all: no id, the fix names /plugin configure agent-swarm (:144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(null) });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc(undefined), harness: 'cc' });
});

test('H4 a problem and a settings.json that is not JSON: no id, the same fix (:144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir('{ not json') });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc(undefined), harness: 'cc' });
});

test('H5 a problem and no enabled install in the file (a --plugin-dir load, CLAUDE_PLUGIN_ROOT set): no id, the same fix (:92, :144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir({ enabledPlugins: { 'other@y': true } }), env: { CLAUDE_PLUGIN_ROOT: rootDir(86400) } });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc(undefined), harness: 'cc' });
});

test('H6 a problem and two installs enabled: no id, and the problem of the hook is the one it had (a hook does not see two installs) (:92, :144, :227)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await hook({ lead_model: 'gpt-4' }, { cfg });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc(undefined), harness: 'cc' });
});

test('H7 a problem and none enabled but one agent-swarm@ key under pluginConfigs: that key is the id (:92)', async () => {
  const cfg = cfgDir(plug({ configs: { 'agent-swarm@p': { lead_model: 'haiku' } } }));
  const r = await hook({ lead_model: 'gpt-4' }, { cfg });
  assert.equal(r.pluginId, 'agent-swarm@p');
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc('agent-swarm@p'), harness: 'cc' });
});

test('H8 a fork\'s marketplace name: agent-swarm@fork-mkt enabled -> its id in the fix (:92)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@fork-mkt'] }));
  const r = await hook({ lead_model: 'gpt-4' }, { cfg });
  assert.equal(r.pluginId, 'agent-swarm@fork-mkt');
  assert.ok(r.problems[0].line.includes('claude plugin configure agent-swarm@fork-mkt --values-stdin'), r.problems[0].line);
});

test('H9 a hook reads the values from env alone: options in the file are not read, with a problem elsewhere (:144, review N3)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'haiku', helper_effort: 'low', check_minutes: '10' } } }));
  const r = await hook({ close_minutes: 'ten' }, { cfg });
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.helper.effortSet, false);
  expectDefaultMarks(r);
});

test('H10 with no problem a hook reads no file: a settings.json that enables an install gives no id (:144, «The cut»)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'haiku' } } }));
  const r = await hook({ lead_model: 'sonnet', check_minutes: '10' }, { cfg });
  assert.equal(r.pluginId, undefined);
  assert.equal(r.types.lead.model, 'sonnet');
});

test('H11 env defaults to process.env: an option set there is read (:143)', async () => {
  process.env.CLAUDE_PLUGIN_OPTION_LEAD_MODEL = 'haiku';
  try {
    const r = await read({ harness: 'cc' });
    assert.equal(r.types.lead.model, 'haiku');
    assert.equal(r.types.lead.modelSet, true);
  } finally {
    delete process.env.CLAUDE_PLUGIN_OPTION_LEAD_MODEL;
  }
});

test('H12 the env argument is the one that is read: process.env\'s options are not (:143)', async () => {
  process.env.CLAUDE_PLUGIN_OPTION_LEAD_MODEL = 'haiku';
  try {
    const r = await hook({});
    assert.equal(r.types.lead.modelSet, false);
    assert.equal(r.types.lead.model, 'opus');
  } finally {
    delete process.env.CLAUDE_PLUGIN_OPTION_LEAD_MODEL;
  }
});

// ---- C: settingsFile (the doctor and --print cc; review N4; :92, :145) ------------------------------------------------------------

test('C1 a fork\'s id: agent-swarm@x enabled, pluginConfigs holds x and an old y -> x\'s values, pluginId agent-swarm@x («The cut»; :92, :145)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet', reviewer_effort: 'low' }, 'agent-swarm@y': { lead_model: 'haiku', helper_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.types.reviewer.effort, 'low');
  assert.equal(r.types.helper.modelSet, false, 'the old id y is not read');
  assert.deepEqual(r.problems, []);
});

test('C2 two installs enabled -> the problem of (3) and no values read, no id («The cut»; :145, :227)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'], configs: { 'agent-swarm@a': { lead_model: 'sonnet' }, 'agent-swarm@b': { helper_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectDefaultMarks(r);
  expectDefaultTypes(r);
  assert.equal(r.problems.length, 1);
  const p = r.problems[0];
  assert.ok(p.line.includes(`${whatTwo('agent-swarm@a', 'agent-swarm@b')}. Fix: disable one: claude plugin disable `), p.line);
  assert.deepEqual(dshHits(p.line), []);
});

test('C3 none enabled and one agent-swarm@ key under pluginConfigs -> that key\'s id and values («The cut»; :92)', async () => {
  const cfg = cfgDir(plug({ configs: { 'agent-swarm@p': { implementer_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@p');
  assert.equal(r.types.implementer.model, 'haiku');
  assert.deepEqual(r.problems, []);
});

test('C4 none enabled and no agent-swarm@ key -> no id, no values read, no problem («The cut»; :92)', async () => {
  const cfg = cfgDir({ enabledPlugins: { 'other@y': true }, pluginConfigs: { 'other@y': { options: { lead_model: 'haiku' } } } });
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems, []);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
});

test('C5 an install with enabledPlugins false is not enabled: x true and y false -> x (:92)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], off: ['agent-swarm@y'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' }, 'agent-swarm@y': { lead_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.equal(r.types.lead.model, 'sonnet');
  assert.deepEqual(r.problems, []);
});

test('C6 only a key that starts agent-swarm@ counts: other@agent-swarm-mkt enabled beside agent-swarm@x is no second install (:92)', async () => {
  const cfg = cfgDir(plug({ on: ['other@agent-swarm-mkt', 'agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.equal(r.types.lead.model, 'sonnet');
  assert.deepEqual(r.problems, []);
});

test('C7 another id is enabled and an old agent-swarm@y holds values: y is not read, the enabled x holds none -> defaults (:92)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@y': { lead_model: 'haiku' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.equal(r.types.lead.modelSet, false);
  assert.deepEqual(r.problems, []);
});

test('C8 the values of the file: Sonnet, "" and a bad one, with the fix naming the id (:145, :216)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'Sonnet', helper_model: '', reviewer_model: 'gpt-4', designer_effort: ' MAX ' } } }));
  const r = await fromFile(cfg);
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.helper.modelSet, false);
  assert.equal(r.types.designer.effort, 'max');
  assert.equal(r.types.reviewer.modelSet, false);
  expectProblem(r, { key: 'reviewer_model', what: whatModel('reviewer_model', 'gpt-4', 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('C9 the settings file mode reads the file, not env: CLAUDE_PLUGIN_OPTION_* in env are ignored, also an unknown name (:145, :152)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }));
  const r = await fromFile(cfg, { env: optEnv({ lead_model: 'sonnet', check_minutes: '10', zzz: '1' }) });
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.helper.model, 'haiku');
  expectDefaultMarks(r);
  assert.deepEqual(r.problems, []);
});

test('C10 the settings file gives pluginId though there is no problem (the doctor and the print show it) (:145)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'] }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, 'agent-swarm@x');
  assert.deepEqual(r.problems, []);
});

test('C11 marks in the file that do not increase -> the three default, the problem names the id in its fix (:224)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: '40', close_minutes: '30' } } }));
  const r = await fromFile(cfg);
  expectDefaultMarks(r);
  expectProblem(r, { what: whatOrder(40, 30, 70), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

// ---- D: DSH (:90, :146, :228) -----------------------------------------------------------------------------------------------

test('D1 DSH with no file: DEFAULTS, no problem, no provider («The cut»; :146, :215)', async () => {
  const r = await dsh(dshFile(null));
  assert.deepEqual(r.problems, []);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  for (const t of TYPES) assert.equal(r.types[t].provider, undefined);
});

test('D2 DSH with a file that is not JSON: DEFAULTS and the problem of (3), word for word («The cut»; :228)', async () => {
  const text = '{ "lead_model": "sonnet", ';
  const file = dshFile(text);
  const r = await dsh(file);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  expectProblem(r, { what: whatNotJson(file, text), fix: fixDsh(file), harness: 'dsh' });
});

test('D3 DSH: test_writer_model and test_writer_effort read into the type test-writer («The cut»; :137)', async () => {
  const r = await dsh(dshFile({ test_writer_model: 'haiku', test_writer_effort: 'medium' }));
  assert.equal(r.types['test-writer'].model, 'haiku');
  assert.equal(r.types['test-writer'].modelSet, true);
  assert.equal(r.types['test-writer'].effort, 'medium');
  assert.equal(r.types['test-writer'].effortSet, true);
  assert.deepEqual(r.problems, []);
  assert.equal(r.types.implementer.modelSet, false);
});

test('D4 DSH: claude-plan/sonnet -> provider claude-plan, the model sonnet, set, no problem («The cut»; :124, :146)', async () => {
  const r = await dsh(dshFile({ helper_model: 'claude-plan/sonnet' }));
  assert.equal(r.types.helper.provider, 'claude-plan');
  assert.match(r.types.helper.model, /(^|\/)sonnet$/);
  assert.equal(r.types.helper.modelSet, true);
  assert.deepEqual(r.problems, []);
  for (const t of TYPES) if (t !== 'helper') assert.equal(r.types[t].provider, undefined, `${t} has no provider`);
});

test('D5 DSH: a plain alias has no provider: lead_model sonnet -> provider undefined (:146)', async () => {
  const r = await dsh(dshFile({ lead_model: 'sonnet' }));
  assert.equal(r.types.lead.provider, undefined);
  assert.equal(r.types.lead.model, 'sonnet');
});

test('D6 DSH: claude-plan/sonnet:high is a problem, word for word, the default stays («The cut»; :133, :218)', async () => {
  const file = dshFile({ lead_model: 'claude-plan/sonnet:high' });
  const r = await dsh(file);
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.lead.provider, undefined);
  expectProblem(r, { key: 'lead_model', what: whatProviderEffort('lead_model', 'claude-plan/sonnet:high'), fix: fixDsh(file), harness: 'dsh' });
});

test('D7 DSH: the :effort problem is built for the key: helper_model "some-prov/haiku:max" -> "put some-prov/haiku in helper_model and max in helper_effort" (:218)', async () => {
  const file = dshFile({ helper_model: 'some-prov/haiku:max' });
  const r = await dsh(file);
  expectProblem(r, { key: 'helper_model', what: 'helper_model = "some-prov/haiku:max" holds an effort: put some-prov/haiku in helper_model and max in helper_effort', fix: fixDsh(file), harness: 'dsh' });
});

test('D8 DSH: helper_effort none -> none, effortSet («The cut»; :127, :133)', async () => {
  const r = await dsh(dshFile({ helper_effort: 'none' }));
  assert.equal(r.types.helper.effort, 'none');
  assert.equal(r.types.helper.effortSet, true);
  assert.deepEqual(r.problems, []);
});

test('D9 DSH: the effort none is trimmed and lowercased like the others: " None " (:133)', async () => {
  const r = await dsh(dshFile({ lead_effort: ' None ' }));
  assert.equal(r.types.lead.effort, 'none');
  assert.deepEqual(r.problems, []);
});

test('D9b DSH: a model is trimmed and lowercased like in Claude Code: " Sonnet " -> sonnet, set (:133)', async () => {
  const r = await dsh(dshFile({ lead_model: ' Sonnet ', helper_effort: ' HIGH ' }));
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.types.helper.effort, 'high');
  assert.equal(r.types.helper.effortSet, true);
  assert.deepEqual(r.problems, []);
});
test('D10 DSH: the model none is no model (none is an effort only): lead_model none -> a problem (:127, :133)', async () => {
  const file = dshFile({ lead_model: 'none' });
  const r = await dsh(file);
  assert.equal(r.types.lead.modelSet, false);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'none', 'dsh'), fix: fixDsh(file), harness: 'dsh' });
});

test('D11 DSH: a model not in its list, word for word (:216)', async () => {
  const file = dshFile({ lead_model: 'gpt-4' });
  const r = await dsh(file);
  assert.equal(r.types.lead.model, 'opus');
  assert.equal(r.types.lead.modelSet, false);
  expectProblem(r, { key: 'lead_model', what: 'lead_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints', fix: fixDsh(file), harness: 'dsh' });
});

test('D12 DSH: an effort not in its list, word for word (:219)', async () => {
  const file = dshFile({ lead_effort: 'huge' });
  const r = await dsh(file);
  assert.equal(r.types.lead.effort, 'xhigh');
  assert.equal(r.types.lead.effortSet, false);
  expectProblem(r, { key: 'lead_effort', what: 'lead_effort = "huge" is not low, medium, high, xhigh, max or none', fix: fixDsh(file), harness: 'dsh' });
});

test('D13 DSH: the problem line of the guard\'s example, word for word: helper_model gpt-4 (HC; :216, :277)', async () => {
  const file = dshFile({ helper_model: 'gpt-4' });
  const env = { USERPROFILE: HOME, HOME };
  const r = await read({ harness: 'dsh', env: { ...env, AGENT_SWARM_SETTINGS: file } });
  assert.equal(
    r.problems[0].line.replace(/^agent-swarm settings: /, ''),
    `helper_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints. Fix: edit ${file}; see TUNING.md`,
  );
});

test('D14 DSH: a model that is bad after trim/lowercase stays a problem: " GPT-4 " (:133)', async () => {
  const r = await dsh(dshFile({ lead_model: ' GPT-4 ' }));
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'lead_model');
});

test('D15 DSH: AGENT_SWARM_SETTINGS names the file; the default path is not read then (:90, :146)', async () => {
  const home = mk('home4');
  put(join(home, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'haiku' }));
  const file = dshFile({ lead_model: 'sonnet' });
  const r = await withHome(home, () => read({ harness: 'dsh', env: { USERPROFILE: home, HOME: home, AGENT_SWARM_SETTINGS: file } }));
  assert.equal(r.types.lead.model, 'sonnet');
});

test('D16 DSH: with no AGENT_SWARM_SETTINGS the file is %USERPROFILE%\\.agent-swarm\\settings.json (:90, :146)', async () => {
  const home = mk('home5');
  put(join(home, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'haiku', check_minutes: '12' }));
  const r = await withHome(home, () => read({ harness: 'dsh', env: { USERPROFILE: home, HOME: home } }));
  assert.equal(r.types.lead.model, 'haiku');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.marks.thinkMs, 12 * MINUTE);
});

test('D17 DSH: no file at the default path -> DEFAULTS, no problem (:90, :215)', async () => {
  const home = mk('home6');
  const r = await withHome(home, () => read({ harness: 'dsh', env: { USERPROFILE: home, HOME: home } }));
  assert.deepEqual(r.problems, []);
  expectDefaultTypes(r);
});

test('D18 DSH: the fix of a problem names %USERPROFILE%\\.agent-swarm\\settings.json when AGENT_SWARM_SETTINGS is unset, the path of the file when set (:210)', async () => {
  const home = mk('home7');
  const text = '[1, 2';
  put(join(home, '.agent-swarm', 'settings.json'), text);
  const r = await withHome(home, () => read({ harness: 'dsh', env: { USERPROFILE: home, HOME: home } }));
  expectProblem(r, { what: whatNotJson(join(home, '.agent-swarm', 'settings.json'), text), fix: FIX_DSH_DEFAULT, harness: 'dsh' });
});

test('D19 DSH reads its file, not env: CLAUDE_PLUGIN_OPTION_* in env do nothing (:146)', async () => {
  const file = dshFile({ helper_model: 'haiku' });
  const r = await dsh(file, { env: optEnv({ lead_model: 'sonnet', check_minutes: '10' }) });
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.helper.model, 'haiku');
  expectDefaultMarks(r);
  assert.deepEqual(r.problems, []);
});

test('D20 DSH: a mark problem and an order problem use the DSH fix and the three defaults (:223, :224)', async () => {
  const f1 = dshFile({ close_minutes: 'ten' });
  const r1 = await dsh(f1);
  expectDefaultMarks(r1);
  expectProblem(r1, { key: 'close_minutes', what: whatNotNumber('close_minutes', 'ten'), fix: fixDsh(f1), harness: 'dsh' });
  const f2 = dshFile({ check_minutes: 40, close_minutes: 30 });
  const r2 = await dsh(f2);
  expectDefaultMarks(r2);
  expectProblem(r2, { what: whatOrder(40, 30, 70), fix: fixDsh(f2), harness: 'dsh' });
});

test('D21 DSH: "" in the file is an unset key; set values beside it still read (:135)', async () => {
  const r = await dsh(dshFile({ lead_model: '', lead_effort: '', check_minutes: '', helper_model: 'haiku' }));
  assert.equal(r.types.lead.modelSet, false);
  assert.equal(r.types.lead.effortSet, false);
  assert.equal(r.marks.thinkMs, 30 * MINUTE);
  assert.equal(r.types.helper.model, 'haiku');
  assert.deepEqual(r.problems, []);
});

// ---- X: a line for Claude Code holds no DSH name (spec B15) -----------------------------------------------------------------

test('X1 every problem line the reader gives for cc holds no DSH name: dshHits(line) is [] (spec B15; :157-159)', async () => {
  const root = rootDir(86400);
  const two = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const results = [
    await hook({ lead_model: 'gpt-4' }),
    await hook({ lead_model: 'claude-plan/sonnet' }),
    await hook({ lead_effort: 'none' }),
    await hook({ lead_effort: 'huge' }),
    await hook({ close_minutes: 'ten' }),
    await hook({ close_minutes: '0' }),
    await hook({ check_minutes: '40', close_minutes: '30' }),
    await hook({ overdue_minutes: '2000' }, { root }),
    await hook({ lead_modle: 'sonnet' }),
    await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(null) }),
    await fromFile(two),
    await fromFile(cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_modle: 'a', overdue_minutes: '2000' } } })), { root }),
  ];
  let lines = 0;
  for (const r of results) {
    assert.ok(r.problems.length >= 1);
    for (const p of r.problems) {
      lines += 1;
      assert.deepEqual(dshHits(p.line), [], p.line);
    }
  }
  assert.ok(lines >= 12, `${lines} problem lines were checked`);
});

// ---- P: node settings.mjs --print cc|dsh (:148-152) --------------------------------------------------------------------------------

async function runPrint(harness, { cfg, dshPath, env = {} } = {}) {
  const { script } = await PLUGIN();
  const childEnv = { ...process.env };
  if (cfg) childEnv.CLAUDE_CONFIG_DIR = cfg;
  if (dshPath) childEnv.AGENT_SWARM_SETTINGS = dshPath;
  Object.assign(childEnv, env);
  const run = spawnSync(process.execPath, [script, '--print', harness], { env: childEnv, encoding: 'utf8', cwd: HOME });
  assert.equal(run.error, undefined, String(run.error));
  assert.notEqual(run.stdout, '', `--print ${harness} printed nothing; exit ${run.status}; stderr: ${run.stderr}`);
  const lines = run.stdout.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return { status: run.status, lines, stdout: run.stdout, stderr: run.stderr };
}

const SET_CC = {
  designer_model: 'haiku', lead_model: 'sonnet', lead_effort: 'high', investigator_effort: 'low', test_writer_model: 'fable',
  test_writer_effort: 'max', helper_model: 'haiku', check_minutes: '40', overdue_minutes: '100',
};
const printCcSet = once(() => runPrint('cc', { cfg: cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': SET_CC } })) }));
const printCcDefault = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'] }));
  return { ...(await runPrint('cc', { cfg })), cfg };
});
const printCcNone = once(async () => {
  const cfg = cfgDir({ enabledPlugins: { 'other@y': true } });
  return { ...(await runPrint('cc', { cfg })), cfg };
});
const printCcTwo = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  return { ...(await runPrint('cc', { cfg })), cfg };
});
const printCcProblem = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'gpt-4', helper_effort: 'low' } } }));
  return { ...(await runPrint('cc', { cfg })), cfg };
});
const printCcMarkProblem = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: '10', close_minutes: 'ten', overdue_minutes: '100' } } }));
  return { ...(await runPrint('cc', { cfg })), cfg };
});
const SET_DSH = { designer_effort: 'none', lead_model: 'sonnet', investigator_model: 'haiku', helper_effort: 'none', reviewer_model: 'fable', reviewer_effort: 'medium', close_minutes: 65 };
const printDshSet = once(async () => {
  const file = dshFile(SET_DSH);
  return { ...(await runPrint('dsh', { dshPath: file })), file };
});
const printDshNoFile = once(async () => {
  const file = dshFile(null);
  return { ...(await runPrint('dsh', { dshPath: file })), file };
});
const printDshProblem = once(async () => {
  const file = dshFile({ lead_model: 'gpt-4' });
  return { ...(await runPrint('dsh', { dshPath: file })), file };
});

const typeLine = (t, model, modelSet, effort, effortSet) =>
  `${t}: model ${model} (${modelSet ? 'set' : 'default'}), effort ${effort}${effort === 'none' ? ' (set; no reasoning_effort)' : ` (${effortSet ? 'set' : 'default'})`}`;
const DESIGNER_MODEL_TEXT = { cc: "main's model", dsh: "the session's model" };

test('P1 --print cc, first line: "agent-swarm settings of <plugin id> in <path> (a --settings file and managed settings are not read)" (:149)', async () => {
  const p = await printCcDefault();
  assert.equal(p.lines[0], `agent-swarm settings of agent-swarm@x in ${cfgFile(p.cfg)} (a --settings file and managed settings are not read)`);
});
test('P2 --print cc with no enabled install: "agent-swarm settings: no enabled install in <path>; the defaults are shown" (:149)', async () => {
  const p = await printCcNone();
  assert.equal(p.lines[0], `agent-swarm settings: no enabled install in ${cfgFile(p.cfg)}; the defaults are shown`);
});
test('P3 --print cc with two installs enabled: "agent-swarm settings: two installs enabled in <path>; the defaults are shown" (:149)', async () => {
  const p = await printCcTwo();
  assert.equal(p.lines[0], `agent-swarm settings: two installs enabled in ${cfgFile(p.cfg)}; the defaults are shown`);
});
test('P4 --print dsh with a file: "agent-swarm settings in <path>" (:149)', async () => {
  const p = await printDshSet();
  assert.equal(p.lines[0], `agent-swarm settings in ${p.file}`);
});
test('P5 --print dsh with no file: "agent-swarm settings: no file at <path>; the defaults are shown" (:149)', async () => {
  const p = await printDshNoFile();
  assert.equal(p.lines[0], `agent-swarm settings: no file at ${p.file}; the defaults are shown`);
});

for (const [i, t] of TYPES.entries()) {
  const dm = t === 'designer' ? DESIGNER_MODEL_TEXT.cc : MODEL_DEFAULT[t];
  test(`P6 --print cc, line ${i + 2}: the default line of ${t} is "${typeLine(t, dm, false, 'xhigh', false)}" (:150)`, async () => {
    const p = await printCcDefault();
    assert.equal(p.lines[1 + i], typeLine(t, dm, false, 'xhigh', false));
  });
}
for (const [i, t] of TYPES.entries()) {
  const dm = t === 'designer' ? DESIGNER_MODEL_TEXT.dsh : MODEL_DEFAULT[t];
  test(`P7 --print dsh, line ${i + 2}: the default line of ${t} is "${typeLine(t, dm, false, 'xhigh', false)}" (:150)`, async () => {
    const p = await printDshNoFile();
    assert.equal(p.lines[1 + i], typeLine(t, dm, false, 'xhigh', false));
  });
}

const SET_CC_LINES = [
  ['designer', 'haiku', true, 'xhigh', false],
  ['lead', 'sonnet', true, 'high', true],
  ['investigator', 'opus', false, 'low', true],
  ['implementer', 'sonnet', false, 'xhigh', false],
  ['test-writer', 'fable', true, 'max', true],
  ['reviewer', 'opus', false, 'xhigh', false],
  ['helper', 'haiku', true, 'xhigh', false],
];
for (const [i, row] of SET_CC_LINES.entries()) {
  test(`P8 --print cc, a set value: ${typeLine(...row)} (:150)`, async () => {
    const p = await printCcSet();
    assert.equal(p.lines[1 + i], typeLine(...row));
  });
}
test('P9 --print cc: the example of the spec stands: "helper: model haiku (set), effort xhigh (default)" (:150)', async () => {
  const p = await printCcSet();
  assert.equal(p.lines[7], 'helper: model haiku (set), effort xhigh (default)');
});

const SET_DSH_LINES = [
  ['designer', "the session's model", false, 'none', true],
  ['lead', 'sonnet', true, 'xhigh', false],
  ['investigator', 'haiku', true, 'xhigh', false],
  ['implementer', 'sonnet', false, 'xhigh', false],
  ['test-writer', 'sonnet', false, 'xhigh', false],
  ['reviewer', 'fable', true, 'medium', true],
  ['helper', 'sonnet', false, 'none', true],
];
for (const [i, row] of SET_DSH_LINES.entries()) {
  test(`P10 --print dsh, a set value: ${typeLine(...row)} (:150)`, async () => {
    const p = await printDshSet();
    assert.equal(p.lines[1 + i], typeLine(...row));
  });
}
test('P11 --print dsh: the effort none prints "effort none (set; no reasoning_effort)" (:150, :200)', async () => {
  const p = await printDshSet();
  assert.equal(p.lines[7], 'helper: model sonnet (default), effort none (set; no reasoning_effort)');
});

test('P12 --print cc, marks line, all default: "marks: check 30 (default), close 60 (default), overdue 70 (default) minutes" (:151)', async () => {
  const p = await printCcDefault();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default), overdue 70 (default) minutes');
});
test('P13 --print cc, marks line with check 40 and overdue 100 set, close default (:151)', async () => {
  const p = await printCcSet();
  assert.equal(p.lines[8], 'marks: check 40 (set), close 60 (default), overdue 100 (set) minutes');
});
test('P14 --print dsh, marks line with close 65 set (a number in the file) (:151)', async () => {
  const p = await printDshSet();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 65 (set), overdue 70 (default) minutes');
});
test('P15 --print cc, after a problem on a mark the marks line shows the three defaults, each (default) (:151)', async () => {
  const p = await printCcMarkProblem();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default), overdue 70 (default) minutes');
});
test('P16 --print dsh with no file, marks line all default (:151)', async () => {
  const p = await printDshNoFile();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default), overdue 70 (default) minutes');
});

test('P17 --print cc, a model problem: "problem: <what>. Fix: <fix>" with the id, after the marks line (:152, :208)', async () => {
  const p = await printCcProblem();
  assert.equal(p.lines.length, 10, p.stdout);
  assert.equal(p.lines[9], `problem: ${whatModel('lead_model', 'gpt-4', 'cc')}. Fix: ${fixCc('agent-swarm@x')}`);
  assert.equal(p.lines[2], typeLine('lead', 'opus', false, 'xhigh', false));
  assert.equal(p.lines[7], typeLine('helper', 'sonnet', false, 'low', true));
});
test('P18 --print cc, a mark problem: "problem: <what>. Fix: <fix>" (:152, :223)', async () => {
  const p = await printCcMarkProblem();
  assert.equal(p.lines.length, 10, p.stdout);
  assert.equal(p.lines[9], `problem: ${whatNotNumber('close_minutes', 'ten')}. Fix: ${fixCc('agent-swarm@x')}`);
});
test('P19 --print cc, two installs: the problem line, with its own fix (:152, :227)', async () => {
  const p = await printCcTwo();
  assert.equal(p.lines.length, 10, p.stdout);
  assert.ok(p.lines[9].startsWith(`problem: ${whatTwo('agent-swarm@a', 'agent-swarm@b')}. Fix: disable one: claude plugin disable `), p.lines[9]);
});
test('P20 --print dsh, a model problem: "problem: <what>. Fix: <dsh fix>" with the file path of AGENT_SWARM_SETTINGS (:152, :208, :210)', async () => {
  const p = await printDshProblem();
  assert.equal(p.lines.length, 10, p.stdout);
  assert.equal(p.lines[9], `problem: ${whatModel('lead_model', 'gpt-4', 'dsh')}. Fix: ${fixDsh(p.file)}`);
});
test('P21 --print dsh, a file that is not JSON: the problem line, the dsh fix (:152, :228)', async () => {
  const text = '{"lead_model": ';
  const file = dshFile(text);
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 1);
  assert.ok(p.lines.includes(`problem: ${whatNotJson(file, text)}. Fix: ${fixDsh(file)}`), p.stdout);
});
test('P22 --print dsh, an overdue past the DSH timer: "overdue_minutes = 40000 is past 35791, ..." and the marks line with defaults (:151, :225)', async () => {
  const file = dshFile({ overdue_minutes: 40000 });
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 1);
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default), overdue 70 (default) minutes');
  assert.equal(p.lines[9], `problem: ${whatBoundDsh(40000)}. Fix: ${fixDsh(file)}`);
});
test('P23 --print dsh, an unknown key: "problem: lead_modle is no key of agent-swarm. Fix: remove it, or use a key of TUNING.md" (:226)', async () => {
  const file = dshFile({ lead_modle: 'sonnet' });
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 1);
  assert.equal(p.lines[9], `problem: ${whatUnknown('lead_modle')}. Fix: ${FIX_UNKNOWN}`);
});

test('P24 the lines come in order: first line, the seven types, the marks line, then the problems; no other line (:148-152)', async () => {
  for (const p of [await printCcDefault(), await printCcSet(), await printDshNoFile(), await printDshSet()]) {
    assert.equal(p.lines.length, 9, p.stdout);
    TYPES.forEach((t, i) => assert.ok(p.lines[1 + i].startsWith(`${t}: model `), p.lines[1 + i]));
    assert.ok(p.lines[8].startsWith('marks: check '));
    assert.ok(p.lines[8].endsWith(' minutes'));
  }
});

test('P25 --print exits 0 with no problem: cc with an enabled install, cc with none enabled, dsh with a file, dsh with no file (:148)', async () => {
  for (const p of [await printCcDefault(), await printCcSet(), await printCcNone(), await printDshSet(), await printDshNoFile()]) {
    assert.equal(p.status, 0, p.stdout + p.stderr);
  }
});
test('P26 --print exits 1 when there is a problem: a model, a mark, two installs, DSH (:148)', async () => {
  for (const p of [await printCcProblem(), await printCcMarkProblem(), await printCcTwo(), await printDshProblem()]) {
    assert.equal(p.status, 1, p.stdout + p.stderr);
  }
});

test('P27 --print cc with an env option set and a file without it prints the file\'s value: the option in env is not read («The cut»; :152)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }));
  const p = await runPrint('cc', { cfg, env: optEnv({ lead_model: 'haiku', check_minutes: '10' }) });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.equal(p.lines[2], typeLine('lead', 'opus', false, 'xhigh', false));
  assert.equal(p.lines[7], typeLine('helper', 'haiku', true, 'xhigh', false));
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default), overdue 70 (default) minutes');
});
test('P28 --print cc with an env option set and a file that holds another value prints the file\'s (:152)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' } } }));
  const p = await runPrint('cc', { cfg, env: optEnv({ lead_model: 'haiku' }) });
  assert.equal(p.lines[2], typeLine('lead', 'sonnet', true, 'xhigh', false));
});

test('P29 --print dsh reads AGENT_SWARM_SETTINGS, not CLAUDE_PLUGIN_OPTION_* (:146, :152)', async () => {
  const file = dshFile({ helper_model: 'haiku' });
  const p = await runPrint('dsh', { dshPath: file, env: optEnv({ lead_model: 'haiku' }) });
  assert.equal(p.lines[2], typeLine('lead', 'opus', false, 'xhigh', false));
  assert.equal(p.lines[7], typeLine('helper', 'haiku', true, 'xhigh', false));
});

test('P30 --print dsh with no AGENT_SWARM_SETTINGS reads %USERPROFILE%\\.agent-swarm\\settings.json: the file is named in the first line (:90, :149)', async () => {
  const home = mk('home8');
  const file = join(home, '.agent-swarm', 'settings.json');
  put(file, JSON.stringify({ lead_model: 'haiku' }));
  const p = await runPrint('dsh', { env: { USERPROFILE: home, HOME: home } });
  assert.equal(p.lines[0], `agent-swarm settings in ${file}`);
  assert.equal(p.lines[2], typeLine('lead', 'haiku', true, 'xhigh', false));
});

test('P31 every line of --print cc holds no DSH name: dshHits is [] on the default, set, problem, two-installs and no-install prints (spec B15; :152)', async () => {
  for (const p of [await printCcDefault(), await printCcSet(), await printCcNone(), await printCcTwo(), await printCcProblem(), await printCcMarkProblem()]) {
    for (const line of p.lines) assert.deepEqual(dshHits(line), [], line);
  }
});

// =================================================================================================================================
// Pass 2 (row UA-t). The block "As built by row UA" of the settings design (433 lines, SHA-256 2042B2AA), section (2), lines :153-167,
// states what the lines above it left open. Tests below carry `(block :NNN)` for a line of that block. Their ids start with `W`:
// Wa..Wi are the nine places the caller listed (a to i), Wx the lines of the block that the first pass left open.
// =================================================================================================================================

const whatNotNumberRaw = (key, raw) => `${key} = ${raw} is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`;
const USAGE_LINE = 'usage: node settings.mjs --print cc|dsh';

/** A plugin root whose hooks/hooks.json is `json` (an object, or a string written as it is); null: no hooks.json. */
function rootWithHooks(json) {
  const r = mk('root');
  if (json !== null) put(join(r, 'hooks', 'hooks.json'), typeof json === 'string' ? json : JSON.stringify(json, null, 2));
  return r;
}

// ---- a: the DSH file's default folder: USERPROFILE, else HOME, else the system's home folder (block :164) --------------------

async function homes() {
  const [A, B, C] = ['homeA', 'homeB', 'homeC'].map(mk);
  put(join(A, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'sonnet' }));
  put(join(B, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'haiku' }));
  put(join(C, '.agent-swarm', 'settings.json'), JSON.stringify({ lead_model: 'fable' }));
  return { A, B, C };
}

test('Wa1 DSH file folder: env has USERPROFILE and no HOME -> USERPROFILE\'s file, not the system home\'s (block :164)', async () => {
  const { A, C } = await homes();
  const r = await withHome(C, () => read({ harness: 'dsh', env: { USERPROFILE: A } }));
  assert.equal(r.types.lead.model, 'sonnet');
  assert.deepEqual(r.problems, []);
});
test('Wa2 DSH file folder: env has USERPROFILE and HOME -> USERPROFILE is first (block :164)', async () => {
  const { A, B, C } = await homes();
  const r = await withHome(C, () => read({ harness: 'dsh', env: { USERPROFILE: A, HOME: B } }));
  assert.equal(r.types.lead.model, 'sonnet');
});
test('Wa3 DSH file folder: env has HOME and no USERPROFILE -> HOME\'s file, not the system home\'s (block :164)', async () => {
  const { B, C } = await homes();
  const r = await withHome(C, () => read({ harness: 'dsh', env: { HOME: B } }));
  assert.equal(r.types.lead.model, 'haiku');
  assert.deepEqual(r.problems, []);
});
test('Wa4 DSH file folder: env has neither -> the system\'s home folder (the process\'s: os.homedir()) (block :164)', async () => {
  const { C } = await homes();
  const r = await withHome(C, () => read({ harness: 'dsh', env: {} }));
  assert.equal(r.types.lead.model, 'fable');
  assert.deepEqual(r.problems, []);
});

// ---- b: a DSH file that cannot be read (block :160) ----------------------------------------------------------------------------

test('Wb1 DSH file that cannot be read (AGENT_SWARM_SETTINGS names a folder): "<path> cannot be read (EISDIR), so the defaults act", key settings.json, the defaults (block :160, :154)', async () => {
  const dir = mk('dsh-as-dir');
  const r = await dsh(dir);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'settings.json', what: `${dir} cannot be read (EISDIR), so the defaults act`, fix: fixDsh(dir), harness: 'dsh' });
});
test('Wb2 the same with settingsFile naming the folder: the line names settingsFile and its fix (block :160, :161)', async () => {
  const dir = mk('dsh-as-dir2');
  const r = await read({ harness: 'dsh', env: { USERPROFILE: HOME, HOME }, settingsFile: dir });
  expectProblem(r, { key: 'settings.json', what: `${dir} cannot be read (EISDIR), so the defaults act`, fix: fixDsh(dir), harness: 'dsh' });
});

// ---- c: a mark that is a boolean, an array or an object (block :163, :158) -----------------------------------------------------

for (const [label, value, raw] of [
  ['true', true, 'true'], ['false', false, 'false'], ['an array [40]', [40], '[40]'], ['an empty array', [], '[]'],
  ['an object {"m":40}', { m: 40 }, '{"m":40}'], ['an empty object', {}, '{}'],
]) {
  test(`Wc1 a mark that is ${label} (DSH file) is the "not a number" problem; the three marks take their defaults (block :163)`, async () => {
    const file = dshFile({ check_minutes: 10, close_minutes: value, overdue_minutes: 100 });
    const r = await dsh(file);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumberRaw('close_minutes', raw), fix: fixDsh(file), harness: 'dsh' });
  });
}
test('Wc2 a mark that is an array in the settings file of Claude Code: overdue_minutes [70] is the "not a number" problem, bare JSON in the line (block :163, :158)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { overdue_minutes: [70] } } }));
  const r = await fromFile(cfg);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'overdue_minutes', what: whatNotNumberRaw('overdue_minutes', '[70]'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});
for (const [number, raw] of [[0, '0'], [-5, '-5']]) {
  test(`Wc3 a number from a file is bare in the line: close_minutes ${raw} (block :158; :134)`, async () => {
    const file = dshFile({ close_minutes: number });
    const r = await dsh(file);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumberRaw('close_minutes', raw), fix: fixDsh(file), harness: 'dsh' });
  });
}

// ---- d: the keys of the problems that have no settings key; the DSH file that is no object (block :154, :160) --------------------

test('Wd1 a DSH file that is not JSON: the problem\'s key is settings.json (block :154)', async () => {
  const text = '{ "lead_model": ';
  const file = dshFile(text);
  const r = await dsh(file);
  expectProblem(r, { key: 'settings.json', what: whatNotJson(file, text), fix: fixDsh(file), harness: 'dsh' });
});
for (const [label, text] of [['null', 'null'], ['an array', '[1, 2]'], ['a number', '42'], ['a string', '"settings"'], ['true', 'true']]) {
  test(`Wd2 a DSH file whose JSON is ${label}: "<path> is not a JSON object, so the defaults act", key settings.json, the defaults (block :160, :154)`, async () => {
    const file = dshFile(text);
    const r = await dsh(file);
    expectDefaultTypes(r);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'settings.json', what: `${file} is not a JSON object, so the defaults act`, fix: fixDsh(file), harness: 'dsh' });
  });
}
for (const [name, options, c, cl, o] of [
  ['check 40, close 30', { check_minutes: '40', close_minutes: '30' }, 40, 30, 70],
  ['overdue 50 below the default close 60', { overdue_minutes: '50' }, 30, 60, 50],
  ['check 60 equal to the default close 60', { check_minutes: '60' }, 60, 60, 70],
]) {
  test(`Wd3 marks that do not increase (${name}): the key is check_minutes whichever mark is the cause (block :154)`, async () => {
    const r = await hook(options);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'check_minutes', what: whatOrder(c, cl, o), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  });
}
test('Wd4 marks that do not increase in a DSH file: the key is check_minutes (block :154)', async () => {
  const file = dshFile({ check_minutes: 40, close_minutes: 30 });
  const r = await dsh(file);
  expectProblem(r, { key: 'check_minutes', what: whatOrder(40, 30, 70), fix: fixDsh(file), harness: 'dsh' });
});
test('Wd5 two installs enabled: the problem\'s key is enabledPlugins (block :154)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await fromFile(cfg);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'enabledPlugins');
});
test('Wd6 --print dsh, a DSH file that is no JSON object: the problem line is word for word, exit 1 (block :160)', async () => {
  const file = dshFile('[1, 2]');
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 1);
  assert.equal(p.lines[0], `agent-swarm settings in ${file}`);
  assert.equal(p.lines[9], `problem: ${file} is not a JSON object, so the defaults act. Fix: ${fixDsh(file)}`);
  assert.equal(p.lines.length, 10);
});

// ---- e and f: three or more enabled installs; the fix of the two-installs row (block :162) ------------------------------------

const FIX_TWO = 'disable one: claude plugin disable <id>';
test('Wf1 two installs enabled: the line is word for word, with <id> as written (block :162; :227)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'enabledPlugins', what: whatTwo('agent-swarm@a', 'agent-swarm@b'), fix: FIX_TWO, harness: 'cc' });
  assert.equal(r.problems[0].line, 'two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b. Fix: disable one: claude plugin disable <id>');
});
test('Wf2 --print cc, two installs: the problem line is word for word (block :162; :152)', async () => {
  const p = await printCcTwo();
  assert.equal(p.lines[9], 'problem: two installs of agent-swarm are enabled, agent-swarm@a and agent-swarm@b. Fix: disable one: claude plugin disable <id>');
});
test('We1 three installs enabled: "3 installs of agent-swarm are enabled, a, b and c", key enabledPlugins, no id, no values read, the fix with <id> (block :162)', async () => {
  const cfg = cfgDir(plug({
    on: ['agent-swarm@a', 'agent-swarm@b', 'agent-swarm@c'],
    configs: { 'agent-swarm@a': { lead_model: 'sonnet' }, 'agent-swarm@c': { helper_model: 'haiku' } },
  }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'enabledPlugins', what: '3 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b and agent-swarm@c', fix: FIX_TWO, harness: 'cc' });
});
test('We2 four installs enabled: the count is the number, the last name follows " and " (block :162)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b', 'agent-swarm@c', 'agent-swarm@d'] }));
  const r = await fromFile(cfg);
  assert.equal(r.problems.length, 1);
  const line = r.problems[0].line;
  assert.ok(line.startsWith('4 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b, '), line);
  assert.ok(line.endsWith(' and agent-swarm@d. Fix: disable one: claude plugin disable <id>'), line);
  assert.deepEqual(dshHits(line), [], line);
});

// ---- g: the print's type line for a <provider>/<model> value (block :157) ----------------------------------------------------

test('Wg1 --print dsh: a <provider>/<model> value prints "<provider>/<model>" in the model\'s place, in the case typed (block :157)', async () => {
  const file = dshFile({ helper_model: 'claude-plan/sonnet', lead_model: ' Some-Prov/Mixed-Case ', reviewer_effort: 'LOW' });
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.equal(p.lines[2], 'lead: model Some-Prov/Mixed-Case (set), effort xhigh (default)');
  assert.equal(p.lines[6], 'reviewer: model opus (default), effort low (set)');
  assert.equal(p.lines[7], 'helper: model claude-plan/sonnet (set), effort xhigh (default)');
});
test('Wg2 --print dsh: a plain alias beside a provider value still prints the alone model (block :157)', async () => {
  const file = dshFile({ helper_model: 'claude-plan/sonnet', implementer_model: 'Haiku' });
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.lines[4], 'implementer: model haiku (set), effort xhigh (default)');
});

// ---- h: a command line other than --print cc|dsh (block :165) ----------------------------------------------------------------

async function runArgs(args) {
  const { script } = await PLUGIN();
  const run = spawnSync(process.execPath, [script, ...args], { env: { ...process.env }, encoding: 'utf8', cwd: HOME });
  assert.equal(run.error, undefined, String(run.error));
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}
for (const args of [['--print'], ['--print', 'cc', 'extra'], ['--print', 'codex'], ['--prnt', 'cc'], ['cc'], ['--print', 'cc', 'dsh'], ['cc', '--print'], ['-p', 'dsh']]) {
  test(`Wh1 node settings.mjs ${args.join(' ')}: stderr "settings.mjs: cannot use ${args.join(' ')}; ${USAGE_LINE}", exit 1, nothing on stdout (block :165)`, async () => {
    const run = await runArgs(args);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.equal(run.stdout, '');
    assert.equal(run.stderr.replace(/\r?\n$/, ''), `settings.mjs: cannot use ${args.join(' ')}; ${USAGE_LINE}`);
  });
}
test('Wh2 node settings.mjs with no argument: exit 1, nothing on stdout, one stderr line that starts "settings.mjs: " and holds the usage (block :165)', async () => {
  const run = await runArgs([]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.equal(run.stdout, '');
  const err = run.stderr.replace(/\r?\n$/, '');
  assert.ok(err.startsWith('settings.mjs: '), err);
  assert.ok(err.endsWith(USAGE_LINE), err);
  assert.equal(err.includes('\n'), false, 'one line');
});
test('Wh3 the two good command lines still print and exit by the problems: --print cc and --print dsh with no problem exit 0, no stderr (block :165 keeps :148)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'] }));
  const cc = await runPrint('cc', { cfg });
  assert.equal(cc.status, 0);
  assert.equal(cc.stderr, '');
  const dshRun = await runPrint('dsh', { dshPath: dshFile(null) });
  assert.equal(dshRun.status, 0);
  assert.equal(dshRun.stderr, '');
});

// ---- i: a harness other than cc and dsh: a TypeError (block :165) ------------------------------------------------------------

for (const [label, harness, shownRe] of [['CC', 'CC', '(?:"CC"|CC)'], ['claude-code', 'claude-code', '(?:"claude-code"|claude-code)'], ['dsh with a space', 'dsh ', '(?:"dsh "|dsh )']]) {
  test(`Wi1 readSettings({ harness: ${JSON.stringify(harness)} }) throws a TypeError "settings.mjs: harness is 'cc' or 'dsh', not <value>" (block :165) [${label}]`, async () => {
    await assert.rejects(
      () => read({ harness, env: {} }),
      (e) => {
        assert.ok(e instanceof TypeError, `${e}`);
        assert.match(e.message, new RegExp(`^settings\\.mjs: harness is 'cc' or 'dsh', not ${shownRe}$`));
        return true;
      },
    );
  });
}
test('Wi2 readSettings with no harness throws the same TypeError, the value written "undefined" (block :165)', async () => {
  const { readSettings } = await api();
  assert.throws(
    () => readSettings({ env: {} }),
    (e) => e instanceof TypeError && /^settings\.mjs: harness is 'cc' or 'dsh', not (?:"undefined"|undefined)$/.test(e.message),
  );
  assert.throws(
    () => readSettings(),
    (e) => e instanceof TypeError && /^settings\.mjs: harness is 'cc' or 'dsh', not (?:"undefined"|undefined)$/.test(e.message),
  );
});

// ---- x: lines of the block that the first pass left open ---------------------------------------------------------------------

test('Wx1 DEFAULTS is one flat frozen object keyed by the 17 keys, the marks numbers of minutes 30, 60, 70, the other fourteen strings (block :156)', async () => {
  const { DEFAULTS } = await api();
  assert.deepEqual(Object.keys(DEFAULTS).sort(), [...KEYS17].sort());
  assert.equal(Object.isFrozen(DEFAULTS), true);
  assert.deepEqual([DEFAULTS.check_minutes, DEFAULTS.close_minutes, DEFAULTS.overdue_minutes], [30, 60, 70]);
  for (const key of KEYS17.slice(0, 14)) assert.equal(typeof DEFAULTS[key], 'string', key);
  assert.equal(DEFAULTS.designer_model, 'inherit');
});
test('Wx2 marksSet is { thinkMs, closeMs, overdueMs }, three booleans: none set, one set, three set (block :155)', async () => {
  assert.deepEqual((await hook({})).marksSet, { thinkMs: false, closeMs: false, overdueMs: false });
  assert.deepEqual((await hook({ close_minutes: '45' })).marksSet, { thinkMs: false, closeMs: true, overdueMs: false });
  assert.deepEqual((await hook({ check_minutes: '10', close_minutes: '20', overdue_minutes: '30' })).marksSet, { thinkMs: true, closeMs: true, overdueMs: true });
});
test('Wx3 marksSet after a problem on a mark or on the order: the three marks are the defaults, all three false (block :155; :136)', async () => {
  const none = { thinkMs: false, closeMs: false, overdueMs: false };
  assert.deepEqual((await hook({ check_minutes: '10', close_minutes: 'ten' })).marksSet, none);
  assert.deepEqual((await hook({ check_minutes: '40', close_minutes: '30' })).marksSet, none);
});
test('Wx4 problems[].line is "<what>. Fix: <fix>" with no prefix of the caller (block :154)', async () => {
  const hookRun = await hook({ lead_model: 'gpt-4' });
  assert.equal(hookRun.problems[0].line, `lead_model = "gpt-4" is not opus, sonnet, haiku or fable. Fix: ${fixCc('agent-swarm@x')}`);
  const file = dshFile({ lead_model: 'gpt-4' });
  const dshRun = await dsh(file);
  assert.equal(dshRun.problems[0].line, `lead_model = "gpt-4" is not opus, sonnet, haiku or fable, or a <provider>/<model> that list_subagent_models prints. Fix: ${fixDsh(file)}`);
});
test('Wx5 a <provider>/<model> value: provider is the part before the first "/", model the part after it, in the case typed (block :157)', async () => {
  const r = await dsh(dshFile({ helper_model: ' Some-Prov/Claude-Sonnet ', lead_model: 'openrouter/vendor/model-x', reviewer_model: 'claude-plan/SONNET' }));
  assert.equal(r.types.helper.provider, 'Some-Prov');
  assert.equal(r.types.helper.model, 'Claude-Sonnet');
  assert.equal(r.types.helper.modelSet, true);
  assert.equal(r.types.lead.provider, 'openrouter');
  assert.equal(r.types.lead.model, 'vendor/model-x');
  assert.equal(r.types.reviewer.provider, 'claude-plan');
  assert.equal(r.types.reviewer.model, 'SONNET');
  assert.deepEqual(r.problems, []);
});
test('Wx6 an alias and an effort are lowercased beside a provider value, and have no provider (block :157)', async () => {
  const r = await dsh(dshFile({ lead_model: 'SONNET', lead_effort: 'High', helper_model: 'claude-plan/sonnet' }));
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.provider, undefined);
  assert.equal(r.types.lead.effort, 'high');
  assert.equal(r.types.helper.provider, 'claude-plan');
});
test('Wx7 the keeper\'s bound is checked when overdue_minutes is set: unset, the default 70 is not held to a bound of 55 (block :159)', async () => {
  const root = rootDir(3600); // the bound is 55 minutes
  const r = await hook({ check_minutes: '5', close_minutes: '10' }, { root });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 70 * MINUTE);
  assert.deepEqual(r.marksSet, { thinkMs: true, closeMs: true, overdueMs: false });
});
test('Wx8 no timer-start row in the root\'s hooks.json: no bound and no problem, overdue 2000 holds (block :159)', async () => {
  const hooks = hooksJson(86400);
  hooks.hooks.SubagentStart = [{ hooks: [hooks.hooks.SubagentStart[0].hooks[0]] }]; // the called-files row stays, timer-start goes
  const root = rootWithHooks(hooks);
  const r = await hook({ overdue_minutes: '2000' }, { root });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 2000 * MINUTE);
});
test('Wx9 no hooks.json in the root: no bound and no problem; the root is the user\'s, nothing of it is created (block :159)', async () => {
  const root = rootWithHooks(null);
  const r = await hook({ overdue_minutes: '2000' }, { root });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 2000 * MINUTE);
  assert.equal(existsSync(join(root, 'hooks')), false);
});
test('Wx10 a hooks.json that is not JSON, or a timer-start row whose timeout is a string: no bound and no problem (block :159)', async () => {
  const notJson = await hook({ overdue_minutes: '2000' }, { root: rootWithHooks('{ not json') });
  assert.deepEqual(notJson.problems, []);
  assert.equal(notJson.marks.overdueMs, 2000 * MINUTE);
  const stringTimeout = await hook({ overdue_minutes: '2000' }, { root: rootWithHooks(hooksJson('3600')) });
  assert.deepEqual(stringTimeout.problems, []);
  assert.equal(stringTimeout.marks.overdueMs, 2000 * MINUTE);
});
test('Wx11 cc with a settingsFile that is missing: no id, no values, no problem; env\'s options are not read (block :161)', async () => {
  const cfg = cfgDir(null);
  const r = await fromFile(cfg, { env: optEnv({ lead_model: 'haiku' }) });
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems, []);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
});
test('Wx12 cc with a settingsFile that is not JSON: no id, no values, and (pass 3, ruling U3c, which changes block :161 "no problem") one problem with the key settings.json; its line is held by Y3c1', async () => {
  const cfg = cfgDir('{ "enabledPlugins": { "agent-swarm@x": true ');
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems.map((p) => p.key), ['settings.json'], 'U3c: a settings.json that is not JSON gets one problem with the key settings.json');
  expectDefaultTypes(r);
  expectDefaultMarks(r);
});
test('Wx13 dsh with a settingsFile: it replaces AGENT_SWARM_SETTINGS, values and fix (block :161)', async () => {
  const named = dshFile({ lead_model: 'sonnet', helper_model: 'gpt-4' });
  const given = dshFile({ lead_model: 'haiku' });
  const r = await read({ harness: 'dsh', env: { USERPROFILE: HOME, HOME, AGENT_SWARM_SETTINGS: named }, settingsFile: given });
  assert.equal(r.types.lead.model, 'haiku');
  assert.equal(r.types.helper.modelSet, false);
  assert.deepEqual(r.problems, []);
  const bad = dshFile({ lead_model: 'gpt-4' });
  const r2 = await read({ harness: 'dsh', env: { USERPROFILE: HOME, HOME, AGENT_SWARM_SETTINGS: named }, settingsFile: bad });
  expectProblem(r2, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'dsh'), fix: fixDsh(bad), harness: 'dsh' });
});
test('Wx14 the reader makes no problem for the availableModels row: a model outside availableModels is no problem of the reader (block :166), with a control that the same file shows a bad value', async () => {
  const settings = { ...plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }), availableModels: ['sonnet'] };
  const r = await fromFile(cfgDir(settings));
  assert.deepEqual(r.problems, []);
  assert.equal(r.types.helper.model, 'haiku');
  const control = await fromFile(cfgDir({ ...settings, pluginConfigs: { 'agent-swarm@x': { options: { helper_model: 'haiku', lead_model: 'gpt-4' } } } }));
  assert.deepEqual(control.problems.map((p) => p.key), ['lead_model']);
});

test('Wx15 DSH: the :effort problem holds for a model part of one character: "a:high" -> "put a in lead_model and high in lead_effort" (form :233, the row\'s pattern <model>:<effort>)', async () => {
  const file = dshFile({ lead_model: 'a:high' });
  const r = await dsh(file);
  assert.equal(r.types.lead.modelSet, false);
  expectProblem(r, { key: 'lead_model', what: whatProviderEffort('lead_model', 'a:high'), fix: fixDsh(file), harness: 'dsh' });
});
test('Wx16 DSH: an effort part of one character that is no effort word: "sonnet:h" -> the model-list line (pass 3, ruling U3a: the holds-an-effort line only when the part after the colon is an effort word; pass 2 held "put sonnet in lead_model and h in lead_effort")', async () => {
  const file = dshFile({ lead_model: 'sonnet:h' });
  const r = await dsh(file);
  assert.equal(r.types.lead.modelSet, false);
  expectProblemFor('U3a: "sonnet:h", whose part after the colon is no effort word, gets the model-list line', r, { key: 'lead_model', what: whatModel('lead_model', 'sonnet:h', 'dsh'), fix: fixDsh(file), harness: 'dsh' });
});
test('Wx17 marks of a few milliseconds are numbers above 0: check 0.00002, close 0.00005, overdue 0.0001 minutes -> no problem, the three set, increasing (form :134)', async () => {
  const r = await dsh(dshFile({ check_minutes: 0.00002, close_minutes: 0.00005, overdue_minutes: 0.0001 }));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.marksSet, { thinkMs: true, closeMs: true, overdueMs: true });
  assert.ok(r.marks.thinkMs > 0, `thinkMs ${r.marks.thinkMs}`);
  assert.ok(r.marks.thinkMs < r.marks.closeMs && r.marks.closeMs < r.marks.overdueMs, JSON.stringify(r.marks));
});

test('Wx18 the bound is the timeout less 300 s: a timer-start timeout of 300 gives a bound of 0, so overdue_minutes 0.001 is past 0 (form :147, :159)', async () => {
  const root = rootDir(300);
  const r = await hook({ check_minutes: '0.0001', close_minutes: '0.0005', overdue_minutes: '0.001' }, { root });
  expectDefaultMarks(r);
  expectProblem(r, { key: 'overdue_minutes', what: whatBoundCc(0.001, 0, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});
test('Wx19 a row whose command ends in timer-startx is not the timer-start row: no bound, no problem; the same row named timer-start gives the bound (form :159)', async () => {
  const renamed = hooksJson(3600);
  const row = renamed.hooks.SubagentStart[0].hooks[1];
  assert.ok(row.command.endsWith(' timer-start'), row.command);
  row.command += 'x';
  const other = await hook({ overdue_minutes: '2000' }, { root: rootWithHooks(renamed) });
  assert.deepEqual(other.problems, []);
  assert.equal(other.marks.overdueMs, 2000 * MINUTE);
  const control = rootWithHooks(hooksJson(3600));
  const bound = await hook({ overdue_minutes: '2000' }, { root: control });
  expectProblem(bound, { key: 'overdue_minutes', what: whatBoundCc(2000, 55, control), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

// =================================================================================================================================
// Pass 3 (the fix round: the fix round section U, piece 2 of section R). Ids start with `Y`: Y1 holds ruling U1, Y2 U2, Y3a to Y3d
// U3 (a to d), Y5 U5. A test of a changed behaviour fails on the reader of b48e4f7. A test whose name says `kept` holds a behaviour
// the ruling leaves as it is, and passes there. Where a ruling gives words they are held word for word; where it gives none (U2's
// line, U3b's, U3c's) the test asserts what the ruling says (the key, the phrase, no NUL character, exit 1) and no more.
// =================================================================================================================================

const whatOf = (line) => line.slice(0, line.indexOf('. Fix: '));
const fixOf = (line) => line.slice(line.indexOf('. Fix: ') + '. Fix: '.length);
/** The one problem of a result; `behaviour` goes in the failure message, so that a failing run says which ruling's behaviour is missing. */
function onlyProblem(r, behaviour = 'one problem') {
  assert.equal(r.problems.length, 1, `${behaviour}: one problem was wanted, got ${JSON.stringify(r.problems)}`);
  return r.problems[0];
}
/** `expectProblem` with the behaviour in the failure message. */
function expectProblemFor(behaviour, r, spec) {
  assert.ok(r.problems.length > 0, `${behaviour}: the reader made no problem (marks ${JSON.stringify(r.marks)})`);
  try {
    expectProblem(r, spec);
  } catch (e) {
    assert.fail(`${behaviour}: ${e.message}`);
  }
}
const printedProblems = (p) => p.lines.filter((l) => l.startsWith('problem: '));
const homeFile = (home) => join(home, '.agent-swarm', 'settings.json');
function runNode(args, { env = {}, cwd = HOME } = {}) {
  const run = spawnSync(process.execPath, args, { env: { ...process.env, ...env }, encoding: 'utf8', cwd });
  assert.equal(run.error, undefined, String(run.error));
  return run;
}

// ---- Y1: U1, a hook's call takes the plugin root from env CLAUDE_PLUGIN_ROOT (the fix round) ------------------------------

const OPTS_100 = { check_minutes: '5', close_minutes: '10', overdue_minutes: '100' };
const noHooksRow = () => {
  const hooks = hooksJson(86400);
  hooks.hooks.SubagentStart = [{ hooks: [hooks.hooks.SubagentStart[0].hooks[0]] }]; // the called-files row stays, timer-start goes
  return hooks;
};

test('Y1a ruling U1: a hook call with no root and no settingsFile takes the root from env CLAUDE_PLUGIN_ROOT: overdue_minutes 2000 against a timer-start timeout of 86400 -> marks 1800000, 3600000, 4200000 ms and the bound line with 1435', async () => {
  const root = rootDir(86400);
  const r = await hook({ overdue_minutes: '2000' }, { env: { CLAUDE_PLUGIN_ROOT: root } });
  assert.deepEqual(r.marks, { thinkMs: 1800000, closeMs: 3600000, overdueMs: 4200000 }, `U1: env CLAUDE_PLUGIN_ROOT is not taken as the plugin root, so the bound is not applied to overdue_minutes 2000: marks ${JSON.stringify(r.marks)}`);
  expectDefaultMarks(r);
  expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", r, { key: 'overdue_minutes', what: whatBoundCc(2000, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('Y1b ruling U1: the env root\'s bound is its timer-start timeout less 300 s, not a fixed number: timeout 3600 -> 55 good, 56 past; timeout 7500 -> 120 good, 121 past', async () => {
  for (const [timeout, bound] of [[3600, 55], [7500, 120]]) {
    const root = rootDir(timeout);
    const env = { CLAUDE_PLUGIN_ROOT: root };
    const good = await hook({ check_minutes: '5', close_minutes: '10', overdue_minutes: String(bound) }, { env });
    assert.deepEqual(good.problems, [], `timeout ${timeout}: ${bound} is good`);
    assert.equal(good.marks.overdueMs, bound * MINUTE);
    const bad = await hook({ check_minutes: '5', close_minutes: '10', overdue_minutes: String(bound + 1) }, { env });
    assert.deepEqual(bad.marks, DEFAULT_MARKS, `U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, so overdue_minutes ${bound + 1} (bound ${bound}) is refused and the marks are the defaults: ${JSON.stringify(bad.marks)}`);
    expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", bad, { key: 'overdue_minutes', what: whatBoundCc(bound + 1, bound, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  }
});

test('Y1c ruling U1: a root argument stands before the env value, in both directions (the base passes: it ignores the env root)', async () => {
  const narrow = rootDir(3600); // the bound is 55
  const wide = rootDir(86400); // the bound is 1435
  const argWide = await hook(OPTS_100, { root: wide, env: { CLAUDE_PLUGIN_ROOT: narrow } });
  assert.deepEqual(argWide.problems, [], 'the root argument (bound 1435) wins over the env root (bound 55)');
  assert.equal(argWide.marks.overdueMs, 100 * MINUTE);
  const argNarrow = await hook(OPTS_100, { root: narrow, env: { CLAUDE_PLUGIN_ROOT: wide } });
  assert.deepEqual(argNarrow.marks, DEFAULT_MARKS, `U1: the root argument (bound 55) refuses overdue_minutes 100: marks ${JSON.stringify(argNarrow.marks)}`);
  expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", argNarrow, { key: 'overdue_minutes', what: whatBoundCc(100, 55, narrow), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('Y1d ruling U1, "with neither, the reader acts as today" (kept): no root argument and no CLAUDE_PLUGIN_ROOT -> no bound: overdue_minutes 2000 is no problem', async () => {
  const r = await hook({ overdue_minutes: '2000' });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 2000 * MINUTE);
  assert.deepEqual(r.marksSet, { thinkMs: false, closeMs: false, overdueMs: true });
});

test('Y1e ruling U1: an env root with no hooks.json, with a hooks.json that is not JSON, and with one that has no timer-start row gives no bound and no problem; the root with the row gives the problem (control)', async () => {
  for (const [label, root] of [['no hooks.json', rootWithHooks(null)], ['not JSON', rootWithHooks('{ not json')], ['no timer-start row', rootWithHooks(noHooksRow())]]) {
    const r = await hook({ overdue_minutes: '2000' }, { env: { CLAUDE_PLUGIN_ROOT: root } });
    assert.deepEqual(r.problems, [], `an env root with ${label}`);
    assert.equal(r.marks.overdueMs, 2000 * MINUTE, `an env root with ${label}`);
  }
  const root = rootDir(86400);
  const control = await hook({ overdue_minutes: '2000' }, { env: { CLAUDE_PLUGIN_ROOT: root } });
  expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", control, { key: 'overdue_minutes', what: whatBoundCc(2000, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('Y1f ruling U1: with overdue_minutes unset the env root\'s bound is not applied to the default 70 (bound 55): no problem, overdue 70 minutes, not set; overdue_minutes 70 set is held to it (control)', async () => {
  const root = rootDir(3600); // the bound is 55 minutes
  const env = { CLAUDE_PLUGIN_ROOT: root };
  const unset = await hook({ check_minutes: '5', close_minutes: '10' }, { env });
  assert.deepEqual(unset.problems, []);
  assert.equal(unset.marks.overdueMs, 70 * MINUTE);
  assert.deepEqual(unset.marksSet, { thinkMs: true, closeMs: true, overdueMs: false });
  const set = await hook({ check_minutes: '5', close_minutes: '10', overdue_minutes: '70' }, { env });
  expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", set, { key: 'overdue_minutes', what: whatBoundCc(70, 55, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

/** The paths the calls of `fn` give to the read-side functions of node:fs. The module's own imports follow the patch (syncBuiltinESMExports). */
const SPIED = ['readFileSync', 'openSync', 'statSync', 'lstatSync', 'existsSync', 'accessSync'];
async function fsPathsAsked(fn) {
  const seen = [];
  const originals = {};
  for (const name of SPIED) {
    originals[name] = nodeFs[name];
    nodeFs[name] = function spied(...args) {
      seen.push(String(args[0]));
      return originals[name].apply(this, args);
    };
  }
  syncBuiltinESMExports();
  try {
    await fn();
  } finally {
    for (const name of SPIED) nodeFs[name] = originals[name];
    syncBuiltinESMExports();
  }
  return seen;
}
const samePath = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

test('Y1g ruling U1: hooks.json under the env root is read when overdue_minutes is set, and not when it is unset', async () => {
  await api();
  const cfg = await X_CFG();
  const root = rootDir(86400);
  const hooksPath = join(root, 'hooks', 'hooks.json');
  const underRoot = (paths) => paths.filter((p) => resolve(p).toLowerCase().startsWith(resolve(root).toLowerCase()));
  const whenSet = underRoot(await fsPathsAsked(() => hook({ overdue_minutes: '100' }, { cfg, env: { CLAUDE_PLUGIN_ROOT: root } })));
  assert.ok(whenSet.some((p) => samePath(p, hooksPath)), `U1: overdue_minutes is set, so ${hooksPath} is read; the paths under the root: ${JSON.stringify(whenSet)}`);
  const whenUnset = underRoot(await fsPathsAsked(() => hook({ check_minutes: '5', close_minutes: '10', lead_model: 'sonnet' }, { cfg, env: { CLAUDE_PLUGIN_ROOT: root } })));
  assert.deepEqual(whenUnset, [], 'U1: overdue_minutes is unset, so nothing under the root is read');
});

test('Y1h ruling U1, "no root and no settingsFile" (reading taken): a call with a settingsFile and no root argument does not take the env root: overdue_minutes 2000 is no problem; the root as an argument gives the bound line (control)', async () => {
  const root = rootDir(86400);
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { overdue_minutes: '2000' } } }));
  const r = await fromFile(cfg, { env: { CLAUDE_PLUGIN_ROOT: root } });
  assert.deepEqual(r.problems, []);
  assert.equal(r.marks.overdueMs, 2000 * MINUTE);
  const control = await fromFile(cfg, { root });
  expectProblemFor("U1: a hook call takes its plugin root from env CLAUDE_PLUGIN_ROOT, a root argument first, and reads hooks.json only when overdue_minutes is set", control, { key: 'overdue_minutes', what: whatBoundCc(2000, 1435, root), fix: fixCc('agent-swarm@x'), harness: 'cc' });
});

test('Y1i ruling U1: --print cc passes the plugin\'s own root, which stands before an env CLAUDE_PLUGIN_ROOT: with an env root whose bound is 55, overdue_minutes 100 is still no problem (the base passes)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': OPTS_100 } }));
  const p = await runPrint('cc', { cfg, env: { CLAUDE_PLUGIN_ROOT: rootDir(3600) } });
  assert.equal(p.status, 0, p.stdout);
  assert.equal(p.lines[8], 'marks: check 5 (set), close 10 (set), overdue 100 (set) minutes');
  assert.deepEqual(printedProblems(p), []);
});

// ---- Y2: U2, a mark that rounds to 0 ms (the fix round) -------------------------------------------------------------------

const ROUNDS_TO_ZERO = /rounds to 0 milliseconds/;
const NOT_ABOVE_ZERO = 'is not a number of minutes above 0';
const U2_SAYS = 'U2: a mark that rounds to 0 ms gets a line that says it rounds to 0 milliseconds';

for (const raw of ['0.000008', '0.000001', '1e-6']) {
  test(`Y2a ruling U2: check_minutes "${raw}" rounds to 0 ms -> one problem on check_minutes that says it rounds to 0 milliseconds and not "${NOT_ABOVE_ZERO}"; the three marks take their defaults (hook)`, async () => {
    const r = await hook({ check_minutes: raw });
    expectDefaultMarks(r);
    const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.equal(p.key, 'check_minutes');
    assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
    assert.equal(p.line.includes(NOT_ABOVE_ZERO), false, `that cause is false for ${raw}: ${p.line}`);
    assert.ok(p.line.endsWith(`. Fix: ${fixCc('agent-swarm@x')}`), p.line);
    assert.deepEqual(dshHits(p.line), [], p.line);
    const control = onlyProblem(await hook({ check_minutes: '-5' }), "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.ok(control.line.includes(NOT_ABOVE_ZERO), `control: "-5" keeps the old line: ${control.line}`);
  });
}

test('Y2b ruling U2: the same in a DSH file, as a number (0.000001) and as a string ("1e-6"): the key, the phrase, the defaults, the DSH fix', async () => {
  for (const value of [0.000001, '1e-6', '0.000008']) {
    const file = dshFile({ check_minutes: value });
    const r = await dsh(file);
    expectDefaultMarks(r);
    const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.equal(p.key, 'check_minutes', `${JSON.stringify(value)}`);
    assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
    assert.equal(p.line.includes(NOT_ABOVE_ZERO), false, p.line);
    assert.ok(p.line.endsWith(`. Fix: ${fixDsh(file)}`), p.line);
  }
});

for (const key of ['close_minutes', 'overdue_minutes']) {
  test(`Y2c ruling U2: ${key} "1e-6" rounds to 0 ms: one problem on ${key} that says so, the three marks default`, async () => {
    const r = await hook({ [key]: '1e-6' });
    expectDefaultMarks(r);
    const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.equal(p.key, key);
    assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
  });
}

test('Y2d ruling U2: a refused mark takes the other two back to their defaults: check_minutes "1e-6" with close_minutes 45 and overdue_minutes 100 -> the three defaults, none set', async () => {
  const r = await hook({ check_minutes: '1e-6', close_minutes: '45', overdue_minutes: '100' });
  expectDefaultMarks(r);
  assert.equal(onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so").key, 'check_minutes');
});

for (const [raw, ms] of [['0.000009', 1], ['0.000015', 1]]) {
  test(`Y2e ruling U2 (kept): check_minutes "${raw}" rounds to ${ms} ms and is taken: no problem, thinkMs ${ms}, set`, async () => {
    const r = await hook({ check_minutes: raw });
    assert.deepEqual(r.problems, []);
    assert.equal(r.marks.thinkMs, ms);
    assert.deepEqual(r.marksSet, { thinkMs: true, closeMs: false, overdueMs: false });
  });
}

// The reviewer's pin on U2: the new line is for a mark above 0 that rounds to 0 ms; "0", 0 and a negative value keep today's line.
for (const key of ['check_minutes', 'close_minutes', 'overdue_minutes']) {
  test(`Y2f ruling U2 (kept, the reviewer's pin): ${key} "0", "-5" and "-0.000001" in Claude Code, and 0, -5 and -0.000001 as numbers in a DSH file, keep today's line "is not a number of minutes above 0", and not the line of a mark that rounds to 0 ms`, async () => {
    for (const raw of ['0', '-5', '-0.000001']) {
      const r = await hook({ [key]: raw });
      expectDefaultMarks(r);
      expectProblemFor(`U2 kept: ${key} "${raw}" is not above 0, its line is today's`, r, { key, what: whatNotNumber(key, raw), fix: fixCc('agent-swarm@x'), harness: 'cc' });
      assert.doesNotMatch(r.problems[0].line, ROUNDS_TO_ZERO);
      const file = dshFile({ [key]: Number(raw) });
      const d = await dsh(file);
      expectDefaultMarks(d);
      expectProblemFor(`U2 kept: ${key} ${raw} (a number) is not above 0, its line is today's`, d, { key, what: whatNotNumberRaw(key, raw), fix: fixDsh(file), harness: 'dsh' });
      assert.doesNotMatch(d.problems[0].line, ROUNDS_TO_ZERO);
    }
  });
}

// ---- Y3a: U3a, the holds-an-effort fix only when the part after the last colon is an effort word (the fix round) ---------

for (const value of ['foo:bar', 'claude-plan/sonnet:fast', 'foo:high:bar']) {
  test(`Y3a1 ruling U3a: DSH lead_model "${value}": the part after the last colon is no effort word -> the model-list line, the default stays`, async () => {
    const file = dshFile({ lead_model: value });
    const r = await dsh(file);
    assert.equal(r.types.lead.modelSet, false);
    assert.equal(r.types.lead.model, 'opus');
    assert.equal(r.types.lead.provider, undefined);
    expectProblemFor("U3a: a model whose last colon part is no effort word gets the model-list line", r, { key: 'lead_model', what: whatModel('lead_model', value, 'dsh'), fix: fixDsh(file), harness: 'dsh' });
  });
}

// The caller's answer: the part after the colon counts when, trimmed and lower-cased, it is low, medium, high, xhigh, max or none
// (what the reader takes for `<type>_effort` on DSH); the line writes the two parts as typed.
for (const value of ['claude-plan/sonnet:low', 'claude-plan/sonnet:medium', 'claude-plan/sonnet:high', 'claude-plan/sonnet:xhigh', 'claude-plan/sonnet:max', 'claude-plan/haiku:none', 'sonnet:HIGH', 'some-prov/Mixed-Case:Max']) {
  test(`Y3a2 ruling U3a: DSH lead_model "${value}": the part after the colon is an effort word -> "put <the part before it> in lead_model and <the part after it, as typed> in lead_effort"`, async () => {
    const file = dshFile({ lead_model: value });
    const r = await dsh(file);
    assert.equal(r.types.lead.modelSet, false);
    expectProblemFor("U3a: a model whose last colon part is an effort word gets the holds-an-effort line", r, { key: 'lead_model', what: whatProviderEffort('lead_model', value), fix: fixDsh(file), harness: 'dsh' });
  });
}

test('Y3a3 ruling U3a, "the part after the last colon": DSH lead_model "foo:bar:high" -> the holds-an-effort line, with high as the effort', async () => {
  const value = 'foo:bar:high';
  const p = onlyProblem(await dsh(dshFile({ lead_model: value })), "U3a: the last colon decides");
  const what = whatOf(p.line);
  assert.ok(what.startsWith(`lead_model = "${value}" holds an effort: put `), `U3a: the line is the holds-an-effort line: ${p.line}`);
  assert.ok(what.endsWith(' in lead_model and high in lead_effort'), `U3a: the part after the last colon (high) is the effort: ${p.line}`);
});

test('Y3a4 ruling U3a, "trimmed": DSH lead_model "claude-plan/sonnet: High" (a space after the colon) -> the holds-an-effort line: the part after the colon is "High" trimmed (the spaces inside the line are not held)', async () => {
  const value = 'claude-plan/sonnet: High';
  const p = onlyProblem(await dsh(dshFile({ lead_model: value })), 'U3a: an effort word after the colon counts trimmed and lower-cased');
  assert.match(whatOf(p.line), /^lead_model = "claude-plan\/sonnet: High" holds an effort: put claude-plan\/sonnet in lead_model and\s+High in lead_effort$/, p.line);
});

// ---- Y3b: U3b, a DSH settings file in UTF-16LE (the fix round) -------------------------------------------------------------

const UTF16_JSON = '{\r\n  "lead_model": "sonnet",\r\n  "check_minutes": "10"\r\n}\r\n';
/** What `>` of Windows PowerShell 5.1 writes: a byte order mark FF FE, then the text in UTF-16LE. */
const utf16le = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
function dshFileBytes(bytes) {
  const f = join(mk('dsh'), 'settings.json');
  put(f, bytes);
  return f;
}

test('Y3b1 ruling U3b: a DSH settings file in UTF-16LE -> one problem on settings.json whose line names the encoding and holds no NUL character; the defaults act', async () => {
  const file = dshFileBytes(utf16le(UTF16_JSON));
  const r = await dsh(file);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  const p = onlyProblem(r, "U3b: a UTF-16LE DSH file gets a problem that names the encoding");
  assert.equal(p.key, 'settings.json');
  assert.ok(p.line.includes(file), p.line);
  assert.match(p.line, /UTF-16/i, `U3b: the line names the encoding, got: ${JSON.stringify(p.line)}`);
  assert.equal(p.line.includes('\u0000'), false, `U3b: no NUL character in the line ${JSON.stringify(p.line)}`);
  // U3b, pinned after the two authors' readings differed: the fix names the act that ends the problem, a save as UTF-8.
  assert.ok(p.line.endsWith(`. Fix: save ${file} as UTF-8; see TUNING.md`), p.line);
});

test('Y3b2 ruling U3b: --print dsh on a UTF-16LE file: exit 1, one problem line that names the encoding, no NUL character in the output', async () => {
  const file = dshFileBytes(utf16le(UTF16_JSON));
  const p = await runPrint('dsh', { dshPath: file });
  assert.equal(p.status, 1, p.stdout);
  assert.equal(p.stdout.includes('\u0000'), false, `U3b: no NUL character in the output ${JSON.stringify(p.stdout.slice(0, 200))}`);
  const problems = printedProblems(p);
  assert.equal(problems.length, 1, p.stdout);
  assert.match(problems[0], /UTF-16/i, `U3b: the printed problem names the encoding, got: ${problems[0]}`);
});

test('Y3b3 ruling U3b (control, kept): a DSH settings file in UTF-8 with a byte order mark is still read: values set, no problem', async () => {
  const file = dshFileBytes(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(UTF16_JSON, 'utf8')]));
  const r = await dsh(file);
  assert.deepEqual(r.problems, []);
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.marks.thinkMs, 10 * MINUTE);
});

// ---- Y3c: U3c, a Claude Code settings.json that is not JSON (the fix round) ----------------------------------------------

// The caller's answer (reading A): readSettings({ harness: 'cc', settingsFile }) on a file that is not JSON, or whose JSON is no object:
// no id, no values, one problem with the key `settings.json`; its line names the file and says it is not JSON (with the parser's
// message) or no JSON object, does not say that the defaults act, and its fix names the file, not `/plugin configure`. A missing
// file stays as today (Wx11); a hook's read, with no settingsFile, stays silent on such a file (H4).
const parserMessage = (text) => {
  try {
    JSON.parse(text);
  } catch (e) {
    return e.message;
  }
  return assert.fail(`${text} is JSON`);
};
function expectCcFileProblem(r, file) {
  assert.equal(r.pluginId, undefined);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  const p = onlyProblem(r, "U3c: a settings.json that is not JSON or no object gets a problem on settings.json");
  assert.equal(p.key, 'settings.json');
  assert.ok(p.line.includes(file), `the line names ${file}: ${p.line}`);
  assert.equal(whatOf(p.line).includes('defaults act'), false, `the line does not say the defaults act: ${p.line}`);
  assert.ok(fixOf(p.line).includes(file), `the fix names the file to repair: ${p.line}`);
  assert.equal(fixOf(p.line).includes('/plugin configure'), false, `the fix is not the configure line: ${p.line}`);
  assert.deepEqual(dshHits(p.line), [], p.line);
  return p;
}
const NOT_JSON_FILES = [['a trailing comma', '{ "enabledPlugins": { "agent-swarm@m": true }, }'], ['plain text', 'this is not json']];
const NO_OBJECT_FILES = [['an array', '[]'], ['null', 'null'], ['a number', '42'], ['a string', '"settings"']];

for (const [label, text] of NOT_JSON_FILES) {
  test(`Y3c1 ruling U3c: readSettings with a settingsFile that is not JSON (${label}) -> no id, no values, one problem on settings.json: a line that names the file, says it is not JSON and holds the parser's message; the fix names the file`, async () => {
    const cfg = cfgDir(text);
    const file = cfgFile(cfg);
    const p = expectCcFileProblem(await fromFile(cfg), file);
    assert.match(whatOf(p.line), /not (valid )?JSON/i, `U3c: the line says the file is not JSON: ${p.line}`);
    assert.ok(whatOf(p.line).includes(parserMessage(text)), `U3c: the line holds the parser's message: ${p.line}`);
  });
}

for (const [label, text] of NO_OBJECT_FILES) {
  test(`Y3c2 ruling U3c: readSettings with a settingsFile whose JSON is no object (${label}) -> no id, no values, one problem on settings.json that says it is no JSON object`, async () => {
    const cfg = cfgDir(text);
    const p = expectCcFileProblem(await fromFile(cfg), cfgFile(cfg));
    assert.match(whatOf(p.line), /JSON object/, `U3c: the line says the JSON is no object, got: ${p.line}`);
  });
}

for (const [label, text] of [...NOT_JSON_FILES, ['an array', '[]']]) {
  test(`Y3c3 ruling U3c: --print cc on a settings.json that is ${label === 'an array' ? 'an array' : `not JSON (${label})`} -> exit 1, one problem line naming the file, and a first line that does not say "no enabled install"`, async () => {
    const cfg = cfgDir(text);
    const p = await runPrint('cc', { cfg });
    assert.equal(p.status, 1, `U3c: --print cc on a settings.json that is not JSON exits 1, got ${p.status}; the output starts: ${p.lines[0]}`);
    assert.equal(p.lines[0].includes('no enabled install'), false, `U3c: the first line does not say "no enabled install": ${p.lines[0]}`);
    const problems = printedProblems(p);
    assert.equal(problems.length, 1, `U3c: one problem line is printed: ${p.stdout}`);
    assert.ok(problems[0].includes(cfgFile(cfg)), problems[0]);
    assert.deepEqual(dshHits(problems[0]), [], problems[0]);
  });
}

test('Y3c4 ruling U3c (kept, block :161): no settings.json at all -> readSettings gives no id, no values, no problem; --print cc exits 0 with "no enabled install in <path>; the defaults are shown"', async () => {
  const cfg = cfgDir(null);
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems, []);
  const p = await runPrint('cc', { cfg });
  assert.equal(p.status, 0, p.stdout);
  assert.equal(p.lines[0], `agent-swarm settings: no enabled install in ${cfgFile(cfg)}; the defaults are shown`);
  assert.deepEqual(printedProblems(p), []);
});

test('Y3c5 ruling U3c (kept): a hook call, which reads the file only for the id of its own problem, stays silent on a settings.json that is not JSON or no object: its one problem is the value\'s, with no id in the fix', async () => {
  for (const text of ['{ not json', '[]']) {
    const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(text) });
    expectProblemFor("U3c (kept): a hook call stays silent on a settings.json that is not JSON", r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4', 'cc'), fix: fixCc(undefined), harness: 'cc' });
  }
});

// ---- Y3d: U3d, the DSH fix names the home folder the reader used (the fix round) --------------------------------------------

for (const [label, content, key] of [['a bad value', JSON.stringify({ lead_model: 'gpt-4' }), 'lead_model'], ['a file that is not JSON', '{ "lead_model": ', 'settings.json']]) {
  test(`Y3d1 ruling U3d: HOME set and no USERPROFILE, ${label} in <HOME>\\.agent-swarm\\settings.json -> the fix names that home folder and not %USERPROFILE%`, async () => {
    const home = mk('home-u3d');
    put(homeFile(home), content);
    const p = onlyProblem(await read({ harness: 'dsh', env: { HOME: home } }), "U3d: the DSH fix names the home folder the reader used");
    assert.equal(p.key, key);
    assert.ok(fixOf(p.line).includes(home), `U3d: the fix names the home folder ${home}, got: ${p.line}`);
    assert.equal(fixOf(p.line).includes('%USERPROFILE%'), false, `U3d: the fix does not name %USERPROFILE%, got: ${p.line}`);
  });
}

test('Y3d2 ruling U3d: neither USERPROFILE nor HOME in env, the file in the system\'s home folder -> the fix names that folder and not %USERPROFILE%', async () => {
  const home = mk('home-u3d2');
  put(homeFile(home), JSON.stringify({ lead_model: 'gpt-4' }));
  const p = onlyProblem(await withHome(home, () => read({ harness: 'dsh', env: {} })), "U3d: the DSH fix names the home folder the reader used");
  assert.equal(p.key, 'lead_model');
  assert.ok(fixOf(p.line).includes(home), `U3d: the fix names the home folder ${home}, got: ${p.line}`);
  assert.equal(fixOf(p.line).includes('%USERPROFILE%'), false, `U3d: the fix does not name %USERPROFILE%, got: ${p.line}`);
});

// On Windows a child process that is given no USERPROFILE gets the parent's back (libuv copies it into the child's environment), so
// the child is given an empty one: the reader takes `USERPROFILE || HOME`, and an empty USERPROFILE is "no USERPROFILE" to it.
test('Y3d3 ruling U3d: --print dsh run with HOME and an empty USERPROFILE (a child cannot be run with none) -> the problem line\'s fix names that home folder and not %USERPROFILE%', async () => {
  const home = mk('home-u3d3');
  put(homeFile(home), JSON.stringify({ lead_model: 'gpt-4' }));
  const p = await runPrint('dsh', { env: { USERPROFILE: '', HOME: home } });
  assert.equal(p.status, 1, p.stdout);
  assert.equal(p.lines[0], `agent-swarm settings in ${homeFile(home)}`);
  const problems = printedProblems(p);
  assert.equal(problems.length, 1, p.stdout);
  assert.ok(fixOf(problems[0]).includes(home), `U3d: the printed fix names the home folder ${home}, got: ${problems[0]}`);
  assert.equal(fixOf(problems[0]).includes('%USERPROFILE%'), false, `U3d: the printed fix does not name %USERPROFILE%, got: ${problems[0]}`);
});

// ---- Y5: U5, the tests the review's copies need (the fix round) ---------------------------------------------------------

for (const value of [':high', 'sonnet:', 'claude-plan/sonnet:', ':']) {
  test(`Y5a ruling U5, line 152 (kept): DSH lead_model "${value}" has an empty part around its colon -> the model-list line, in readSettings and in --print dsh (exit 1)`, async () => {
    const file = dshFile({ lead_model: value });
    const r = await dsh(file);
    assert.equal(r.types.lead.modelSet, false);
    expectProblemFor("U5 (kept): a model with an empty part around its colon gets the model-list line", r, { key: 'lead_model', what: whatModel('lead_model', value, 'dsh'), fix: fixDsh(file), harness: 'dsh' });
    const p = await runPrint('dsh', { dshPath: file });
    assert.equal(p.status, 1, p.stdout);
    assert.deepEqual(printedProblems(p), [`problem: ${whatModel('lead_model', value, 'dsh')}. Fix: ${fixDsh(file)}`]);
  });
}

test('Y5b ruling U5, line 152 (kept): Claude Code lead_model ":high" -> the model-list line of Claude Code, in a hook call and in --print cc (exit 1)', async () => {
  const hookRun = await hook({ lead_model: ':high' });
  expectProblemFor("U5 (kept): a model with an empty part around its colon gets the model-list line", hookRun, { key: 'lead_model', what: whatModel('lead_model', ':high', 'cc'), fix: fixCc('agent-swarm@x'), harness: 'cc' });
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: ':high' } } }));
  const p = await runPrint('cc', { cfg });
  assert.equal(p.status, 1, p.stdout);
  assert.deepEqual(printedProblems(p), [`problem: ${whatModel('lead_model', ':high', 'cc')}. Fix: ${fixCc('agent-swarm@x')}`]);
});

// ---- Y5c: the start as a script, lines 384-390 of the reader: a node with no import.meta.main --------------------------------
// A node older than v22.18 and v24.2 has no `import.meta.main`; the reader then compares argv[1] with its own path (lines 386-390).
// The node that runs the tests may be new, so a copy of the module begins with `Reflect.deleteProperty(import.meta, 'main');`: that copy runs
// the branch of an old node. Y5c0 shows the copy has no `import.meta.main`; each other test runs on the module and on that copy.

const NO_MAIN = "Reflect.deleteProperty(import.meta, 'main'); // the test's copy: a node without import.meta.main\n";
const withoutMain = (source) => {
  const shebang = /^#![^\n]*\n/.exec(source)?.[0] ?? '';
  return shebang + NO_MAIN + source.slice(shebang.length);
};
const PLUGIN_NO_MAIN = once(() => {
  assert.ok(existsSync(MODULE), `${MODULE} is not there: scripts/settings.mjs is not written (the settings design)`);
  const r = rootDir(86400);
  const dir = join(r, 'skills', 'agent-swarm', 'scripts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'settings.mjs'), withoutMain(readFileSync(MODULE, 'utf8')));
  writeFileSync(join(dir, 'probe.mjs'), `${NO_MAIN}console.log(typeof import.meta.main);\n`);
  return { root: r, dir, script: join(dir, 'settings.mjs'), probe: join(dir, 'probe.mjs') };
});
const STARTS = [['a node with import.meta.main (this node)', PLUGIN], ['a node without import.meta.main (the copy deletes it)', PLUGIN_NO_MAIN]];
const importerCode = (script) => `const m = await import(${JSON.stringify(pathToFileURL(script).href)}); console.log('importer ran', typeof m.readSettings, typeof m.KEYS);`;

test('Y5c0 lines 384-390 (ruling U5): the copy of the module has no import.meta.main: its probe prints "undefined"', async () => {
  const { probe } = await PLUGIN_NO_MAIN();
  const run = runNode([probe]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'undefined');
});

for (const [label, plugin] of STARTS) {
  test(`Y5c1 lines 384-390 (ruling U5), ${label}: node settings.mjs --print dsh as a script prints its lines and exits 0, or 1 with a problem`, async () => {
    const { script } = await plugin();
    const file = dshFile({ lead_model: 'sonnet' });
    const run = runNode([script, '--print', 'dsh'], { env: { AGENT_SWARM_SETTINGS: file } });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stderr, '');
    const lines = run.stdout.split(/\r?\n/);
    assert.equal(lines[0], `agent-swarm settings in ${file}`);
    assert.equal(lines[2], 'lead: model sonnet (set), effort xhigh (default)');
    const bad = dshFile({ lead_model: 'gpt-4' });
    const run2 = runNode([script, '--print', 'dsh'], { env: { AGENT_SWARM_SETTINGS: bad } });
    assert.equal(run2.status, 1, run2.stdout + run2.stderr);
    assert.equal(run2.stdout.split(/\r?\n/).filter((l) => l.startsWith('problem: ')).length, 1, run2.stdout);
  });

  test(`Y5c2 lines 384-390 (ruling U5), ${label}: started by a relative path (cwd the scripts folder, argument settings.mjs) it runs as a script`, async () => {
    const { script } = await plugin();
    const file = dshFile({ helper_model: 'haiku' });
    const run = runNode(['settings.mjs', '--print', 'dsh'], { cwd: dirname(script), env: { AGENT_SWARM_SETTINGS: file } });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stdout.split(/\r?\n/)[0], `agent-swarm settings in ${file}`);
    assert.equal(run.stdout.split(/\r?\n/)[7], 'helper: model haiku (set), effort xhigh (default)');
  });

  test(`Y5c3 lines 384-390 (ruling U5), ${label}: as a script with no argument, or with an argument that is no --print cc|dsh: nothing on stdout, a line on stderr, exit 1`, async () => {
    const { script } = await plugin();
    const none = runNode([script]);
    assert.equal(none.status, 1, none.stdout + none.stderr);
    assert.equal(none.stdout, '');
    const err = none.stderr.replace(/\r?\n$/, '');
    assert.ok(err.startsWith('settings.mjs: ') && err.endsWith(USAGE_LINE) && !err.includes('\n'), err);
    const other = runNode([script, '--print', 'codex']);
    assert.equal(other.status, 1, other.stdout + other.stderr);
    assert.equal(other.stdout, '');
    assert.equal(other.stderr.replace(/\r?\n$/, ''), `settings.mjs: cannot use --print codex; ${USAGE_LINE}`);
  });

  test(`Y5c4 lines 384-390 (ruling U5), ${label}: imported by a script it prints no line and runs no command: the importer's own output only, exit 0`, async () => {
    const { script } = await plugin();
    const importer = join(mk('importer'), 'importer.mjs');
    put(importer, `${importerCode(script)}\n`);
    const run = runNode([importer]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stdout.trim(), 'importer ran function object');
    assert.equal(run.stderr, '');
  });

  test(`Y5c5 lines 384-390 (ruling U5), ${label}: imported by a command whose argv[1] names no file (node -e CODE no-such-file): it runs no command, exit 0, nothing on stderr`, async () => {
    const { script } = await plugin();
    const run = runNode(['--input-type=module', '-e', importerCode(script), 'no-such-file-for-argv1']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stdout.trim(), 'importer ran function object');
    assert.equal(run.stderr, '');
  });

  test(`Y5c6 lines 384-390 (ruling U5), ${label}: imported by a command with no argv[1] (node -e CODE): it runs no command, exit 0, nothing on stderr`, async () => {
    const { script } = await plugin();
    const run = runNode(['--input-type=module', '-e', importerCode(script)]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stdout.trim(), 'importer ran function object');
    assert.equal(run.stderr, '');
  });
}
