// skill-reload-reminder: the reminder after a compaction. A DSH plugin, built from a description of it (not in this
// repository).
//
// The description's reason: a compaction replaces the text of the skills a session loaded and keeps at most their
// names, and a called session of the skill agent-swarm also loses the message that gave it its reading
// order. In the model step that follows a compaction this plugin adds one user message (source kind
// `skill-reload-reminder`) per compaction: the skills whose latest load the compaction replaced, with the ask to load
// them again where their work goes on, and, for a session whose first `user` message holds the trigger
// `agent-swarm: <type>` (called-files.mjs decides whether it is one) and whose compaction replaced the last
// message that carried the reading order, the reading order that scripts\called-files.mjs prints for the event
// `Compacted`. A compaction that replaced no load and not that order gets no message.
//
// Row (cordis.patch.yml), config key `calledFiles` = the path of called-files.mjs (default: scripts\called-files.mjs of
// the skill this file sits in, else ~\.dsh\skills\agent-swarm\scripts\called-files.mjs):
//   - insert:
//       - id: skill-reload-reminder
//         name: '<full path of this file>'
//         config:
//           calledFiles: '<full path of called-files.mjs>'
//
// How. A session projection `skillReloadReminder` (host only) folds the session's events (`ctx.sessionProjections`):
//   - a `tool/call` named `skill` and its `tool/result` (matched by call id; `isError` false) are a load; so is a
//     `user/message` of source kind `skill-invocation` (a /name invocation). The latest load seq of each name is kept;
//   - a `compaction/summary` names the skills whose latest load seq lies in its `shadowedSeqs`; in a session whose first
//     `user` message holds the trigger it also decides whether the compaction took the reading order out (`orderGone`:
//     the last message that carried it lies in `shadowedSeqs`, or none is known, or an earlier compaction took it out
//     and nothing has carried it since). It adds a `due` entry for the compaction when it names a skill or took the
//     order out;
//   - a `user/message` of source kind `hooks-claude-code` or `skill-reload-reminder` with a line `<n>. Read <...>called.md`
//     is the last message that carried the reading order (`orderSeq`);
//   - a `user/message` of source kind `skill-reload-reminder` removes its compaction's `due` entry: the logged
//     message is the proof that the compaction got its message.
// An `agent/pre-step` handler awaits `next()` and then reads the projection: for each `due` entry of that session it
// appends one message to the step's messages, which DSH logs as a `user/message` when the step starts. When one
// pre-step delivers several entries (two compactions before one step), the reading order stands once, in the message of
// the last entry that needs it. The handler runs called-files.mjs only when an entry needs the order.
// A `due` entry of a compaction logged before this plugin's load gets its message too, at the session's next step: the
// description has one message per compaction and no rule on the load. In memory, the handler keeps per
// compaction the step position it added the message at (a second pre-step of that position adds none; a later
// position, the earlier one having left no logged message, adds it again) and, for an entry whose text came out empty, a mark.
//
// `node skill-reload-reminder.mjs --replay <session id>` prints, per compaction of that session's log, the message
// the fold above gives for it. `--order <session id>` prints the reading order alone, as for the dispatch in that log.
// Options: `--cwd <dir>` (passed to called-files.mjs, default ''), `--called-files <path>`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const name = 'skill-reload-reminder';
export const inject = ['sessionProjections'];

const KEY = 'skillReloadReminder';
const SOURCE_KIND = 'skill-reload-reminder';
// 2: the state holds `orderSeq` and `orderLost`. A stored row is used only when its version equals this one
// (dsh-session-projection lib/index.js:376, :422).
const STATE_VERSION = 2;
// The trigger of a called session's dispatch: the name and a colon, with no letter, digit, underscore or hyphen directly
// before the name (so `affordable-agent-swarm:` is none); called-files.mjs decides whether the text is one.
const TRIGGER = /(?<![\p{L}\p{N}_-])agent-swarm\s*:/iu;
// A message carries the reading order when its text holds the line `<n>. Read <...>called.md`: the hook's message
// (called-files.mjs:144-148 numbers the steps; the source kind is dsh-hooks-claude-code lib/index.js:132) and this
// plugin's own message (the text of called-files.mjs for the event Compacted, :164) both do.
const HOOK_KIND = 'hooks-claude-code';
const ORDER_LINE = /^\d+\. Read .*called\.md\s*$/m;
const DISPATCH_CHARS = 4000;
const MAX_CALLS = 50;
const MAX_DUE = 4;
const HERE = dirname(fileURLToPath(import.meta.url));

