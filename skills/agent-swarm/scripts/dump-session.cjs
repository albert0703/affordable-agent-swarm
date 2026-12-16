// dump-session.cjs: print events of one DSH session log, each with its seq. Reads only.
//   node dump-session.cjs <session id or prefix> [--top] [--human] [--last N] [--from N] [--to N] [--full]
//   <id> alone         the end of the log: its last 30 events, one cut line each
//   --top              go up from a called session to the session the human talks to, and read that log
//   --human            the human's messages and his answers to a question box (`ask_user_question`) alone, each whole
//   --last N           the last N of what the other flags select
//   --from N --to N    the events from seq N to seq N (either may stand alone)
//   --full             every text whole; without it a text is cut at 300 characters
// The three calls the skill agent-swarm makes (references\called.md, SKILL.md 11.2):
//   <id> --top --human --last 10      <id> --from N --to N --full      <id>
// The log: <DSH_HOME, else ~\.dsh>\sessions\<project>\<session id>\session.v4.jsonl.zstd, zstd frames of JSON lines;
// line 1 is the header (it has `parentSession` in a called session), each later line an event {type, seq, time, data}.
// The human's messages are the `user/message` events whose source kind is `user`; in a called session that kind is
// the dispatch of its caller, so --human there is read with --top.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');

const USAGE = 'usage: node dump-session.cjs <session id or prefix> [--top] [--human] [--last N] [--from N] [--to N] [--full]';
const ROOT = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'sessions');
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const CUT = 300;
const TAIL = 30;

function fail(message) { console.error(message); process.exit(1); }

// The bytes of a frame can hold the magic number, so a frame is tried up to the next six places it is found.
function textOf(file) {
  const buf = fs.readFileSync(file);
  const at = [];
  for (let i = buf.indexOf(MAGIC); i !== -1; i = buf.indexOf(MAGIC, i + 1)) at.push(i);
  let out = '';
  for (let a = 0; a < at.length;) {
    let next = a + 1;
    for (let b = a + 1; b <= Math.min(at.length, a + 6); b++) {
      try { out += zlib.zstdDecompressSync(buf.subarray(at[a], at[b] ?? buf.length)).toString('utf8'); next = b; break; } catch { /* not a frame end */ }
    }
    a = next;
  }
  return out;
}

function logs() {
  let projects = [];
  try { projects = fs.readdirSync(ROOT); } catch { fail(`no session folder at ${ROOT}`); }
  return projects.flatMap((p) => {
    try { return fs.readdirSync(path.join(ROOT, p)).map((s) => ({ id: s, file: path.join(ROOT, p, s, 'session.v4.jsonl.zstd') })); } catch { return []; }
  }).filter((x) => fs.existsSync(x.file));
}

function find(all, id) {
  const exact = all.filter((x) => x.id === id);
  const hits = exact.length ? exact : all.filter((x) => x.id.startsWith(id) || x.id.startsWith(`session-${id}`));
  if (hits.length !== 1) fail(hits.length ? `${hits.length} sessions start with ${id}: ${hits.slice(0, 5).map((x) => x.id).join(', ')}` : `no session starts with ${id}`);
  return hits[0];
}

function read(entry) {
  const records = textOf(entry.file).split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  return { id: entry.id, header: records[0] ?? {}, events: records.filter((r) => Number.isInteger(r.seq)) };
}

const args = process.argv.slice(2);
const flags = new Set(['--top', '--human', '--full']);
const valued = new Set(['--last', '--from', '--to']);
const opt = {};
let id;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (flags.has(a)) opt[a.slice(2)] = true;
  else if (valued.has(a)) {
    const n = Number(args[++i]);
    if (!Number.isInteger(n) || n < 0) fail(`${a} takes a whole number\n${USAGE}`);
    opt[a.slice(2)] = n;
  } else if (id === undefined && !a.startsWith('--')) id = a;
  else fail(`not understood: ${a}\n${USAGE}`);
}
if (!id) fail(USAGE);

const all = logs();
let log = read(find(all, id));
const asked = log.id;
if (opt.top) {
  for (let up = 0; log.header.parentSession && up < 20; up++) log = read(find(all, String(log.header.parentSession)));
}

