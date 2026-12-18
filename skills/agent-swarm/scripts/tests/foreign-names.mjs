// The closed list of names a Claude Code session has no tool, command, file or setting for, and the rule that finds them in a
// text. This module is the list's one home. The hook scripts read their input in the shape cc-hook.mjs translates to, where
// Claude Code's `Agent` call is `subagent`, so a text a script builds from its input can carry such a name to a Claude Code
// session, which then names or calls a tool it does not have. The tests of what the hook scripts print for a Claude Code payload
// run `foreignHits` over it and want 0 hits.
//
//   FOREIGN_NAMES       the names, in list order
//   FOREIGN_EXCEPTIONS  the one exception, taken out of a line before the search: Claude Code's refusal text
//   scan(text, names, exceptions = [])
//                       one { line, names, text } per line of `text` that holds a name. `line` counts from 1; `names` holds the
//                       names of `names` found in the line, in the order of `names`, a name once; `text` is the line without its
//                       line end (`\n` or `\r\n`). An exception is taken out of a line before the search, each of its places
//                       replaced by one space. `names` and `exceptions` hold non-empty strings.
//   foreignHits(text)   scan(text, FOREIGN_NAMES, FOREIGN_EXCEPTIONS)
//
// The rule: a hit is case-sensitive. A name that begins with a letter, a digit or `_` is no hit when such a character stands right
// before it; one that ends with such a character is no hit when one stands right after it, except a name that ends with `_`, which is
// a prefix. A name that begins (ends) with another character has no check on that side: `[inactive]` is a hit in `x[inactive]y`.
// So `subagent_type`, `SubagentStop` and `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` are no hit.
// A name may stand in a word on one place and free on another: the line is searched for each place of the name. A name may hold
// another: a line with `subagents` names `subagents` and `subagent` when `subagent` also stands free in it.
//
// An import of this module prints no line and reads no argument.

export const FOREIGN_NAMES = [
  'send_message', 'interrupt_agent', 'list_agents', 'list_subagent_models', 'subagent_fork', 'subagent_claude_code', 'job_output',
  'job_kill', 'job_list', 'wait_agent', 'todo_write', 'ask_user_question', 'create_goal', 'get_goal', 'update_goal', 'plugin_manager',
  'web_fetch', 'working_directory', 'read_image', 'workflow', 'pwsh', 'reasoning_effort', 'provider', 'subagent', 'subagents',
  'Subagent', 'Subagents', 'thinkMs', 'closeMs', 'overdueMs', 'maxActiveSubagents', 'maxDepth', '[inactive]',
];

export const FOREIGN_EXCEPTIONS = ['Concurrent subagent limit reached'];

const WORD = /[A-Za-z0-9_]/;
const isWord = (ch) => ch !== undefined && WORD.test(ch);

/** True when `name` stands in `line` at some place with no word character beside it on a side where the rule asks for none. */
function holds(line, name) {
  const bindsBefore = isWord(name[0]);
  const bindsAfter = isWord(name[name.length - 1]) && !name.endsWith('_');
  for (let at = line.indexOf(name); at !== -1; at = line.indexOf(name, at + 1)) {
    if (bindsBefore && isWord(line[at - 1])) continue;
    if (bindsAfter && isWord(line[at + name.length])) continue;
    return true;
  }
  return false;
}

export function scan(text, names, exceptions = []) {
  const hits = [];
  text.split(/\r?\n/).forEach((lineText, index) => {
    let searched = lineText;
    for (const exception of exceptions) searched = searched.split(exception).join(' ');
    const found = names.filter((name) => holds(searched, name));
    if (found.length > 0) hits.push({ line: index + 1, names: found, text: lineText });
  });
  return hits;
}

export const foreignHits = (text) => scan(text, FOREIGN_NAMES, FOREIGN_EXCEPTIONS);