// ---- the fold: pure, synchronous, plain JSON in and out ----

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** DSH reads a persisted state back through `parse` alone (dsh-session-projection lib/index.js:379, :424); `parse` throws for a state of another shape. */
const stateSchema = {
  parse(v) {
    const ok = isRecord(v) && isRecord(v.calls) && isRecord(v.loads) && Array.isArray(v.due)
      && (v.dispatch === null || typeof v.dispatch === 'string')
      && (v.orderSeq === null || Number.isInteger(v.orderSeq)) && typeof v.orderLost === 'boolean';
    if (!ok) throw new Error(`${KEY}: stored state has the wrong shape`);
    return v;
  },
};

// `orderSeq`: the seq of the last logged message that carried the reading order (null: none seen).
// `orderLost`: a compaction removed it and no message that carries it has been logged since.
export const initialState = () => ({ calls: {}, loads: {}, dispatch: null, orderSeq: null, orderLost: false, due: [] });

const textOfContent = (content, sep = '') => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b.text === 'string' && (b.type === undefined || b.type === 'text') ? b.text : '')).join(sep);
};

/**
 * Whether a compaction took the reading order out of the session's context: the last message that carried it is among
 * its replaced seqs, or no such message is known, or an earlier compaction took it out and nothing has carried it since.
 * A session whose first `user` message holds no trigger has no reading order. (Return `state.dispatch ? true : false`
 * here to give the order after every compaction of a called session.)
 */
function orderGone(state, gone) {
  if (!state.dispatch) return false;
  return state.orderLost || state.orderSeq === null || gone.has(state.orderSeq);
}

// The skill a `skill` call asks for; its arguments are a JSON string in the log.
function skillOf(args) {
  let a = args;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return undefined; } }
  return isRecord(a) && typeof a.name === 'string' && a.name !== '' ? a.name : undefined;
}

function foldEvent(state, event) {
  const d = event?.data;
  switch (event?.type) {
    case 'tool/call': {
      if (d?.name !== 'skill' || typeof d.callId !== 'string') return state;
      const skill = skillOf(d.arguments);
      if (skill === undefined) return state;
      const calls = { ...state.calls, [d.callId]: skill };
      const ids = Object.keys(calls);
      for (const id of ids.slice(0, Math.max(0, ids.length - MAX_CALLS))) delete calls[id];
      return { ...state, calls };
    }
    case 'tool/result': {
      const m = d?.message;
      const id = typeof m?.toolCallId === 'string' ? m.toolCallId : m?.source?.callId;
      if (typeof id !== 'string' || !Object.hasOwn(state.calls, id)) return state;
      const { [id]: skill, ...calls } = state.calls;
      if (m.isError === true) return { ...state, calls };
      return { ...state, calls, loads: { ...state.loads, [skill]: event.seq } };
    }
    case 'user/message': {
      const src = d?.source;
      if (src?.kind === 'skill-invocation' && typeof src.name === 'string') {
        return { ...state, loads: { ...state.loads, [src.name]: event.seq } };
      }
      let next = state;
      if (src?.kind === SOURCE_KIND) {
        const ids = [src.compactionId, ...(Array.isArray(src.compactionIds) ? src.compactionIds : [])];
        const due = state.due.filter((e) => !ids.includes(e.compactionId));
        if (due.length !== state.due.length) next = { ...next, due };
      }
      if ((src?.kind === SOURCE_KIND || src?.kind === HOOK_KIND) && ORDER_LINE.test(textOfContent(d.content, '\n'))) {
        next = { ...next, orderSeq: event.seq, orderLost: false };
      }
      if (src?.kind === 'user' && state.dispatch === null) {
        const text = textOfContent(d.content).slice(0, DISPATCH_CHARS);
        next = { ...next, dispatch: TRIGGER.test(text) ? text : '' };
      }
      return next;
    }
    case 'compaction/summary': {
      const seqs = d?.shadowedSeqs;
      if (!Array.isArray(seqs) || typeof d.compactionId !== 'string') return state;
      const gone = new Set(seqs);
      const replaced = Object.keys(state.loads).filter((n) => gone.has(state.loads[n])).sort((a, b) => state.loads[a] - state.loads[b]);
      const loads = { ...state.loads };
      for (const n of replaced) delete loads[n];
      const order = orderGone(state, gone);
      if (replaced.length === 0 && !order) return { ...state, loads };
      const entry = {
        compactionId: d.compactionId,
        seq: event.seq,
        time: typeof event.time === 'number' ? event.time : null,
        replaced: seqs.length,
        names: replaced,
        loadSeqs: replaced.map((n) => state.loads[n]),
        order,
      };
      return { ...state, loads, orderLost: order, due: [...state.due, entry].slice(-MAX_DUE) };
    }
    default:
      return state;
  }
}

