// cc-timer.mjs - the agent timer of the Claude Code plugin of the skill agent-swarm (spec M5, M19, M24).
// cc-hook.mjs calls the five exports below and does the printing and the exit code; no function here writes to stdout
// or stderr or ends the process. The texts are the keys of `CLAUDE_CODE` in hook-texts.mjs, filled with `fill` and `fmtMin`.
//
// The arguments, the same in the exports that take them:
//   payload  the hook's stdin JSON, parsed, as Claude Code gave it (not translated)
//   env      an object of the form of process.env; the functions read env.CLAUDE_PLUGIN_DATA and no other key
//   now      ms since 1970
//   marks    { thinkMs, closeMs, overdueMs } in ms; this file reads no setting
// The answers:
//   startRecord   undefined
//   keepOverdue   a Promise of { code: 0 } or { code: 2, stderr: <text> }
//   timerAnswer   the object to print as JSON, or null for no byte
//   stopRecord    the object to print as JSON, or null for no byte
//   readParent    a string or null
// A throw inside an export gives its no-text answer (undefined, { code: 0 }, null, null, null).
//
// The files, under <CLAUDE_PLUGIN_DATA>\timer\<session_id>\ . With no CLAUDE_PLUGIN_DATA in env, or a session_id that is
// not a name of letters, digits, `.`, `_` and `-` (and not `.` or `..`), an export gives its no-text answer and writes nothing.
//   <agent_id>.json              the run record: agentId, agentType, sessionId, firstStart, run, runStart, wakes (written for the seven agents of the skill alone)
//   <agent_id>.parent            the caller's agent id, or `main`
//   <agent_id>.<run>.<name>      a claim, made with openSync(path, 'wx'); name: think, close, overdue, returned, keeper
//                                returned = the run has ended: the agent sent or handed back its report (timerAnswer 2), a TaskStop (2b), or
//                                the final text of an agent of main that begins RETURN (stopRecord). The next SubagentStart opens run + 1.
//   ..\timer.log                 one line per mark given: <ISO time> <agent_id> <mark> run <n> to <agent_id or main> by <hook or clock>
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { CLAUDE_CODE, fill, fmtMin } from './hook-texts.mjs';

const ID = /^[A-Za-z0-9._-]+$/; // the test of called-files.mjs:196
const RETURN_TEXT = /^\s*RETURN\b/; // no `m` flag: blanks before RETURN count, a RETURN on a later line does not
const FIVE_TYPES = new Set(['investigator', 'implementer', 'test-writer', 'reviewer', 'helper'].map((t) => `agent-swarm:agent-swarm-${t}`));
const SKILL_TYPES = new Set(['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'].map((t) => `agent-swarm:agent-swarm-${t}`)); // the seven agents of the skill (cc-hook.mjs's TYPES)
const STEP_MS = 60_000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID.test(v);
const isSessionId = (v) => isId(v) && v !== '.' && v !== '..';
const isMark = (v) => typeof v === 'number' && Number.isFinite(v);
const returnsText = (v) => typeof v === 'string' && RETURN_TEXT.test(v);

const recordPath = (dir, id) => join(dir, `${id}.json`);
const parentPath = (dir, id) => join(dir, `${id}.parent`);
const claimPath = (dir, id, run, name) => join(dir, `${id}.${run}.${name}`);

/** The folder of the payload's session, or null. Reads env.CLAUDE_PLUGIN_DATA and payload.session_id. */
function place(payload, env) {
  const data = isObject(env) ? env.CLAUDE_PLUGIN_DATA : undefined;
  if (typeof data !== 'string' || data === '') return null;
  if (!isObject(payload) || !isSessionId(payload.session_id)) return null;
  return { data, dir: join(data, 'timer', payload.session_id) };
}

function readRecord(dir, id) {
  try {
    const r = JSON.parse(readFileSync(recordPath(dir, id), 'utf8'));
    if (!isObject(r) || !Number.isInteger(r.run) || r.run < 1) return null;
    if (typeof r.runStart !== 'string' || Number.isNaN(Date.parse(r.runStart))) return null;
    return r;
  } catch {
    return null;
  }
}

/** The text of <id>.parent (an agent id or `main`), or null. */
function parentOf(dir, id) {
  try {
    const text = readFileSync(parentPath(dir, id), 'utf8').trim();
    return isId(text) ? text : null;
  } catch {
    return null;
  }
}

