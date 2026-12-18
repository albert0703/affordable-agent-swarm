// Tests of SPEC-6: the plan template asks the Reason before the Step, and a write of a plan or a spec checks the reason of a
// step, a requirement and a rule (writeItems of plan-lib.mjs). In-process, no child process.
//   R1  the plan template and the spec template read word for word as the spec gives them;
//   R2  K12 and K13 print the texts that name the reader, caller or invariant, and the items for his word as the reason are gone;
//   R3  K14: a row whose Reason changed and whose Step did not, since the last `rows` record, gives one item at the row's line, with the
//       text SPEC-3.md R10 gives, the `#` of the row for <n> (the cases below call writeItems with the `rows` they hand it);
//   R4  K15: a filled Steps row with an empty Reason cell gives one item at the row's line, in a Steps table of the template's header;
//   K11 (stays as it is): a step in work whose block has no `Path:` line gives one item at the heading's line.
// A test that checks that nothing is given finds the same thing in a control that gives it, or sits beside a test that does.
// Not tested here: the record `{ event: 'rows' }` that planWriteAnswer reads and appends (piece 2 tests it), the text of hook B's
// reviewer task, and the old tests that held the old header or text (piece 2 changes them). K14 at hook C, at a plan write with no agent
// launched for the step, is the test `K14 catch, the run` of plan-design2.test.mjs.
// Run: node --test plan-reason.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as lib from '../plan-lib.mjs';

// `planStepRows` is a name the change adds: it is read as `lib.planStepRows` so that the other tests of the file load without it.
const { writeItems, unfilledSet, fillTemplate, SPEC_TEMPLATE_FILE } = lib;

const CH = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = readFileSync(join(CH, 'plan-template.md'), 'utf8');
const SPEC_TEMPLATE = readFileSync(join(CH, 'spec-template.md'), 'utf8');
/** The lines of a file: LF or CRLF line ends, the last line end dropped. */
const linesOf = (t) => t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');

// ---- the texts of SPEC-6, word for word --------------------------------------------------------------------------------

const PLAN_TEMPLATE_LINES = [
  '# <the work, in one line>',
  '',
  'Holder: {session}, since {time}. The spec of step N is SPEC-N.md beside this file, written by {spec-template}.',
  'Asked: <his words> [<seq>]',
  '',
  '## Steps',
  '',
  '| # | Reason | Step | Proved by | State |',
  '|---|---|---|---|---|',
  '| 1 | <input> -> <current behavior> -> <reader or caller> | <the unit (the item, what reads it, what uses it) in its target state> | <the run that shows it> | outline |',
  '',
  '## Step <n>, in work: <name>',
  '',
  'Path: <the goal> > <its part> > <the unit of this step> > <the file in hand>',
  '<The order of the work. Material: <path>, <what it holds>.>',
  'To think through: <what he asked the session to work out for this step> [<seq>]',
  '',
  '| Piece | Who | Produces | Shown done by | State |',
  '|---|---|---|---|---|',
  '| 1 | <me, or the role of one session> | <path> | <a bar id, or the check> | waits for <what> |',
  '',
  '## How he wants the work done',
  '',
  '- <a rule for how the session works>, because <input> -> <current behavior> -> <reader or caller> [<seq>]',
];
const SPEC_REQ_LINE = '- R1. <what holds for the thing, in its current form>, because <the reader, caller or invariant that needs it> [<seq>]';
/** The spec template before the change, with line 13 as the change makes it: the spec says its other lines stay. */
const SPEC_TEMPLATE_LINES = [
  '# <the thing the step produces, in one line>',
  '',
  'Read by the one who builds or checks the thing and has not read the conversation. A line is true of the thing when it is built.',
  'A requirement is his, with the seq of his messages in [ ], or it is marked (mine).',
  'A later message of his extends a requirement or sets another target, unless his words say it replaces the requirement.',
  '',
  '## What it is',
  '',
  '<The thing that exists after the step: who uses it, for what.>',
  '',
  '## Requirements',
  '',
  SPEC_REQ_LINE,
  '',
  '## Methods',
  '',
  '| # | What it does | Why it holds | Where it stops | Meets |',
  '|---|---|---|---|---|',
  '| M1 | <how the thing works> | <the cause it removes> | <what it does not cover> | R1 |',
  '',
  '## Bars',
  '',
  '| # | Deliverable | Checked by | Passes when |',
  '|---|---|---|---|',
  '| B1 | <what is delivered, and where> | <the command, run or reader> | <the result that passes> |',
  '',
  '## Open',
  '',
  '- O1. <what is not settled>. Settled by: <him, or the fact to find>. Waits for it: <M1, B1>.',
];