/** The fold's entry. DSH's event drive lets an error of `apply` propagate (dsh-session-projection lib/index.js:539-542, :547-581), so a failure here leaves the state as it was. */
export function applyEvent(state, event) {
  try { return foldEvent(state, event); } catch { return state; }
}

const definition = { key: KEY, stateVersion: STATE_VERSION, stateSchema, init: initialState, apply: applyEvent };

// ---- the words ----

/** One wording for the sessions of this PC. */
export function skillsText(names) {
  const one = names.length === 1;
  return [
    'Skill reload reminder, from the skill-reload-reminder plugin of this DSH profile (it is not from the user and not from a tool result).',
    `A compaction replaced the text of ${one ? 'this skill' : 'these skills'} you had loaded: ${names.join(', ')}. The summary keeps at most ${one ? 'its name' : 'their names'}, not the steps.`,
    `If the work of ${one ? 'this skill' : 'a skill in the list'} still goes on, call the \`skill\` tool for it again now.`,
    `If the work of ${one ? 'this skill' : 'a skill in the list'} is done, leave it unloaded.`,
  ].join('\n');
}

/** The skills part and the reading order, as one text; '' when both are empty. */
export function reminderText(names, order) {
  return [names.length > 0 ? skillsText(names) : '', order].filter((p) => p !== '').join('\n\n');
}

/** The texts for the `due` entries one pre-step delivers, in order. The reading order stands once, in the last entry that needs it (`order`). '' marks an entry with nothing to say. */
export function textsFor(entries, order) {
  const last = entries.findLastIndex((entry) => entry.order);
  return entries.map((entry, i) => reminderText(entry.names, i === last ? order : ''));
}

// ---- called-files.mjs ----

export function calledFilesPath(configured) {
  const candidates = [
    typeof configured === 'string' && configured !== '' ? configured : null,
    join(HERE, '..', 'scripts', 'called-files.mjs'),
    join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'skills', 'agent-swarm', 'scripts', 'called-files.mjs'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

function runScript(script, input, timeoutMs) {
  return new Promise((done) => {
    let out = '';
    let settled = false;
    let timer;
    const finish = (value) => { if (settled) return; settled = true; clearTimeout(timer); done(value); };
    let child;
    try {
      child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (e) { finish({ out: '', error: String(e) }); return; }
    timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } finish({ out: '', error: `no answer in ${timeoutMs} ms` }); }, timeoutMs);
    child.on('error', (e) => finish({ out: '', error: String(e) }));
    child.stdout.on('data', (c) => { out += c; });
    child.on('close', () => finish({ out, error: '' }));
    child.stdin.on('error', () => { /* the script closed its input early */ });
    child.stdin.end(JSON.stringify(input));
  });
}

/** The text called-files.mjs prints for the event Compacted on a dispatch text; '' for none. `warn` hears a failure; `info` hears each run, with the `cwd` handed on. */
export async function readingOrder(dispatch, { script, cwd = '', warn = () => {}, info = () => {} } = {}) {
  if (typeof dispatch !== 'string' || dispatch === '') return '';
  const file = calledFilesPath(script);
  if (!file || !existsSync(file)) { warn(`called-files.mjs not found at ${file}`); return ''; }
  const { out, error } = await runScript(file, { hook_event_name: 'Compacted', prompt: dispatch, cwd }, 10000);
  info(`called-files.mjs run for the event Compacted with cwd ${JSON.stringify(cwd)}: ${error ? `failed (${error})` : `${out.length} chars printed`}`);
  if (error) { warn(`called-files.mjs: ${error}`); return ''; }
  if (out.trim() === '') return '';
  try {
    const text = JSON.parse(out)?.hookSpecificOutput?.additionalContext;
    return typeof text === 'string' ? text : '';
  } catch (e) { warn(`called-files.mjs printed no JSON: ${e}`); return ''; }
}

