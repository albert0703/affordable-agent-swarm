// Tests for the event `Compacted` of ../called-files.mjs (step 28; spec section 1): after a compaction a called
// session gets its type's reading order again. A test sends one hook payload (stdin JSON, or the CLI `--print`) to a
// copy of the hook that sits in a scratch folder beside a stub plan-make.mjs, with DSH_HOME pointing at a scratch skill
// folder, so the expected full paths are the scratch ones and no file under the real ~/.dsh is read.
// Run: node --test tests\called-files-compacted.test.mjs
// CALLED_FILES_HOOK=<path> runs the same cases against another copy of the hook (used for the run on the copy before the change).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = process.env.CALLED_FILES_HOOK ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'called-files.mjs');
const SKILL = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];

// ---- scratch tree ---------------------------------------------------------------------------------------------------
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'called-files-compacted-')));
after(() => rmSync(root, { recursive: true, force: true }));

// The hook under test, copied under the name called-files.mjs with the .mjs files beside it, and a stub plan-make.mjs when
// there is none: UserPromptSubmit prints the plan step of lead and designer when plan-make.mjs sits beside the hook,
// so with the stub the `Compacted` text for those two types is checked against a hook that does print a plan step elsewhere.
const hookDir = join(root, 'hook');
mkdirSync(hookDir);
for (const name of readdirSync(dirname(HOOK))) {
  if (name.endsWith('.mjs')) copyFileSync(join(dirname(HOOK), name), join(hookDir, name));
}
copyFileSync(HOOK, join(hookDir, 'called-files.mjs'));
if (!existsSync(join(hookDir, 'plan-make.mjs'))) writeFileSync(join(hookDir, 'plan-make.mjs'), '// stub\n');
const HOOK_COPY = join(hookDir, 'called-files.mjs');

/** A DSH_HOME with the skill folder; `omit` names reference files (without .md) left out, `noSkill` leaves the folder out. */
function makeHome(name, { omit = [], noSkill = false } = {}) {
  const home = join(root, name);
  mkdirSync(home, { recursive: true });
  if (noSkill) return home;
  const dir = join(home, 'skills', SKILL);
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${SKILL}\n---\n`);
  for (const file of ['called', ...TYPES]) {
    if (!omit.includes(file)) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  }
  return home;
}
const FULL = makeHome('full');
const EMPTY_DIR = join(root, 'empty-cwd');
mkdirSync(EMPTY_DIR);

// ---- calls ----------------------------------------------------------------------------------------------------------
function run(args, input, home) {
  const r = spawnSync(process.execPath, [HOOK_COPY, ...args], { input, encoding: 'utf8', env: { ...process.env, DSH_HOME: home } });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r.stdout;
}
/** stdin form: the raw stdout of one hook run. */
const hookOut = (event, prompt, { home = FULL, cwd = '' } = {}) => run([], JSON.stringify({ hook_event_name: event, prompt, cwd }), home);
const compactedOut = (prompt, options) => hookOut('Compacted', prompt, options);
/** The parsed output of a run; a run that printed no output fails here. */
function json(out) {
  assert.notEqual(out, '', 'the hook printed no output');
  return JSON.parse(out);
}
/** The additionalContext of a run, '' when the hook printed no output. */
function context(out, event) {
  if (out === '') return '';
  const parsed = JSON.parse(out);
  assert.deepEqual(parsed, { hookSpecificOutput: { hookEventName: event, additionalContext: parsed.hookSpecificOutput?.additionalContext } });
  assert.equal(typeof parsed.hookSpecificOutput.additionalContext, 'string');
  return parsed.hookSpecificOutput.additionalContext;
}
/** CLI form: the text printed by `--print`, without a final line break. */
const cli = (args, home = FULL) => run(['--print', ...args], undefined, home).replace(/\r?\n$/, '');

// ---- expected texts -------------------------------------------------------------------------------------------------
const refs = home => join(home, 'skills', SKILL, 'references');
const PLAIN_PRE = `${SKILL}: `;
// The trial prefix is what UserPromptSubmit puts before `you are a lead.` for `trial lead` (`<pre>` of textFor).
const trialUps = context(hookOut('UserPromptSubmit', `${SKILL}: trial lead`), 'UserPromptSubmit');
const TRIAL_PRE = trialUps.slice(0, trialUps.indexOf('you are a lead.'));

/** The text of spec section 1 for `type`; `pre` is PLAIN_PRE, or TRIAL_PRE for a trial. */
function expectedText(type, { home = FULL, pre = PLAIN_PRE } = {}) {
  const called = join(refs(home), 'called.md');
  const file = join(refs(home), `${type}.md`);
  const lines = [`${pre}a compaction removed your type's files from your context. Before your next act, in this order:`, `1. Read ${called}`, `2. Read ${file}`];
  if (type === 'lead') lines.push('3. Load the skill agent-swarm.');
  if (type === 'designer') lines.push('Before you call an agent, load the skill agent-swarm.');
  return lines.join('\n');
}
const wrap = text => ({ hookSpecificOutput: { hookEventName: 'Compacted', additionalContext: text } });
const dispatchOf = (type, rest = '\nModel: sonnet-5.5\nEffort: high\nTask: do the thing') => `${SKILL}: ${type}${rest}`;