const K11_TEXT = (n) => `the block of step ${n} has no \`Path:\` line: the goal > its part > the unit of this step > the file in hand.`;
const K12_TEXT = (ids) => `${ids} give no reason: a requirement says, after \`because\`, the reader, caller or invariant that needs it.`;
const K13_TEXT = (k, numbers) => `${k} rule(s) with no \`because\`: line(s) ${numbers}. A rule says, after \`because\`, how the system runs that makes it hold: input -> current behavior -> reader or caller.`;
/** K14's text, as SPEC-3.md R10 gives it, word for word; `n` is the `#` of the row. */
const K14_TEXT = (n) => `step ${n}: the Reason changed and the Step did not since the last write. Name in your reply what changed the Reason. The human rejected the old reason or its step: drop the step, since a step kept under a new reason makes the reason an excuse, and reply with the reason before a new one. Otherwise: keep the step when it follows from the new Reason, and say why it does.`;
const K15_TEXT = (n) => `step ${n} has no reason: the Reason cell says input -> current behavior -> reader or caller.`;

// ---- builders ----------------------------------------------------------------------------------------------------------

const ofKey = (items, key) => items.filter((g) => g.key === key);
const planKey = (text, key, opts) => ofKey(writeItems('plan', text, opts), key);
const specKey = (text, key) => ofKey(writeItems('spec', text), key);
/** The 1-based number of the first line of `text` equal to `line`. */
const lineOf = (text, line) => text.split('\n').indexOf(line) + 1;
/** The 1-based number of the first line of `text` that is the Steps row of step `n`. */
const rowLine = (text, n) => text.split('\n').findIndex((l) => l.startsWith(`| ${n} |`)) + 1;

const STEP2 = '## Step 2, in work: the check';
const FILLED_PATH = 'Path: the pipeline > stage 2 > the history form > `schema.md`';
const HEAD = ['| # | Reason | Step | Proved by | State |', '|---|---|---|---|---|'];
/** A Steps row of the template's columns; the cells are written as given, so a test can put spaces in them. */
const row = (n, reason, step) => `| ${n} | ${reason} | ${step} | the run | in work |`;
const ROW2 = row(2, 'a session writes the plan -> the hook reads one table -> the next session resumes from it', 'the table asks the reason first');
const PIECE = '| 1 | me | a file | B1 | in work |';
/** A plan with one step in work (step 2): `rows` are the lines of the Steps table after its header, `block` the lines of the
 *  step block before the pieces table, `rules` the lines of the rules section, `tail` lines after them. */
const plan = ({ head = HEAD, rows = [ROW2], block = [FILLED_PATH], piece = PIECE, rules = ['- He sees the text first, because a written line is hard to take back [12]'], tail = [] } = {}) => [
  '# The work', '',
  'Holder: session-x, since now. The spec of step N is SPEC-N.md beside this file, written by x.', '',
  '## Steps', '',
  ...head, ...rows, '',
  STEP2, '',
  ...block, '',
  '| Piece | Who | Produces | Shown done by | State |', '|---|---|---|---|---|', piece, '',
  '## How he wants the work done', '',
  ...rules,
  ...tail,
].join('\n') + '\n';
/** A spec whose Requirements section holds the lines `reqs`; its one method meets R1. */
const spec = (reqs) => [
  '# The thing', '', '## What it is', '', 'A thing he uses.', '',
  '## Requirements', '', ...reqs, '',
  '## Methods', '',
  '| # | What it does | Why it holds | Where it stops | Meets |', '|---|---|---|---|---|',
  '| M1 | it works | a cause | a limit | R1 |',
].join('\n') + '\n';

// ---- R1: the two templates ---------------------------------------------------------------------------------------------

test('R1: the plan template reads word for word as SPEC-6 gives it (Reason before Step, the Asked line, the rule line with its reason form)', () => {
  assert.deepEqual(linesOf(TEMPLATE), PLAN_TEMPLATE_LINES);
});

test('R1: line 13 of the spec template is the requirement line that asks for the reader, caller or invariant', () => {
  assert.equal(linesOf(SPEC_TEMPLATE)[12], SPEC_REQ_LINE);
});

