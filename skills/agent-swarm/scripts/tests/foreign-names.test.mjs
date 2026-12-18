// Tests for ./foreign-names.mjs, the closed list of names a Claude Code session has no tool, command, file or setting for, and the rule
// that finds them in a text (spec R8, R9 and B15). The tests of other pieces (the hook scripts' prints, make-text) import the same module.
//
// The public surface:
//   FOREIGN_NAMES       the names, in the module's order (the literal `NAMES` below)
//   FOREIGN_EXCEPTIONS  ['Concurrent subagent limit reached']
//   scan(text, names, exceptions = [])   one { line, names, text } per line of `text` that holds a name; `line` counts from 1;
//                    `names` is the names of the list found in the line, in list order, a name once; `text` is the line without
//                    its line end (\n or \r\n); an exception is taken out of a line before the search
//   foreignHits(text)   scan(text, FOREIGN_NAMES, FOREIGN_EXCEPTIONS)
// The rule: a hit is case-sensitive; a name that begins or ends with a letter, a digit or `_` is no hit when such a character stands
// next to it on that side; a name that ends with `_` is a prefix (no listed name does, so the cases of the prefix rule give `scan` a
// list of their own); an exception is taken out of a line before the search.
//
// The names stand in this file as a literal of their own, so that a name left off the module's list fails here. Every test
// calls the module; none repeats the rule in a helper of this file.
// Run: node --test "scripts/tests/*.test.mjs"  (in skills/agent-swarm/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FOREIGN_NAMES, FOREIGN_EXCEPTIONS, scan, foreignHits } from './foreign-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = join(HERE, 'foreign-names.mjs');

/** The 33 names, in the module's order. */
const NAMES = [
  'send_message', 'interrupt_agent', 'list_agents', 'list_subagent_models', 'subagent_fork', 'subagent_claude_code', 'job_output',
  'job_kill', 'job_list', 'wait_agent', 'todo_write', 'ask_user_question', 'create_goal', 'get_goal', 'update_goal', 'plugin_manager',
  'web_fetch', 'working_directory', 'read_image', 'workflow', 'pwsh', 'reasoning_effort', 'provider', 'subagent', 'subagents',
  'Subagent', 'Subagents', 'thinkMs', 'closeMs', 'overdueMs', 'maxActiveSubagents', 'maxDepth', '[inactive]',
];
const EXCEPTION = 'Concurrent subagent limit reached';

/** The names a line gives, by `foreignHits` (one line of text, no line end). */
const namesOf = (line) => {
  const hits = foreignHits(line);
  assert.ok(hits.length <= 1, `one line gave ${hits.length} hits: ${JSON.stringify(line)}`);
  return hits.length ? hits[0].names : [];
};

// ---- the list and the exception ------------------------------------------------------------------------------------------

test('L1: FOREIGN_NAMES is the 33 names of the list, in that order', () => {
  assert.equal(NAMES.length, 33);
  assert.deepStrictEqual([...FOREIGN_NAMES], NAMES);
});

test('L2: FOREIGN_EXCEPTIONS is the one exception, `Concurrent subagent limit reached`', () => {
  assert.deepStrictEqual([...FOREIGN_EXCEPTIONS], [EXCEPTION]);
});

for (const name of NAMES) {
  test(`L3: the name \`${name}\` is a hit, and the only one, at a line's start, in the middle and at its end`, () => {
    assert.deepStrictEqual(namesOf(`${name} comes first`), [name], 'at the start');
    assert.deepStrictEqual(namesOf(`see ${name} below`), [name], 'in the middle');
    assert.deepStrictEqual(namesOf(`last one ${name}`), [name], 'at the end');
    assert.deepStrictEqual(namesOf(name), [name], 'alone on the line');
  });
}

// ---- the rule: the character before and after a name ---------------------------------------------------------------------------

