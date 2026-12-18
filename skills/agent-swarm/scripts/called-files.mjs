// called-files.mjs: prototype hook (SubagentStart, SessionStart).
// A called agent of the skill agent-swarm gets one message at its start and again at its own compaction. The hook refuses nothing: no
// decision field, exit 0 whatever happens.
// SubagentStart and SessionStart (the `compact` row) are Claude Code's events: agent_type `agent-swarm-<type>` or
// `agent-swarm:agent-swarm-<type>` (the name a Claude Code plugin's agent has: the plugin's name and a colon in front) and an
// agent_id of [A-Za-z0-9._-] give the agent's start text, 4 lines and the line of the timer's minutes: (1) who it is, its agent
// id and its note file; (2) for a lead and a designer, its plan, which this hook makes with makeOwnPlan of plan-lib.mjs, and its
// path; (3) the human's last 10 messages, the stdout of dump-transcript.cjs on `transcript_path`, or the command that prints them
// when it exits other than 0, prints nothing, or the text passes 10,000 characters; (4) the main session's transcript; (5) the
// last line: MARKS_TEXT of hook-texts.mjs filled with the check and close marks of settings.mjs (readSettings), left
// out when either module cannot be loaded or read; the 10,000 characters count it. Both modules are imported at the call, for
// these two events alone. The file list of a type is in the Claude Code agent file's body. No agent_id (main's compaction),
// another agent_type, another event: no byte.
// Output: {"hookSpecificOutput":{"hookEventName":<the input's>,"additionalContext":<text>}}.
// Tests: tests\called-files-start.test.mjs, tests\called-files-own-folder.test.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { makeOwnPlan, sessionPaths } from './plan-lib.mjs';

const SKILL = 'agent-swarm';
// The agent_type of SubagentStart, lowercased: the agent's name, with `agent-swarm:` in front or not. Another name in front of the colon does not match.
const SUBAGENT_TYPE = /^(?:agent-swarm:)?agent-swarm-(lead|designer|investigator|implementer|test-writer|reviewer|helper)$/;
const PLAN_TYPES = ['lead', 'designer'];
const HERE = dirname(fileURLToPath(import.meta.url));
const DUMP = join(HERE, 'dump-transcript.cjs');
// A start text longer than this many characters gets the command that prints the human's messages in place of the messages.
const START_LIMIT = 10000;
const START_ID = /^[A-Za-z0-9._-]+$/;
const TELL = 'Tell your caller in a message that does not begin RETURN, and go on.';

// Line 2 of the start text of a lead and a designer: the plan of the agent `id` is made in `cwd` when it is not there (it is left as
// it is when it is), and the line gives its path. A missing value, or a plan that cannot be written, gives a line that says so and
// tells the caller.
function planLine(id, cwd) {
  const paths = sessionPaths(id, cwd);
  if (paths === null) return `No plan was made: your agent id does not begin with 8 hex digits. ${TELL}`;
  if (cwd === '') return `No plan was made: the hook got no working folder. ${TELL}`;
  const made = makeOwnPlan(process.env, cwd, ['--id', id]);
  if (made.code !== 0) return `${made.err} ${TELL}`;
  return `Your plan: ${paths.planFile}. The spec of a step is a file SPEC-<id>.md beside it, by the template the plan names.`;
}