test('R1 keeps: the other lines of the spec template stay as they were (SPEC-6: "its other lines stay")', () => {
  const lines = linesOf(SPEC_TEMPLATE);
  assert.equal(lines.length, SPEC_TEMPLATE_LINES.length);
  assert.deepEqual(lines.filter((_, i) => i !== 12), SPEC_TEMPLATE_LINES.filter((_, i) => i !== 12));
});

test('R1: the blank templates give no K11 to K15 item; their Steps row, rule line and requirement line are placeholder lines hook A names', () => {
  const blank = fillTemplate('session-x', 'now');
  for (const key of ['K11', 'K13', 'K14', 'K15']) assert.deepEqual(planKey(blank, key, { specs: [], rows: null }), [], key);
  assert.deepEqual(specKey(readFileSync(SPEC_TEMPLATE_FILE, 'utf8'), 'K12'), []);
  const set = unfilledSet();
  for (const l of [PLAN_TEMPLATE_LINES[9], PLAN_TEMPLATE_LINES[23], SPEC_REQ_LINE]) assert.ok(set.has(l), l);
  // The same lines inside a filled-in plan and spec give no item either.
  assert.deepEqual(planKey(plan({ rules: [PLAN_TEMPLATE_LINES[23]] }), 'K13'), []);
  assert.deepEqual(specKey(spec([SPEC_REQ_LINE]), 'K12'), []);
});

// ---- K11 (stays as it is): the `Path:` line of a step block ------------------------------------------------------------

test('K11: a step in work whose block has no `Path:` line gives one item at the line of its heading; a block with one gives none', () => {
  const text = plan({ block: ['Order: the schema first. Material: `schema.md`, the form.'] });
  assert.deepEqual(planKey(text, 'K11'), [{ file: 'PLAN.md', key: 'K11', line: lineOf(text, STEP2), text: K11_TEXT('2') }]);
  assert.equal(lineOf(text, STEP2), 11);
  assert.deepEqual(planKey(plan(), 'K11'), []);
  assert.deepEqual(planKey(plan({ block: ['Order: the schema first.', FILLED_PATH] }), 'K11'), [], 'the line stands after another line of the block');
});

test('K11: a `Path:` line with no text, one in a fence, one outside the block and one that does not start the line do not count', () => {
  const cases = {
    'no text after `Path:`': { block: ['Path:'] },
    'spaces after `Path:`': { block: ['Path:   '] },
    'quoted in a fence': { block: ['```', FILLED_PATH, '```'] },
    'in the rules section': { block: ['Order: the schema first.'], tail: ['', FILLED_PATH] },
    'indented': { block: [`  ${FILLED_PATH}`] },
  };
  for (const [name, args] of Object.entries(cases)) {
    const text = plan(args);
    assert.deepEqual(planKey(text, 'K11'), [{ file: 'PLAN.md', key: 'K11', line: lineOf(text, STEP2), text: K11_TEXT('2') }], name);
  }
});

test('K11: with two steps in work the item names the step whose block has no `Path:` line; a plan with no step in work and a spec give none', () => {
  const STEP3 = '## Step 3, in work: the trial';
  const two = (block2, block3) => [
    '# The work', '', '## Steps', '', ...HEAD,
    row(2, 'a reason two', 'the check'), row(3, 'a reason three', 'the trial'), '',
    STEP2, '', ...block2, '',
    STEP3, '', ...block3, '',
    '## How he wants the work done', '',
  ].join('\n') + '\n';
  const second = two([FILLED_PATH], ['Order: one run.']);
  assert.deepEqual(planKey(second, 'K11'), [{ file: 'PLAN.md', key: 'K11', line: lineOf(second, STEP3), text: K11_TEXT('3') }]);
  const first = two(['Order: one run.'], [FILLED_PATH]);
  assert.deepEqual(planKey(first, 'K11'), [{ file: 'PLAN.md', key: 'K11', line: lineOf(first, STEP2), text: K11_TEXT('2') }]);
  assert.deepEqual(planKey(two(['Order: one run.'], ['Order: one run.']), 'K11').map((g) => g.text), [K11_TEXT('2'), K11_TEXT('3')]);
  assert.deepEqual(planKey(two([FILLED_PATH], [FILLED_PATH]), 'K11'), []);
  const noBlock = ['# The work', '', '## Steps', '', ...HEAD, row(1, 'a reason', 'x').replace('in work', 'outline'), '', '## How he wants the work done', ''].join('\n') + '\n';
  assert.deepEqual(planKey(noBlock, 'K11'), []);
  assert.deepEqual(specKey(spec(['- R1. It holds [12]']), 'K11'), []);
});

