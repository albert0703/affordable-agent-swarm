// subagent-timer: one wall clock per run of a subagent child.
// Built from a description of it (not in this repository).
//
// A run is the span from DSH's `subagent/start` to its `subagent/end` for one child. The clock opens at the start,
// at `thinkMs`, `closeMs` and `overdueMs` it sends the texts below, and it closes at the end.
// What starts the clock again (the refresh): a `subagent/start` with a new `runId`, which this plugin turns into a new clock at zero.
// DSH emits it when it makes a child resident (dsh-subagent index.js 1841, 1878), and a child is made resident again by a
// send_message to it after its run ended: dsh-tool-subagent-control index.js 192 -> dsh-subagent sendMessage 1544, deliverToChild 1553
// -> deliverFollowup 2108 (no resident activation) -> coldResume 2181 -> materialize. These leave a clock as it is, because DSH emits
// no start for them: a send_message to a child inside its run (deliverFollowup 2121, resident activation), the child's TIMER CHECK
// answer, and this plugin's own messages. The `run opened` line of the log says "first run seen" or "again, after run <id> ended <n> s earlier".
//
// What it sends, and how:
// - start (when config `startNotice` is set): `agent.inject()` into the child: next-step input, no wake.
// - thinkMs, closeMs: `agent.steer()` into the child: next-step input that wakes an idle child (a lead whose agents run).
//   With open runs below the child, the closeMs text holds CLOSE_BELOW_SENTENCE, which names them.
// - overdueMs, with the run still open: `agent.steer()` into the child's direct parent, with the child's id and the ids of the open
//   runs below the child. With open runs below, BELOW_SENTENCE takes the place of CALL_SENTENCE. When the parent's own run has had its
//   close message, CLOSED_SEND_SENTENCE takes the place of SEND_SENTENCE.
// - A mark is sent at its mark in whatever state the child is: the description has no wait. A child that is idle with an empty inbox
//   and no open run below it is in the state in which dsh-subagent index.js 1982-1989 lets the run close, and a steer in that span
//   wakes it (dsh-agent-loop 573-575, 618-633); 6 runs of timer.log measured the span at 7 to 19 ms. The `run ended` line of the log
//   gives "idle to the end N ms" for a run that went idle.
// - A message of this plugin still unread when its child goes idle (`agent/status`) is taken out of the child's inbox.
//
// A run is keyed by the event's `runId`; the parent is `agent.session.header.parentSession` of the child's agent (the event holds
// none). A run with `local: false` gets no clock. Clocks are in memory: a reload of the plugin drops the clocks in flight.
// Config: startNotice (off unless set), overrides (a list of { parentSession, thinkMs, closeMs, overdueMs }), dataDir (default
// <DSH_HOME, else the home folder's .dsh>\subagent-timer; the log is <dataDir>\timer.log). The marks of a run (default 30, 60, 70 minutes) are
// the user's settings check_minutes, close_minutes and overdue_minutes, which ../scripts/settings.mjs reads when the run opens: a thinkMs,
// closeMs or overdueMs on the row is not read, and the load puts one warn line about it in the log. A throw of the reader gives that run the
// defaults of settings.mjs (its DEFAULTS) and one warn line that names the error.
// DSH 0.2.2-rc.1 interfaces used: `agents.get(id)`, `agent.status`, `agent.steer()`, `agent.inject()`, `agent.inbox.remove()`,
// `agent.inbox.nextTurn`, `agent.inbox.nextStep`, events `subagent/start`, `subagent/end`, `agent/status`, `agent/inbox/claimed`.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { DSH, MIN, fmtMin, fill } from '../scripts/hook-texts.mjs';
import { readSettings, DEFAULTS } from '../scripts/settings.mjs';

export const name = 'subagent-timer';
export const inject = ['agents'];

