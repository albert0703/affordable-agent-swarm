// Tests of the two changes of ../called-files.mjs made for the Claude Code plugin (the plugin design of the plan folder, "The changes of
// `S\scripts\called-files.mjs`"; spec M1 and M3):
//   1. Its own skill folder first: the folder above the script's folder, when it holds SKILL.md, is the first place the script takes
//      the skill from, before the skills folders of the project and of the home.
//   2. SubagentStart: the `agent_type` it takes is `agent-swarm:agent-swarm-<type>` (the plugin's name and a colon in front) and
//      `agent-swarm-<type>`; a type with another name in front of the colon is not taken.
// Every run has a DSH_HOME, a HOME and a working folder of the test's own, so that no result depends on a skill installed on the PC
// that runs the tests. A test whose name starts `O` is about change 1, a test whose name starts `A` is about change 2.
// Run: node --test scripts\tests\called-files-own-folder.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (the files beside it are copied with it).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = process.env.CALLED_FILES_HOOK ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'called-files.mjs');
const SKILL = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const PLAN_TYPES = ['lead', 'designer'];

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-own-folder-')));
after(() => rmSync(root, { recursive: true, force: true }));
const folder = (...parts) => { const dir = join(root, ...parts); mkdirSync(dir, { recursive: true }); return dir; };

