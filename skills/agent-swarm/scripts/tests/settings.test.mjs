// Tests for ../settings.mjs, the settings reader (piece UA of the settings design, «The cut», row UA; spec R18, M25, O15).
//
// The public surface the tests call, as the dispatch quotes it from the settings design section (2), :141-152, with the changes of SPEC-3 R7
// (the plugin serves Claude Code alone):
//   KEYS             the 16 keys of Claude Code, in the order of the table of (1)
//   DEFAULTS         the table's last column of (2), frozen
//   readSettings({ env = process.env, settingsFile })
//                    -> { types: { <type>: { model, provider, effort, modelSet, effortSet } }, marks: { thinkMs, closeMs },
//                         marksSet, problems: [{ key, line }], pluginId }
//   node settings.mjs --print cc      its lines stand at :148-152; exit 1 when there is a problem.
// readSettings reads no `harness` option: a call that passes `harness: 'cc'` and a call that passes none give one result (Wj1).
// The spec's texts (the `<what>` words of (3), the print lines) are written out below as literals, word for word; a test never
// builds an expected text with the code it checks.
//
// Where the module comes from: `../settings.mjs`, or the file `SETTINGS_MJS` names (a copy of the module with one check, one
// default or one line changed). The `--print` lines come from `printLines`, which the module exports and which these tests call in
// the test process (`runPrint`: `process.env` is set for the one synchronous call, then put back). The cases of the command
// itself (its arguments, its exit code, what it prints on stdout, its start as a script) copy the module into a plugin root of their own
// (`<tmp>/plugin/skills/agent-swarm/scripts/settings.mjs`) and start node on the copy: they run at the same time, in the suites
// whose names start `settings.mjs as a command`: the cases of a command line other than `--print cc` (Wh1, Wh2) run the
// module as the main module of a worker thread, which Wh5 shows gives what a node process gives.
//
// What the tests read and write: temp folders only. At the top of this file HOME and USERPROFILE of the process point at a temp
// folder, and every `CLAUDE_*` and `AGENT_SWARM_*` variable is deleted, so that a reader that ignores its `env` argument or
// falls back to `~` meets an empty folder: no test reads the user's own `~/.claude/settings.json`.
// The values of a run come through `env` (`CLAUDE_PLUGIN_OPTION_<KEY>`, `CLAUDE_CONFIG_DIR`) and `settingsFile`.
//
// Choices the spec leaves open, which the tests take in both readings (each is listed in the RETURN of the test writer):
//   - `problems[].line` is `<what>. Fix: <fix>`, with or without the prefix `agent-swarm settings: `;
//   - `marksSet` is a boolean or an object of booleans: the tests ask only whether some mark is set;
//   - an unknown `CLAUDE_PLUGIN_OPTION_` name is named in `key` and `line` by its suffix in either case or by its whole name.
// Line references: `:NNN` in a test's name are lines of the settings design as the first pass read it (418 lines, 00F4B81E); `block :NNN`
// are lines of the block "As built by row UA" in the 433-line form (2042B2AA), section (2), :153-167. The block decides some of the
// choices above (the line without a prefix, `marksSet` as booleans): the tests of the first pass keep both readings, the tests at the
// end of this file (ids Wb to Wh, Wj and Wx, pass 2) hold the block's.
// Pass 3 (ids Y, at the end of the file) holds the rulings U2, U3 (a to c) and U5 of the fix round section U; they change what
// the block :158-:161 and the reader's lines say for: a mark that rounds to 0 ms (U2), a model value with a colon (U3a, Y3a), a
// UTF-16LE settings.json (U3b) and a Claude Code settings.json that is not JSON (U3c, Wx12).
// Ids Wk (the last suite) hold the order of the home folder of Claude Code's settings.json, which ccFilePath reads.
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/); one file: node --test scripts/tests/settings.test.mjs
import { test, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { foreignHits } from './foreign-names.mjs';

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

const KEYS16 = [
  'designer_model', 'lead_model', 'investigator_model', 'implementer_model', 'test_writer_model', 'reviewer_model', 'helper_model',
  'designer_effort', 'lead_effort', 'investigator_effort', 'implementer_effort', 'test_writer_effort', 'reviewer_effort',
  'helper_effort', 'check_minutes', 'close_minutes',
];
const TYPES = ['designer', 'lead', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const MODEL_DEFAULT = { lead: 'opus', investigator: 'opus', reviewer: 'opus', implementer: 'sonnet', 'test-writer': 'sonnet', helper: 'sonnet' };
const MINUTE = 60000;
// Claude Code has two marks.
const DEFAULT_MARKS = { thinkMs: 30 * MINUTE, closeMs: 60 * MINUTE };
const DEFAULTS_TEXT = 'check 30, close 60 minutes';
const splitKey = (key) => {
  const field = key.endsWith('_model') ? 'model' : 'effort';
  return { type: key.slice(0, -(field.length + 1)).replace('_', '-'), field };
};
const fixCc = (id) => (id ? `claude plugin configure ${id} --values-stdin, or /plugin configure agent-swarm; see TUNING.md` : '/plugin configure agent-swarm; see TUNING.md');
const FIX_UNKNOWN = 'remove it, or use a key of TUNING.md';

const whatModel = (key, value) => `${key} = "${value}" is not opus, sonnet, haiku or fable`;
const whatEffort = (key, value) => `${key} = "${value}" is not low, medium, high, xhigh or max`;
const whatNotNumber = (key, value) => `${key} = "${value}" is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`;
const whatOrder = (c, cl) => `check_minutes ${c} and close_minutes ${cl} do not increase, so the timer uses ${DEFAULTS_TEXT}`;
const whatUnknown = (name) => `${name} is no key of agent-swarm`;
const whatTwo = (a, b) => `two installs of agent-swarm are enabled, ${a} and ${b}`;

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

/** A plugin root that also holds a copy of the module, for the `--print` runs. */
const PLUGIN = once(() => {
  assert.ok(existsSync(MODULE), `${MODULE} is not there: scripts/settings.mjs is not written (the settings design)`);
  const r = mk('root');
  const script = join(r, 'skills', 'agent-swarm', 'scripts', 'settings.mjs');
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(MODULE, script);
  return { root: r, script };
});

const optEnv = (options) => Object.fromEntries(Object.entries(options).map(([k, v]) => [`CLAUDE_PLUGIN_OPTION_${k.toUpperCase()}`, v]));
/** A Claude Code hook's call: the options in `env`, no `settingsFile`. */
async function hook(options = {}, { cfg, env = {} } = {}) {
  return read({ env: { USERPROFILE: HOME, HOME, ...optEnv(options), CLAUDE_CONFIG_DIR: cfg ?? (await X_CFG()), ...env } });
}
/** The doctor's and the print's call: `settingsFile`. */
async function fromFile(cfg, { env = {} } = {}) {
  return read({ env: { USERPROFILE: HOME, HOME, ...env }, settingsFile: cfgFile(cfg) });
}
const baseline = once(() => hook({}));

// ---- checks -----------------------------------------------------------------------------------------------------------------

const marksSetAny = (r) => (r.marksSet !== null && typeof r.marksSet === 'object' ? Object.values(r.marksSet).some(Boolean) : Boolean(r.marksSet));
const lineOf = (what, fix) => [`${what}. Fix: ${fix}`, `agent-swarm settings: ${what}. Fix: ${fix}`];
/** One problem, with its `<what>` and `<fix>` word for word. `key` undefined: the key is not asserted. A line holds no foreign name (spec R9). */
function expectProblem(r, { key, what, fix }) {
  assert.equal(r.problems.length, 1, `one problem, got ${JSON.stringify(r.problems)}`);
  const p = r.problems[0];
  if (key !== undefined) assert.equal(p.key, key);
  assert.ok(lineOf(what, fix).includes(p.line), `the line is\n  ${p.line}\nwanted\n  ${lineOf(what, fix)[0]}`);
  assert.deepEqual(foreignHits(p.line), [], `no foreign name in a line: ${p.line}`);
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

test('K1 KEYS is the 16 keys in the order of the table of (1) (:96-114, :142; SPEC-3 R7: overdue_minutes is no key of Claude Code)', async () => {
  const { KEYS } = await api();
  assert.deepEqual([...KEYS], KEYS16);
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
  check_minutes: 30, close_minutes: 60,
};
for (const key of KEYS16) {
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
  assert.deepEqual(Object.keys(r.marks), ['thinkMs', 'closeMs']);
  for (const m of ['thinkMs', 'closeMs']) assert.equal(typeof r.marks[m], 'number', m);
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
for (const [name, ms] of [['thinkMs', 30], ['closeMs', 60]]) {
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

for (const key of KEYS16.slice(0, 14)) {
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
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc('agent-swarm@x') });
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
    expectProblem(r, { key: 'investigator_model', what: whatModel('investigator_model', bad), fix: fixCc('agent-swarm@x') });
  });
}
for (const bad of ['huge', 'none', 'extra-high', 'maxx', 'highh', 'xhigh1']) {
  test(`V8 the effort ${JSON.stringify(bad)} is not in the list of Claude Code: the default stays, one problem on the key (:133, :219)`, async () => {
    const r = await hook({ test_writer_effort: bad });
    assert.equal(r.types['test-writer'].effort, 'xhigh');
    assert.equal(r.types['test-writer'].effortSet, false);
    expectProblem(r, { key: 'test_writer_effort', what: whatEffort('test_writer_effort', bad), fix: fixCc('agent-swarm@x') });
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
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'claude-plan/sonnet'), fix: fixCc('agent-swarm@x') });
});

