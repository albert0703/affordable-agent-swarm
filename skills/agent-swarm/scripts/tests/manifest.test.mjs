// Tests for the `userConfig` of the plugin's manifest, `.claude-plugin/plugin.json` (piece UC of the settings design, «The cut», row UC;
// spec R18, M25). The manifest is where Claude Code's user sets the model and the effort of an agent type and the timer's marks.
//
// What row UC's cell "What its tests hold" asks, one test group each:
//   - the keys of `userConfig` equal `KEYS` of `../settings.mjs` (the reader's 17 keys), in order;
//   - per option, `type` is the table of section (1)'s `type` (`string`), `title` and `description` are the table's words;
//   - per option, no `options`, `default`, `required` or `min`.
// Nothing else of the manifest is held: its name, version and description are no clause of the row.
//
// The table of (1) stands below as `TABLE`, written out word for word from the settings design (a title or a description of this
// file is the table's words and no wording of the test's own; the table gives words for all 17 keys, so no field is held only as "not
// empty"). A test never builds an expected text from the manifest it checks. `KEYS` is the one thing taken from code: the reader's
// list (`settings.mjs`, merged), which the table's first column must equal (test T1).
//
// Where the manifest comes from: `<repository root>/.claude-plugin/plugin.json`, or the file `PLUGIN_JSON` names (a copy of the
// manifest with one thing changed, for a check of these tests). The tests read that file and `../settings.mjs` and no other file.
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/); one file: node --test scripts/tests/manifest.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYS } from '../settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)); // <root>/skills/agent-swarm/scripts/tests
const MANIFEST = process.env.PLUGIN_JSON
  ? resolve(process.env.PLUGIN_JSON)
  : join(HERE, '..', '..', '..', '..', '.claude-plugin', 'plugin.json');

/** The table of section (1) of the settings design (:98-114): key, type, title, description, in the table's order. */
const TABLE = [
  { key: "designer_model", type: "string", title: "Model of the designer",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "lead_model", type: "string", title: "Model of the lead",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "investigator_model", type: "string", title: "Model of the investigator",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "implementer_model", type: "string", title: "Model of the implementer",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "test_writer_model", type: "string", title: "Model of the test writer",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "reviewer_model", type: "string", title: "Model of the reviewer",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "helper_model", type: "string", title: "Model of the helper",
    description: "opus, sonnet, haiku or fable. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "designer_effort", type: "string", title: "Effort of the designer",
    description: "The most effort a call of the designer uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "lead_effort", type: "string", title: "Effort of the lead",
    description: "The most effort a call of the lead uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "investigator_effort", type: "string", title: "Effort of the investigator",
    description: "The most effort a call of the investigator uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "implementer_effort", type: "string", title: "Effort of the implementer",
    description: "The most effort a call of the implementer uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "test_writer_effort", type: "string", title: "Effort of the test writer",
    description: "The most effort a call of the test writer uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "reviewer_effort", type: "string", title: "Effort of the reviewer",
    description: "The most effort a call of the reviewer uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "helper_effort", type: "string", title: "Effort of the helper",
    description: "The most effort a call of the helper uses: low, medium, high, xhigh or max. A call the skill makes at a lower effort keeps it. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "check_minutes", type: "string", title: "Timer: check, minutes",
    description: "Minutes from an agent's start to the timer's check message, a number above 0. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "close_minutes", type: "string", title: "Timer: close, minutes",
    description: "Minutes from an agent's start to the timer's close, a number above check_minutes. Empty: the skill's default; TUNING.md gives the command that prints it." },
  { key: "overdue_minutes", type: "string", title: "Timer: overdue, minutes",
    description: "Minutes from an agent's start to the message that tells its caller it is past its close, a number above close_minutes. Empty: the skill's default; TUNING.md gives the command that prints it." },
];

/** The four fields row UC says an option has none of. */
const ABSENT = ['options', 'default', 'required', 'min'];

/** The manifest's `userConfig`: an object, or a failure that says what is there instead. */
function userConfig() {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  assert.ok(Object.hasOwn(manifest, 'userConfig'), `${MANIFEST} has no field userConfig`);
  const uc = manifest.userConfig;
  assert.ok(uc !== null && typeof uc === 'object' && !Array.isArray(uc), `userConfig is not an object: ${JSON.stringify(uc)}`);
  return uc;
}

/** The option of one key: an object, or a failure that names the key. */
function option(key) {
  const uc = userConfig();
  assert.ok(Object.hasOwn(uc, key), `userConfig has no key ${key}`);
  const opt = uc[key];
  assert.ok(opt !== null && typeof opt === 'object' && !Array.isArray(opt), `userConfig.${key} is not an object: ${JSON.stringify(opt)}`);
  return opt;
}

// ---- the table written in this file, and the manifest's keys ---------------------------------------------------------------------

test('T1: the 17 rows of the table written in this file have the keys of KEYS, in order', () => {
  assert.equal(TABLE.length, 17);
  assert.deepStrictEqual(TABLE.map((row) => row.key), [...KEYS]);
});

test('K1: plugin.json has a field userConfig, an object', () => {
  userConfig();
});

test('K2: no key of KEYS is missing from userConfig', () => {
  const have = Object.keys(userConfig());
  const missing = KEYS.filter((key) => !have.includes(key));
  assert.deepStrictEqual(missing, [], `userConfig lacks: ${missing.join(', ')}`);
});

test('K3: userConfig has no key outside KEYS', () => {
  const extra = Object.keys(userConfig()).filter((key) => !KEYS.includes(key));
  assert.deepStrictEqual(extra, [], `userConfig has keys outside KEYS: ${extra.join(', ')}`);
});

test('K4: the keys of userConfig stand in the order of KEYS', () => {
  const have = Object.keys(userConfig());
  const wanted = KEYS.filter((key) => have.includes(key)); // the order of KEYS, over the keys the manifest has
  const seen = have.filter((key) => KEYS.includes(key));
  const at = seen.findIndex((key, i) => key !== wanted[i]);
  assert.equal(at, -1, `at place ${at + 1} of the manifest's keys of KEYS: ${seen[at]}, where KEYS puts ${wanted[at]}`);
});

test('K5: the keys of userConfig equal KEYS, in order, as one list', () => {
  assert.deepStrictEqual(Object.keys(userConfig()), [...KEYS]);
});

// ---- per option ----------------------------------------------------------------------------------------------------------------

for (const row of TABLE) {
  test(`O1 ${row.key}: type is ${JSON.stringify(row.type)}`, () => {
    assert.strictEqual(option(row.key).type, row.type);
  });

  test(`O2 ${row.key}: title is ${JSON.stringify(row.title)}`, () => {
    assert.strictEqual(option(row.key).title, row.title);
  });

  test(`O3 ${row.key}: description is the table's words`, () => {
    assert.strictEqual(option(row.key).description, row.description);
  });

  test(`O4 ${row.key}: has none of ${ABSENT.join(', ')}`, () => {
    const opt = option(row.key);
    const present = ABSENT.filter((field) => Object.hasOwn(opt, field));
    assert.deepStrictEqual(present, [], `userConfig.${row.key} has the field(s): ${present.join(', ')}`);
  });
}