test('R1: a name that begins with a letter, a digit or `_` is no hit when a letter, a digit or `_` stands before it', () => {
  for (const [before, what] of [['x', 'lower-case letter'], ['Q', 'capital letter'], ['9', 'digit'], ['_', 'underscore']]) {
    for (const name of ['pwsh', 'subagent', 'send_message', 'workflow', 'provider', 'maxDepth', 'todo_write', 'web_fetch']) {
      assert.deepStrictEqual(namesOf(`a ${before}${name} b`), [], `${what} before \`${name}\``);
    }
  }
});

test('R2: a name that ends with a letter, a digit or `_` is no hit when a letter, a digit or `_` stands after it', () => {
  for (const [after, what] of [['x', 'lower-case letter'], ['Q', 'capital letter'], ['9', 'digit'], ['_', 'underscore']]) {
    for (const name of ['pwsh', 'subagent', 'send_message', 'workflow', 'provider', 'maxDepth', 'todo_write', 'web_fetch']) {
      assert.deepStrictEqual(namesOf(`a ${name}${after} b`), [], `${what} after \`${name}\``);
    }
  }
});

test('R1/R2: a word character on one side only is enough to make no hit, and a name with word characters on both sides is none', () => {
  assert.deepStrictEqual(namesOf('xpwsh'), [], 'before only, at the line start');
  assert.deepStrictEqual(namesOf('pwshx'), [], 'after only, at the line end');
  assert.deepStrictEqual(namesOf('xpwshx'), [], 'both sides');
  assert.deepStrictEqual(namesOf('un_provider_'), [], 'underscores on both sides');
});

test('R3: a character that is no letter, digit or `_` next to a name leaves the hit', () => {
  const around = [[' ', ' '], ['\t', '\t'], ['`', '`'], ['(', ')'], ['"', '"'], ["'", "'"], ['-', '-'], ['.', '.'], ['/', '/'],
    ['\\', '\\'], [':', ','], ['=', ';'], ['*', '*'], ['$', '!'], ['<', '>'], ['{', '}']];
  for (const [l, r] of around) {
    for (const name of ['pwsh', 'subagent', 'provider', 'send_message']) {
      assert.deepStrictEqual(namesOf(`a ${l}${name}${r} b`), [name], `${JSON.stringify(l)} and ${JSON.stringify(r)} around \`${name}\``);
    }
  }
});