test('V11 effort none in Claude Code -> a problem; the effort keeps its default («The cut»; :133, :219)', async () => {
  const r = await hook({ lead_effort: 'none' });
  assert.equal(r.types.lead.effort, 'xhigh');
  assert.equal(r.types.lead.effortSet, false);
  expectProblem(r, { key: 'lead_effort', what: whatEffort('lead_effort', 'none'), fix: fixCc('agent-swarm@x') });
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
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), true);
});

for (const [key, value, field, ms] of [['check_minutes', '29', 'thinkMs', 29 * MINUTE], ['close_minutes', '45', 'closeMs', 45 * MINUTE], ['close_minutes', '90', 'closeMs', 90 * MINUTE], ['check_minutes', '1.5', 'thinkMs', 90000]]) {
  test(`M2 ${key}=${value} alone -> ${field} ${ms}, the other mark default, marksSet (:138)`, async () => {
    const r = await hook({ [key]: value });
    assert.equal(r.marks[field], ms);
    for (const f of ['thinkMs', 'closeMs']) if (f !== field) assert.equal(r.marks[f], DEFAULT_MARKS[f], f);
    assert.deepEqual(r.problems, []);
    assert.equal(marksSetAny(r), true);
  });
}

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
  assert.deepEqual(r.marks, { thinkMs: 30 * MINUTE, closeMs: 45 * MINUTE });
  assert.deepEqual(r.problems, []);
  assert.equal(marksSetAny(r), true);
});

for (const bad of ['ten', '-5', '0', '12abc', 'NaN', '1,5', 'one']) {
  test(`M7 CLOSE_MINUTES=${JSON.stringify(bad)} is no number above 0 -> the two marks default, one problem on close_minutes (:134, :136, :223)`, async () => {
    const r = await hook({ close_minutes: bad });
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumber('close_minutes', bad), fix: fixCc('agent-swarm@x') });
  });
}

test('M8 a bad mark takes the other mark back to its default, though it is good: CHECK 10, CLOSE ten (:136)', async () => {
  const r = await hook({ check_minutes: '10', close_minutes: 'ten' });
  expectDefaultMarks(r);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'close_minutes');
});

for (const key of ['check_minutes', 'close_minutes']) {
  test(`M9 ${key}="-5" names ${key} in the problem (:223)`, async () => {
    const r = await hook({ [key]: '-5' });
    expectDefaultMarks(r);
    expectProblem(r, { key, what: whatNotNumber(key, '-5'), fix: fixCc('agent-swarm@x') });
  });
}

test('M10 the problem line of a mark with the id of the enabled install, word for word (the hooks design row HD; :223, :210)', async () => {
  const r = await hook({ close_minutes: 'ten' });
  assert.equal(
    r.problems[0].line.replace(/^agent-swarm settings: /, ''),
    'close_minutes = "ten" is not a number of minutes above 0, so the timer uses check 30, close 60 minutes. Fix: claude plugin configure agent-swarm@x --values-stdin, or /plugin configure agent-swarm; see TUNING.md',
  );
});

test('M11 CHECK_MINUTES=40, CLOSE_MINUTES=30 -> the two marks default, one problem, its <what> word for word («The cut»; :224)', async () => {
  const r = await hook({ check_minutes: '40', close_minutes: '30' });
  expectDefaultMarks(r);
  expectProblem(r, { what: whatOrder(40, 30), fix: fixCc('agent-swarm@x') });
});

for (const [name, options, c, cl] of [
  ['check equals close (CHECK 60, close default 60)', { check_minutes: '60' }, 60, 60],
  ['check above close (CHECK 65, close default 60)', { check_minutes: '65' }, 65, 60],
  ['check equals close, both set (20, 20)', { check_minutes: '20', close_minutes: '20' }, 20, 20],
]) {
  test(`M12 marks that do not increase: ${name} -> defaults, one problem with the two as they act (:134, :224)`, async () => {
    const r = await hook(options);
    expectDefaultMarks(r);
    expectProblem(r, { what: whatOrder(c, cl), fix: fixCc('agent-swarm@x') });
  });
}
test('M13 a mark in a problem is written as String(n): CHECK 40.50, CLOSE 30.0 -> "check_minutes 40.5, close_minutes 30" (:211, :224)', async () => {
  const r = await hook({ check_minutes: '40.50', close_minutes: '30.0' });
  expectProblem(r, { what: whatOrder(40.5, 30), fix: fixCc('agent-swarm@x') });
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
  assert.deepEqual(r.marks, { thinkMs: 40 * MINUTE, closeMs: 60 * MINUTE });
  assert.deepEqual(r.problems, []);
});

test('M18 a number in the settings file of Claude Code that is not above 0: close_minutes 0 and -5 (numbers) -> the two marks default, a problem on close_minutes (:134, :223)', async () => {
  for (const bad of [0, -5]) {
    const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: 10, close_minutes: bad } } }));
    const r = await fromFile(cfg);
    expectDefaultMarks(r);
    assert.equal(r.problems.length, 1);
    assert.equal(r.problems[0].key, 'close_minutes');
  }
});

