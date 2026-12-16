// Tests for ./dsh-names.mjs, the closed list of DSH's names and the rule that finds them in a text (spec R8 and B15). The tests of
// other pieces (the hook scripts' prints, make-text) import the same module.
//
// The public surface, as the dispatch of piece TN gives it, with the changes of its parent's messages (the list grew twice):
//   DSH_NAMES        the names, in the module's order (the literal `NAMES` below)
//   DSH_EXCEPTIONS   ['Concurrent subagent limit reached']
//   scan(text, names, exceptions = [])   one { line, names, text } per line of `text` that holds a name; `line` counts from 1;
//                    `names` is the names of the list found in the line, in list order, a name once; `text` is the line without
//                    its line end (\n or \r\n); an exception is taken out of a line before the search
//   dshHits(text)    scan(text, DSH_NAMES, DSH_EXCEPTIONS)
// The rule: a hit is case-sensitive; a name that begins or ends with a letter, a digit or `_` is no hit when such a character stands
// next to it on that side; `DSH_` is a prefix; an exception is taken out of a line before the search.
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
import { DSH_NAMES, DSH_EXCEPTIONS, scan, dshHits } from './dsh-names.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = join(HERE, 'dsh-names.mjs');

/** The 39 names, in the module's order. */
const NAMES = [
  'send_message', 'interrupt_agent', 'list_agents', 'list_subagent_models', 'subagent_fork', 'subagent_claude_code', 'job_output',
  'job_kill', 'job_list', 'wait_agent', 'todo_write', 'ask_user_question', 'create_goal', 'get_goal', 'update_goal', 'plugin_manager',
  'web_fetch', 'working_directory', 'read_image', 'workflow', 'pwsh', 'DSH_', 'DSH', '.dsh', 'dsh', 'dump-session', 'reasoning_effort',
  'provider', 'subagent', 'subagents', 'Subagent', 'Subagents', 'cordis', 'thinkMs', 'closeMs', 'overdueMs', 'maxActiveSubagents',
  'maxDepth', '[inactive]',
];
const EXCEPTION = 'Concurrent subagent limit reached';

/** The names a line gives, by `dshHits` (one line of text, no line end). */
const namesOf = (line) => {
  const hits = dshHits(line);
  assert.ok(hits.length <= 1, `one line gave ${hits.length} hits: ${JSON.stringify(line)}`);
  return hits.length ? hits[0].names : [];
};

// ---- the list and the exception ------------------------------------------------------------------------------------------

test('L1: DSH_NAMES is the 39 names of the list, in that order', () => {
  assert.equal(NAMES.length, 39);
  assert.deepStrictEqual([...DSH_NAMES], NAMES);
});

test('L2: DSH_EXCEPTIONS is the one exception, `Concurrent subagent limit reached`', () => {
  assert.deepStrictEqual([...DSH_EXCEPTIONS], [EXCEPTION]);
});

for (const name of NAMES) {
  // `.dsh` holds `dsh` right after its dot, a free place of `dsh`: a line with `.dsh` names both.
  const expected = name === '.dsh' ? ['.dsh', 'dsh'] : [name];
  test(`L3: the name \`${name}\` is a hit, and the only one, at a line's start, in the middle and at its end`, () => {
    assert.deepStrictEqual(namesOf(`${name} comes first`), expected, 'at the start');
    assert.deepStrictEqual(namesOf(`see ${name} below`), expected, 'in the middle');
    assert.deepStrictEqual(namesOf(`last one ${name}`), expected, 'at the end');
    assert.deepStrictEqual(namesOf(name), expected, 'alone on the line');
  });
}

// ---- the rule: the character before and after a name ---------------------------------------------------------------------------

test('R1: a name that begins with a letter, a digit or `_` is no hit when a letter, a digit or `_` stands before it', () => {
  for (const [before, what] of [['x', 'lower-case letter'], ['Q', 'capital letter'], ['9', 'digit'], ['_', 'underscore']]) {
    for (const name of ['pwsh', 'subagent', 'send_message', 'workflow', 'DSH', 'DSH_', 'dsh', 'dump-session', 'maxDepth', 'todo_write', 'web_fetch']) {
      assert.deepStrictEqual(namesOf(`a ${before}${name} b`), [], `${what} before \`${name}\``);
    }
  }
});

