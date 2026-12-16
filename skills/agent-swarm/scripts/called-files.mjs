// called-files.mjs: prototype hook (UserPromptSubmit, SubagentStart, SessionStart, Compacted).
// A session started as a called type of the skill agent-swarm gets one message that tells it which files
// of the skill to read, in order, with their full paths. The message holds paths and steps, never the files' text.
// The hook refuses nothing: no decision field, exit 0 whatever happens.
// Trigger (UserPromptSubmit): the first line with text of the prompt, after DSH's working-directory notice and the
// bridge's agent-message prefix are cut off, is `agent-swarm: <type>`; `trial <type>` and `trial` mark a
// trial of a skill. A payload with `harness` `claude-code` (cc-hook.mjs adds it) gets no byte: in Claude Code a session's type
// is its subagent_type, and its start text (below) gives the lines a typed first line would point at.
// SubagentStart and SessionStart (the `compact` row) are Claude Code's events: agent_type `agent-swarm-<type>` or
// `agent-swarm:agent-swarm-<type>` (the name a Claude Code plugin's agent has: the plugin's name and a colon in front) and an
// agent_id of [A-Za-z0-9._-] give the agent's start text, 4 lines and the line of the timer's minutes: (1) who it is, its agent
// id and its note file; (2) for a lead and a designer, its plan, which this hook makes with makeOwnPlan of plan-lib.mjs, and its
// path; (3) the human's last 10 messages, the stdout of dump-transcript.cjs on `transcript_path`, or the command that prints them
// when it exits other than 0, prints nothing, or the text passes 10,000 characters; (4) the main session's transcript; (5) the
// last line: MARKS_TEXT of hook-texts.mjs filled with the check and close marks of settings.mjs (readSettings, harness cc), left
// out when either module cannot be loaded or read; the 10,000 characters count it. Both modules are imported at the call, for
// these two events alone: a DSH payload never loads them. The file list of a type is in the Claude Code agent file's body. No
// agent_id (main's compaction), another agent_type: no byte.
// Compacted: not a Claude Code event. The profile plugin skill-reload-reminder runs this file with it after a compaction
// removed the reading order from a called session: input {"hook_event_name":"Compacted","prompt":<the session's
// dispatch text>,"cwd":""}; the prompt is read as for UserPromptSubmit. The text is the type's reading order again (the
// two reads, and for lead and designer the line that loads the skill), with no plan step, under the line "a compaction
// removed your type's files from your context". Output '' for main (also `trial main`), an unknown type, and a skill
// folder, references\called.md or type file that is missing.
// Output: {"hookSpecificOutput":{"hookEventName":<the input's>,"additionalContext":<text>}}.
// CLI: node called-files.mjs --print <type> [--cwd <dir>] prints the text alone, as a UserPromptSubmit gives it;
// with --compacted, as a Compacted gives it.
// Tests: tests\called-files-compacted.test.mjs, tests\called-files-own-folder.test.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { makeOwnPlan, sessionPaths } from './plan-lib.mjs';