// ---- R2: K12 and K13 ---------------------------------------------------------------------------------------------------

test('R2 K12: the requirement lines with no `because` give one item with the new text and their ids, no line; the first 12 ids, then a count', () => {
  const text = spec([
    '- R1. The form has a version field [12]',
    '- R2. The check reads the form, because a form that no check reads drifts from the code [12, 15]',
    '- R3. The step text points at the form (mine)',
  ]);
  assert.deepEqual(specKey(text, 'K12'), [{ key: 'K12', text: K12_TEXT('R1, R3') }]);
  assert.deepEqual(ofKey(writeItems('spec', text, { id: '2' }), 'K12'), [{ file: 'SPEC-2.md', key: 'K12', text: K12_TEXT('R1, R3') }]);
  const many = Array.from({ length: 14 }, (_, i) => `- R${i + 1}. It holds [12]`);
  const ids = Array.from({ length: 12 }, (_, i) => `R${i + 1}`).join(', ');
  assert.deepEqual(specKey(spec(many), 'K12'), [{ key: 'K12', text: K12_TEXT(`${ids} and 2 more`) }]);
  assert.deepEqual(specKey(spec(['```', '- R1. Quoted, with no reason [12]', '```']), 'K12'), [], 'a line in a fence is not read');
  assert.deepEqual(planKey(plan(), 'K12'), [], 'a plan reads no K12');
});

test('R2 K13: the rule lines with no `because` give one item with the new text and their line numbers, no line; the first 12 numbers, then a count', () => {
  const rules = ['- He sees the text first [12]', '- The text is short, because he reads each line [15]', '- No commit without his word (mine)'];
  const text = plan({ rules });
  const numbers = [lineOf(text, rules[0]), lineOf(text, rules[2])];
  assert.deepEqual(planKey(text, 'K13'), [{ file: 'PLAN.md', key: 'K13', text: K13_TEXT(2, numbers.join(', ')) }]);
  assert.deepEqual(numbers, [21, 23]);
  const fourteen = Array.from({ length: 14 }, (_, i) => `- Rule ${i + 1} [12]`);
  const big = plan({ rules: fourteen });
  const first = lineOf(big, fourteen[0]);
  const twelve = Array.from({ length: 12 }, (_, i) => first + i).join(', ');
  assert.deepEqual(planKey(big, 'K13'), [{ file: 'PLAN.md', key: 'K13', text: K13_TEXT(14, `${twelve} and 2 more`) }]);
  assert.deepEqual(planKey(plan({ rules: ['```', '- quoted, with no reason', '```'] }), 'K13'), [], 'a line in a fence is not a rule');
  assert.deepEqual(planKey(plan({ block: [FILLED_PATH, '- a list line of the step block, with no reason'] }), 'K13'), [], 'a list line of another section is no rule');
  assert.deepEqual(specKey(spec(['- R1. It holds [12]']), 'K13'), [], 'a spec reads no K13');
});

test('R2 K12 and K13: what counts as a reason is the same for a requirement and a rule (`because` in either case; one in backticks does not count)', () => {
  const BODIES = [
    // [the body of the line, whether it gives an item]
    ['The form has a version field, because a reader must tell two forms apart [12]', false],
    ['The form has a version field. Because a reader must tell two forms apart [12]', false],
    ['The check names the form `because he asked`, because a session quiets the check with it [12]', false],
    ['The form has a becauseless field [12]', true],
    ['The line holds the word `because` [12]', true],
    ['The line reads `x, because y` [12]', true],
    ['The form has a version field (mine)', true],
  ];
  for (const [body, gives] of BODIES) {
    assert.deepEqual(specKey(spec([`- R1. ${body}`]), 'K12'), gives ? [{ key: 'K12', text: K12_TEXT('R1') }] : [], `K12: ${body}`);
    const text = plan({ rules: [`- ${body}`] });
    assert.deepEqual(planKey(text, 'K13'), gives ? [{ file: 'PLAN.md', key: 'K13', text: K13_TEXT(1, String(lineOf(text, `- ${body}`))) }] : [], `K13: ${body}`);
  }
});

