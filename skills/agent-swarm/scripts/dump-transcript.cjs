// dump-transcript.cjs: print lines of one Claude Code transcript (a .jsonl file), each with its seq. Reads only.
//   node dump-transcript.cjs [<session id or its start>] [--transcript <file>] [--agent <agent id>]
//                            [--top] [--human] [--last N] [--from N] [--to N] [--full]
//   no flag            the last 30 lines of the file, one cut line each: [seq n] <time> <kind> | <text>
//   --transcript FILE  read this file; else the id (the first argument, else CLAUDE_CODE_SESSION_ID) names
//                      <CLAUDE_CONFIG_DIR, else ~\.claude>\projects\<folder>\<id>.jsonl; a start of 8 characters or more may stand for the id
//   --agent ID         read <the session file's folder>\<its name>\subagents\agent-<ID>.jsonl in place of the session's file
//   --top              taken, changes no output (a call written for dump-session.cjs runs here)
//   --human            his typed messages (kind human; those typed while work was running too; no slash command of Claude Code itself,
//                      no text of the harness, no message another session sent) and his answers to a question box (kind answer) alone, each whole
//   --last N           the last N of what the other flags select
//   --from N --to N    the lines from seq N to seq N (either may stand alone)
//   --full             every text whole; without it a text over 300 characters is cut to its first 300 and ends
//                      ` … (<n> characters; --full shows all)`, <n> its length, except under --human
// A seq is the line's number in the file, the first line being 1; a line that is not JSON keeps its number and is not printed.
// --human, --from, --to and --full print each line as a head line, the text, an empty line.
// The rules of --human are in the reader design (spec M4); humanKind() below holds them.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const USAGE = 'usage: node dump-transcript.cjs [<session id or its start>] [--transcript <file>] [--agent <agent id>] [--top] [--human] [--last N] [--from N] [--to N] [--full]';
const CUT = 300;
const TAIL = 30;
const MIN_START = 8; // a start of an id shorter than this fits no file; the whole name of a file always fits
const FLAGS = new Set(['--top', '--human', '--full']);
const COUNTS = new Set(['--last', '--from', '--to']);
const NAMES = new Set(['--transcript', '--agent']);

class Failure extends Error {}
function fail(message) { throw new Failure(message); }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function parseArgs(argv) {
  const opt = {};
  let id;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (FLAGS.has(a)) opt[a.slice(2)] = true;
    else if (COUNTS.has(a)) {
      if (!/^\d+$/.test(argv[i + 1] ?? '')) fail(`${a} takes a whole number\n${USAGE}`);
      opt[a.slice(2)] = Number(argv[++i]);
    } else if (NAMES.has(a)) {
      if (argv[i + 1] === undefined) fail(`${a} takes a value\n${USAGE}`);
      opt[a.slice(2)] = argv[++i];
    } else if (id === undefined && !a.startsWith('--')) id = a;
    else fail(`not understood: ${a}\n${USAGE}`);
  }
  return { opt, id };
}

// The session's file: --transcript, else the one file of a folder of <config>\projects\ whose name is the id or starts with it.
function sessionFile(opt, id) {
  if (opt.transcript !== undefined) return path.resolve(opt.transcript);
  const want = id ?? process.env.CLAUDE_CODE_SESSION_ID;
  if (!want) fail(`no session id: give one, or --transcript <file>, or set CLAUDE_CODE_SESSION_ID\n${USAGE}`);
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  let folders;
  try { folders = fs.readdirSync(root); } catch { fail(`looked for ${want}*.jsonl in ${path.join(root, '*')}${path.sep}: there is no folder ${root}`); }
  const fits = (name) => name === want || (want.length >= MIN_START && name.startsWith(want));
  const hits = [];
  for (const folder of folders) {
    let names;
    try { names = fs.readdirSync(path.join(root, folder)); } catch { continue; }
    for (const n of names) if (n.endsWith('.jsonl') && fits(n.slice(0, -'.jsonl'.length))) hits.push(path.join(root, folder, n));
  }
  const where = path.join(root, '*') + path.sep;
  if (hits.length === 0) fail(`no transcript fits ${want}: looked for ${want}*.jsonl in ${where}${want.length < MIN_START ? ` (a start of fewer than ${MIN_START} characters fits only a whole file name)` : ''}`);
  if (hits.length > 1) fail(`${hits.length} transcripts fit ${want} in ${where}: ${hits.slice(0, 5).join(', ')}`);
  return hits[0];
}

// Each line of the file that is JSON, with its number. A JSON value that is no object is kept as an object with no keys.
function load(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { fail(`cannot read ${file}: ${e.code ?? e.message}`); }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const records = [];
  lines.forEach((raw, i) => {
    let rec;
    try { rec = JSON.parse(raw); } catch { return; }
    records.push({ seq: i + 1, rec: isObject(rec) ? rec : {} });
  });
  return records;
}

// The text of one content block: a text block as its text, any other as a mark.
function blockText(b) {
  if (!isObject(b)) return null;
  if (b.type === 'text') return typeof b.text === 'string' ? b.text : '';
  if (b.type === 'tool_use') return typeof b.name === 'string' ? `[tool_use ${b.name}]` : '[tool_use]';
  return `[${typeof b.type === 'string' ? b.type : 'block'}]`;
}
// A message he typed while work was running is stored as an attachment line; its words are attachment.prompt, a string or a list of blocks.
const isTypedWhileRunning = (rec) => rec.type === 'attachment' && isObject(rec.attachment) && rec.attachment.type === 'queued_command'
  && isObject(rec.attachment.origin) && rec.attachment.origin.kind === 'human';