// ---- O: Claude Code has no overdue mark --------------------------------------------------------------------------------------

test('O1 overdue_minutes is no key in Claude Code, from a hook\'s env and from the settings file: one problem that names it, the two marks stay', async () => {
  const fromEnv = await hook({ overdue_minutes: '100', check_minutes: '20' });
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { overdue_minutes: '100', check_minutes: '20' } } }));
  for (const r of [fromEnv, await fromFile(cfg)]) {
    assert.deepEqual(r.marks, { thinkMs: 20 * MINUTE, closeMs: 60 * MINUTE });
    expectProblem(r, { key: 'overdue_minutes', what: whatUnknown('overdue_minutes'), fix: FIX_UNKNOWN });
  }
});

test('O2 close_minutes has no upper mark in Claude Code: 70, 90 and 2000 alone are good', async () => {
  for (const n of [70, 90, 2000]) {
    const r = await hook({ close_minutes: String(n) });
    assert.deepEqual(r.problems, [], `close_minutes ${n}`);
    assert.deepEqual(r.marks, { thinkMs: 30 * MINUTE, closeMs: n * MINUTE });
  }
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
  assert.deepEqual(foreignHits(p.line), []);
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
  expectProblem(r, { key: 'lead_modle', what: whatUnknown('lead_modle'), fix: FIX_UNKNOWN });
});

// ---- H: the hook reads env, the file only for the id (:144; review N3) -------------------------------------------------------------

test('H1 with a problem and no CLAUDE_CONFIG_DIR, the id comes from ~/.claude/settings.json (:144)', async () => {
  const home = mk('home2');
  put(join(home, '.claude', 'settings.json'), JSON.stringify(plug({ on: ['agent-swarm@h'] })));
  const r = await withHome(home, () => read({ env: { USERPROFILE: home, HOME: home, ...optEnv({ lead_model: 'gpt-4' }) } }));
  assert.equal(r.pluginId, 'agent-swarm@h');
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc('agent-swarm@h') });
});

test('H2 CLAUDE_CONFIG_DIR is the folder of settings.json when it is set; ~/.claude is not read then (:144)', async () => {
  const home = mk('home3');
  put(join(home, '.claude', 'settings.json'), JSON.stringify(plug({ on: ['agent-swarm@h'] })));
  const cfg = cfgDir(plug({ on: ['agent-swarm@c'] }));
  const r = await withHome(home, () => read({ env: { USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: cfg, ...optEnv({ lead_model: 'gpt-4' }) } }));
  assert.equal(r.pluginId, 'agent-swarm@c');
});

test('H3 a problem and no settings.json at all: no id, the fix names /plugin configure agent-swarm (:144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(null) });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc(undefined) });
});

test('H4 a problem and a settings.json that is not JSON: no id, the same fix (:144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir('{ not json') });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc(undefined) });
});

test('H5 a problem and no enabled install in the file (a --plugin-dir load, CLAUDE_PLUGIN_ROOT set): no id, the same fix (:92, :144, :210)', async () => {
  const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir({ enabledPlugins: { 'other@y': true } }), env: { CLAUDE_PLUGIN_ROOT: mk('root') } });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc(undefined) });
});

test('H6 a problem and two installs enabled: no id, and the problem of the hook is the one it had (a hook does not see two installs) (:92, :144, :227)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await hook({ lead_model: 'gpt-4' }, { cfg });
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc(undefined) });
});

test('H7 a problem and none enabled but one agent-swarm@ key under pluginConfigs: that key is the id (:92)', async () => {
  const cfg = cfgDir(plug({ configs: { 'agent-swarm@p': { lead_model: 'haiku' } } }));
  const r = await hook({ lead_model: 'gpt-4' }, { cfg });
  assert.equal(r.pluginId, 'agent-swarm@p');
  expectProblem(r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc('agent-swarm@p') });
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
    const r = await read({});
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
  assert.deepEqual(foreignHits(p.line), []);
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
  expectProblem(r, { key: 'reviewer_model', what: whatModel('reviewer_model', 'gpt-4'), fix: fixCc('agent-swarm@x') });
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

test('C11 marks in the file that do not increase -> the two default, the problem names the id in its fix (:224)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: '40', close_minutes: '30' } } }));
  const r = await fromFile(cfg);
  expectDefaultMarks(r);
  expectProblem(r, { what: whatOrder(40, 30), fix: fixCc('agent-swarm@x') });
});

// ---- X: a line for Claude Code holds no foreign name (spec R9) -----------------------------------------------------------------

test('X1 every problem line the reader gives for cc holds no foreign name: foreignHits(line) is [] (spec R9; :157-159)', async () => {
  const two = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const results = [
    await hook({ lead_model: 'gpt-4' }),
    await hook({ lead_model: 'claude-plan/sonnet' }),
    await hook({ lead_effort: 'none' }),
    await hook({ lead_effort: 'huge' }),
    await hook({ close_minutes: 'ten' }),
    await hook({ close_minutes: '0' }),
    await hook({ check_minutes: '40', close_minutes: '30' }),
    await hook({ overdue_minutes: '2000' }),
    await hook({ lead_modle: 'sonnet' }),
    await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(null) }),
    await fromFile(two),
    await fromFile(cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_modle: 'a', overdue_minutes: '2000' } } }))),
  ];
  let lines = 0;
  for (const r of results) {
    assert.ok(r.problems.length >= 1);
    for (const p of r.problems) {
      lines += 1;
      assert.deepEqual(foreignHits(p.line), [], p.line);
    }
  }
  assert.ok(lines >= 12, `${lines} problem lines were checked`);
});

// ---- P: node settings.mjs --print cc (:148-152) --------------------------------------------------------------------------------

/** node started on `args`, at the same time as the other cases of its suite: { status, stdout, stderr } of the run, `error` when node did not start. */
function startNode(args, { env = { ...process.env }, cwd = HOME } = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (error) => done({ error, status: null, stdout, stderr }));
    child.on('close', (status) => done({ status, stdout, stderr }));
  });
}
/**
 * The unmodified module run as the main module of a worker thread, in place of a node process: { status, stdout, stderr } as startNode gives
 * them (the exit code from the worker's 'exit' event, the output once both streams have ended). A case that needs a working folder, a
 * start by `node -e`, or a start by node's own entry (the cases of Y5c) is a process case: startNode.
 */
function startWorker(script, argv, { env = { ...process.env } } = {}) {
  return new Promise((done) => {
    const worker = new Worker(pathToFileURL(script), { argv, env, stdout: true, stderr: true });
    let stdout = '';
    let stderr = '';
    let status;
    const ended = (stream) => new Promise((resolve) => stream.on('end', resolve));
    const streams = [ended(worker.stdout), ended(worker.stderr)];
    worker.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    worker.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    worker.on('error', (error) => (stderr += `worker error: ${error.stack}`));
    const exited = new Promise((resolve) => worker.on('exit', (code) => ((status = code), resolve())));
    Promise.all([exited, ...streams]).then(() => done({ status, stdout, stderr }));
  });
}
const printed = (run) => {
  const lines = run.stdout.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return { status: run.status, lines, stdout: run.stdout, stderr: run.stderr };
};
/** The environment of a `--print` run: this process's, with the folder of Claude Code's settings.json (`cfg`) and `env` set. */
const printEnv = ({ cfg, env = {} }) => ({
  ...(cfg ? { CLAUDE_CONFIG_DIR: cfg } : {}),
  ...env,
});