test('R2: a requirement or a rule whose reason is that he asked, said or wants it gives no K12 or K13 item (the his-word items are gone)', () => {
  const HIS_WORD = ['because he asked', 'Because he asked', 'because  he   asked', 'because he said so', 'because he wants it', 'because he approved it', 'because the user said so', 'because of his words'];
  for (const reason of HIS_WORD) {
    assert.deepEqual(specKey(spec([`- R1. The form has a version field, ${reason} [12]`]), 'K12'), [], `K12: ${reason}`);
    assert.deepEqual(planKey(plan({ rules: [`- The text is short, ${reason} [15]`] }), 'K13'), [], `K13: ${reason}`);
  }
  // Control: the same lookups find the line that has no reason.
  assert.equal(specKey(spec(['- R1. The form has a version field [12]']), 'K12').length, 1);
  assert.equal(planKey(plan({ rules: ['- The text is short [15]'] }), 'K13').length, 1);
});

// ---- R3: K14 -----------------------------------------------------------------------------------------------------------

const rec = (n, reason, step) => ({ n, reason, step });
const withRows = (cells) => plan({ rows: cells.map(([n, reason, step]) => row(n, reason, step)) });
const k14 = (text, rows) => planKey(text, 'K14', { specs: [], rows });

test('R3 K14: a row whose # is in the last record with a non-empty reason, whose reason differs and whose step is the same, gives one item at its line, with the text of R10 and the row\'s own # in it', () => {
  const CASES = [
    // [name, the last record, the rows of the plan, the # that get an item]
    ['one row swapped', [rec('1', 'old reason one', 'unit one')], [['1', 'new reason one', 'unit one']], ['1']],
    ['the swapped row first, a kept row after it', [rec('1', 'old reason one', 'unit one'), rec('2', 'reason two', 'unit two')],
      [['1', 'new reason one', 'unit one'], ['2', 'reason two', 'unit two']], ['1']],
    ['the swapped row last, a kept row before it', [rec('1', 'reason one', 'unit one'), rec('2', 'old reason two', 'unit two')],
      [['1', 'reason one', 'unit one'], ['2', 'new reason two', 'unit two']], ['2']],
    ['two swapped rows give two items in table order', [rec('1', 'old reason one', 'unit one'), rec('2', 'old reason two', 'unit two')],
      [['1', 'new reason one', 'unit one'], ['2', 'new reason two', 'unit two']], ['1', '2']],
    ['rows are matched by #, not by position', [rec('2', 'old reason two', 'unit two'), rec('1', 'reason one', 'unit one')],
      [['1', 'reason one', 'unit one'], ['2', 'new reason two', 'unit two']], ['2']],
    ['spaces in the step are no change of the step', [rec('1', 'old reason one', 'unit one')], [['1', 'new reason one', ' unit   one  ']], ['1']],
    // The text carries the # of the row, not its position in the table: a # of 8a at the second place reads `step 8a`, not `step 2`.
    ['the # in the text is the row\'s own, a kept row before it', [rec('7', 'reason seven', 'unit seven'), rec('8a', 'old reason eight', 'unit eight')],
      [['7', 'reason seven', 'unit seven'], ['8a', 'new reason eight', 'unit eight']], ['8a']],
    ['two swapped rows with # that are no positions: each item names its own #', [rec('7', 'old reason seven', 'unit seven'), rec('8a', 'old reason eight', 'unit eight')],
      [['7', 'new reason seven', 'unit seven'], ['8a', 'new reason eight', 'unit eight']], ['7', '8a']],
  ];
  for (const [name, record, cells, expected] of CASES) {
    const text = withRows(cells);
    assert.deepEqual(k14(text, record), expected.map((n) => ({ file: 'PLAN.md', key: 'K14', line: rowLine(text, n), text: K14_TEXT(n) })), name);
  }
});

test('R3 K14: no item when `rows` is null, when the last reason was empty, when only spaces in the reason changed, when both changed, for an unchanged row or a # not in the record', () => {
  const swapped = withRows([['1', 'new reason one', 'unit one']]);
  const record = [rec('1', 'old reason one', 'unit one')];
  assert.equal(k14(swapped, record).length, 1, 'control: the same plan with a record that has the old reason gives the item');
  assert.deepEqual(k14(swapped, null), [], 'rows null');
  const QUIET = [
    ['the last reason was empty', [rec('1', '', 'unit one')], [['1', 'new reason one', 'unit one']]],
    ['only spaces in the reason changed', record, [['1', '  old   reason one ', 'unit one']]],
    ['the reason and the step both changed', record, [['1', 'new reason one', 'new unit']]],
    ['the step changed, the reason did not', record, [['1', 'old reason one', 'new unit']]],
    ['nothing changed', record, [['1', 'old reason one', 'unit one']]],
    ['the # is not in the record (by position the row would match)', record, [['2', 'new reason two', 'unit one']]],
    ['the record has no rows', [], [['1', 'new reason one', 'unit one']]],
  ];
  for (const [name, rows, cells] of QUIET) assert.deepEqual(k14(withRows(cells), rows), [], name);
});