// His answers to a question box are the `tool/result` of an `ask_user_question` call, matched by the call's id.
const asks = new Map(log.events.filter((e) => e.type === 'tool/call' && e.data?.name === 'ask_user_question').map((e) => [e.data.callId, e]));
const askOf = (e) => (e.type === 'tool/result' ? asks.get(e.data?.message?.toolCallId ?? e.data?.message?.source?.callId) : undefined);
const isHuman = (e) => (e.type === 'user/message' && e.data?.source?.kind === 'user') || askOf(e) !== undefined;
// A question box's result as lines `Q: <the question>` and `A: <what he chose and what he typed>`; the raw text when it is not that JSON.
function answers(e, raw) {
  try {
    const call = askOf(e).data.arguments;
    const questions = (typeof call === 'string' ? JSON.parse(call) : call ?? {}).questions ?? [];
    return JSON.parse(raw).answers.map((a) => {
      const picked = [...(a.selected ?? []).map((s) => `[${s}]`), a.custom ?? ''].filter(Boolean).join(' ');
      return `Q: ${questions.find((q) => q.id === a.id)?.question ?? a.id}\nA: ${picked || '(no answer)'}`;
    }).join('\n');
  } catch { return raw; }
}
let events = log.events;
if (opt.human) events = events.filter(isHuman);
if (opt.from !== undefined) events = events.filter((e) => e.seq >= opt.from);
if (opt.to !== undefined) events = events.filter((e) => e.seq <= opt.to);
const chosen = opt.human || opt.from !== undefined || opt.to !== undefined || opt.last !== undefined;
if (opt.last !== undefined) events = opt.last === 0 ? [] : events.slice(-opt.last);
else if (!chosen) events = events.slice(-TAIL);

const when = (t) => { const d = new Date(t); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('sv').slice(5, 19); };
const cut = (s, whole) => (opt.full || whole || s.length <= CUT ? s : `${s.slice(0, CUT)} … (${s.length} characters; --full shows all)`);
// The text of a message's content: its text blocks, and a mark for each block of another type.
function words(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content === undefined || content === null ? '' : JSON.stringify(content);
  return content.map((b) => (typeof b?.text === 'string' ? b.text : `[${b?.type ?? 'block'}${b?.name ? ` ${b.name}` : ''}]`)).join('\n');
}
function detail(e) {
  const d = e.data ?? {};
  switch (e.type) {
    case 'user/message': return { head: `(${d.source?.kind ?? '?'})`, body: words(d.content), whole: isHuman(e) && opt.human };
    case 'assistant/message': return { head: '', body: words(d.message?.content) };
    case 'tool/call': return { head: String(d.name ?? ''), body: typeof d.arguments === 'string' ? d.arguments : JSON.stringify(d.arguments ?? '') };
    case 'tool/result':
      if (askOf(e)) return { head: `(his answers to the question box of seq ${askOf(e).seq})`, body: answers(e, words(d.message?.content)), whole: opt.human };
      return { head: d.message?.isError ? 'ERROR' : 'ok', body: words(d.message?.content) };
    case 'hook/result': return { head: `${d.point ?? ''} ${d.handlerId ?? ''} ${d.decision ?? ''} exit ${d.exitCode ?? '?'}`.replace(/\s+/g, ' ').trim(), body: '' };
    case 'compaction/summary': return { head: `replaced ${JSON.stringify(d.shadowedRange ?? '')}`, body: String(d.summary ?? '') };
    case 'turn/end': return { head: typeof d.reason === 'string' ? d.reason : JSON.stringify(d.reason ?? ''), body: '' };
    default: return { head: '', body: Object.keys(d).length ? JSON.stringify(d) : '' };
  }
}

console.log(`log: ${log.id}${log.id === asked ? '' : ` (the top of ${asked})`}; ${log.events.length} events, seq ${log.events[0]?.seq ?? '-'} to ${log.events.at(-1)?.seq ?? '-'}; shown: ${events.length}${opt.human ? ' of the human\'s messages' : ''}`);
for (const e of events) {
  const { head, body, whole } = detail(e);
  const first = `[seq ${e.seq}] ${when(e.time)} ${e.type}${head ? ` ${head}` : ''}`;
  const text = cut(body, whole);
  if (opt.human || opt.full) console.log(`${first}\n${text}\n`);
  else console.log(text ? `${first} | ${text.replace(/\s*\r?\n\s*/g, ' ⏎ ')}` : first);
}