/**
 * What `node settings.mjs --print cc` prints and exits with, from `printLines`, which that command calls: the lines joined by a
 * line break with one at the end on stdout, exit 1 when there is a problem, else 0. `process.env` holds the run's variables for the
 * one synchronous call (no await between the set and the restore, so a case that runs at the same time never sees them).
 */
async function runPrint(opts = {}) {
  const { printLines } = await api();
  assert.equal(typeof printLines, 'function', `${MODULE} does not export printLines`);
  const set = printEnv(opts);
  const before = Object.keys(set).map((name) => [name, process.env[name]]);
  Object.assign(process.env, set);
  let result;
  try {
    result = printLines();
  } finally {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  const stdout = `${result.lines.join('\n')}\n`;
  return { status: result.failed ? 1 : 0, lines: result.lines, stdout, stderr: '' };
}

/** The command itself: `node <copy of the module> --print cc` with the environment of `runPrint`, the run's output split in lines. */
async function runPrintProcess(opts = {}) {
  const { script } = await PLUGIN();
  const run = await startNode([script, '--print', 'cc'], { env: { ...process.env, ...printEnv(opts) } });
  assert.equal(run.error, undefined, String(run.error));
  assert.notEqual(run.stdout, '', `--print cc printed nothing; exit ${run.status}; stderr: ${run.stderr}`);
  return printed(run);
}

const SET_CC = {
  designer_model: 'haiku', lead_model: 'sonnet', lead_effort: 'high', investigator_effort: 'low', test_writer_model: 'fable',
  test_writer_effort: 'max', helper_model: 'haiku', check_minutes: '40',
};
const printCcSet = once(() => runPrint({ cfg: cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': SET_CC } })) }));
const printCcDefault = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'] }));
  return { ...(await runPrint({ cfg })), cfg };
});
const printCcNone = once(async () => {
  const cfg = cfgDir({ enabledPlugins: { 'other@y': true } });
  return { ...(await runPrint({ cfg })), cfg };
});
const printCcTwo = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  return { ...(await runPrint({ cfg })), cfg };
});
const printCcProblem = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'gpt-4', helper_effort: 'low' } } }));
  return { ...(await runPrint({ cfg })), cfg };
});
const printCcMarkProblem = once(async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: '10', close_minutes: 'ten' } } }));
  return { ...(await runPrint({ cfg })), cfg };
});
const typeLine = (t, model, modelSet, effort, effortSet) =>
  `${t}: model ${model} (${modelSet ? 'set' : 'default'}), effort ${effort} (${effortSet ? 'set' : 'default'})`;
const DESIGNER_MODEL_TEXT = "main's model";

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
for (const [i, t] of TYPES.entries()) {
  const dm = t === 'designer' ? DESIGNER_MODEL_TEXT : MODEL_DEFAULT[t];
  test(`P6 --print cc, line ${i + 2}: the default line of ${t} is "${typeLine(t, dm, false, 'xhigh', false)}" (:150)`, async () => {
    const p = await printCcDefault();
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

test('P12 --print cc, marks line, all default: "marks: check 30 (default), close 60 (default) minutes" (:151)', async () => {
  const p = await printCcDefault();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default) minutes');
});
test('P13 --print cc, marks line with check 40 set, close default (:151)', async () => {
  const p = await printCcSet();
  assert.equal(p.lines[8], 'marks: check 40 (set), close 60 (default) minutes');
});
test('P15 --print cc, after a problem on a mark the marks line shows the two defaults, each (default) (:151)', async () => {
  const p = await printCcMarkProblem();
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default) minutes');
});

test('P17 --print cc, a model problem: "problem: <what>. Fix: <fix>" with the id, after the marks line (:152, :208)', async () => {
  const p = await printCcProblem();
  assert.equal(p.lines.length, 10, p.stdout);
  assert.equal(p.lines[9], `problem: ${whatModel('lead_model', 'gpt-4')}. Fix: ${fixCc('agent-swarm@x')}`);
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
test('P23 --print cc, an unknown key: "problem: lead_modle is no key of agent-swarm. Fix: remove it, or use a key of TUNING.md" (:226)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_modle: 'sonnet' } } }));
  const p = await runPrint({ cfg });
  assert.equal(p.status, 1);
  assert.equal(p.lines[9], `problem: ${whatUnknown('lead_modle')}. Fix: ${FIX_UNKNOWN}`);
});

test('P24 the lines come in order: first line, the seven types, the marks line, then the problems; no other line (:148-152)', async () => {
  for (const p of [await printCcDefault(), await printCcSet()]) {
    assert.equal(p.lines.length, 9, p.stdout);
    TYPES.forEach((t, i) => assert.ok(p.lines[1 + i].startsWith(`${t}: model `), p.lines[1 + i]));
    assert.ok(p.lines[8].startsWith('marks: check '));
    assert.ok(p.lines[8].endsWith(' minutes'));
  }
});

test('P25 --print exits 0 with no problem: with an enabled install and with none enabled (:148)', async () => {
  for (const p of [await printCcDefault(), await printCcSet(), await printCcNone()]) {
    assert.equal(p.status, 0, p.stdout + p.stderr);
  }
});
test('P26 --print exits 1 when there is a problem: a model, a mark, two installs (:148)', async () => {
  for (const p of [await printCcProblem(), await printCcMarkProblem(), await printCcTwo()]) {
    assert.equal(p.status, 1, p.stdout + p.stderr);
  }
});

test('P27 --print cc with an env option set and a file without it prints the file\'s value: the option in env is not read («The cut»; :152)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }));
  const p = await runPrint({ cfg, env: optEnv({ lead_model: 'haiku', check_minutes: '10' }) });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.equal(p.lines[2], typeLine('lead', 'opus', false, 'xhigh', false));
  assert.equal(p.lines[7], typeLine('helper', 'haiku', true, 'xhigh', false));
  assert.equal(p.lines[8], 'marks: check 30 (default), close 60 (default) minutes');
});
test('P28 --print cc with an env option set and a file that holds another value prints the file\'s (:152)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' } } }));
  const p = await runPrint({ cfg, env: optEnv({ lead_model: 'haiku' }) });
  assert.equal(p.lines[2], typeLine('lead', 'sonnet', true, 'xhigh', false));
});

test('P31 every line of --print cc holds no foreign name: foreignHits is [] on the default, set, problem, two-installs and no-install prints (spec R9; :152)', async () => {
  for (const p of [await printCcDefault(), await printCcSet(), await printCcNone(), await printCcTwo(), await printCcProblem(), await printCcMarkProblem()]) {
    for (const line of p.lines) assert.deepEqual(foreignHits(line), [], line);
  }
});

// =================================================================================================================================
// Pass 2 (row UA-t). The block "As built by row UA" of the settings design (433 lines, SHA-256 2042B2AA), section (2), lines :153-167,
// states what the lines above it left open. Tests below carry `(block :NNN)` for a line of that block. Their ids start with `W`:
// Wa..Wi are the nine places the caller listed (a to i), Wx the lines of the block that the first pass left open.
// =================================================================================================================================