const SKILL = 'agent-swarm';
const PROJECT_SKILL_ROOTS = [join('.dsh', 'skills'), join('.agents', 'skills')];
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
// Step 0 of the type: DSH puts this notice in the batch of a subagent that starts in another folder, and the bridge
// joins the batch's texts with no separator (hooks-claude-code index.ts:618-620), so the dispatch follows it on the same line.
const NOTICE = /^\s*The working directory changed from "(?:[^"\\]|\\.)*" to "(?:[^"\\]|\\.)*"\.?/;
// The text block the bridge's relay puts before a message from another agent (dsh-subagent lib/index.js:462).
const AGENT_PREFIX = /^\s*Agent \S+ sent a message: /;
// A block a DSH plugin puts before the dispatch, joined with no separator (the subagent timer's start notice, when its
// startNotice is on, is `<system-reminder>Subagent timer: this run has a limit of ...</system-reminder>`).
const REMINDER = /^\s*<system-reminder>[\s\S]*?<\/system-reminder>/;
const LEADS = [REMINDER, NOTICE, AGENT_PREFIX];
const TRIGGER = /^\s*agent-swarm\s*:\s*(.*)$/i;
const TRIAL = /^trial(?![\p{L}\p{N}_-])\s*(.*)$/iu;
const MAIN_WORD = /^main(?![\p{L}\p{N}_-])/iu;
const TYPE = /^(lead|designer|investigator|implementer|test[ _-]?writer|reviewer|helper)(?![\p{L}\p{N}_-])/iu;
// The agent_type of SubagentStart, lowercased: the agent's name, with `agent-swarm:` in front or not. Another name in front of the colon does not match.
const SUBAGENT_TYPE = /^(?:agent-swarm:)?agent-swarm-(lead|designer|investigator|implementer|test-writer|reviewer|helper)$/;
const PLAN_TYPES = ['lead', 'designer'];
// A DSH compaction removes the hook's message with this line, so no text ends with it any more; another plugin re-gives the list.
const LAST = '';
const TRIAL_PHRASE = 'this is a trial of a skill, and you are the session your Task is for';
const TRIAL_MAIN = `${SKILL}: ${TRIAL_PHRASE}. Your Task is a human's request: do it as you would for that human: load the skills it calls for, start the agents it or a skill step asks for, judge where it asks for a judgment.`;
const HERE = dirname(fileURLToPath(import.meta.url));
// The skill's own folder: the folder above this script's folder (findSkill takes it first when it holds SKILL.md).
const OWN = dirname(HERE);
const PLAN = join(HERE, 'plan-make.mjs');
const DUMP = join(HERE, 'dump-transcript.cjs');
// A start text longer than this many characters gets the command that prints the human's messages in place of the messages.
const START_LIMIT = 10000;
const START_ID = /^[A-Za-z0-9._-]+$/;
const TELL = 'Tell your caller in a message that does not begin RETURN, and go on.';

// Cuts the three lead-ins, in any order and any number, until the text starts with none of them.
function cutLead(text) {
  let t = text;
  for (;;) {
    const s = LEADS.map((re) => re.exec(t)).find((m) => m && m[0].length > 0);
    if (!s) return t;
    t = t.slice(s[0].length);
  }
}

// The value after the trigger on the first line with text, or null.
function triggerValue(text) {
  const first = text.split(/\r?\n/).find((l) => /\S/.test(l));
  const m = first === undefined ? null : TRIGGER.exec(first);
  return m ? m[1].trim() : null;
}

function typeOf(v, trial) {
  const m = TYPE.exec(v);
  if (m) return { trial, type: m[1].toLowerCase().replace(/^test[ _-]?writer$/, 'test-writer') };
  return { trial, unknown: /^\S*/.exec(v)[0].slice(0, 40) };
}

function classifyPrompt(prompt) {
  const v = triggerValue(cutLead(prompt));
  if (v === null) return null;
  const tm = TRIAL.exec(v);
  if (tm) {
    const r = tm[1].trim();
    if (r === '' || MAIN_WORD.test(r)) return { trial: true, main: true };
    return typeOf(r, true);
  }
  return typeOf(v, false);
}

// DSH's own skill list: the project root is the first folder from cwd upward, cwd included,
// that holds an entry `.git` (a folder, or a file in a worktree), else cwd. Only the root's own skill folders are read.
function projectRoot(cwd) {
  const start = resolve(cwd);
  for (let d = start; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) return d;
    if (dirname(d) === d) return start;
  }
}

// The skill folders, in the order DSH reads them.
function candidates(cwd) {
  const home = homedir();
  const root = cwd ? projectRoot(cwd) : '';
  const project = root ? PROJECT_SKILL_ROOTS.map((r) => join(root, r)) : [];
  const dshHome = process.env.DSH_HOME ? process.env.DSH_HOME : join(home, '.dsh');
  const homes = [join(home, '.claude', 'skills'), join(dshHome, 'skills'), join(home, '.agents', 'skills')];
  return [...project, ...homes];
}

// The skill's own folder (the folder above this script's folder) wins when it holds SKILL.md, whatever its name.
// Else the first candidate holding agent-swarm\SKILL.md wins, whatever else it lacks.
function findSkill(cwd) {
  const cands = candidates(cwd);
  const D = existsSync(join(OWN, 'SKILL.md')) ? OWN : cands.map((c) => join(c, SKILL)).find((d) => existsSync(join(d, 'SKILL.md')));
  return { D: D ?? null, cands };
}

// The plan command of lead and designer: step 1 of their type text. Its callers have checked that PLAN exists.
function planStep() {
  return `Make your plan, PLAN.md: node "${PLAN}", run in the folder your dispatch names for it, else in your working folder. The spec of a step is a file SPEC-<id>.md beside it, by the template the plan names.`;
}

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

// The line of the timer's minutes: MARKS_TEXT filled with the check and close marks of the user's settings (no root, no settings
// file: env alone). '' when hook-texts.mjs or settings.mjs cannot be loaded, or readSettings fails: the start text then stands
// without it. Imported at the call, so that a copy of this folder without either file still answers a DSH payload.
async function marksLine() {
  try {
    const texts = await import(pathToFileURL(join(HERE, 'hook-texts.mjs')).href);
    const { readSettings } = await import(pathToFileURL(join(HERE, 'settings.mjs')).href);
    const { marks } = readSettings({ harness: 'cc' });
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

function textFor(info, cwd) {
  if (info.main) return TRIAL_MAIN;
  const pre = `${SKILL}: ${info.trial ? `${TRIAL_PHRASE}: ` : ''}`;
  const { D, cands } = findSkill(cwd);
  if (info.unknown !== undefined) {
    const first = `${pre}your first line names the type "${info.unknown}", which the skill does not have (${TYPES.join(', ')}).`;
    return null;
  }
  const T = info.type;
  const a = T === 'investigator' || T === 'implementer' ? 'an' : 'a';
  if (!D) {
    return null;
  }
  const called = join(D, 'references', 'called.md');
  const typeFile = join(D, 'references', `${T}.md`);
  if (!existsSync(called)) {
    return `${pre}you are ${a} ${T}, and the copy of the skill at ${D} has no ${join('references', 'called.md')}. Tell your caller in a message that does not begin RETURN, and go on with the Task.`;
  }
  if (!existsSync(typeFile)) {
    return null;
  }
  const skillMd = join(D, 'SKILL.md');
  let steps;
  if (T === 'lead') {
    steps = [...(existsSync(PLAN) ? [planStep()] : []), `Read ${called}`, `Read ${typeFile}`, `Load the skill ${SKILL}.`].map((s, i) => `${i + 1}. ${s}`);
  } else if (T === 'designer') {
    steps = [...[...(existsSync(PLAN) ? [planStep()] : []), `Read ${called}`, `Read ${typeFile}`].map((s, i) => `${i + 1}. ${s}`), `Before you call an agent, load the skill ${SKILL}.`];
  } else {
    steps = [`1. Read ${called}`, `2. Read ${typeFile}`];
  }
  return [`${pre}you are ${a} ${T}. Before your first act on the Task, in this order:`, ...steps, ...(LAST ? [LAST] : [])].join('\n');
}

// The text of event Compacted: the type's reading order again, with no plan step. null for main, an unknown type, and a
// skill folder, called.md or type file that is missing. The first line carries the same prefix as textFor's.
function compactedTextFor(info, cwd) {
  if (info.main || info.unknown !== undefined) return null;
  const { D } = findSkill(cwd);
  if (!D) return null;
  const T = info.type;
  const called = join(D, 'references', 'called.md');
  const typeFile = join(D, 'references', `${T}.md`);
  if (!existsSync(called) || !existsSync(typeFile)) return null;
  const pre = `${SKILL}: ${info.trial ? `${TRIAL_PHRASE}: ` : ''}`;
  const lines = [`${pre}a compaction removed your type's files from your context. Before your next act, in this order:`, `1. Read ${called}`, `2. Read ${typeFile}`];
  if (T === 'lead') lines.push(`3. Load the skill ${SKILL}.`);
  else if (T === 'designer') lines.push(`Before you call an agent, load the skill ${SKILL}.`);
  return lines.join('\n');
}

// -> { event, text } or null. `marks` is the line of the timer's minutes for the start text ('' for none); the other events give none.
function respond(input, marks = '') {
  if (input === null || typeof input !== 'object') return null;
  const event = input.hook_event_name ?? 'UserPromptSubmit';
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  if (event === 'UserPromptSubmit') {
    // `harness` is added by cc-hook.mjs to a Claude Code payload; a DSH payload has none. In Claude Code the type of a session is
    // its subagent_type and its start text gives its lines (SubagentStart), so a typed first line gets no byte.
    if (input.harness === 'claude-code') return null;
    const info = classifyPrompt(typeof input.prompt === 'string' ? input.prompt : '');
    const tx = info ? textFor(info, cwd) : null;
    return tx ? { event, text: tx } : null;
  }
  if (event === 'Compacted') {
    const info = classifyPrompt(typeof input.prompt === 'string' ? input.prompt : '');
    const tx = info ? compactedTextFor(info, cwd) : null;
    return tx ? { event, text: tx } : null;
  }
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
  const p = argv.indexOf('--print');
  if (p >= 0) {
    const c = argv.indexOf('--cwd');
    const out = respond({ hook_event_name: argv.includes('--compacted') ? 'Compacted' : 'UserPromptSubmit', prompt: `${SKILL}: ${argv[p + 1] ?? ''}`, cwd: c >= 0 && argv[c + 1] ? argv[c + 1] : process.cwd() });
    if (out) process.stdout.write(out.text);
    return;
  }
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