// The stdout of dump-transcript.cjs for the human's last 10 messages in `transcript`; '' when it exits other than 0 or prints nothing.
function humanMessages(transcript) {
  const r = spawnSync(process.execPath, [DUMP, '--transcript', transcript, '--human', '--last', '10'], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return r.status === 0 && typeof r.stdout === 'string' ? r.stdout.replace(/\s+$/, '') : '';
}

// The line of the timer's minutes: MARKS_TEXT filled with the check and close marks of the user's settings (no settings
// file: env alone). '' when hook-texts.mjs or settings.mjs cannot be loaded, or readSettings fails: the start text then stands
// without it. Imported at the call, so that a copy of this folder without either file still gives the start text.
async function marksLine() {
  try {
    const texts = await import(pathToFileURL(join(HERE, 'hook-texts.mjs')).href);
    const { readSettings } = await import(pathToFileURL(join(HERE, 'settings.mjs')).href);
    const { marks } = readSettings();
    return texts.fill(texts.CLAUDE_CODE.MARKS_TEXT, { think: texts.fmtMin(marks.thinkMs), close: texts.fmtMin(marks.closeMs) });
  } catch {
    return '';
  }
}

// The line for an input that gets a start text (SubagentStart, or the SessionStart of the `compact` row, with one of the seven
// agent types and a valid agent_id: the conditions under which startText gives text); '' for another input, which loads nothing.
function marksFor(input) {
  if (input === null || typeof input !== 'object') return '';
  if (input.hook_event_name !== 'SubagentStart' && input.hook_event_name !== 'SessionStart') return '';
  if (!SUBAGENT_TYPE.test(typeof input.agent_type === 'string' ? input.agent_type.toLowerCase() : '')) return '';
  if (typeof input.agent_id !== 'string' || !START_ID.test(input.agent_id)) return '';
  return marksLine();
}

// The start text of a called agent, from a SubagentStart payload or a SessionStart payload of the `compact` row; null (no byte)
// for an agent_type that is not one of the seven, and for an agent_id that is absent or of other characters. `marks` is the line
// of the timer's minutes, or '' for none: it is the last line, and the 10,000-character rule counts it.
function startText(input, cwd, marks) {
  const m = SUBAGENT_TYPE.exec(typeof input.agent_type === 'string' ? input.agent_type.toLowerCase() : '');
  const id = input.agent_id;
  if (!m || typeof id !== 'string' || !START_ID.test(id)) return null;
  const T = m[1];
  const a = T === 'investigator' || T === 'implementer' ? 'an' : 'a';
  const lines = [`${SKILL}: you are ${a} ${T}. Your agent id is ${id}. Your note file is ${T}-${id.slice(0, 8)}.md, in the folder of the PLAN.md your Piece: line names.`];
  if (PLAN_TYPES.includes(T)) lines.push(planLine(id, cwd));
  const transcript = typeof input.transcript_path === 'string' ? input.transcript_path : '';
  const last = marks ? [marks] : [];
  if (transcript !== '') {
    const command = `The human's last 10 messages: run node "${DUMP}" --transcript "${transcript}" --human --last 10`;
    const messages = humanMessages(transcript);
    const at = lines.length;
    lines.push(messages === '' ? command : `The human's last 10 messages, oldest first:\n${messages}`,
      `The main session's transcript: ${transcript}. Give it to dump-transcript.cjs with --transcript.`);
    if ([...lines, ...last].join('\n').length > START_LIMIT) lines[at] = command;
  }
  return [...lines, ...last].join('\n');
}

// -> { event, text } or null. `marks` is the line of the timer's minutes for the start text ('' for none).
function respond(input, marks = '') {
  if (input === null || typeof input !== 'object') return null;
  const event = input.hook_event_name;
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  // The start text of a called agent at its start, and again at its compaction (SessionStart of the `compact` row).
  if (event === 'SubagentStart' || event === 'SessionStart') {
    const tx = startText(input, cwd, marks);
    return tx ? { event, text: tx } : null;
  }
  return null;
}

// The stdout of one hook call for a parsed input: '' when the hook acts on nothing.
function render(input, marks = '') {
  const out = respond(input, marks);
  return out ? JSON.stringify({ hookSpecificOutput: { hookEventName: out.event, additionalContext: out.text } }) : '';
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--batch')) {
    // For a replay over many inputs: one JSON input per stdin line, one line out per input: the JSON string of what the
    // stdin mode would have printed ("" for nothing). The same render() as the stdin mode below. The lines are answered in
    // the order they came: the line of the timer's minutes is loaded by an import, which takes a turn of the event loop.
    let queue = Promise.resolve();
    createInterface({ input: process.stdin }).on('line', (line) => {
      queue = queue.then(async () => {
        let s = '';
        try {
          const input = JSON.parse(line.replace(/^\uFEFF/, ''));
          s = render(input, await marksFor(input));
        } catch { /* prints nothing */ }
        process.stdout.write(`${JSON.stringify(s)}\n`);
      });
    });
    return;
  }
  const input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  const s = render(input, await marksFor(input));
  if (s) process.stdout.write(s);
}

try { await main(); } catch { /* print nothing */ }
process.exitCode = 0;