/** True for the call that makes the claim; false for a call that meets EEXIST or cannot make it. */
function makeClaim(dir, id, run, name) {
  try {
    closeSync(openSync(claimPath(dir, id, run, name), 'wx'));
    return true;
  } catch {
    return false;
  }
}

const isOpen = (dir, id, rec) => !existsSync(claimPath(dir, id, rec.run, 'returned'));

/** The records of the folder with their parent and whether their run is open, in ascending order of the ids (by code unit: `a4f2` before `a4f2-b`). */
function scan(dir) {
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  const ids = names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).filter(isId).sort();
  const out = [];
  for (const id of ids) {
    const rec = readRecord(dir, id);
    if (rec) out.push({ id, rec, parent: parentOf(dir, id), open: isOpen(dir, id, rec) });
  }
  return out;
}

/** The ids of the open records whose chain of .parent files reaches `root`, however deep, in the order of `all`. */
function openBelow(all, root) {
  const parentById = new Map(all.map((a) => [a.id, a.parent]));
  const reaches = (id) => {
    const seen = new Set([id]);
    for (let cur = parentById.get(id); typeof cur === 'string'; cur = parentById.get(cur)) {
      if (cur === root) return true;
      if (seen.has(cur)) return false;
      seen.add(cur);
    }
    return false;
  };
  return all.filter((a) => a.open && a.id !== root && reaches(a.id)).map((a) => a.id);
}

function logMark(data, nowMs, agentId, mark, run, to, by) {
  try {
    mkdirSync(join(data, 'timer'), { recursive: true });
    appendFileSync(join(data, 'timer', 'timer.log'), `${new Date(nowMs).toISOString()} ${agentId} ${mark} run ${run} to ${to} by ${by}\n`);
  } catch { /* a log that cannot be written does not stop the timer */ }
}

/** OVERDUE_TEXT for `child`, as the caller `caller` (an agent id or `main`) reads it. */
function overdueText(dir, all, child, caller, overdueMs) {
  const T = CLAUDE_CODE;
  const below = openBelow(all, child);
  let text = T.OVERDUE_TEXT;
  if (below.length > 0) text = text.replace(T.CALL_SENTENCE, () => T.BELOW_SENTENCE);
  let callerParent = null;
  if (caller !== 'main') {
    const rec = readRecord(dir, caller);
    if (rec && existsSync(claimPath(dir, caller, rec.run, 'close'))) {
      callerParent = parentOf(dir, caller);
      const closed = callerParent !== null && callerParent !== 'main' ? T.CLOSED_SEND_SENTENCE : T.CLOSED_TEXT_SENTENCE;
      text = text.replace(T.SEND_SENTENCE, () => closed);
    }
  }
  return fill(text, { overdue: fmtMin(overdueMs), child, below: below.join(', '), parent: callerParent ?? 'main' });
}

/** startRecord: event SubagentStart. Writes the run record of an agent of the skill (agent_type one of the seven, compared as it is); prints nothing. */
export function startRecord(payload, env, now) {
  try {
    if (!isObject(payload) || !isId(payload.agent_id)) return undefined;
    if (!SKILL_TYPES.has(payload.agent_type)) return undefined; // another agent_type, or none: no record and no folder, so the other exports find no run
    const where = place(payload, env);
    if (!where) return undefined;
    const id = payload.agent_id;
    const iso = new Date(now).toISOString();
    mkdirSync(where.dir, { recursive: true });
    const old = readRecord(where.dir, id);
    let record;
    if (!old) {
      record = { agentId: id, agentType: typeof payload.agent_type === 'string' ? payload.agent_type : '', sessionId: payload.session_id, firstStart: iso, run: 1, runStart: iso, wakes: 0 };
    } else if (!isOpen(where.dir, id, old)) {
      record = { ...old, run: old.run + 1, runStart: iso, wakes: 0 };
    } else {
      record = { ...old, wakes: (Number.isInteger(old.wakes) ? old.wakes : 0) + 1 };
    }
    const target = recordPath(where.dir, id);
    writeFileSync(`${target}.tmp`, JSON.stringify(record));
    renameSync(`${target}.tmp`, target);
  } catch { /* the no-text answer */ }
  return undefined;
}

const DEFAULT_IO = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pid: process.pid,
  alive: (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } },
};