const whatNotNumberRaw = (key, raw) => `${key} = ${raw} is not a number of minutes above 0, so the timer uses ${DEFAULTS_TEXT}`;
const USAGE_LINE = 'usage: node settings.mjs --print cc';

// ---- b: a settings.json that cannot be read (block :160) -------------------------------------------------------------------------

test('Wb1 a settings.json that cannot be read (its path is a folder): "<path> cannot be read (EISDIR)", key settings.json, the defaults, no id, the fix names the file (block :160, :154)', async () => {
  const cfg = mk('cfg-as-dir');
  const file = cfgFile(cfg);
  mkdirSync(file);
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'settings.json', what: `${file} cannot be read (EISDIR)`, fix: `edit ${file}; see TUNING.md` });
});

// ---- c: a mark that is a boolean, an array or an object (block :163, :158) -----------------------------------------------------

for (const [label, value, raw] of [
  ['true', true, 'true'], ['false', false, 'false'], ['an array [40]', [40], '[40]'], ['an empty array', [], '[]'],
  ['an object {"m":40}', { m: 40 }, '{"m":40}'], ['an empty object', {}, '{}'],
]) {
  test(`Wc1 a mark that is ${label} (settings file of Claude Code) is the "not a number" problem; the two marks take their defaults (block :163)`, async () => {
    const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: 10, close_minutes: value } } }));
    const r = await fromFile(cfg);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumberRaw('close_minutes', raw), fix: fixCc('agent-swarm@x') });
  });
}
test('Wc2 a mark that is an array in the settings file of Claude Code: close_minutes [70] is the "not a number" problem, bare JSON in the line (block :163, :158)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { close_minutes: [70] } } }));
  const r = await fromFile(cfg);
  expectDefaultMarks(r);
  expectProblem(r, { key: 'close_minutes', what: whatNotNumberRaw('close_minutes', '[70]'), fix: fixCc('agent-swarm@x') });
});
for (const [number, raw] of [[0, '0'], [-5, '-5']]) {
  test(`Wc3 a number from a settings file is bare in the line: close_minutes ${raw} (block :158; :134)`, async () => {
    const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { close_minutes: number } } }));
    const r = await fromFile(cfg);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'close_minutes', what: whatNotNumberRaw('close_minutes', raw), fix: fixCc('agent-swarm@x') });
  });
}

// ---- d: the keys of the problems that have no settings key (block :154, :160) --------------------------------------------------

for (const [name, options, c, cl] of [
  ['check 40, close 30', { check_minutes: '40', close_minutes: '30' }, 40, 30],
  ['check 60 equal to the default close 60', { check_minutes: '60' }, 60, 60],
]) {
  test(`Wd3 marks that do not increase (${name}): the key is check_minutes whichever mark is the cause (block :154)`, async () => {
    const r = await hook(options);
    expectDefaultMarks(r);
    expectProblem(r, { key: 'check_minutes', what: whatOrder(c, cl), fix: fixCc('agent-swarm@x') });
  });
}
test('Wd5 two installs enabled: the problem\'s key is enabledPlugins (block :154)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await fromFile(cfg);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].key, 'enabledPlugins');
});
// ---- e and f: three or more enabled installs; the fix of the two-installs row (block :162) ------------------------------------

const FIX_TWO = 'disable one: claude plugin disable <id>';
test('Wf1 two installs enabled: the line is word for word, with <id> as written (block :162; :227)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b'] }));
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectProblem(r, { key: 'enabledPlugins', what: whatTwo('agent-swarm@a', 'agent-swarm@b'), fix: FIX_TWO });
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
  expectProblem(r, { key: 'enabledPlugins', what: '3 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b and agent-swarm@c', fix: FIX_TWO });
});
test('We2 four installs enabled: the count is the number, the last name follows " and " (block :162)', async () => {
  const cfg = cfgDir(plug({ on: ['agent-swarm@a', 'agent-swarm@b', 'agent-swarm@c', 'agent-swarm@d'] }));
  const r = await fromFile(cfg);
  assert.equal(r.problems.length, 1);
  const line = r.problems[0].line;
  assert.ok(line.startsWith('4 installs of agent-swarm are enabled, agent-swarm@a, agent-swarm@b, '), line);
  assert.ok(line.endsWith(' and agent-swarm@d. Fix: disable one: claude plugin disable <id>'), line);
  assert.deepEqual(foreignHits(line), [], line);
});

// ---- h: a command line other than --print cc (block :165) ----------------------------------------------------------------

async function runArgs(args) {
  const { script } = await PLUGIN();
  return startWorker(script, args);
}
describe('settings.mjs as a command: a command line other than --print cc (block :165)', { concurrency: 8 }, () => {
  for (const args of [['--print'], ['--print', 'cc', 'extra'], ['--print', 'codex'], ['--prnt', 'cc'], ['cc'], ['--print', 'cc', 'cc'], ['cc', '--print'], ['-p', 'cc']]) {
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
  test('Wh3 the good command line still prints and exits by the problems: --print cc with no problem exits 0, no stderr (block :165 keeps :148)', async () => {
    const cfg = cfgDir(plug({ on: ['agent-swarm@x'] }));
    const cc = await runPrintProcess({ cfg });
    assert.equal(cc.status, 0);
    assert.equal(cc.stderr, '');
    // The other cases of this file take the lines from printLines in the test process: the command prints the same lines.
    assert.equal(cc.stdout, (await runPrint({ cfg })).stdout);
  });
  test('Wh4 --print cc with a problem: the command exits 1 and prints the lines that printLines gives, the problem line last (block :165 keeps :148, :152)', async () => {
    const cc = { cfg: cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'gpt-4' } } })) };
    const ccProcess = await runPrintProcess(cc);
    const inProcess = await runPrint(cc);
    assert.equal(ccProcess.status, 1, ccProcess.stdout + ccProcess.stderr);
    assert.equal(ccProcess.stderr, '');
    assert.equal(ccProcess.stdout, inProcess.stdout);
    assert.ok(ccProcess.lines.at(-1).startsWith(`problem: ${whatModel('lead_model', 'gpt-4')}. Fix: `), ccProcess.stdout);
  });
  test('Wh5 a worker thread and a node process give the same stdout, stderr and exit code on the module: no argument (exit 1, stderr), --print cc with a good file (exit 0, its lines), --print cc with a bad value (exit 1, a problem line)', async () => {
    const { script } = await PLUGIN();
    const good = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' } } }));
    const bad = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'gpt-4' } } }));
    for (const [args, env] of [[[], {}], [['--print', 'cc'], { CLAUDE_CONFIG_DIR: good }], [['--print', 'cc'], { CLAUDE_CONFIG_DIR: bad }]]) {
      const childEnv = { ...process.env, ...env };
      const [viaProcess, viaWorker] = await Promise.all([startNode([script, ...args], { env: childEnv }), startWorker(script, args, { env: childEnv })]);
      assert.equal(viaProcess.error, undefined, String(viaProcess.error));
      assert.deepEqual(viaWorker, { status: viaProcess.status, stdout: viaProcess.stdout, stderr: viaProcess.stderr }, `node settings.mjs ${args.join(' ')}`);
    }
  });
});

// ---- j: no harness: the result of Claude Code (SPEC-3 R7) ------------------------------------------------------------------