test('R3: `[inactive]` begins and ends with no word character, so a letter on either side is no bar', () => {
  assert.deepStrictEqual(namesOf('x[inactive]y'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('9[inactive]9'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('_[inactive]_'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('agent [inactive]'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('[inactive] agent'), ['[inactive]']);
});

test('R3: `pwsh` is free next to `-` and `.`: `pwsh.exe` and `x-pwsh-7` are hits, `apwsh.exe`, `pwshx` and `pwsh_` are none', () => {
  assert.deepStrictEqual(namesOf('run pwsh.exe -NoProfile'), ['pwsh']);
  assert.deepStrictEqual(namesOf('C:\\Program Files\\x-pwsh-7\\bin'), ['pwsh']);
  assert.deepStrictEqual(namesOf('the pwsh script'), ['pwsh']);
  assert.deepStrictEqual(namesOf('apwsh.exe'), []);
  assert.deepStrictEqual(namesOf('pwshx'), []);
  assert.deepStrictEqual(namesOf('pwsh9'), []);
  assert.deepStrictEqual(namesOf('pwsh_'), []);
});

test('R3: `workflow` is a name of its own, bound on both sides: `workflow-setup` and `workflow web` are hits, `workflow_home` and `workflowed` are none', () => {
  assert.deepStrictEqual(namesOf('load the `workflow-setup` skill'), ['workflow']);
  assert.deepStrictEqual(namesOf('run workflow web first'), ['workflow']);
  assert.deepStrictEqual(namesOf('the `workflow` command'), ['workflow']);
  assert.deepStrictEqual(namesOf('workflow'), ['workflow']);
  assert.deepStrictEqual(namesOf('workflow and workflow'), ['workflow']);
  assert.deepStrictEqual(namesOf('workflow_home'), []);
  assert.deepStrictEqual(namesOf('workflowed'), []);
  assert.deepStrictEqual(namesOf('xworkflow'), []);
  assert.deepStrictEqual(namesOf('9workflow'), []);
  assert.deepStrictEqual(namesOf('workflow9'), []);
  assert.deepStrictEqual(namesOf('Workflow'), [], 'it is case-sensitive');
});

test('R4: a name that ends with `_` is a prefix: `FOO_HOME` and `FOO_ID` name `FOO_` and not `FOO` (a list of the test\'s own: no listed name ends with `_`)', () => {
  const prefix = (text) => scan(text, ['FOO_']).map((h) => h.names);
  assert.deepStrictEqual(prefix('set FOO_HOME first'), [['FOO_']]);
  assert.deepStrictEqual(prefix('$env:FOO_ID'), [['FOO_']]);
  assert.deepStrictEqual(prefix('FOO_HOME'), [['FOO_']]);
  assert.deepStrictEqual(prefix('FOO_9'), [['FOO_']]);
  assert.deepStrictEqual(prefix('FOO_'), [['FOO_']]);
  assert.deepStrictEqual(prefix('XFOO_HOME'), [], 'a prefix still wants a free character before it');
  assert.deepStrictEqual(prefix('9FOO_HOME'), []);
  assert.deepStrictEqual(scan('FOO_HOME', ['FOO']), [], 'a name with no `_` at its end is bound by the `_` after it');
});

test('R4: a name beside a prefix of its own beginning: a hit next to a space or a quote, no hit with a letter, a digit or `_` after it; both are given in list order', () => {
  assert.deepStrictEqual(scan('in FOO only', ['FOO_', 'FOO']).map((h) => h.names), [['FOO']]);
  assert.deepStrictEqual(scan("FOO's tools", ['FOO_', 'FOO']).map((h) => h.names), [['FOO']]);
  assert.deepStrictEqual(scan('FOOx', ['FOO_', 'FOO']), []);
  assert.deepStrictEqual(scan('FOO9', ['FOO_', 'FOO']), []);
  assert.deepStrictEqual(scan('FOO and FOO_HOME', ['FOO_', 'FOO']).map((h) => h.names), [['FOO_', 'FOO']], 'a bare FOO beside FOO_HOME gives both names, FOO_ first (list order)');
  assert.deepStrictEqual(scan('FOO and FOO_HOME', ['FOO', 'FOO_']).map((h) => h.names), [['FOO', 'FOO_']], 'the order is the list\'s');
});

// ---- the rule: the words of the dispatch ---------------------------------------------------------------------------------------

test('R6: `subagent_type` is no hit', () => {
  assert.deepStrictEqual(namesOf('subagent_type'), []);
  assert.deepStrictEqual(namesOf('Agent(subagent_type: "agent-swarm-lead")'), []);
  assert.deepStrictEqual(namesOf('the `subagent_type` field'), []);
});

test('R6: `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` is no hit', () => {
  assert.deepStrictEqual(namesOf('CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS'), []);
  assert.deepStrictEqual(namesOf('set CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS=4'), []);
});

test('R6: `SubagentStop` and `SubagentStart` are no hit', () => {
  assert.deepStrictEqual(namesOf('SubagentStop'), []);
  assert.deepStrictEqual(namesOf('the SubagentStop hook'), []);
  assert.deepStrictEqual(namesOf('SubagentStart'), []);
  assert.deepStrictEqual(namesOf('the SubagentStart hook gives 4 lines'), []);
});

test('R6: `subagent`, `subagents`, `Subagent` and `Subagents` are four names, each a hit of itself and of no other of the four', () => {
  assert.deepStrictEqual(namesOf('Wait for your subagent to finish.'), ['subagent']);
  assert.deepStrictEqual(namesOf('Wait for your subagents to finish.'), ['subagents']);
  assert.deepStrictEqual(namesOf('Subagent: wait for it.'), ['Subagent']);
  assert.deepStrictEqual(namesOf('Subagents: wait for them.'), ['Subagents']);
  assert.deepStrictEqual(namesOf('subagents, Subagent, subagent and Subagents'), ['subagent', 'subagents', 'Subagent', 'Subagents']);
});

test('R6: `subagents`, `Subagent` and `Subagents` follow the rule: free of a word character on both sides, case-sensitive', () => {
  for (const line of [
    'xsubagents', 'subagentsx', 'subagents_', 'subagents9', 'xSubagent', 'Subagentx', 'Subagent_', 'Subagent9', '_Subagents', 'Subagents_',
    'SUBAGENTS', 'SUBAGENT', 'sUbagents', 'subAgents', 'SubAgent', 'subAgent',
  ]) {
    assert.deepStrictEqual(namesOf(`a ${line} b`), [], line);
  }
});

test('R6: `maxActiveSubagents` is one hit, of itself, and not of `Subagents`', () => {
  assert.deepStrictEqual(namesOf('maxActiveSubagents'), ['maxActiveSubagents']);
  assert.deepStrictEqual(namesOf('set maxActiveSubagents to 4'), ['maxActiveSubagents']);
  assert.deepStrictEqual(namesOf('set maxactivesubagents to 4'), [], 'another case is no hit');
});

test('R6: `subagent_fork`, `subagent_claude_code` and `list_subagent_models` are hits of themselves, and not of `subagent`', () => {
  assert.deepStrictEqual(namesOf('call subagent_fork now'), ['subagent_fork']);
  assert.deepStrictEqual(namesOf('call subagent_claude_code now'), ['subagent_claude_code']);
  assert.deepStrictEqual(namesOf('call list_subagent_models now'), ['list_subagent_models']);
});

test('R5: a hit is case-sensitive: a name in another case is no hit', () => {
  for (const line of [
    'PWSH', 'Pwsh', 'a SUBAGENT b', 'a SUBAGENTS b', 'a subAgent b', 'Send_message', 'SEND_MESSAGE', 'send_Message', 'Workflow', 'a Provider b',
    '[Inactive]', '[INACTIVE]', 'MaxDepth', 'maxdepth', 'THINKMS', 'thinkms',
    'Reasoning_Effort', 'JOB_OUTPUT', 'Interrupt_Agent', 'LIST_AGENTS', 'Wait_agent', 'overdueMS', 'CloseMs',
    'Job_kill', 'JOB_LIST', 'Todo_write', 'TODO_WRITE', 'Ask_user_question', 'Create_goal', 'GET_GOAL', 'Update_Goal', 'Plugin_manager',
    'WEB_FETCH', 'Working_directory', 'READ_IMAGE',
  ]) {
    assert.deepStrictEqual(namesOf(line), [], JSON.stringify(line));
  }
});

// ---- one line with several names, and a name twice -------------------------------------------------------------------------------

test('R8: two names in one line are both found, in the order of the list and not of the line', () => {
  assert.deepStrictEqual(namesOf('pwsh runs before send_message'), ['send_message', 'pwsh']);
  assert.deepStrictEqual(namesOf('send_message comes before pwsh'), ['send_message', 'pwsh']);
  assert.deepStrictEqual(namesOf('provider then pwsh then workflow'), ['workflow', 'pwsh', 'provider']);
  assert.deepStrictEqual(namesOf('web_fetch, read_image and job_kill'), ['job_kill', 'web_fetch', 'read_image']);
  assert.deepStrictEqual(namesOf('[inactive] maxDepth thinkMs subagent workflow'), ['workflow', 'subagent', 'thinkMs', 'maxDepth', '[inactive]']);
});

test('R8: a name found twice in a line is given once', () => {
  assert.deepStrictEqual(namesOf('pwsh and pwsh'), ['pwsh']);
  assert.deepStrictEqual(namesOf('pwsh pwsh pwsh send_message pwsh'), ['send_message', 'pwsh']);
});

test('R8: a name inside a word before a free one does not hide the free one, and the reverse', () => {
  assert.deepStrictEqual(namesOf('subagent_type and then subagent'), ['subagent']);
  assert.deepStrictEqual(namesOf('subagent_type, subagent_fork, xsubagent, subagent'), ['subagent_fork', 'subagent']);
  assert.deepStrictEqual(namesOf('xsubagents, subagents_, Subagents'), ['Subagents']);
  assert.deepStrictEqual(namesOf('xpwsh pwsh'), ['pwsh']);
  assert.deepStrictEqual(namesOf('pwsh xpwsh pwshx'), ['pwsh']);
  assert.deepStrictEqual(namesOf('workflow_x and workflow'), ['workflow']);
  assert.deepStrictEqual(namesOf('providerx and provider'), ['provider']);
  assert.deepStrictEqual(namesOf('xworkflow, workflow'), ['workflow']);
});

// ---- the exception ---------------------------------------------------------------------------------------------------------------

test('E1: `Concurrent subagent limit reached` is no hit when `scan` is given it as an exception', () => {
  assert.deepStrictEqual(scan(EXCEPTION, NAMES, [EXCEPTION]), []);
  assert.deepStrictEqual(foreignHits(EXCEPTION), []);
  assert.deepStrictEqual(foreignHits(`Error: ${EXCEPTION}.`), []);
  assert.deepStrictEqual(foreignHits(`"${EXCEPTION}"`), []);
});

test('E1: without the exception, the same line is a hit of `subagent` (control)', () => {
  assert.deepStrictEqual(scan(EXCEPTION, NAMES), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
  assert.deepStrictEqual(scan(EXCEPTION, NAMES, []), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
  assert.deepStrictEqual(scan(EXCEPTION, FOREIGN_NAMES), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
});

test('E2: a line with the exception and a name beside it is a hit of that name alone, and its `text` is the whole line', () => {
  const before = `pwsh said: ${EXCEPTION}`;
  const after = `${EXCEPTION}, so send_message waits`;
  const same = `${EXCEPTION}; a subagent waits`;
  assert.deepStrictEqual(foreignHits(before), [{ line: 1, names: ['pwsh'], text: before }]);
  assert.deepStrictEqual(foreignHits(after), [{ line: 1, names: ['send_message'], text: after }]);
  assert.deepStrictEqual(foreignHits(same), [{ line: 1, names: ['subagent'], text: same }], '`subagent` beside the exception is still a hit');
});

test('E3: the exception twice in one line is taken out both times', () => {
  assert.deepStrictEqual(foreignHits(`${EXCEPTION} and ${EXCEPTION}`), []);
  assert.deepStrictEqual(foreignHits(`${EXCEPTION}, ${EXCEPTION}, ${EXCEPTION}`), []);
});

test('E6: the place of an exception is one space: it joins no two halves of a name, and leaves no name bound to a word before it', () => {
  // `pw` + exception + `sh`: taken out with nothing left, the halves would join into `pwsh`.
  assert.deepStrictEqual(foreignHits(`pw${EXCEPTION}sh`), []);
  assert.deepStrictEqual(foreignHits(`send_${EXCEPTION}message`), []);
  assert.deepStrictEqual(foreignHits(`work${EXCEPTION}flow`), []);
  assert.deepStrictEqual(foreignHits(`provid${EXCEPTION}er`), []);
  // A word before the exception and a name after it: taken out with nothing left, the name would be bound to that word.
  assert.deepStrictEqual(foreignHits(`x${EXCEPTION}pwsh`).map((h) => h.names), [['pwsh']]);
  assert.deepStrictEqual(foreignHits(`pwsh${EXCEPTION}x`).map((h) => h.names), [['pwsh']]);
  // With a custom exception, the same.
  assert.deepStrictEqual(scan('alpha-gone-beta', ['alphabeta'], ['-gone-']), []);
  assert.deepStrictEqual(scan('xgone-one', ['one'], ['gone-']).map((h) => h.names), [['one']]);
});

test('E4: a line that holds only a near miss of the exception is a hit', () => {
  for (const line of ['Concurrent subagent limits reached', 'Concurrent subagent limit', 'subagent limit reached', 'Concurrent  subagent limit reached']) {
    assert.deepStrictEqual(foreignHits(line), [{ line: 1, names: ['subagent'], text: line }], line);
  }
});

test('E5: the exception is taken out of its own line only', () => {
  const text = `${EXCEPTION}\nthe subagent waits\n${EXCEPTION}\n`;
  assert.deepStrictEqual(foreignHits(text), [{ line: 2, names: ['subagent'], text: 'the subagent waits' }]);
});

test('E5: `scan` takes out the exceptions it is given, all of them, and none when it is given none', () => {
  // `x-one` and `y-three` hold the names `one` and `three`, free of a word character before them: only the exceptions hide them.
  assert.deepStrictEqual(scan('alpha x-one y-three gamma', ['alpha', 'one', 'three', 'gamma'], ['x-one', 'y-three']), [
    { line: 1, names: ['alpha', 'gamma'], text: 'alpha x-one y-three gamma' },
  ]);
  assert.deepStrictEqual(scan('alpha x-one y-three gamma', ['alpha', 'one', 'three', 'gamma'], ['y-three']), [
    { line: 1, names: ['alpha', 'one', 'gamma'], text: 'alpha x-one y-three gamma' },
  ]);
  assert.deepStrictEqual(scan('alpha x-one y-three gamma', ['alpha', 'one', 'three', 'gamma'], ['x-one']), [
    { line: 1, names: ['alpha', 'three', 'gamma'], text: 'alpha x-one y-three gamma' },
  ]);
  assert.deepStrictEqual(scan('alpha x-one y-three gamma', ['alpha', 'one', 'three', 'gamma']), [
    { line: 1, names: ['alpha', 'one', 'three', 'gamma'], text: 'alpha x-one y-three gamma' },
  ]);
  assert.deepStrictEqual(scan('keep drop me out', ['keep', 'me'], ['drop me']), [{ line: 1, names: ['keep'], text: 'keep drop me out' }]);
  assert.deepStrictEqual(scan('keep drop me out', ['keep', 'me'], ['drop me', 'keep']), []);
  assert.deepStrictEqual(scan('keep drop me out', ['keep', 'me']), [{ line: 1, names: ['keep', 'me'], text: 'keep drop me out' }]);
  assert.deepStrictEqual(scan('drop me', ['me'], ['drop me']), []);
});

test('E5: an exception of one call is not kept for the next call', () => {
  assert.deepStrictEqual(scan('drop me', ['me'], ['drop me']), []);
  assert.deepStrictEqual(scan('drop me', ['me']), [{ line: 1, names: ['me'], text: 'drop me' }]);
  assert.deepStrictEqual(foreignHits(EXCEPTION), []);
  assert.deepStrictEqual(FOREIGN_EXCEPTIONS, [EXCEPTION]);
});

// ---- the shape of what `scan` returns --------------------------------------------------------------------------------------------

test('S1: `line` counts from 1; each hit line is one { line, names, text }; a line with no name gives none; the order is the text\'s', () => {
  const text = 'first pwsh\nsecond has none\n\nfourth send_message\nfifth none\nsixth subagent and workflow';
  assert.deepStrictEqual(foreignHits(text), [
    { line: 1, names: ['pwsh'], text: 'first pwsh' },
    { line: 4, names: ['send_message'], text: 'fourth send_message' },
    { line: 6, names: ['workflow', 'subagent'], text: 'sixth subagent and workflow' },
  ]);
});

test('S1: a hit on the last line counts, with or without a line end after it; the text after the last line end adds no line', () => {
  assert.deepStrictEqual(foreignHits('a\nb\npwsh'), [{ line: 3, names: ['pwsh'], text: 'pwsh' }]);
  assert.deepStrictEqual(foreignHits('a\nb\npwsh\n'), [{ line: 3, names: ['pwsh'], text: 'pwsh' }]);
  assert.deepStrictEqual(foreignHits('a\nb\nc\n'), []);
  assert.deepStrictEqual(foreignHits('pwsh\n\n\n'), [{ line: 1, names: ['pwsh'], text: 'pwsh' }]);
});

test('S1: an empty text, a text of blank lines and a text with no name give no hit', () => {
  assert.deepStrictEqual(foreignHits(''), []);
  assert.deepStrictEqual(foreignHits('\n\n\n'), []);
  assert.deepStrictEqual(foreignHits('nothing here\nnor here\n'), []);
  assert.deepStrictEqual(scan('', NAMES), []);
});

test('S1: a hit is an object of three fields, `line`, `names` and `text`, and no other', () => {
  const [hit, ...rest] = foreignHits('x\nsend_message and pwsh');
  assert.equal(rest.length, 0);
  assert.deepStrictEqual(Object.keys(hit).sort(), ['line', 'names', 'text']);
  assert.equal(typeof hit.line, 'number');
  assert.ok(Array.isArray(hit.names));
  assert.equal(typeof hit.text, 'string');
});

test('S2: a text with `\\r\\n` line ends gives the same lines, and their `text` holds no `\\r`', () => {
  const text = 'first\r\nsecond pwsh\r\n\r\nfourth send_message\r\nfifth [inactive]\r\n';
  assert.deepStrictEqual(foreignHits(text), [
    { line: 2, names: ['pwsh'], text: 'second pwsh' },
    { line: 4, names: ['send_message'], text: 'fourth send_message' },
    { line: 5, names: ['[inactive]'], text: 'fifth [inactive]' },
  ]);
});

test('S2: a name at the end of a line before `\\r\\n` is a hit when it is free, and none when a word character follows it', () => {
  assert.deepStrictEqual(foreignHits('x pwsh\r\ny'), [{ line: 1, names: ['pwsh'], text: 'x pwsh' }]);
  assert.deepStrictEqual(foreignHits('x pwshx\r\ny'), []);
  assert.deepStrictEqual(foreignHits('x\r\npwsh\r\n'), [{ line: 2, names: ['pwsh'], text: 'pwsh' }]);
});

test('S2: a text with `\\n` and `\\r\\n` line ends mixed counts each line end once', () => {
  const text = 'a\r\nb\nc pwsh\r\nd\ne subagent\n';
  assert.deepStrictEqual(foreignHits(text), [
    { line: 3, names: ['pwsh'], text: 'c pwsh' },
    { line: 5, names: ['subagent'], text: 'e subagent' },
  ]);
});

test('S2: the `text` of a hit keeps the spaces, the tabs and the case of its line', () => {
  assert.deepStrictEqual(foreignHits('  \tIndented  pwsh  \t \n'), [{ line: 1, names: ['pwsh'], text: '  \tIndented  pwsh  \t ' }]);
});

test('S3: `foreignHits(text)` is `scan(text, FOREIGN_NAMES, FOREIGN_EXCEPTIONS)`', () => {
  const text = [
    'plain line', `${EXCEPTION}`, `${EXCEPTION}, then pwsh`, 'subagent_type: x', 'workflow and provider', '', 'Call send_message,',
    'maxActiveSubagents = 4', `a subagent ${EXCEPTION}`,
  ].join('\n');
  assert.deepStrictEqual(foreignHits(text), scan(text, FOREIGN_NAMES, FOREIGN_EXCEPTIONS));
  assert.deepStrictEqual(foreignHits(text).map((h) => h.line), [3, 5, 7, 8, 9]);
  assert.notDeepStrictEqual(foreignHits(text), scan(text, FOREIGN_NAMES), 'the exception lines make the two differ');
});

test('S4: `scan` uses the list it is given and not the list of the module', () => {
  assert.deepStrictEqual(scan('pwsh and send_message', ['alpha']), []);
  assert.deepStrictEqual(scan('alpha beta', ['beta']), [{ line: 1, names: ['beta'], text: 'alpha beta' }]);
  assert.deepStrictEqual(scan('alpha beta', ['beta', 'alpha']), [{ line: 1, names: ['beta', 'alpha'], text: 'alpha beta' }]);
  assert.deepStrictEqual(scan('xalpha beta_', ['alpha', 'beta']), []);
});

test('S4: the rule runs on the first and the last character of any name `scan` is given', () => {
  assert.deepStrictEqual(scan('a -x- b', ['-x-']).length, 1);
  assert.deepStrictEqual(scan('q-x-q', ['-x-']).length, 1, 'a name with no word character at either end is free of both sides');
  assert.deepStrictEqual(scan('qxq', ['x']), []);
  assert.deepStrictEqual(scan('q x q', ['x']).length, 1);
  assert.deepStrictEqual(scan('a x1', ['x']), []);
  assert.deepStrictEqual(scan('a 1x', ['x']), []);
});

// ---- row TN: the two cases of the acceptance -------------------------------------------------------------------------------------

test('T1: `scan` gives no hit on `subagent_type` or on `Concurrent subagent limit reached`', () => {
  assert.deepStrictEqual(scan('subagent_type', FOREIGN_NAMES, FOREIGN_EXCEPTIONS), []);
  assert.deepStrictEqual(scan('Concurrent subagent limit reached', FOREIGN_NAMES, FOREIGN_EXCEPTIONS), []);
  assert.deepStrictEqual(foreignHits('Agent({ subagent_type: "agent-swarm-helper" })\nConcurrent subagent limit reached\n'), []);
});

test('T2: the names Claude Code gives the same things are no hit: its tools, its parameters, its variables, its script', () => {
  for (const line of [
    'SendMessage', 'TaskStop', 'TodoWrite', 'AskUserQuestion', 'WebFetch', 'run_in_background: true', '<task-notification>',
    '${CLAUDE_SKILL_DIR}/scripts/x.mjs', '${CLAUDE_PLUGIN_ROOT}', 'CLAUDE_CODE_SESSION_ID', 'node "<S>/scripts/dump-transcript.cjs" --human',
    'the `Agent` tool and an Agent call', 'agent-swarm:agent-swarm', '~/.agent-swarm/state/', 'the start text', 'an Explore agent',
  ]) {
    assert.deepStrictEqual(foreignHits(line), [], line);
  }
});

test('T1: the same two with a name beside each give a hit of that name alone (control)', () => {
  assert.deepStrictEqual(foreignHits('subagent_type and pwsh'), [{ line: 1, names: ['pwsh'], text: 'subagent_type and pwsh' }]);
  assert.deepStrictEqual(foreignHits('Concurrent subagent limit reached for provider x').map((h) => h.names), [['provider']]);
});

// ---- the import ------------------------------------------------------------------------------------------------------------------

test('S4: an import of the module prints no line and reads no argument', () => {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), 'fnames-'));
  try {
    const hitFile = join(tmp, 'holds-a-name.md');
    writeFileSync(hitFile, 'a line with send_message\n');
    // The script imports the module and prints one marker of its own; any other output is the module's.
    const script = join(tmp, 'import-it.mjs');
    writeFileSync(script, `await import(${JSON.stringify(pathToFileURL(MODULE).href)});\nprocess.stdout.write('imported\\n');\n`);
    // The arguments are the forms an argument-reading module would act on: a mode word, a file with a hit, `--help`, `-`.
    for (const args of [[], ['b15', hitFile], ['mirror', hitFile], ['--help'], ['-'], [hitFile]]) {
      const r = spawnSync(process.execPath, [script, ...args], { cwd: tmp, encoding: 'utf8', timeout: 60000 });
      if (r.error) throw r.error;
      assert.equal(r.status, 0, `args ${JSON.stringify(args)}: exit code ${r.status}; stderr: ${r.stderr.slice(0, 300)}`);
      assert.equal(r.stdout, 'imported\n', `args ${JSON.stringify(args)}: stdout`);
      assert.equal(r.stderr, '', `args ${JSON.stringify(args)}: stderr`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