/** keepOverdue: the keeper of one run, in the timer-start process. Waits to the overdue mark; gives the text for the caller. */
export async function keepOverdue(payload, env, marks, io) {
  const none = { code: 0 };
  try {
    const t = { ...DEFAULT_IO, ...(isObject(io) ? io : {}) };
    if (!isObject(payload) || !isId(payload.agent_id)) return none;
    const where = place(payload, env);
    if (!where || !isObject(marks) || !isMark(marks.overdueMs)) return none;
    const { data, dir } = where;
    const id = payload.agent_id;
    const rec = readRecord(dir, id);
    if (!rec) return none;
    const run = rec.run;

    // 1. One keeper per run: a claim whose pid is alive stands; a claim of a dead pid takes the new pid.
    const keeperPath = claimPath(dir, id, run, 'keeper');
    let fd = null;
    try { fd = openSync(keeperPath, 'wx'); } catch (e) { if (e.code !== 'EEXIST') return none; }
    if (fd !== null) {
      try { writeSync(fd, String(t.pid)); } finally { closeSync(fd); }
    } else {
      const held = Number.parseInt(readFileSync(keeperPath, 'utf8'), 10);
      if (Number.isInteger(held) && held > 0 && t.alive(held)) return none;
      writeFileSync(keeperPath, String(t.pid));
    }

    // 2. Sleep to runStart + overdueMs, reading the record every 60 s; stop when the run's returned claim exists or the record's run is past its own.
    const running = () => {
      if (existsSync(claimPath(dir, id, run, 'returned'))) return false;
      const cur = readRecord(dir, id);
      return cur === null || cur.run <= run; // a record that cannot be read at this moment does not end the run
    };
    const mark = Date.parse(rec.runStart) + marks.overdueMs;
    for (;;) {
      if (!running()) return none;
      const left = mark - t.now();
      if (!Number.isFinite(left)) return none;
      if (left <= 0) break;
      await t.sleep(Math.min(STEP_MS, left));
    }

    // 4. With no .parent file the caller is not known: no text. 2. With an agent id: 60 s more, for the caller's own call (timerAnswer item 4).
    const caller = parentOf(dir, id);
    if (caller === null) return none;
    if (caller !== 'main') {
      await t.sleep(STEP_MS);
      if (!running()) return none;
    }

    // 3. The text, once per run (the claim).
    if (!makeClaim(dir, id, run, 'overdue')) return none;
    const text = overdueText(dir, scan(dir), id, caller, marks.overdueMs);
    logMark(data, t.now(), id, 'overdue', run, caller, 'clock');
    return { code: 2, stderr: caller === 'main' ? text : `${fill(CLAUDE_CODE.RELAY_TEXT, { caller })}\n${text}` };
  } catch {
    return none;
  }
}