test('Wj1 readSettings with no harness and with harness "cc" give the same result: from the environment of a hook, and from a settings file', async () => {
  const { readSettings } = await api();
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet', close_minutes: '45', lead_modle: 'x' } } }));
  const hookEnv = { USERPROFILE: HOME, HOME, ...optEnv({ lead_model: 'gpt-4', helper_effort: 'low' }), CLAUDE_CONFIG_DIR: cfg };
  for (const [what, opts] of [['a hook', { env: hookEnv }], ['a settings file', { env: { USERPROFILE: HOME, HOME }, settingsFile: cfgFile(cfg) }]]) {
    const without = readSettings(opts);
    assert.deepEqual(readSettings({ ...opts, harness: 'cc' }), without, what);
    assert.equal(without.problems.length, 1, `${what}: one problem, so that the two results are worth comparing: ${JSON.stringify(without.problems)}`);
    assert.equal(without.types.lead.model, what === 'a hook' ? 'opus' : 'sonnet', what);
  }
});
test('Wj2 readSettings with no argument reads process.env and gives the defaults of Claude Code: no TypeError', async () => {
  const { readSettings } = await api();
  const r = readSettings();
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.marks, DEFAULT_MARKS);
  expectDefaultTypes(r);
});

// ---- x: lines of the block that the first pass left open ---------------------------------------------------------------------

test('Wx1 DEFAULTS is one flat frozen object keyed by the 16 keys, the marks numbers of minutes 30 and 60, the other fourteen strings (block :156)', async () => {
  const { DEFAULTS } = await api();
  assert.deepEqual(Object.keys(DEFAULTS).sort(), [...KEYS16].sort());
  assert.equal(Object.isFrozen(DEFAULTS), true);
  assert.deepEqual([DEFAULTS.check_minutes, DEFAULTS.close_minutes], [30, 60]);
  for (const key of KEYS16.slice(0, 14)) assert.equal(typeof DEFAULTS[key], 'string', key);
  assert.equal(DEFAULTS.designer_model, 'inherit');
});
test('Wx2 marksSet is { thinkMs, closeMs }, each a boolean: none set, one set, all set (block :155)', async () => {
  assert.deepEqual((await hook({})).marksSet, { thinkMs: false, closeMs: false });
  assert.deepEqual((await hook({ close_minutes: '45' })).marksSet, { thinkMs: false, closeMs: true });
  assert.deepEqual((await hook({ check_minutes: '10', close_minutes: '20' })).marksSet, { thinkMs: true, closeMs: true });
});
test('Wx3 marksSet after a problem on a mark or on the order: the marks are the defaults, all false (block :155; :136)', async () => {
  const none = { thinkMs: false, closeMs: false };
  assert.deepEqual((await hook({ check_minutes: '10', close_minutes: 'ten' })).marksSet, none);
  assert.deepEqual((await hook({ check_minutes: '40', close_minutes: '30' })).marksSet, none);
});
test('Wx4 problems[].line is "<what>. Fix: <fix>" with no prefix of the caller (block :154)', async () => {
  const hookRun = await hook({ lead_model: 'gpt-4' });
  assert.equal(hookRun.problems[0].line, `lead_model = "gpt-4" is not opus, sonnet, haiku or fable. Fix: ${fixCc('agent-swarm@x')}`);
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
test('Wx14 the reader makes no problem for the availableModels row: a model outside availableModels is no problem of the reader (block :166), with a control that the same file shows a bad value', async () => {
  const settings = { ...plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }), availableModels: ['sonnet'] };
  const r = await fromFile(cfgDir(settings));
  assert.deepEqual(r.problems, []);
  assert.equal(r.types.helper.model, 'haiku');
  const control = await fromFile(cfgDir({ ...settings, pluginConfigs: { 'agent-swarm@x': { options: { helper_model: 'haiku', lead_model: 'gpt-4' } } } }));
  assert.deepEqual(control.problems.map((p) => p.key), ['lead_model']);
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
async function runNode(args, { env = {}, cwd = HOME } = {}) {
  const run = await startNode(args, { env: { ...process.env, ...env }, cwd });
  assert.equal(run.error, undefined, String(run.error));
  return run;
}

// ---- Y2: U2, a mark that rounds to 0 ms (the fix round) -------------------------------------------------------------------

const ROUNDS_TO_ZERO = /rounds to 0 milliseconds/;
const NOT_ABOVE_ZERO = 'is not a number of minutes above 0';
const U2_SAYS = 'U2: a mark that rounds to 0 ms gets a line that says it rounds to 0 milliseconds';

for (const raw of ['0.000008', '0.000001', '1e-6']) {
  test(`Y2a ruling U2: check_minutes "${raw}" rounds to 0 ms -> one problem on check_minutes that says it rounds to 0 milliseconds and not "${NOT_ABOVE_ZERO}"; the two marks take their defaults (hook)`, async () => {
    const r = await hook({ check_minutes: raw });
    expectDefaultMarks(r);
    const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.equal(p.key, 'check_minutes');
    assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
    assert.equal(p.line.includes(NOT_ABOVE_ZERO), false, `that cause is false for ${raw}: ${p.line}`);
    assert.ok(p.line.endsWith(`. Fix: ${fixCc('agent-swarm@x')}`), p.line);
    assert.deepEqual(foreignHits(p.line), [], p.line);
    const control = onlyProblem(await hook({ check_minutes: '-5' }), "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.ok(control.line.includes(NOT_ABOVE_ZERO), `control: "-5" keeps the old line: ${control.line}`);
  });
}

test('Y2b ruling U2: the same in the settings file of Claude Code, as a number (0.000001) and as strings ("1e-6", "0.000008"): the key, the phrase, the defaults, the fix', async () => {
  for (const value of [0.000001, '1e-6', '0.000008']) {
    const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { check_minutes: value } } }));
    const r = await fromFile(cfg);
    expectDefaultMarks(r);
    const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
    assert.equal(p.key, 'check_minutes', `${JSON.stringify(value)}`);
    assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
    assert.equal(p.line.includes(NOT_ABOVE_ZERO), false, p.line);
    assert.ok(p.line.endsWith(`. Fix: ${fixCc('agent-swarm@x')}`), p.line);
  }
});

test('Y2c ruling U2: close_minutes "1e-6" rounds to 0 ms: one problem on close_minutes that says so, the marks default', async () => {
  const r = await hook({ close_minutes: '1e-6' });
  expectDefaultMarks(r);
  const p = onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so");
  assert.equal(p.key, 'close_minutes');
  assert.match(p.line, ROUNDS_TO_ZERO, `${U2_SAYS}, got: ${p.line}`);
});

test('Y2d ruling U2: a refused mark takes the other mark back to its default: check_minutes "1e-6" with close_minutes 45 -> the two defaults, none set', async () => {
  const r = await hook({ check_minutes: '1e-6', close_minutes: '45' });
  expectDefaultMarks(r);
  assert.equal(onlyProblem(r, "U2: a mark that rounds to 0 ms gets a problem that says so").key, 'check_minutes');
});