const VERSION = 'subagent-timer.mjs rev F1-F4';
const MAX_TIMEOUT_MS = 2_147_483_647;
const DEFAULT_DATA_DIR = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'subagent-timer');
const SOURCE_KIND = 'subagent-timer';
// Which runs an `overrides` entry reaches: 'direct' = the children of its parentSession; 'below' = the runs under it at any depth (spec O2).
const OVERRIDE_REACH = 'direct';
// The problems of the settings reader that bear on the timer: a mark, or the settings file itself.
const TIMER_PROBLEM_KEYS = new Set(['check_minutes', 'close_minutes', 'overdue_minutes', 'settings.json']);
const ROW_MARKS_WARN = "the subagent-timer row's thinkMs, closeMs and overdueMs are no longer read: set check_minutes, close_minutes and overdue_minutes in %USERPROFILE%\\.agent-swarm\\settings.json (TUNING.md)";

// The texts of the timer for a DSH session are in ../scripts/hook-texts.mjs (`DSH`), word for word as they stood here. `<think>`,
// `<close>`, `<overdue>` are the run's marks in minutes; `<parent>` and `<child>` are session ids; `<below>` is the ids of the open runs
// below the child.
const { START_NOTICE_TEXT, THINK_TEXT, CLOSE_BELOW_SENTENCE, CLOSE_TEXT, CALL_SENTENCE, BELOW_SENTENCE, SEND_SENTENCE, CLOSED_SEND_SENTENCE, OVERDUE_TEXT } = DSH;
const short = (id) => String(id).replace(/^session-/, '').slice(0, 8);
const marksLabel = (m) => `${fmtMin(m.thinkMs)}/${fmtMin(m.closeMs)}/${fmtMin(m.overdueMs)} min`;