/** The hook as `dir\called-files.mjs` with the files beside it, and a stub plan-make.mjs when the hook has none beside it. Returns the script's path. */
function putScripts(dir) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dirname(HOOK), { withFileTypes: true })) {
    if (entry.isFile()) copyFileSync(join(dirname(HOOK), entry.name), join(dir, entry.name));
  }
  copyFileSync(HOOK, join(dir, 'called-files.mjs'));
  if (!existsSync(join(dir, 'plan-make.mjs'))) writeFileSync(join(dir, 'plan-make.mjs'), '// stub\n');
  return join(dir, 'called-files.mjs');
}
/** SKILL.md and references\called.md and references\<type>.md in `dir`. */
function putSkill(dir) {
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${SKILL}\n---\n`);
  for (const file of ['called', ...TYPES]) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  return dir;
}

const EMPTY_DSH = folder('empty-dsh-home');   // a DSH_HOME with no skill in it
const EMPTY_HOME = folder('empty-home');      // a HOME with no skill in it
const PROJECT = folder('project');            // the working folder of every run: no skills folder in it
// The skill folder of a copy, named as no installed skill is; its script sits in its scripts\ folder.
const OWN_DIR = putSkill(folder('own', 'skill-copy-7'));
const OWN_SCRIPT = putScripts(join(OWN_DIR, 'scripts'));
// A DSH_HOME and a HOME that each hold a skill, with paths that differ from the copy's.
const DSH_WITH_SKILL = folder('dsh-with-skill');
const DSH_SKILL_DIR = putSkill(join(DSH_WITH_SKILL, 'skills', SKILL));
const HOME_WITH_DSH_SKILL = folder('home-with-dsh-skill');
const HOME_DSH_SKILL_DIR = putSkill(join(HOME_WITH_DSH_SKILL, '.dsh', 'skills', SKILL));
const HOME_WITH_CLAUDE_SKILL = folder('home-with-claude-skill');
const HOME_CLAUDE_SKILL_DIR = putSkill(join(HOME_WITH_CLAUDE_SKILL, '.claude', 'skills', SKILL));
// Scripts whose parent folder holds no SKILL.md: beside nothing, with SKILL.md in the scripts folder itself, and with SKILL.md two folders above.
const LOOSE_SCRIPT = putScripts(folder('loose', 'scripts'));
const SKILL_IN_SCRIPTS_DIR = putSkill(folder('skill-in-scripts', 'scripts'));
const SKILL_IN_SCRIPTS_SCRIPT = putScripts(SKILL_IN_SCRIPTS_DIR);
const TWO_UP_DIR = putSkill(folder('two-up'));
const TWO_UP_SCRIPT = putScripts(folder('two-up', 'mid', 'scripts'));

// ---- calls ----------------------------------------------------------------------------------------------------------
/** The environment of a run: the PC's own, with DSH_HOME, HOME and USERPROFILE as the test says (a DSH_HOME left out is unset). */
function envOf({ dshHome, home = EMPTY_HOME } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!['DSH_HOME', 'HOME', 'USERPROFILE'].includes(key.toUpperCase())) env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  if (dshHome !== undefined) env.DSH_HOME = dshHome;
  return env;
}
function run(script, args, { input, ...envOptions } = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8', cwd: PROJECT, env: envOf(envOptions) });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r.stdout;
}
/** CLI form: the text `--print` prints, without a final line break. */
const cli = (script, args, options) => run(script, ['--print', ...args], options).replace(/\r?\n$/, '');
const dispatchOf = type => `${SKILL}: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;
/** stdin form: the parsed output of one hook run on `payload`; the output is '' when the hook prints none. */
function hookJson(script, payload, options) {
  const out = run(script, [], { ...options, input: JSON.stringify(payload) });
  assert.notEqual(out, '', `the hook printed no output for ${JSON.stringify(payload)}`);
  return JSON.parse(out);
}

// ---- expected texts -------------------------------------------------------------------------------------------------
const PLAN_STEP = /^1\. Make your plan, PLAN\.md: node ".*plan-make\.mjs"( --id \S+)?, run in the folder your dispatch names for it, else in your working folder\. The spec of a step is a file SPEC-<id>\.md beside it, by the template the plan names\.$/;

/** The UserPromptSubmit text of `type` for the skill folder `dir`, as the existing tests of K1 check it. */
function assertOrder(text, type, dir, what = type) {
  const article = /^[aeiou]/.test(type) ? 'an' : 'a';
  const [first, ...rest] = text.split('\n');
  assert.equal(first, `${SKILL}: you are ${article} ${type}. Before your first act on the Task, in this order:`, what);
  const planned = PLAN_TYPES.includes(type);
  if (planned) assert.match(rest.shift(), PLAN_STEP, what);
  const offset = planned ? 2 : 1;
  const expected = [`${offset}. Read ${join(dir, 'references', 'called.md')}`, `${offset + 1}. Read ${join(dir, 'references', `${type}.md`)}`];
  if (type === 'lead') expected.push(`${offset + 2}. Load the skill agent-swarm.`);
  if (type === 'designer') expected.push('Before you call an agent, load the skill agent-swarm.');
  assert.deepEqual(rest, expected, what);
}
/** The text of `--print <type> --compacted` for the skill folder `dir`. */
function compactedText(type, dir) {
  const lines = [
    `${SKILL}: a compaction removed your type's files from your context. Before your next act, in this order:`,
    `1. Read ${join(dir, 'references', 'called.md')}`,
    `2. Read ${join(dir, 'references', `${type}.md`)}`,
  ];
  if (type === 'lead') lines.push('3. Load the skill agent-swarm.');
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}

// ---- change 1: the script's own skill folder first ---------------------------------------------------------------------
for (const type of TYPES) {
  test(`O1 a copy of the skill's folder (named skill-copy-7), DSH_HOME at an empty folder and an empty home: --print ${type} prints the order with the copy's own paths`, () => {
    assertOrder(cli(OWN_SCRIPT, [type], { dshHome: EMPTY_DSH }), type, OWN_DIR);
  });
}

test('O2 the same copy, DSH_HOME unset: --print <type> and --print <type> --compacted print the order with the copy\'s paths', () => {
  for (const type of ['lead', 'investigator']) {
    assertOrder(cli(OWN_SCRIPT, [type]), type, OWN_DIR, `${type}, --print`);
    assert.equal(cli(OWN_SCRIPT, [type, '--compacted']), compactedText(type, OWN_DIR), `${type}, --compacted`);
  }
});

test('O3 the same copy: the hook\'s stdin forms (UserPromptSubmit and Compacted) give the order with the copy\'s paths', () => {
  for (const type of ['designer', 'reviewer']) {
    const ups = hookJson(OWN_SCRIPT, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf(type), cwd: PROJECT }, { dshHome: EMPTY_DSH });
    assert.equal(ups.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assertOrder(ups.hookSpecificOutput.additionalContext, type, OWN_DIR, `${type}, UserPromptSubmit`);
    const compacted = hookJson(OWN_SCRIPT, { hook_event_name: 'Compacted', prompt: dispatchOf(type), cwd: PROJECT }, { dshHome: EMPTY_DSH });
    assert.deepEqual(compacted, { hookSpecificOutput: { hookEventName: 'Compacted', additionalContext: compactedText(type, OWN_DIR) } }, `${type}, Compacted`);
  }
});

test('O4 a skill under DSH_HOME and the copy: the order has the copy\'s paths and none of DSH_HOME\'s (control: a script with no skill folder above it reads the DSH_HOME skill)', () => {
  for (const type of ['lead', 'investigator']) {
    assertOrder(cli(LOOSE_SCRIPT, [type], { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR, `control, ${type}`);
    const text = cli(OWN_SCRIPT, [type], { dshHome: DSH_WITH_SKILL });
    assertOrder(text, type, OWN_DIR, type);
    assert.ok(!text.includes(DSH_WITH_SKILL), `a path of DSH_HOME is in the order:\n${text}`);
  }
  // the stdin form takes the same place
  const out = hookJson(OWN_SCRIPT, { hook_event_name: 'UserPromptSubmit', prompt: dispatchOf('investigator'), cwd: PROJECT }, { dshHome: DSH_WITH_SKILL });
  assertOrder(out.hookSpecificOutput.additionalContext, 'investigator', OWN_DIR, 'stdin form');
});

test('O5 a skill in the home\'s ~\\.dsh\\skills (DSH_HOME unset) and the copy: the copy\'s paths (control: a script with no skill folder above it reads the home\'s skill)', () => {
  assertOrder(cli(LOOSE_SCRIPT, ['investigator'], { home: HOME_WITH_DSH_SKILL }), 'investigator', HOME_DSH_SKILL_DIR, 'control');
  const text = cli(OWN_SCRIPT, ['investigator'], { home: HOME_WITH_DSH_SKILL });
  assertOrder(text, 'investigator', OWN_DIR);
  assert.ok(!text.includes(HOME_WITH_DSH_SKILL), `a path of the home is in the order:\n${text}`);
});

test('O6 a skill in the home\'s ~\\.claude\\skills (DSH_HOME unset) and the copy: the copy\'s paths (control: a script with no skill folder above it reads the home\'s skill)', () => {
  assertOrder(cli(LOOSE_SCRIPT, ['investigator'], { home: HOME_WITH_CLAUDE_SKILL }), 'investigator', HOME_CLAUDE_SKILL_DIR, 'control');
  const text = cli(OWN_SCRIPT, ['investigator'], { home: HOME_WITH_CLAUDE_SKILL });
  assertOrder(text, 'investigator', OWN_DIR);
  assert.ok(!text.includes(HOME_WITH_CLAUDE_SKILL), `a path of the home is in the order:\n${text}`);
});

test('O7 a script whose parent folder holds no SKILL.md finds the skill in DSH_HOME, as before the change', () => {
  for (const type of TYPES) assertOrder(cli(LOOSE_SCRIPT, [type], { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR);
  const out = hookJson(LOOSE_SCRIPT, { hook_event_name: 'Compacted', prompt: dispatchOf('helper'), cwd: PROJECT }, { dshHome: DSH_WITH_SKILL });
  assert.equal(out.hookSpecificOutput.additionalContext, compactedText('helper', DSH_SKILL_DIR));
});

test('O8 a SKILL.md in the script\'s own folder (the parent holds none) is not the skill folder: the order is the DSH_HOME skill\'s', () => {
  assert.ok(existsSync(join(SKILL_IN_SCRIPTS_DIR, 'SKILL.md')) && !existsSync(join(dirname(SKILL_IN_SCRIPTS_DIR), 'SKILL.md')), 'the fixture: SKILL.md in the scripts folder, none above it');
  // assertOrder compares the Read lines whole; the plan line of a lead names plan-make.mjs beside the script, so a path of the scripts folder is no fault there
  for (const type of ['lead', 'investigator']) assertOrder(cli(SKILL_IN_SCRIPTS_SCRIPT, [type], { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR);
});

test('O9 a SKILL.md two folders above the script (the parent holds none) is not the skill folder: the order is the DSH_HOME skill\'s', () => {
  assert.ok(existsSync(join(TWO_UP_DIR, 'SKILL.md')) && !existsSync(join(TWO_UP_DIR, 'mid', 'SKILL.md')), 'the fixture: SKILL.md two folders above the script, none in its parent');
  for (const type of ['lead', 'investigator']) assertOrder(cli(TWO_UP_SCRIPT, [type], { dshHome: DSH_WITH_SKILL }), type, DSH_SKILL_DIR);
});

// ---- change 2: SubagentStart takes `agent-swarm:agent-swarm-<type>` --------------------------------------------------------
// The payload of a SubagentStart of Claude Code 2.1.325 (a run of the trial plugin; the paths are made neutral).
const startPayload = (agentType, agentId) => ({
  session_id: 'c0c0c009-0000-4000-8000-000000000009',
  transcript_path: join(root, '.claude', 'projects', 'project', 'c0c0c009-0000-4000-8000-000000000009.jsonl'),
  cwd: PROJECT,
  prompt_id: 'c0c0c010-0000-4000-8000-000000000010',
  agent_id: agentId,
  agent_type: agentType,
  hook_event_name: 'SubagentStart',
});
/** The raw stdout of the hook on a SubagentStart of `agentType`; '' when it prints none. */
const startOut = (agentType, agentId) => run(LOOSE_SCRIPT, [], { input: JSON.stringify(startPayload(agentType, agentId)), dshHome: DSH_WITH_SKILL });
// What the hook prints at SubagentStart for each of the seven types (lines 1 to 4 of M18, the hooks design) is held in
// called-files-start.test.mjs, which also holds the `agent-swarm:agent-swarm-<type>` and `agent-swarm-<type>` forms and the five
// types with no plan. Here only which `agent_type` the hook takes is held: a control must see an answer, and an answer of either
// text (the old plan command, M18's lines) names the agent's id.
/** The output is a SubagentStart answer of the hook whose text names the agent's id. */
function assertStartAnswer(out, agentId, what) {
  assert.notEqual(out, '', `${what}: the hook printed no output`);
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed), ['hookSpecificOutput'], what);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SubagentStart', what);
  const text = parsed.hookSpecificOutput.additionalContext;
  assert.equal(typeof text, 'string', what);
  assert.ok(text.includes(agentId), `${what}: the text does not name the agent id ${agentId}:\n${text}`);
}
const AGENT_IDS = { lead: 'a0000000000000005', designer: 'a0f9e8d7c6b5a4938', other: 'a1b2c3d4e5f607182' };

test('A6 SubagentStart with another name in front of the colon, or none of the skill\'s agents, gives no line: other:agent-swarm-lead, other:agent-swarm-designer, affordable-agent-swarm:agent-swarm-lead, general-purpose', () => {
  assertStartAnswer(startOut('agent-swarm-lead', AGENT_IDS.lead), AGENT_IDS.lead, 'control: the lead');
  assertStartAnswer(startOut('agent-swarm-designer', AGENT_IDS.designer), AGENT_IDS.designer, 'control: the designer');
  for (const agentType of ['other:agent-swarm-lead', 'other:agent-swarm-designer', 'affordable-agent-swarm:agent-swarm-lead', 'general-purpose']) {
    assert.equal(startOut(agentType, AGENT_IDS.other), '', agentType);
  }
});