// ---- the plugin ----

function deepFreeze(o) {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

export async function apply(ctx, config) {
  const script = config?.calledFiles;
  const warn = (msg) => { try { ctx.logger?.warn?.(`${name}: ${msg}`); } catch { /* no logger */ } };
  const info = (msg) => { try { ctx.logger?.info?.(`${name}: ${msg}`); } catch { /* no logger */ } };
  const handle = await ctx.sessionProjections.register(definition);
  // session id -> compaction id -> { pos: step position of the last add, retired: its text was empty }
  const handled = new Map();

  // The folder handed to called-files.mjs as `cwd`: the string `ctx.workingDirectory.get(session)` returns (the call of
  // dsh-hooks-claude-code lib/index.js:169), else ''; a throw gives ''. This file's `inject` lists `sessionProjections`
  // alone, and on DSH's cordis library a service not listed throws on access (a run gave
  // `cannot get property "workingDirectory" without inject`), so '' is the value to expect on the live host. `how`
  // says which way it came out; the log line `readingOrder` writes names both.
  const cwdOf = (session) => {
    try {
      const d = ctx.workingDirectory?.get?.(session);
      return typeof d === 'string' ? { cwd: d, how: 'cwd from ctx.workingDirectory' }
        : { cwd: '', how: `cwd '' because ctx.workingDirectory.get gave ${d === undefined ? 'nothing' : typeof d}` };
    } catch (e) { return { cwd: '', how: `cwd '' because ctx.workingDirectory threw: ${e?.message ?? e}` }; }
  };

  async function messagesFor(payload) {
    const session = payload.agent?.session;
    const sid = String(session?.id ?? session?.header?.id ?? '');
    if (!session || sid === '') return [];
    const state = handle.stateOf(session);
    const marks = handled.get(sid) ?? new Map();
    const dueIds = new Set(state.due.map((e) => e.compactionId));
    for (const id of [...marks.keys()]) if (!dueIds.has(id)) marks.delete(id);
    if (marks.size === 0) handled.delete(sid); else handled.set(sid, marks);
    const pos = `${payload.turn}:${payload.step}`;
    const todo = state.due.filter((e) => !marks.get(e.compactionId)?.retired && marks.get(e.compactionId)?.pos !== pos);
    if (todo.length === 0) return [];
    const needsOrder = todo.some((e) => e.order);
    const where = cwdOf(session);
    const order = needsOrder ? await readingOrder(state.dispatch, { script, cwd: where.cwd, warn, info: (m) => info(`session ${sid}: ${m} (${where.how})`) }) : '';
    const texts = textsFor(todo, order);
    const orderAt = order === '' ? -1 : todo.findLastIndex((e) => e.order);
    const out = [];
    for (const [i, entry] of todo.entries()) {
      const text = texts[i];
      if (text === '') { marks.set(entry.compactionId, { retired: true }); handled.set(sid, marks); continue; }
      marks.set(entry.compactionId, { pos });
      handled.set(sid, marks);
      out.push(deepFreeze({
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: SOURCE_KIND, compactionId: entry.compactionId },
        id: randomUUID(),
      }));
      info(`session ${sid}, step ${pos}: message for compaction ${entry.compactionId}: skills ${entry.names.join(', ') || '(none)'}; reading order ${i === orderAt ? 'in' : 'not in'} this message`);
    }
    return out;
  }

  // dsh-agent-loop lib/index.js:685 (the waterfall), :694 (the `enter` decision), :742-755 (a turn's first step with no
  // message ends the turn without a model call; a message added there would force one, so the entries wait for the next pre-step).
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    if (decision?.kind !== 'enter' || !Array.isArray(decision.messages)) return decision;
    if (decision.messages.length === 0 && payload.step === 1) return decision;
    try {
      const added = await messagesFor(payload);
      return added.length === 0 ? decision : { ...decision, messages: [...decision.messages, ...added] };
    } catch (e) {
      warn(`pre-step: ${e?.stack ?? e}`);
      return decision;
    }
  });
  info(`loaded (projection ${KEY}, calledFiles ${calledFilesPath(script)})`);
}

// ---- --replay <session id> : the same fold over a log ----

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