// ---- R4: K15 -----------------------------------------------------------------------------------------------------------

test('R4 K15: a filled Steps row with an empty Reason cell gives one item at its line; one item per such row, in table order', () => {
  const CASES = [
    ['an empty Reason cell', [['1', '', 'unit one']], ['1']],
    ['a Reason cell of spaces', [['1', '   ', 'unit one']], ['1']],
    ['empty cells in two rows, a filled row between them', [['1', '', 'unit one'], ['2', 'reason two', 'unit two'], ['3', '', 'unit three']], ['1', '3']],
  ];
  for (const [name, cells, expected] of CASES) {
    const text = withRows(cells);
    assert.deepEqual(planKey(text, 'K15'), expected.map((n) => ({ file: 'PLAN.md', key: 'K15', line: rowLine(text, n), text: K15_TEXT(n) })), name);
  }
  assert.deepEqual(planKey(withRows([['1', 'reason one', 'unit one'], ['2', 'reason two', 'unit two']]), 'K15'), [], 'control: rows with a reason give none');
});

test('R4 K15: no item for the template\'s placeholder row, and none for a Steps table whose header is not the template\'s (that table gets K3)', () => {
  const control = planKey(withRows([['1', '', 'unit one']]), 'K15');
  assert.equal(control.length, 1, 'control: an empty Reason cell under the template header gives the item');
  assert.deepEqual(planKey(fillTemplate('session-x', 'now'), 'K15'), [], 'the blank template');
  assert.deepEqual(planKey(plan({ rows: [PLAN_TEMPLATE_LINES[9]] }), 'K15'), [], 'the placeholder row inside a filled plan');
  const HEADERS = {
    'the header before the change (Step, Serves, State)': { head: ['| # | Step | Serves | State |', '|---|---|---|---|'], rows: ['| 1 |  | his want | in work |'] },
    'the template\'s columns in another order': { head: ['| # | Step | Reason | Proved by | State |', '|---|---|---|---|---|'], rows: ['| 1 | unit one |  | the run | in work |'] },
    'no Reason column': { head: ['| # | Step | Proved by | State |', '|---|---|---|---|'], rows: ['| 1 | unit one | the run | in work |'] },
  };
  for (const [name, args] of Object.entries(HEADERS)) {
    const items = writeItems('plan', plan(args));
    assert.deepEqual(ofKey(items, 'K15'), [], name);
    assert.ok(items.some((g) => g.key === 'K3'), `${name}: the table gets K3`);
  }
});

// ---- planStepRows and the order of the items ---------------------------------------------------------------------------

test('planStepRows: { n, reason, step } of the filled rows of the Steps table in table order, spaces made one and trimmed; the rows of other tables are not read', () => {
  const text = plan({
    rows: [
      '| 8a |  the session   writes\tfirst ->  a table  |  the   unit  | the run | in work |',
      row(9, 'reason nine', 'unit nine'),
    ],
  });
  assert.deepEqual(lib.planStepRows(text), [
    { n: '8a', reason: 'the session writes first -> a table', step: 'the unit' },
    { n: '9', reason: 'reason nine', step: 'unit nine' },
  ]);
});

test('the items of a plan stand in the order K11, K13, K14, K15, then P4', () => {
  const text = plan({
    rows: [row(1, '', 'unit one'), row(2, 'new reason two', 'unit two')],
    block: ['Order: one run.'],
    piece: '| 1 | 3 helpers | a file | B1 | in work |',
    rules: ['- He sees the text first [12]'],
  });
  const items = writeItems('plan', text, { specs: [], rows: [rec('2', 'old reason two', 'unit two')] });
  const ours = new Set(['K11', 'K13', 'K14', 'K15', 'P4']);
  assert.deepEqual(items.map((g) => g.key).filter((k) => ours.has(k)), ['K11', 'K13', 'K14', 'K15', 'P4']);
});