for (const [raw, ms] of [['0.000009', 1], ['0.000015', 1]]) {
  test(`Y2e ruling U2 (kept): check_minutes "${raw}" rounds to ${ms} ms and is taken: no problem, thinkMs ${ms}, set`, async () => {
    const r = await hook({ check_minutes: raw });
    assert.deepEqual(r.problems, []);
    assert.equal(r.marks.thinkMs, ms);
    assert.deepEqual(r.marksSet, { thinkMs: true, closeMs: false });
  });
}

// The reviewer's pin on U2: the new line is for a mark above 0 that rounds to 0 ms; "0", 0 and a negative value keep today's line.
for (const key of ['check_minutes', 'close_minutes']) {
  test(`Y2f ruling U2 (kept, the reviewer's pin): ${key} "0", "-5" and "-0.000001" in Claude Code keep today's line "is not a number of minutes above 0", and not the line of a mark that rounds to 0 ms`, async () => {
    for (const raw of ['0', '-5', '-0.000001']) {
      const r = await hook({ [key]: raw });
      expectDefaultMarks(r);
      expectProblemFor(`U2 kept: ${key} "${raw}" is not above 0, its line is today's`, r, { key, what: whatNotNumber(key, raw), fix: fixCc('agent-swarm@x') });
      assert.doesNotMatch(r.problems[0].line, ROUNDS_TO_ZERO);
    }
  });
}

// ---- Y3a: U3a, a model value with a colon: the model-list line of Claude Code (the fix round) -----------------------------------

// Claude Code has no `<model>:<effort>` form: a value with a colon, whatever stands before or after it, is a model that is not in the list.
for (const value of [
  'foo:bar', 'claude-plan/sonnet:fast', 'foo:high:bar', 'claude-plan/sonnet:high', 'sonnet:HIGH', 'some-prov/Mixed-Case:Max', 'claude-plan/haiku:none',
  'sonnet:h', 'a:high', 'foo:bar:high', 'claude-plan/sonnet: High', ':high', 'sonnet:', 'claude-plan/sonnet:', ':',
]) {
  test(`Y3a ruling U3a, Claude Code: lead_model "${value}" has a colon -> the model-list line of Claude Code, never a holds-an-effort line; the default stays`, async () => {
    const r = await hook({ lead_model: value });
    assert.equal(r.types.lead.modelSet, false);
    assert.equal(r.types.lead.model, 'opus');
    assert.equal(r.types.lead.provider, undefined);
    expectProblemFor('U3a: a model with a colon gets the model-list line', r, { key: 'lead_model', what: whatModel('lead_model', value), fix: fixCc('agent-swarm@x') });
  });
}

// ---- Y3b: U3b, a settings.json in UTF-16LE (the fix round) -------------------------------------------------------------------

const UTF16_JSON = '{\r\n  "lead_model": "sonnet",\r\n  "check_minutes": "10"\r\n}\r\n';
/** What `>` of Windows PowerShell 5.1 writes: a byte order mark FF FE, then the text in UTF-16LE. */
const utf16le = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
/** A folder whose settings.json holds these bytes. */
function cfgDirBytes(bytes) {
  const d = mk('cfg');
  put(join(d, 'settings.json'), bytes);
  return d;
}

test('Y3b1 ruling U3b: a settings.json of Claude Code in UTF-16LE -> one problem on settings.json whose line names the encoding and holds no NUL character; no id, no values', async () => {
  const cfg = cfgDirBytes(utf16le(UTF16_JSON));
  const file = cfgFile(cfg);
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  expectDefaultTypes(r);
  expectDefaultMarks(r);
  const p = onlyProblem(r, "U3b: a UTF-16LE settings.json gets a problem that names the encoding");
  assert.equal(p.key, 'settings.json');
  assert.ok(p.line.includes(file), p.line);
  assert.match(p.line, /UTF-16/i, `U3b: the line names the encoding, got: ${JSON.stringify(p.line)}`);
  assert.equal(p.line.includes('\u0000'), false, `U3b: no NUL character in the line ${JSON.stringify(p.line)}`);
  // U3b, pinned after the two authors' readings differed: the fix names the act that ends the problem, a save as UTF-8.
  assert.ok(p.line.endsWith(`. Fix: save ${file} as UTF-8; see TUNING.md`), p.line);
});

test('Y3b2 ruling U3b: --print cc on a UTF-16LE settings.json: exit 1, one problem line that names the encoding, no NUL character in the output', async () => {
  const p = await runPrint({ cfg: cfgDirBytes(utf16le(UTF16_JSON)) });
  assert.equal(p.status, 1, p.stdout);
  assert.equal(p.stdout.includes('\u0000'), false, `U3b: no NUL character in the output ${JSON.stringify(p.stdout.slice(0, 200))}`);
  const problems = printedProblems(p);
  assert.equal(problems.length, 1, p.stdout);
  assert.match(problems[0], /UTF-16/i, `U3b: the printed problem names the encoding, got: ${problems[0]}`);
});

test('Y3b3 ruling U3b (control, kept): a settings.json in UTF-8 with a byte order mark is still read: values set, no problem', async () => {
  const json = JSON.stringify(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet', check_minutes: '10' } } }));
  const r = await fromFile(cfgDirBytes(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(json, 'utf8')])));
  assert.deepEqual(r.problems, []);
  assert.equal(r.types.lead.model, 'sonnet');
  assert.equal(r.types.lead.modelSet, true);
  assert.equal(r.marks.thinkMs, 10 * MINUTE);
});

// ---- Y3c: U3c, a Claude Code settings.json that is not JSON (the fix round) ----------------------------------------------

// The caller's answer (reading A): readSettings({ settingsFile }) on a file that is not JSON, or whose JSON is no object:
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
  assert.deepEqual(foreignHits(p.line), [], p.line);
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
    const p = await runPrint({ cfg });
    assert.equal(p.status, 1, `U3c: --print cc on a settings.json that is not JSON exits 1, got ${p.status}; the output starts: ${p.lines[0]}`);
    assert.equal(p.lines[0].includes('no enabled install'), false, `U3c: the first line does not say "no enabled install": ${p.lines[0]}`);
    const problems = printedProblems(p);
    assert.equal(problems.length, 1, `U3c: one problem line is printed: ${p.stdout}`);
    assert.ok(problems[0].includes(cfgFile(cfg)), problems[0]);
    assert.deepEqual(foreignHits(problems[0]), [], problems[0]);
  });
}

test('Y3c4 ruling U3c (kept, block :161): no settings.json at all -> readSettings gives no id, no values, no problem; --print cc exits 0 with "no enabled install in <path>; the defaults are shown"', async () => {
  const cfg = cfgDir(null);
  const r = await fromFile(cfg);
  assert.equal(r.pluginId, undefined);
  assert.deepEqual(r.problems, []);
  const p = await runPrint({ cfg });
  assert.equal(p.status, 0, p.stdout);
  assert.equal(p.lines[0], `agent-swarm settings: no enabled install in ${cfgFile(cfg)}; the defaults are shown`);
  assert.deepEqual(printedProblems(p), []);
});

test('Y3c5 ruling U3c (kept): a hook call, which reads the file only for the id of its own problem, stays silent on a settings.json that is not JSON or no object: its one problem is the value\'s, with no id in the fix', async () => {
  for (const text of ['{ not json', '[]']) {
    const r = await hook({ lead_model: 'gpt-4' }, { cfg: cfgDir(text) });
    expectProblemFor("U3c (kept): a hook call stays silent on a settings.json that is not JSON", r, { key: 'lead_model', what: whatModel('lead_model', 'gpt-4'), fix: fixCc(undefined) });
  }
});