function textOf(rec) {
  const content = isTypedWhileRunning(rec) ? rec.attachment.prompt : isObject(rec.message) ? rec.message.content : undefined;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(blockText).filter((t) => t !== null).join('\n');
}

const hasToolResult = (rec) => isObject(rec.message) && Array.isArray(rec.message.content) && rec.message.content.some((b) => isObject(b) && b.type === 'tool_result');

const LEADING_REMINDER = /^<system-reminder>[\s\S]*?<\/system-reminder>\s*/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;
const NOT_HIS = ['<command-name>', '<local-command-stdout>', '<local-command-caveat>'];
// The words of a human line that --human prints, or null when none of his are left: leading <system-reminder> blocks are cut; a line that
// begins <command-name> (a command of Claude Code itself), <local-command-stdout> or <local-command-caveat> has none; of a line that begins
// <command-message> (a skill's or a plugin's command) only the text of its <command-args> is his; a text of blanks alone is none.
function humanText(rec) {
  let text = textOf(rec);
  while (LEADING_REMINDER.test(text)) text = text.replace(LEADING_REMINDER, '');
  if (NOT_HIS.some((tag) => text.startsWith(tag))) return null;
  if (text.startsWith('<command-message>')) text = COMMAND_ARGS.exec(text)?.[1] ?? '';
  return text.trim() === '' ? null : text;
}

// What --human calls a line: 'answer', 'human', or null for a line it does not print (the reader design, "The lines").
function humanKind(rec) {
  if (isTypedWhileRunning(rec)) return humanText(rec) === null ? null : 'human';
  if (rec.type !== 'user') return null;
  // Rule 1: a line with toolUseResult is printed when toolUseResult.answers is an object.
  if (rec.toolUseResult !== undefined) return isObject(rec.toolUseResult) && isObject(rec.toolUseResult.answers) ? 'answer' : null;
  // Rule 2: a line without toolUseResult is printed unless a mark says it is not his.
  if (rec.isMeta === true || rec.isCompactSummary === true || rec.isSidechain === true) return null;
  if (isObject(rec.origin) && (rec.origin.kind === 'task-notification' || rec.origin.kind === 'peer')) return null;
  if (rec.turnOrigin === 'task_notification' || rec.turnOrigin === 'peer') return null;
  if (hasToolResult(rec)) return null;
  // A user line whose rowSource is `recorded` is a message another session sent to this one; one he typed has no rowSource.
  if (rec.rowSource === 'recorded') return null;
  if (textOf(rec).startsWith('[Request interrupted')) return null;
  // Rule 3: the rest is printed, a message typed in the terminal among it, unless nothing of his is left in it.
  return humanText(rec) === null ? null : 'human';
}

function answerText(answers) {
  return Object.entries(answers).map(([question, answer]) => `${question}\n-> ${typeof answer === 'string' ? answer : JSON.stringify(answer)}`).join('\n');
}

// The lines the flags select, in file order: --human, then --from and --to, then --last; with none of --human, --from, --to, --last the last TAIL.
function select(records, opt) {
  let rows = records;
  if (opt.human) rows = rows.filter((r) => humanKind(r.rec) !== null);
  if (opt.from !== undefined) rows = rows.filter((r) => r.seq >= opt.from);
  if (opt.to !== undefined) rows = rows.filter((r) => r.seq <= opt.to);
  if (opt.last !== undefined) return opt.last === 0 ? [] : rows.slice(-opt.last);
  return opt.human || opt.from !== undefined || opt.to !== undefined ? rows : rows.slice(-TAIL);
}

const timeOf = (rec) => (rec.timestamp === undefined || rec.timestamp === null || rec.timestamp === '' ? '-' : typeof rec.timestamp === 'string' ? rec.timestamp : JSON.stringify(rec.timestamp));
// A text over CUT characters ends ` … (<its length> characters; --full shows all)` after its first CUT, as dump-session.cjs does.
const cut = (s, whole) => (whole || s.length <= CUT ? s : `${s.slice(0, CUT)} … (${s.length} characters; --full shows all)`);

function main() {
  const { opt, id } = parseArgs(process.argv.slice(2));
  let file = sessionFile(opt, id);
  if (opt.agent !== undefined) file = path.join(path.dirname(file), path.basename(file, '.jsonl'), 'subagents', `agent-${opt.agent}.jsonl`);
  const rows = select(load(file), opt);
  const threePart = opt.human || opt.full || opt.from !== undefined || opt.to !== undefined;
  const out = [];
  for (const { seq, rec } of rows) {
    const kind = opt.human ? humanKind(rec) : typeof rec.type === 'string' ? rec.type : '-';
    const body = !opt.human ? textOf(rec) : kind === 'answer' ? answerText(rec.toolUseResult.answers) : humanText(rec);
    const text = cut(body, opt.human || opt.full);
    const head = `[seq ${seq}] ${timeOf(rec)} ${kind}`;
    out.push(threePart ? `${head}\n${text}\n` : `${head} | ${text.replace(/\r?\n/g, ' ⏎ ')}`);
  }
  if (out.length) process.stdout.write(`${out.join('\n')}\n`);
}

try { main(); } catch (e) {
  if (!(e instanceof Failure)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