test('K0 the harness is sound: the trial prefix names a trial, and the scratch tree gives UserPromptSubmit a plan step for lead', () => {
  assert.ok(TRIAL_PRE.startsWith(PLAIN_PRE) && TRIAL_PRE.length > PLAIN_PRE.length && /trial/.test(TRIAL_PRE), `trial prefix: ${JSON.stringify(TRIAL_PRE)}`);
  assert.match(context(hookOut('UserPromptSubmit', dispatchOf('lead')), 'UserPromptSubmit'), /plan-make\.mjs/);
});

// ---- the text, stdin form -------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`C1 Compacted on stdin, ${type}: the order text of spec section 1, as the hook's JSON output`, () => {
    const out = compactedOut(dispatchOf(type));
    assert.deepEqual(json(out), wrap(expectedText(type)));
  });
}

test('C2 the Compacted text of lead and designer has no plan step, while UserPromptSubmit of the same hook has one', () => {
  for (const type of ['lead', 'designer']) {
    const ups = context(hookOut('UserPromptSubmit', dispatchOf(type)), 'UserPromptSubmit');
    assert.match(ups, /Make your plan, PLAN\.md: node "/, `${type}: the plan step is switched on in the scratch tree`);
    const text = context(compactedOut(dispatchOf(type)), 'Compacted');
    assert.equal(text, expectedText(type));
    assert.doesNotMatch(text, /Make your plan and spec|plan-make|PLAN\.md/, type);
    assert.equal(text.split('\n').length, 4, `${type}: the first line, 2 Read lines and the closing line`);
  }
});

test('C3 the last line differs by type: lead step 3, designer an unnumbered line, the five others end at the type file', () => {
  const lastLine = type => context(compactedOut(dispatchOf(type)), 'Compacted').split('\n').at(-1);
  assert.equal(lastLine('lead'), '3. Load the skill agent-swarm.');
  assert.equal(lastLine('designer'), 'Before you call an agent, load the skill agent-swarm.');
  for (const type of ['investigator', 'implementer', 'test-writer', 'reviewer', 'helper']) {
    assert.equal(lastLine(type), `2. Read ${join(refs(FULL), `${type}.md`)}`, type);
  }
});

test('C4 a trial: `agent-swarm: trial lead` gives the trial prefix, then the same text as a plain lead', () => {
  const text = context(compactedOut(`${SKILL}: trial lead\nTask: a trial`), 'Compacted');
  assert.equal(text, expectedText('lead', { pre: TRIAL_PRE }));
  assert.notEqual(text, expectedText('lead'));
  // another type, to separate "the trial prefix is for lead" from "the trial prefix is for a trial"
  assert.equal(context(compactedOut(`${SKILL}: trial investigator\nTask: a trial`), 'Compacted'), expectedText('investigator', { pre: TRIAL_PRE }));
  assert.equal(context(compactedOut(`${SKILL}: trial designer\nTask: a trial`), 'Compacted'), expectedText('designer', { pre: TRIAL_PRE }));
});

test('C5 a dispatch after the `The working directory changed from "…" to "…".` lead-in is classified', () => {
  const notice = 'The working directory changed from "C:\\Users\\x\\old dir" to "C:\\Users\\x\\new dir".';
  const want = wrap(expectedText('reviewer'));
  assert.deepEqual(json(compactedOut(`${notice}\n\n${dispatchOf('reviewer')}`)), want, 'a blank line after the lead-in');
  assert.deepEqual(json(compactedOut(`${notice}\n${dispatchOf('reviewer')}`)), want, 'a single line break after the lead-in');
  // the lead-in is cut off and the first line with text after it decides: a marker on a later line does not count
  assert.equal(compactedOut(`${notice}\n\nTask: first\n${dispatchOf('reviewer')}`), '');
  assert.equal(compactedOut(notice), '');
});

test('C6 a dispatch with CRLF line breaks and one with leading blank lines are classified', () => {
  const want = wrap(expectedText('implementer'));
  assert.deepEqual(json(compactedOut(dispatchOf('implementer', '\r\nModel: sonnet-5.5\r\nTask: x'))), want);
  assert.deepEqual(json(compactedOut(`\n\n${dispatchOf('implementer')}`)), want);
});

test('C7 the cwd field does not change the text', () => {
  const want = wrap(expectedText('helper'));
  assert.deepEqual(json(compactedOut(dispatchOf('helper'), { cwd: '' })), want);
  assert.deepEqual(json(compactedOut(dispatchOf('helper'), { cwd: EMPTY_DIR })), want);
});

// ---- outputs that are '' --------------------------------------------------------------------------------------------
/** A prompt of the list gives ''; first a control: a good prompt through the same call gives text, so an unknown event cannot pass. */
function assertEmpty(prompts, options) {
  assert.equal(context(compactedOut(dispatchOf('reviewer'), options), 'Compacted'), expectedText('reviewer', options), 'control: a reviewer dispatch gives its text');
  for (const prompt of prompts) assert.equal(compactedOut(prompt, options), '', JSON.stringify(prompt));
}

test('E1 a prompt with no `agent-swarm: <type>` first line gives \'\' (the marker later, mid-line, or without its colon does not count)', () => {
  assertEmpty([
    '',
    '   \n\n  ',
    'Model: sonnet-5.5\nTask: do the thing',
    `Task: do the thing\n${dispatchOf('reviewer')}`,
    `please follow ${SKILL}: reviewer`,
    `${SKILL} reviewer\nTask: x`,
  ]);
});

test('E2 an unknown type gives \'\'', () => {
  assertEmpty([dispatchOf('wizard'), dispatchOf('reviewers'), dispatchOf('lead-2')]);
});

test('E3 a main session gives \'\': `main`, a main trial `trial`, and `trial main`', () => {
  assertEmpty([`${SKILL}: main\nTask: x`, `${SKILL}: trial\nTask: x`, `${SKILL}: trial main\nTask: x`]);
});

test('E4 a missing skill folder, called.md or type file gives \'\'; a type whose own file is there still gets its text', () => {
  const noSkill = makeHome('no-skill', { noSkill: true });
  const noCalled = makeHome('no-called', { omit: ['called'] });
  const noReviewer = makeHome('no-reviewer', { omit: ['reviewer'] });
  assert.equal(context(compactedOut(dispatchOf('reviewer')), 'Compacted'), expectedText('reviewer'), 'control: the full tree gives text');
  assert.equal(compactedOut(dispatchOf('reviewer'), { home: noSkill }), '', 'no skill folder');
  assert.equal(compactedOut(dispatchOf('reviewer'), { home: noCalled }), '', 'no references\\called.md');
  assert.equal(compactedOut(dispatchOf('investigator'), { home: noCalled }), '', 'no references\\called.md, another type');
  assert.equal(compactedOut(dispatchOf('reviewer'), { home: noReviewer }), '', 'no references\\reviewer.md');
  assert.equal(context(compactedOut(dispatchOf('helper'), { home: noReviewer }), 'Compacted'), expectedText('helper', { home: noReviewer }), 'reviewer.md missing does not stop helper');
});

// ---- the old name, and a name that ends in the new one --------------------------------------------------------------
const OLD_NAME = 'subagent-task-division'; // the skill's name before spec M11: no first line of a dispatch after the rename

/** A DSH_HOME whose skills folder holds the skill under the new name and under the old one, so that a first line is refused for its name and not for a missing folder. */
function makeHomeWithOldFolder(name) {
  const home = makeHome(name);
  const dir = join(home, 'skills', OLD_NAME);
  mkdirSync(join(dir, 'references'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${OLD_NAME}\n---\n`);
  for (const file of ['called', ...TYPES]) writeFileSync(join(dir, 'references', `${file}.md`), `# ${file}\n`);
  return home;
}
const dispatchNamed = (name, type = 'investigator') => `${name}: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;

test('N1 a first line with the old name gets no reading order, on UserPromptSubmit and on Compacted, with the skill folder of each name in place; the new name gets it (control)', () => {
  const home = makeHomeWithOldFolder('both-names');
  for (const event of ['UserPromptSubmit', 'Compacted']) {
    const old = hookOut(event, dispatchNamed(OLD_NAME), { home });
    const control = hookOut(event, dispatchNamed(SKILL), { home });
    assert.equal(old, '', `${event}: the old first line got a reading order`);
    assert.match(context(control, event), /^agent-swarm: .*\n1\. Read .*called\.md\n2\. Read .*investigator\.md$/, `${event}, control: the new first line gets its reading order`);
  }
});

test('N2 a first line `affordable-agent-swarm: investigator` gets no reading order, on UserPromptSubmit and on Compacted: the name counts at the start of the first line, not at the end of a longer name', () => {
  for (const event of ['UserPromptSubmit', 'Compacted']) {
    const longer = hookOut(event, dispatchNamed(`affordable-${SKILL}`));
    const control = hookOut(event, dispatchNamed(SKILL));
    assert.equal(longer, '', `${event}: a first line with a longer name got a reading order`);
    assert.match(context(control, event), /^agent-swarm: .*\n1\. Read .*called\.md\n2\. Read .*investigator\.md$/, `${event}, control: the first line with the name alone gets its reading order`);
  }
});

// ---- the CLI --------------------------------------------------------------------------------------------------------
for (const type of TYPES) {
  test(`P1 CLI --print ${type} --compacted prints the text alone`, () => {
    assert.equal(cli([type, '--compacted']), expectedText(type));
  });
}

test('P2 CLI --print ... --compacted --cwd <dir> prints the same text; a trial and the \'\' cases work as on stdin', () => {
  assert.equal(cli(['reviewer', '--compacted', '--cwd', EMPTY_DIR]), expectedText('reviewer'));
  assert.equal(cli(['trial lead', '--compacted']), expectedText('lead', { pre: TRIAL_PRE }));
  assert.equal(cli(['wizard', '--compacted']), '');
  assert.equal(cli(['main', '--compacted']), '');
  assert.equal(cli(['trial', '--compacted']), '');
});

test('P3 CLI --print <type> without --compacted still prints the UserPromptSubmit text, not the compaction text', () => {
  const text = cli(['investigator']);
  assert.match(text, /^agent-swarm: you are an investigator\. Before your first act on the Task, in this order:\n/);
  assert.doesNotMatch(text, /a compaction removed/);
  assert.match(cli(['lead']), /Make your plan, PLAN\.md: node "/);
});

// ---- what stays -----------------------------------------------------------------------------------------------------
test('K1 UserPromptSubmit still prints the type\'s files, with the plan step for lead and designer', () => {
  for (const type of TYPES) {
    const article = /^[aeiou]/.test(type) ? 'an' : 'a';
    const called = join(refs(FULL), 'called.md');
    const file = join(refs(FULL), `${type}.md`);
    const text = context(hookOut('UserPromptSubmit', dispatchOf(type)), 'UserPromptSubmit');
    const lines = text.split('\n');
    assert.equal(lines[0], `${SKILL}: you are ${article} ${type}. Before your first act on the Task, in this order:`, type);
    const rest = lines.slice(1);
    if (type === 'lead' || type === 'designer') {
      assert.match(rest[0], /^1\. Make your plan, PLAN\.md: node ".*plan-make\.mjs"( --id \S+)?, run in the folder your dispatch names for it, else in your working folder\. The spec of a step is a file SPEC-<id>\.md beside it, by the template the plan names\.$/, type);
      rest.shift();
    }
    const offset = type === 'lead' || type === 'designer' ? 2 : 1;
    const expected = [`${offset}. Read ${called}`, `${offset + 1}. Read ${file}`];
    if (type === 'lead') expected.push(`${offset + 2}. Load the skill agent-swarm.`);
    if (type === 'designer') expected.push('Before you call an agent, load the skill agent-swarm.');
    assert.deepEqual(rest, expected, type);
  }
});

test('K2 an unknown event prints no output and exits 0', () => {
  assert.equal(hookOut('PostToolUse', dispatchOf('reviewer')), '');
});

test('H1 the header comment of the hook names the event Compacted', () => {
  const header = [];
  for (const line of readFileSync(HOOK, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('//')) break;
    header.push(line);
  }
  assert.ok(header.some(line => line.includes('Compacted')), `the leading // lines:\n${header.join('\n')}`);
});

test('I1 the installed skill (made under a home of the test\'s own, with DSH_HOME unset): --print designer --compacted prints the designer text with the installed references paths', () => {
  // No skill of the PC that runs the test is read: HOME and USERPROFILE name a scratch home that holds <home>\.dsh\skills\agent-swarm, and DSH_HOME is left out.
  const home = join(root, 'installed-home');
  makeHome(join('installed-home', '.dsh'));
  const installed = join(home, '.dsh', 'skills', SKILL, 'references');
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!['DSH_HOME', 'HOME', 'USERPROFILE'].includes(key.toUpperCase())) env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  const r = spawnSync(process.execPath, [HOOK_COPY, '--print', 'designer', '--compacted'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.replace(/\r?\n$/, ''), [
    `${PLAIN_PRE}a compaction removed your type's files from your context. Before your next act, in this order:`,
    `1. Read ${join(installed, 'called.md')}`,
    `2. Read ${join(installed, 'designer.md')}`,
    'Before you call an agent, load the skill agent-swarm.',
  ].join('\n'));
});