function deepFreeze(o) {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

export function apply(ctx, config) {
  const dataDir = typeof config?.dataDir === 'string' && config.dataDir ? config.dataDir : DEFAULT_DATA_DIR;
  const logFile = join(dataDir, 'timer.log');
  const startNotice = config?.startNotice === true || String(config?.startNotice).toLowerCase() === 'true';

  const warn = (msg) => { try { ctx.logger?.warn?.(`subagent-timer: ${msg}`); } catch { /* no logger */ } };
  const log = (id, event, detail = '') => {
    try { appendFileSync(logFile, `${new Date().toISOString()} ${short(id)} ${event}${detail ? ` ${detail}` : ''}\n`); } catch (e) { warn(`log: ${e}`); }
  };
  try { mkdirSync(dataDir, { recursive: true }); } catch (e) { warn(`mkdir ${dataDir}: ${e}`); }

  // A mark of `source` that is not a positive number a timer can hold is replaced by the one of `base`.
  function readMarks(source, base, label) {
    const marks = {};
    for (const key of ['thinkMs', 'closeMs', 'overdueMs']) {
      const v = source?.[key];
      if (v === undefined || v === null) { marks[key] = base[key]; continue; }
      if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_TIMEOUT_MS) { marks[key] = v; continue; }
      warn(`${label}.${key} = ${JSON.stringify(v)} is not a number of milliseconds a timer can hold; ${base[key]} is used`);
      marks[key] = base[key];
    }
    if (!(marks.thinkMs < marks.closeMs && marks.closeMs < marks.overdueMs)) warn(`${label}: thinkMs, closeMs, overdueMs are not increasing (${marks.thinkMs}, ${marks.closeMs}, ${marks.overdueMs})`);
    return marks;
  }
  // A line for the user to act on: `warn`, and the same line in timer.log.
  const warnLogged = (msg) => { warn(msg); log('--------', 'warn', msg); };
  // The marks of a run are the user's settings (check_minutes, close_minutes, overdue_minutes), read through settings.mjs when the run
  // opens; a problem the reader finds on a mark or on the settings file is logged. A mark on the row itself is not read. When the reader
  // throws, the run gets the defaults of settings.mjs (DEFAULTS, in minutes) and one warn line names the error.
  function settingsMarks() {
    try {
      const settings = readSettings({ harness: 'dsh' });
      for (const p of settings.problems) if (TIMER_PROBLEM_KEYS.has(p.key)) warnLogged(`agent-swarm settings: ${p.line}`);
      return settings.marks;
    } catch (e) {
      const { check_minutes: check, close_minutes: close, overdue_minutes: overdue } = DEFAULTS;
      warnLogged(`agent-swarm settings: the settings reader threw (${String(e)}), so the timer uses check ${check}, close ${close}, overdue ${overdue} minutes`);
      return { thinkMs: Math.round(check * MIN), closeMs: Math.round(close * MIN), overdueMs: Math.round(overdue * MIN) };
    }
  }
  if (['thinkMs', 'closeMs', 'overdueMs'].some((key) => config?.[key] !== undefined)) warnLogged(ROW_MARKS_WARN);
  const overrides = [];
  for (const [i, entry] of (Array.isArray(config?.overrides) ? config.overrides : []).entries()) {
    const parentSession = typeof entry?.parentSession === 'string' ? entry.parentSession.trim() : '';
    if (!parentSession) { warn(`overrides[${i}] has no parentSession; ignored`); continue; }
    overrides.push({ parentSession, entry, label: `overrides[${i}]` });
  }

  const runs = new Map(); // runId -> { runId, childId, parentId, startedAt, marks, from, timers: Map(key -> timeout), sent: [] }
  const openByChild = new Map(); // childId -> runId of its open run
  const endedByChild = new Map(); // childId -> { runId, endedAt } of its last run that ended
  const pending = new Map(); // message id -> { runId, childId, key, sentAt }: a message of this plugin not yet claimed by its child
  let live = true;

  const liveAgent = (id) => { try { return ctx.agents?.get?.(id); } catch { return undefined; } };
  const agentIdOf = (agent) => agent?.session?.header?.id ?? agent?.id;
  const secondsSince = (t) => Math.round((Date.now() - t) / 1000);

  /** The marks of a run: the first `overrides` entry that reaches it (a mark it lacks is the settings' mark), else the settings' marks. */
  function marksFor(agent, parentId) {
    const base = settingsMarks();
    const reach = [parentId];
    if (OVERRIDE_REACH === 'below') {
      const seen = new Set([agentIdOf(agent), parentId]);
      for (let id = liveAgent(parentId)?.session?.header?.parentSession; id !== undefined && !seen.has(id); id = liveAgent(id)?.session?.header?.parentSession) {
        reach.push(id);
        seen.add(id);
      }
    }
    for (const id of reach) {
      const hit = overrides.find((o) => o.parentSession === id);
      if (hit) return { marks: readMarks(hit.entry, base, hit.label), from: `override of ${short(id)}` };
    }
    return { marks: base, from: 'settings' };
  }

  /** The child ids of the open runs below `childId`, nearest first. */
  function belowOf(childId) {
    const out = [];
    const seen = new Set([childId]);
    const queue = [childId];
    while (queue.length > 0) {
      const parent = queue.shift();
      for (const run of runs.values()) {
        if (run.parentId !== parent || seen.has(run.childId)) continue;
        seen.add(run.childId);
        out.push(run.childId);
        queue.push(run.childId);
      }
    }
    return out;
  }

  const userMessage = (text, mark, run) => deepFreeze({ role: 'user', content: [{ type: 'text', text }], source: { kind: SOURCE_KIND, mark, run: run.runId }, id: randomUUID() });

  const send = (run, key) => (key === 'overdue' ? sendOverdue(run) : sendToChild(run, key));

  /** thinkMs and closeMs: one message to the child by `steer` (it wakes an idle child). */
  function sendToChild(run, key) {
    const agent = liveAgent(run.childId);
    if (!agent) { log(run.childId, `${key} not sent`, `run ${short(run.runId)}: the child is not a live agent`); return; }
    const below = belowOf(run.childId);
    let template = key === 'think' ? THINK_TEXT : CLOSE_TEXT;
    if (key === 'close' && below.length === 0) template = template.replace(CLOSE_BELOW_SENTENCE, '');
    const text = fill(template, {
      think: fmtMin(run.marks.thinkMs),
      close: fmtMin(run.marks.closeMs),
      parent: run.parentId,
      below: below.join(', '),
    });
    const message = userMessage(text, key, run);
    pending.set(message.id, { runId: run.runId, childId: run.childId, key, sentAt: Date.now() });
    run.sent.push(key);
    log(run.childId, `${key} sent`, `run ${short(run.runId)}, ${secondsSince(run.startedAt)} s after start, child ${agent.status}, by steer`);
    try {
      agent.steer(message);
    } catch (e) {
      pending.delete(message.id);
      log(run.childId, `${key} send failed`, `the line above did not arrive: ${e}`);
    }
  }

  /** overdueMs, run still open: one message to the direct parent by `steer`, naming the child and the open runs below it. */
  function sendOverdue(run) {
    const parent = liveAgent(run.parentId);
    if (!parent) { log(run.childId, 'overdue not sent', `run ${short(run.runId)}: parent ${run.parentId} is not a live agent`); return; }
    const below = belowOf(run.childId);
    let text = OVERDUE_TEXT;
    if (below.length > 0) text = text.replace(CALL_SENTENCE, () => BELOW_SENTENCE);
    const parentRun = runs.get(openByChild.get(run.parentId));
    const parentClosed = parentRun !== undefined && parentRun.sent.includes('close');
    if (parentClosed) text = text.replace(SEND_SENTENCE, () => CLOSED_SEND_SENTENCE);
    text = fill(text, { overdue: fmtMin(run.marks.overdueMs), child: run.childId, below: below.join(', ') });
    const message = userMessage(text, 'overdue', run);
    run.sent.push('overdue');
    log(run.childId, 'overdue sent', `run ${short(run.runId)}, ${secondsSince(run.startedAt)} s after start, to ${run.parentId} (${parent.status}), by steer, open runs below: ${below.length === 0 ? 'none' : below.map(short).join(', ')}, parent's own close ${parentClosed ? 'already sent' : 'not sent'}`);
    try {
      parent.steer(message);
    } catch (e) {
      log(run.childId, 'overdue send failed', `the line above did not arrive: ${e}`);
    }
  }

  /** The start notice (config `startNotice`): `inject` into the child (next-step input, no wake). */
  function sendStartNotice(agent, run) {
    const text = fill(START_NOTICE_TEXT, { think: fmtMin(run.marks.thinkMs), close: fmtMin(run.marks.closeMs) });
    const message = userMessage(text, 'start', run);
    pending.set(message.id, { runId: run.runId, childId: run.childId, key: 'start', sentAt: Date.now() });
    run.sent.push('start');
    log(run.childId, 'start sent', `run ${short(run.runId)}, by inject`);
    try {
      agent.inject(message);
    } catch (e) {
      pending.delete(message.id);
      log(run.childId, 'start send failed', `the line above did not arrive: ${e}`);
    }
  }

  function fire(run, key) {
    if (!live || runs.get(run.runId) !== run) return;
    run.timers.delete(key);
    try {
      send(run, key);
    } catch (e) {
      warn(`${key} of run ${run.runId}: ${e}`);
      log(run.childId, `${key} error`, String(e));
    }
  }

  function dropRun(run) {
    for (const t of run.timers.values()) clearTimeout(t);
    run.timers.clear();
    runs.delete(run.runId);
    if (openByChild.get(run.childId) === run.runId) openByChild.delete(run.childId);
    for (const [id, rec] of pending) if (rec.runId === run.runId) pending.delete(id);
  }

  ctx.on('subagent/start', (info) => {
    try {
      const childId = info?.id;
      if (!info?.runId || !childId) return;
      if (info.local !== true) { log(childId, 'run not clocked', `run ${short(info.runId)}: local is ${String(info.local)}, no agent of this process`); return; }
      const agent = liveAgent(childId);
      if (!agent) { log(childId, 'run not clocked', `run ${short(info.runId)}: no live agent for the child`); return; }
      const parentId = agent.session?.header?.parentSession;
      if (!parentId) { log(childId, 'run not clocked', `run ${short(info.runId)}: the child's session header has no parentSession`); return; }
      const earlier = openByChild.get(childId);
      if (earlier !== undefined && runs.has(earlier)) {
        log(childId, 'run replaced', `run ${short(earlier)} had no end before run ${short(info.runId)} started`);
        dropRun(runs.get(earlier));
      }
      const { marks, from } = marksFor(agent, parentId);
      const run = { runId: info.runId, childId, parentId, startedAt: Date.now(), marks, from, timers: new Map(), sent: [] };
      runs.set(run.runId, run);
      openByChild.set(childId, run.runId);
      for (const [key, ms] of [['think', marks.thinkMs], ['close', marks.closeMs], ['overdue', marks.overdueMs]]) {
        const t = setTimeout(() => fire(run, key), ms);
        t.unref?.();
        run.timers.set(key, t);
      }
      const before = endedByChild.get(childId);
      const refresh = before ? `again, after run ${short(before.runId)} ended ${secondsSince(before.endedAt)} s earlier` : 'first run seen';
      log(childId, 'run opened', `run ${short(run.runId)}, ${refresh}, child ${childId}, parent ${parentId}, marks ${marksLabel(marks)} (${from}), start notice ${startNotice ? 'on' : 'off'}, ${runs.size} open`);
      if (startNotice) sendStartNotice(agent, run);
    } catch (e) {
      warn(`subagent/start: ${e}`);
      log(info?.id ?? '--------', 'start error', String(e));
    }
  });

  ctx.on('subagent/end', (info) => {
    try {
      const run = runs.get(info?.runId);
      if (!run) { log(info?.id ?? '--------', 'run ended', `run ${short(info?.runId)} had no clock here (opened before this plugin loaded, or not local)`); return; }
      dropRun(run);
      endedByChild.set(run.childId, { runId: run.runId, endedAt: Date.now() });
      log(run.childId, 'run ended', `run ${short(run.runId)}, ${info.stopReason ?? '?'}, ${secondsSince(run.startedAt)} s after start, sent: ${run.sent.length === 0 ? 'none' : run.sent.join(', ')}${run.idleAt === undefined ? '' : `; idle to the end ${Date.now() - run.idleAt} ms`}, ${runs.size} open`);
    } catch (e) {
      warn(`subagent/end: ${e}`);
      log(info?.id ?? '--------', 'end error', String(e));
    }
  });

  // A message of this plugin that the child has read leaves `pending`.
  ctx.on('agent/inbox/claimed', ({ message }) => {
    try {
      const rec = message?.id && pending.get(message.id);
      if (!rec) return;
      pending.delete(message.id);
      log(rec.childId, `${rec.key} read`, `run ${short(rec.runId)}, ${Math.round((Date.now() - rec.sentAt) / 100) / 10} s after it was sent`);
    } catch (e) { warn(`agent/inbox/claimed: ${e}`); }
  });

  // The time of the last idle of a child with an open run is kept for the `run ended` line (`idle to the end`). A message of this
  // plugin still unread when its child goes idle is taken out, so that the run can end.
  ctx.on('agent/status', ({ agent, status }) => {
    try {
      const id = agentIdOf(agent);
      const open = runs.get(openByChild.get(id));
      if (open) open.idleAt = status === 'idle' ? Date.now() : undefined;
      if (status !== 'idle') return;
      for (const [messageId, rec] of pending) {
        if (rec.childId !== id) continue;
        pending.delete(messageId);
        let removed = false;
        try { removed = agent.inbox?.remove?.(messageId) === true; } catch (e) { warn(`inbox.remove: ${e}`); }
        log(id, `${rec.key} ${removed ? 'unread at idle' : 'not in the inbox at idle'}`, removed ? `run ${short(rec.runId)}: taken out of the inbox` : `run ${short(rec.runId)}: nothing to take out`);
      }
    } catch (e) { warn(`agent/status: ${e}`); }
  });

  ctx.effect(() => () => {
    live = false;
    const dropped = runs.size;
    for (const run of runs.values()) for (const t of run.timers.values()) clearTimeout(t);
    runs.clear();
    openByChild.clear();
    endedByChild.clear();
    pending.clear();
    log('--------', 'unloaded', `${dropped} open run(s) dropped`);
  }, 'subagent-timer timers');

  log('--------', 'loaded', `${VERSION}; marks read from the settings when a run opens; start notice ${startNotice ? 'on' : 'off'}; ${overrides.length} override(s)${overrides.map((o) => ` [${o.parentSession}]`).join('')}; override reach ${OVERRIDE_REACH}`);
}