// The frames of a log are zstd; the bytes of one can hold the magic number, so a frame is tried up to the next six places it is found (as dump-session.cjs does).
function logText(file) {
  const buf = readFileSync(file);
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

function findLog(id) {
  const root = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'sessions');
  const all = readdirSync(root).flatMap((p) => {
    try { return readdirSync(join(root, p)).map((s) => ({ id: s, file: join(root, p, s, 'session.v4.jsonl.zstd') })); } catch { return []; }
  }).filter((x) => existsSync(x.file));
  const exact = all.filter((x) => x.id === id);
  const hits = exact.length ? exact : all.filter((x) => x.id.startsWith(id) || x.id.startsWith(`session-${id}`));
  if (hits.length !== 1) throw new Error(hits.length ? `${hits.length} sessions start with ${id}: ${hits.slice(0, 5).map((x) => x.id).join(', ')}` : `no session starts with ${id}`);
  return hits[0];
}

function readEvents(id) {
  const entry = findLog(id);
  const records = logText(entry.file).split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  return { id: entry.id, events: records.filter((r) => Number.isInteger(r.seq)) };
}

async function replay(id, opts) {
  const log = readEvents(id);
  let state = initialState();
  const rows = [];
  let stepNo = 0;
  for (const e of log.events) {
    const before = state;
    state = applyEvent(state, e);
    if (e.type === 'step/start') stepNo += 1;
    if (e.type === 'compaction/summary') rows.push({ seq: e.seq, replaced: e.data?.shadowedSeqs?.length ?? 0, entry: state.due.find((x) => x.seq === e.seq), dispatch: state.dispatch, stepNo, carrier: before.orderSeq, lost: before.orderLost });
  }
  console.log(`# ${log.id}: ${log.events.length} events, ${rows.length} compaction${rows.length === 1 ? '' : 's'}`);
  // The compactions with no step/start between them are delivered together, at the next pre-step.
  const texts = new Map();
  for (const stepRows of Map.groupBy(rows, (r) => r.stepNo).values()) {
    const due = stepRows.filter((r) => r.entry);
    if (due.length === 0) continue;
    const order = due.some((r) => r.entry.order) ? await readingOrder(due.at(-1).dispatch, { script: opts.calledFiles, cwd: opts.cwd, warn: (m) => console.error(`# ${m}`) }) : '';
    textsFor(due.map((r) => r.entry), order).forEach((text, i) => texts.set(due[i], text));
  }
  let n = 0;
  for (const row of rows) {
    n += 1;
    const names = row.entry?.names ?? [];
    const together = rows.filter((r) => r.stepNo === row.stepNo).length;
    // For a session whose first `user` message holds the trigger: whether this compaction took the reading order out, and the seq it was last carried at.
    const orderNote = row.dispatch ? `; reading order ${row.entry?.order ? 'taken out' : 'kept'} (last carried at ${row.carrier === null ? 'no seq' : `seq ${row.carrier}`}${row.lost ? ', already lost' : ''})` : '';
    console.log(`--- compaction ${n}: summary seq ${row.seq}, ${row.replaced} replaced seqs; skills named: ${names.length ? names.map((s, i) => `${s} (load at seq ${row.entry.loadSeqs[i]})`).join(', ') : 'none'}${together > 1 ? `; ${together} compactions before the same step` : ''}${orderNote}`);
    const text = texts.get(row) ?? '';
    console.log(text === '' ? '(no message: no skill named, and no reading order)' : text);
  }
}

async function orderOf(id, opts) {
  const log = readEvents(id);
  let state = initialState();
  for (const e of log.events) state = applyEvent(state, e);
  console.log(`# ${log.id}: dispatch ${state.dispatch ? `holds the trigger (${state.dispatch.split(/\r?\n/).find((l) => /\S/.test(l))?.slice(0, 80)})` : 'does not hold the trigger'}`);
  const order = await readingOrder(state.dispatch, { script: opts.calledFiles, cwd: opts.cwd, warn: (m) => console.error(`# ${m}`) });
  console.log(order === '' ? '(no reading order)' : order);
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const argv = process.argv.slice(2);
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const opts = { calledFiles: value('--called-files'), cwd: value('--cwd') ?? '' };
  const run = value('--replay') !== undefined ? replay(value('--replay'), opts)
    : value('--order') !== undefined ? orderOf(value('--order'), opts)
      : Promise.reject(new Error('usage: node skill-reload-reminder.mjs --replay <session id> | --order <session id> [--cwd <dir>] [--called-files <path>]'));
  run.catch((e) => { console.error(String(e?.message ?? e)); process.exitCode = 1; });
}