// ---- Y5: U5, the tests the review's copies need (the fix round) ---------------------------------------------------------

test('Y5b ruling U5, line 152 (kept): Claude Code lead_model ":high" -> the model-list line of Claude Code, in a hook call and in --print cc (exit 1)', async () => {
  const hookRun = await hook({ lead_model: ':high' });
  expectProblemFor("U5 (kept): a model with an empty part around its colon gets the model-list line", hookRun, { key: 'lead_model', what: whatModel('lead_model', ':high'), fix: fixCc('agent-swarm@x') });
  const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: ':high' } } }));
  const p = await runPrint({ cfg });
  assert.equal(p.status, 1, p.stdout);
  assert.deepEqual(printedProblems(p), [`problem: ${whatModel('lead_model', ':high')}. Fix: ${fixCc('agent-swarm@x')}`]);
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
  const r = mk('root');
  const dir = join(r, 'skills', 'agent-swarm', 'scripts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'settings.mjs'), withoutMain(readFileSync(MODULE, 'utf8')));
  writeFileSync(join(dir, 'probe.mjs'), `${NO_MAIN}console.log(typeof import.meta.main);\n`);
  return { root: r, dir, script: join(dir, 'settings.mjs'), probe: join(dir, 'probe.mjs') };
});
const STARTS = [['a node with import.meta.main (this node)', PLUGIN], ['a node without import.meta.main (the copy deletes it)', PLUGIN_NO_MAIN]];
const importerCode = (script) => `const m = await import(${JSON.stringify(pathToFileURL(script).href)}); console.log('importer ran', typeof m.readSettings, typeof m.KEYS);`;

describe('settings.mjs as a command: the start as a script, lines 384-390 of the reader', { concurrency: 8 }, () => {
  test('Y5c0 lines 384-390 (ruling U5): the copy of the module has no import.meta.main: its probe prints "undefined"', async () => {
    const { probe } = await PLUGIN_NO_MAIN();
    const run = await runNode([probe]);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), 'undefined');
  });

  for (const [label, plugin] of STARTS) {
    test(`Y5c1 lines 384-390 (ruling U5), ${label}: node settings.mjs --print cc as a script prints its lines and exits 0, or 1 with a problem`, async () => {
      const { script } = await plugin();
      const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'sonnet' } } }));
      const run = await runNode([script, '--print', 'cc'], { env: { CLAUDE_CONFIG_DIR: cfg } });
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(run.stderr, '');
      const lines = run.stdout.split(/\r?\n/);
      assert.equal(lines[0], `agent-swarm settings of agent-swarm@x in ${cfgFile(cfg)} (a --settings file and managed settings are not read)`);
      assert.equal(lines[2], 'lead: model sonnet (set), effort xhigh (default)');
      const bad = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { lead_model: 'gpt-4' } } }));
      const run2 = await runNode([script, '--print', 'cc'], { env: { CLAUDE_CONFIG_DIR: bad } });
      assert.equal(run2.status, 1, run2.stdout + run2.stderr);
      assert.equal(run2.stdout.split(/\r?\n/).filter((l) => l.startsWith('problem: ')).length, 1, run2.stdout);
    });

    test(`Y5c2 lines 384-390 (ruling U5), ${label}: started by a relative path (cwd the scripts folder, argument settings.mjs) it runs as a script`, async () => {
      const { script } = await plugin();
      const cfg = cfgDir(plug({ on: ['agent-swarm@x'], configs: { 'agent-swarm@x': { helper_model: 'haiku' } } }));
      const run = await runNode(['settings.mjs', '--print', 'cc'], { cwd: dirname(script), env: { CLAUDE_CONFIG_DIR: cfg } });
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(run.stdout.split(/\r?\n/)[0], `agent-swarm settings of agent-swarm@x in ${cfgFile(cfg)} (a --settings file and managed settings are not read)`);
      assert.equal(run.stdout.split(/\r?\n/)[7], 'helper: model haiku (set), effort xhigh (default)');
    });

    // On this node the module's own copy gets the same two command lines (no argument, --print codex) and the same checks in Wh2 and Wh1.
    if (plugin !== PLUGIN) test(`Y5c3 lines 384-390 (ruling U5), ${label}: as a script with no argument, or with an argument that is no --print cc: nothing on stdout, a line on stderr, exit 1`, async () => {
      const { script } = await plugin();
      const none = await runNode([script]);
      assert.equal(none.status, 1, none.stdout + none.stderr);
      assert.equal(none.stdout, '');
      const err = none.stderr.replace(/\r?\n$/, '');
      assert.ok(err.startsWith('settings.mjs: ') && err.endsWith(USAGE_LINE) && !err.includes('\n'), err);
      const other = await runNode([script, '--print', 'codex']);
      assert.equal(other.status, 1, other.stdout + other.stderr);
      assert.equal(other.stdout, '');
      assert.equal(other.stderr.replace(/\r?\n$/, ''), `settings.mjs: cannot use --print codex; ${USAGE_LINE}`);
    });

    test(`Y5c4 lines 384-390 (ruling U5), ${label}: imported by a script it prints no line and runs no command: the importer's own output only, exit 0`, async () => {
      const { script } = await plugin();
      const importer = join(mk('importer'), 'importer.mjs');
      put(importer, `${importerCode(script)}\n`);
      const run = await runNode([importer]);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(run.stdout.trim(), 'importer ran function object');
      assert.equal(run.stderr, '');
    });

    test(`Y5c5 lines 384-390 (ruling U5), ${label}: imported by a command whose argv[1] names no file (node -e CODE no-such-file): it runs no command, exit 0, nothing on stderr`, async () => {
      const { script } = await plugin();
      const run = await runNode(['--input-type=module', '-e', importerCode(script), 'no-such-file-for-argv1']);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(run.stdout.trim(), 'importer ran function object');
      assert.equal(run.stderr, '');
    });

    test(`Y5c6 lines 384-390 (ruling U5), ${label}: imported by a command with no argv[1] (node -e CODE): it runs no command, exit 0, nothing on stderr`, async () => {
      const { script } = await plugin();
      const run = await runNode(['--input-type=module', '-e', importerCode(script)]);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(run.stdout.trim(), 'importer ran function object');
      assert.equal(run.stderr, '');
    });
  }
});

describe('Wk ccFilePath: the home folder of Claude Code\'s settings.json is USERPROFILE, then HOME, then os.homedir()', () => {
  const A = join('C:', 'zz-homeA');
  const B = join('C:', 'zz-homeB');
  const file = (home) => join(home, '.claude', 'settings.json');
  test('Wk1 USERPROFILE and HOME: USERPROFILE is first', async () => assert.equal((await api()).ccFilePath({ USERPROFILE: A, HOME: B }), file(A)));
  test('Wk2 HOME and no USERPROFILE: HOME', async () => assert.equal((await api()).ccFilePath({ HOME: B }), file(B)));
  test('Wk3 HOME and an empty USERPROFILE: HOME', async () => assert.equal((await api()).ccFilePath({ USERPROFILE: '', HOME: B }), file(B)));
  test('Wk4 neither: os.homedir()', async () => assert.equal((await api()).ccFilePath({}), file(homedir())));
});