/** timerAnswer: events PostToolUse and PostToolUseFailure. Items 1, 2, 2b, 3, 4 of M5; the answer is item 5. */
export function timerAnswer(payload, env, now, marks) {
  try {
    if (!isObject(payload)) return null;
    const event = payload.hook_event_name;
    if (event !== 'PostToolUse' && event !== 'PostToolUseFailure') return null;
    const agentId = payload.agent_id;
    if (agentId !== undefined && agentId !== null && !isId(agentId)) return null;
    const toolInput = isObject(payload.tool_input) ? payload.tool_input : {};
    const toolResponse = isObject(payload.tool_response) ? payload.tool_response : {};
    const launched = event === 'PostToolUse' && payload.tool_name === 'Agent' && toolResponse.status === 'async_launched' && isId(toolResponse.agentId);
    const where = place(payload, env);
    if (!where) return null;
    // With the session's folder absent, the caller's Agent PostToolUse with status async_launched makes it (it can come before the
    // launched agent's SubagentStart) and writes the .parent below; a call of another kind gives null and writes no file.
    if (!existsSync(where.dir)) {
      if (!launched) return null;
      mkdirSync(where.dir, { recursive: true });
    }
    const { data, dir } = where;
    const T = CLAUDE_CODE;
    const caller = agentId ?? 'main';
    const texts = [];

    if (event === 'PostToolUse') {
      // 1. The caller's Agent call that launched an agent: the launched agent's .parent is the caller.
      if (launched) writeFileSync(parentPath(dir, toolResponse.agentId), caller);
      // 2. A called agent's SendMessage whose message begins RETURN ends its run. So does its SubagentHandback, the tool that delivers
      // the final report in auto mode (Claude Code 2.1.271 and later), whatever the report begins with: stopRecord does not see that
      // report, as last_assistant_message then holds the agent's closing text. A call that says it sent nothing ends no run.
      if (agentId && toolResponse.success !== false && (payload.tool_name === 'SubagentHandback' || (payload.tool_name === 'SendMessage' && returnsText(toolInput.message)))) {
        const rec = readRecord(dir, agentId);
        if (rec) makeClaim(dir, agentId, rec.run, 'returned');
      }
      // 2b. A TaskStop of an agent ends its run; its caller is told by the stopper when the stopper is not that caller.
      if (payload.tool_name === 'TaskStop' && toolResponse.task_type === 'local_agent' && isId(toolInput.task_id)) {
        const stopped = toolInput.task_id;
        const rec = readRecord(dir, stopped);
        if (rec) makeClaim(dir, stopped, rec.run, 'returned');
        const stoppedParent = parentOf(dir, stopped);
        if (stoppedParent !== null && stoppedParent !== 'main' && stoppedParent !== caller) {
          texts.push(fill(T.STOPPED_TEXT, { child: stopped, parent: stoppedParent }));
        }
      }
    }

    // 3. The agent's own marks, for an agent with a record whose run is open.
    const all = scan(dir);
    const own = agentId ? all.find((a) => a.id === agentId) : undefined;
    if (own && own.open && isMark(marks?.thinkMs) && isMark(marks?.closeMs)) {
      const e = now - Date.parse(own.rec.runStart);
      const parent = own.parent ?? 'main';
      const vars = { think: fmtMin(marks.thinkMs), close: fmtMin(marks.closeMs), parent };
      if (e >= marks.closeMs) {
        // A call at or after the close mark makes the think claim, then the close claim, and gives the close text alone.
        makeClaim(dir, agentId, own.rec.run, 'think');
        if (makeClaim(dir, agentId, own.rec.run, 'close')) {
          const below = all.filter((a) => a.open && a.parent === agentId).map((a) => a.id);
          let template = own.parent !== null && own.parent !== 'main' ? T.CLOSE_TEXT : T.CLOSE_TEXT_MAIN;
          if (below.length === 0) template = template.replace(T.CLOSE_BELOW_SENTENCE, () => '');
          texts.push(fill(template, { ...vars, below: below.join(', ') }));
          logMark(data, now, agentId, 'close', own.rec.run, agentId, 'hook');
        }
      } else if (e >= marks.thinkMs && makeClaim(dir, agentId, own.rec.run, 'think')) {
        texts.push(fill(T.THINK_TEXT, vars));
        logMark(data, now, agentId, 'think', own.rec.run, agentId, 'hook');
      }
    }

    // 4. The caller's open agents that are overdue.
    if (isMark(marks?.overdueMs)) {
      for (const a of all) {
        if (!a.open || a.parent !== caller || a.id === caller) continue;
        if (!(now - Date.parse(a.rec.runStart) >= marks.overdueMs)) continue;
        if (!makeClaim(dir, a.id, a.rec.run, 'overdue')) continue;
        texts.push(overdueText(dir, scan(dir), a.id, caller, marks.overdueMs));
        logMark(data, now, a.id, 'overdue', a.rec.run, caller, 'hook');
      }
    }

    // 5. The output.
    if (texts.length === 0) return null;
    return { hookSpecificOutput: { hookEventName: event, additionalContext: texts.join('\n\n') } };
  } catch {
    return null;
  }
}

/**
 * stopRecord: event SubagentStop, for a run that is still open. A final text that begins RETURN ends the run of an agent of main.
 * An agent of an agent is kept going once, when its text begins RETURN or its type is one of the five that call no agent.
 */
export function stopRecord(payload, env) {
  try {
    if (!isObject(payload) || !isId(payload.agent_id)) return null;
    const where = place(payload, env);
    if (!where) return null;
    const id = payload.agent_id;
    const rec = readRecord(where.dir, id);
    if (!rec || !isOpen(where.dir, id, rec)) return null;
    const parent = parentOf(where.dir, id);
    const returned = returnsText(payload.last_assistant_message);
    if (parent === null || parent === 'main') {
      if (returned) makeClaim(where.dir, id, rec.run, 'returned');
      return null;
    }
    if (payload.stop_hook_active === true) return null;
    if (returned || FIVE_TYPES.has(payload.agent_type)) {
      return { decision: 'block', reason: fill(CLAUDE_CODE.STOP_SEND_TEXT, { parent }) };
    }
    return null;
  } catch {
    return null;
  }
}

/** readParent: the text of <agent_id>.parent in the payload's session folder, or null. */
export function readParent(payload, env) {
  try {
    if (!isObject(payload) || !isId(payload.agent_id)) return null;
    const where = place(payload, env);
    return where ? parentOf(where.dir, payload.agent_id) : null;
  } catch {
    return null;
  }
}