test('R2: a name that ends with a letter, a digit or `_` is no hit when a letter, a digit or `_` stands after it', () => {
  for (const [after, what] of [['x', 'lower-case letter'], ['Q', 'capital letter'], ['9', 'digit'], ['_', 'underscore']]) {
    for (const name of ['pwsh', 'subagent', 'send_message', 'workflow', 'DSH', 'dsh', 'dump-session', '.dsh', 'maxDepth', 'todo_write', 'web_fetch']) {
      if (name === 'DSH' && after === '_') continue; // `DSH_` is a name of its own: R4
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
    for (const name of ['pwsh', 'subagent', 'DSH', 'send_message']) {
      assert.deepStrictEqual(namesOf(`a ${l}${name}${r} b`), [name], `${JSON.stringify(l)} and ${JSON.stringify(r)} around \`${name}\``);
    }
  }
});

test('R3: `.dsh` begins with no word character, so a letter before it is no bar; `x.dsh` is a hit, `.dshx` and `.dsh9` are none', () => {
  // The `dsh` after the dot is free of a word character before it, so a line with `.dsh` names `.dsh` and `dsh`.
  assert.deepStrictEqual(namesOf('home x.dsh y'), ['.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('~/.dsh/skills'), ['.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('C:\\Users\\a\\.dsh\\tools'), ['.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('9.dsh'), ['.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('_.dsh'), ['.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('a .dshx b'), []);
  assert.deepStrictEqual(namesOf('a .dsh9 b'), []);
  assert.deepStrictEqual(namesOf('a .dsh_ b'), []);
});

test('R3: `[inactive]` begins and ends with no word character, so a letter on either side is no bar', () => {
  assert.deepStrictEqual(namesOf('x[inactive]y'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('9[inactive]9'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('_[inactive]_'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('agent [inactive]'), ['[inactive]']);
  assert.deepStrictEqual(namesOf('[inactive] agent'), ['[inactive]']);
});

test('R3: `dump-session` begins and ends with a letter: bound on both sides, free next to `-` and `.`; it covers `dump-session.cjs`', () => {
  assert.deepStrictEqual(namesOf('node dump-session.cjs --top'), ['dump-session']);
  assert.deepStrictEqual(namesOf('node x-dump-session.cjs'), ['dump-session']);
  assert.deepStrictEqual(namesOf('dump-session.cjs.bak'), ['dump-session']);
  assert.deepStrictEqual(namesOf('run dump-session on the id'), ['dump-session'], 'with no extension');
  assert.deepStrictEqual(namesOf('the dump-session script'), ['dump-session']);
  assert.deepStrictEqual(namesOf('adump-session.cjs'), []);
  assert.deepStrictEqual(namesOf('dump-sessionx'), []);
  assert.deepStrictEqual(namesOf('dump-sessions'), []);
  assert.deepStrictEqual(namesOf('dump-session9'), []);
  assert.deepStrictEqual(namesOf('dump-session_'), []);
  assert.deepStrictEqual(namesOf('node "$env:USERPROFILE\\.dsh\\skills\\x\\scripts\\dump-session.cjs" <id>'), ['.dsh', 'dsh', 'dump-session']);
});

test('R3: `dsh` is a name of its own, bound on both sides: `dsh-setup` and `dsh web` are hits, `dsh_home` and `dshell` are none', () => {
  assert.deepStrictEqual(namesOf('load the `dsh-setup` skill'), ['dsh']);
  assert.deepStrictEqual(namesOf('run dsh web first'), ['dsh']);
  assert.deepStrictEqual(namesOf('the `dsh` command'), ['dsh']);
  assert.deepStrictEqual(namesOf('dsh'), ['dsh']);
  assert.deepStrictEqual(namesOf('DSH and dsh'), ['DSH', 'dsh']);
  assert.deepStrictEqual(namesOf('dsh DSH_HOME'), ['DSH_', 'dsh']);
  assert.deepStrictEqual(namesOf('dsh_home'), []);
  assert.deepStrictEqual(namesOf('dshell'), []);
  assert.deepStrictEqual(namesOf('xdsh'), []);
  assert.deepStrictEqual(namesOf('9dsh'), []);
  assert.deepStrictEqual(namesOf('dsh9'), []);
  assert.deepStrictEqual(namesOf('Dsh'), [], 'it is case-sensitive');
});

test('R4: `DSH_` is a prefix: `DSH_HOME` and `DSH_SESSION_ID` name `DSH_` and not `DSH`', () => {
  assert.deepStrictEqual(namesOf('set DSH_HOME first'), ['DSH_']);
  assert.deepStrictEqual(namesOf('$env:DSH_SESSION_ID'), ['DSH_']);
  assert.deepStrictEqual(namesOf('DSH_HOME'), ['DSH_']);
  assert.deepStrictEqual(namesOf('DSH_9'), ['DSH_']);
  assert.deepStrictEqual(namesOf('DSH_'), ['DSH_']);
  assert.deepStrictEqual(namesOf('XDSH_HOME'), [], 'a prefix still wants a free character before it');
  assert.deepStrictEqual(namesOf('9DSH_HOME'), []);
});

test('R4: `DSH` is a name on its own: a hit next to a space or a quote, no hit with a letter, a digit or `_` after it', () => {
  assert.deepStrictEqual(namesOf('in DSH only'), ['DSH']);
  assert.deepStrictEqual(namesOf("DSH's tools"), ['DSH']);
  assert.deepStrictEqual(namesOf('DSHx'), []);
  assert.deepStrictEqual(namesOf('DSH9'), []);
  assert.deepStrictEqual(namesOf('DSH and DSH_HOME'), ['DSH_', 'DSH'], 'a bare DSH beside DSH_HOME gives both names, DSH_ first (list order)');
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
    'Dsh', 'dSH', 'dsh_home', 'Dsh_x', '.Dsh', '.DSh', '[Inactive]', '[INACTIVE]', 'MaxDepth', 'maxdepth', 'THINKMS', 'thinkms', 'Cordis',
    'Reasoning_Effort', 'JOB_OUTPUT', 'Dump-Session.cjs', 'DUMP-SESSION', 'Interrupt_Agent', 'LIST_AGENTS', 'Wait_agent', 'overdueMS', 'CloseMs',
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
  assert.deepStrictEqual(namesOf('provider then .dsh then DSH_HOME'), ['DSH_', '.dsh', 'dsh', 'provider']);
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
  assert.deepStrictEqual(namesOf('DSH_HOME and DSH'), ['DSH_', 'DSH']);
  assert.deepStrictEqual(namesOf('DSHx x.dsh DSH.'), ['DSH', '.dsh', 'dsh']);
  assert.deepStrictEqual(namesOf('dshx and dsh'), ['dsh']);
  assert.deepStrictEqual(namesOf('xdump-session, dump-session'), ['dump-session']);
});

// ---- the exception ---------------------------------------------------------------------------------------------------------------

test('E1: `Concurrent subagent limit reached` is no hit when `scan` is given it as an exception', () => {
  assert.deepStrictEqual(scan(EXCEPTION, NAMES, [EXCEPTION]), []);
  assert.deepStrictEqual(dshHits(EXCEPTION), []);
  assert.deepStrictEqual(dshHits(`Error: ${EXCEPTION}.`), []);
  assert.deepStrictEqual(dshHits(`"${EXCEPTION}"`), []);
});

test('E1: without the exception, the same line is a hit of `subagent` (control)', () => {
  assert.deepStrictEqual(scan(EXCEPTION, NAMES), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
  assert.deepStrictEqual(scan(EXCEPTION, NAMES, []), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
  assert.deepStrictEqual(scan(EXCEPTION, DSH_NAMES), [{ line: 1, names: ['subagent'], text: EXCEPTION }]);
});

test('E2: a line with the exception and a name beside it is a hit of that name alone, and its `text` is the whole line', () => {
  const before = `pwsh said: ${EXCEPTION}`;
  const after = `${EXCEPTION}, so send_message waits`;
  const same = `${EXCEPTION}; a subagent waits`;
  assert.deepStrictEqual(dshHits(before), [{ line: 1, names: ['pwsh'], text: before }]);
  assert.deepStrictEqual(dshHits(after), [{ line: 1, names: ['send_message'], text: after }]);
  assert.deepStrictEqual(dshHits(same), [{ line: 1, names: ['subagent'], text: same }], '`subagent` beside the exception is still a hit');
});

test('E3: the exception twice in one line is taken out both times', () => {
  assert.deepStrictEqual(dshHits(`${EXCEPTION} and ${EXCEPTION}`), []);
  assert.deepStrictEqual(dshHits(`${EXCEPTION}, ${EXCEPTION}, ${EXCEPTION}`), []);
});

test('E6: the place of an exception is one space: it joins no two halves of a name, and leaves no name bound to a word before it', () => {
  // `pw` + exception + `sh`: taken out with nothing left, the halves would join into `pwsh`.
  assert.deepStrictEqual(dshHits(`pw${EXCEPTION}sh`), []);
  assert.deepStrictEqual(dshHits(`send_${EXCEPTION}message`), []);
  assert.deepStrictEqual(dshHits(`DS${EXCEPTION}H`), []);
  assert.deepStrictEqual(dshHits(`.d${EXCEPTION}sh`), []);
  // A word before the exception and a name after it: taken out with nothing left, the name would be bound to that word.
  assert.deepStrictEqual(dshHits(`x${EXCEPTION}pwsh`).map((h) => h.names), [['pwsh']]);
  assert.deepStrictEqual(dshHits(`pwsh${EXCEPTION}x`).map((h) => h.names), [['pwsh']]);
  // With a custom exception, the same.
  assert.deepStrictEqual(scan('alpha-gone-beta', ['alphabeta'], ['-gone-']), []);
  assert.deepStrictEqual(scan('xgone-one', ['one'], ['gone-']).map((h) => h.names), [['one']]);
});

test('E4: a line that holds only a near miss of the exception is a hit', () => {
  for (const line of ['Concurrent subagent limits reached', 'Concurrent subagent limit', 'subagent limit reached', 'Concurrent  subagent limit reached']) {
    assert.deepStrictEqual(dshHits(line), [{ line: 1, names: ['subagent'], text: line }], line);
  }
});

test('E5: the exception is taken out of its own line only', () => {
  const text = `${EXCEPTION}\nthe subagent waits\n${EXCEPTION}\n`;
  assert.deepStrictEqual(dshHits(text), [{ line: 2, names: ['subagent'], text: 'the subagent waits' }]);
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
  assert.deepStrictEqual(dshHits(EXCEPTION), []);
  assert.deepStrictEqual(DSH_EXCEPTIONS, [EXCEPTION]);
});

// ---- the shape of what `scan` returns --------------------------------------------------------------------------------------------

test('S1: `line` counts from 1; each hit line is one { line, names, text }; a line with no name gives none; the order is the text\'s', () => {
  const text = 'first pwsh\nsecond has none\n\nfourth send_message\nfifth none\nsixth subagent and cordis';
  assert.deepStrictEqual(dshHits(text), [
    { line: 1, names: ['pwsh'], text: 'first pwsh' },
    { line: 4, names: ['send_message'], text: 'fourth send_message' },
    { line: 6, names: ['subagent', 'cordis'], text: 'sixth subagent and cordis' },
  ]);
});

test('S1: a hit on the last line counts, with or without a line end after it; the text after the last line end adds no line', () => {
  assert.deepStrictEqual(dshHits('a\nb\npwsh'), [{ line: 3, names: ['pwsh'], text: 'pwsh' }]);
  assert.deepStrictEqual(dshHits('a\nb\npwsh\n'), [{ line: 3, names: ['pwsh'], text: 'pwsh' }]);
  assert.deepStrictEqual(dshHits('a\nb\nc\n'), []);
  assert.deepStrictEqual(dshHits('pwsh\n\n\n'), [{ line: 1, names: ['pwsh'], text: 'pwsh' }]);
});

test('S1: an empty text, a text of blank lines and a text with no name give no hit', () => {
  assert.deepStrictEqual(dshHits(''), []);
  assert.deepStrictEqual(dshHits('\n\n\n'), []);
  assert.deepStrictEqual(dshHits('nothing here\nnor here\n'), []);
  assert.deepStrictEqual(scan('', NAMES), []);
});

test('S1: a hit is an object of three fields, `line`, `names` and `text`, and no other', () => {
  const [hit, ...rest] = dshHits('x\nsend_message and pwsh');
  assert.equal(rest.length, 0);
  assert.deepStrictEqual(Object.keys(hit).sort(), ['line', 'names', 'text']);
  assert.equal(typeof hit.line, 'number');
  assert.ok(Array.isArray(hit.names));
  assert.equal(typeof hit.text, 'string');
});

test('S2: a text with `\\r\\n` line ends gives the same lines, and their `text` holds no `\\r`', () => {
  const text = 'first\r\nsecond pwsh\r\n\r\nfourth send_message\r\nfifth [inactive]\r\n';
  assert.deepStrictEqual(dshHits(text), [
    { line: 2, names: ['pwsh'], text: 'second pwsh' },
    { line: 4, names: ['send_message'], text: 'fourth send_message' },
    { line: 5, names: ['[inactive]'], text: 'fifth [inactive]' },
  ]);
});

test('S2: a name at the end of a line before `\\r\\n` is a hit when it is free, and none when a word character follows it', () => {
  assert.deepStrictEqual(dshHits('x pwsh\r\ny'), [{ line: 1, names: ['pwsh'], text: 'x pwsh' }]);
  assert.deepStrictEqual(dshHits('x pwshx\r\ny'), []);
  assert.deepStrictEqual(dshHits('x\r\npwsh\r\n'), [{ line: 2, names: ['pwsh'], text: 'pwsh' }]);
});

test('S2: a text with `\\n` and `\\r\\n` line ends mixed counts each line end once', () => {
  const text = 'a\r\nb\nc pwsh\r\nd\ne subagent\n';
  assert.deepStrictEqual(dshHits(text), [
    { line: 3, names: ['pwsh'], text: 'c pwsh' },
    { line: 5, names: ['subagent'], text: 'e subagent' },
  ]);
});

test('S2: the `text` of a hit keeps the spaces, the tabs and the case of its line', () => {
  assert.deepStrictEqual(dshHits('  \tIndented  pwsh  \t \n'), [{ line: 1, names: ['pwsh'], text: '  \tIndented  pwsh  \t ' }]);
});

test('S3: `dshHits(text)` is `scan(text, DSH_NAMES, DSH_EXCEPTIONS)`', () => {
  const text = [
    'plain line', `${EXCEPTION}`, `${EXCEPTION}, then pwsh`, 'subagent_type: x', 'DSH_HOME and .dsh', '', 'Call send_message,',
    'maxActiveSubagents = 4', `a subagent ${EXCEPTION}`,
  ].join('\n');
  assert.deepStrictEqual(dshHits(text), scan(text, DSH_NAMES, DSH_EXCEPTIONS));
  assert.deepStrictEqual(dshHits(text).map((h) => h.line), [3, 5, 7, 8, 9]);
  assert.notDeepStrictEqual(dshHits(text), scan(text, DSH_NAMES), 'the exception lines make the two differ');
});

test('S4: `scan` uses the list it is given and not the DSH list', () => {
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
  assert.deepStrictEqual(scan('subagent_type', DSH_NAMES, DSH_EXCEPTIONS), []);
  assert.deepStrictEqual(scan('Concurrent subagent limit reached', DSH_NAMES, DSH_EXCEPTIONS), []);
  assert.deepStrictEqual(dshHits('Agent({ subagent_type: "agent-swarm-helper" })\nConcurrent subagent limit reached\n'), []);
});

test('T2: the names Claude Code gives the same things are no hit: its tools, its parameters, its variables, its script', () => {
  for (const line of [
    'SendMessage', 'TaskStop', 'TodoWrite', 'AskUserQuestion', 'WebFetch', 'run_in_background: true', '<task-notification>',
    '${CLAUDE_SKILL_DIR}/scripts/x.mjs', '${CLAUDE_PLUGIN_ROOT}', 'CLAUDE_CODE_SESSION_ID', 'node "<S>/scripts/dump-transcript.cjs" --human',
    'the `Agent` tool and an Agent call', 'agent-swarm:agent-swarm', '~/.agent-swarm/state/', 'the start text', 'an Explore agent',
  ]) {
    assert.deepStrictEqual(dshHits(line), [], line);
  }
});

test('T1: the same two with a name beside each give a hit of that name alone (control)', () => {
  assert.deepStrictEqual(dshHits('subagent_type and pwsh'), [{ line: 1, names: ['pwsh'], text: 'subagent_type and pwsh' }]);
  assert.deepStrictEqual(dshHits('Concurrent subagent limit reached for provider x').map((h) => h.names), [['provider']]);
});

// ---- the import ------------------------------------------------------------------------------------------------------------------

test('S4: an import of the module prints no line and reads no argument', () => {
  const tmp = mkdtempSync(join(realpathSync.native(tmpdir()), 'dshn-'));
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
