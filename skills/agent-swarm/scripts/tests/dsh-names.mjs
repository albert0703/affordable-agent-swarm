// The closed list of DSH's names and the rule that finds them in a text (spec R8 and B15). This module is the list's one home.
// A session or an agent in Claude Code reads no line that names a tool, command, path or setting of DSH: the tests of the text
// (b15.test.mjs) and of what the hook scripts print for a Claude Code payload run `dshHits` over it and want 0 hits.
//
//   DSH_NAMES        the names, in list order
//   DSH_EXCEPTIONS   the one exception, taken out of a line before the search: Claude Code's refusal text
//   scan(text, names, exceptions = [])
//                    one { line, names, text } per line of `text` that holds a name. `line` counts from 1; `names` holds the names
//                    of `names` found in the line, in the order of `names`, a name once; `text` is the line without its line end
//                    (`\n` or `\r\n`). An exception is taken out of a line before the search, each of its places replaced by one
//                    space. `names` and `exceptions` hold non-empty strings.
//   dshHits(text)    scan(text, DSH_NAMES, DSH_EXCEPTIONS)
//
// The rule: a hit is case-sensitive. A name that begins with a letter, a digit or `_` is no hit when such a character stands right
// before it; one that ends with such a character is no hit when one stands right after it, except a name that ends with `_`, which is
// a prefix (`DSH_` covers `DSH_HOME` and `DSH_SESSION_ID`). A name that begins (ends) with another character has no check on that side:
// `.dsh` is a hit in `x.dsh`, `[inactive]` in `x[inactive]y`. So `subagent_type`, `SubagentStop` and
// `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` are no hit, and `dump-session` covers `dump-session.cjs`.
// A name may stand in a word on one place and free on another: the line is searched for each place of the name. A name may hold
// another: a line with `.dsh` names `.dsh` and `dsh`.
//
// An import of this module prints no line and reads no argument.

export const DSH_NAMES = [
  'send_message', 'interrupt_agent', 'list_agents', 'list_subagent_models', 'subagent_fork', 'subagent_claude_code', 'job_output',
  'job_kill', 'job_list', 'wait_agent', 'todo_write', 'ask_user_question', 'create_goal', 'get_goal', 'update_goal', 'plugin_manager',
  'web_fetch', 'working_directory', 'read_image', 'workflow', 'pwsh', 'DSH_', 'DSH', '.dsh', 'dsh', 'dump-session', 'reasoning_effort',
  'provider', 'subagent', 'subagents', 'Subagent', 'Subagents', 'cordis', 'thinkMs', 'closeMs', 'overdueMs', 'maxActiveSubagents',
  'maxDepth', '[inactive]',
];

export const DSH_EXCEPTIONS = ['Concurrent subagent limit reached'];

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

export const dshHits = (text) => scan(text, DSH_NAMES, DSH_EXCEPTIONS);
