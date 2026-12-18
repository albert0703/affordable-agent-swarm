// Tests of the skill reload reminder (../../cordis/skill-reload-reminder.mjs), written from a description of it, sentence by
// sentence (the description is not in this repository; S1 to S7 below quote it).
// A test names the sentence it holds (S1 to S7, below) and asserts what the sentence says, not what the code does; where the code
// differs, the test fails and stays failing.
//
//   S1  "adds, at the first model step after a compaction, one user message (source kind skill-reload-reminder)"
//   S2  "naming the skills whose loaded text that compaction removed (the latest successful `skill` tool result or /name
//        invocation of each fell in the replaced range)"; a skill loaded after the compaction, or whose latest load lies
//        outside the replaced range, is not named
//   S3  "and asking the model to load again the ones whose work is still going"
//   S4  "Once per compaction: its own logged message is the proof"; a second compaction gets a message of its own
//   S5  "A top-level row reaches every agent, subagents included"
//   S6  "It registers a host-only session projection, skillReloadReminder"
//   S7  "A session whose first line is `agent-swarm: <type>` gets its type's reading order ...; when a compaction
//        removes it, the same message adds that order again: the plugin runs the skill's scripts\called-files.mjs with event
//        Compacted (config calledFiles; default the copy under ~\.dsh\skills)"
//
// How: the plugin is loaded from plain node into a stand-in host (the parts of DSH it calls: ctx.on, ctx.logger, ctx.effect and
// ctx.sessionProjections.register with a registry that folds a session's events through the definition's init/apply, as
// dsh-session-projection does). A step is the `agent/pre-step` waterfall of dsh-agent-loop (payload { agent, messages, turn, step,
// signal }; the last handler returns { kind: 'enter', messages }); what the plugin adds to the decision's messages is logged as
// `user/message` events, as the loop does when the step starts. The events have the shapes of a real session log
// (session.v4.jsonl.zstd): tool/call, tool/result, compaction/summary with shadowedRange and shadowedSeqs, user/message with a
// source kind. Nothing under the real ~/.dsh is written; called-files.mjs is replaced by a stub that records its call, except in
// the tests that name the real script.
//
// Run: node --test scripts\tests\skill-reload-reminder.test.mjs
// REMINDER_FILE=<path> runs the same tests against another copy of the reminder (the copies with one behaviour cut).
// The tests run at the same time (a describe with concurrency), S7.10 alone after them: a test waits for the processes the plugin starts
// (the stub of called-files.mjs, or the real one) and for its own timers, so the tests do not wait for each other; S7.10 sets DSH_HOME of this process.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = join(HERE, '..', '..');
const REMINDER = process.env.REMINDER_FILE ?? join(SKILL_ROOT, 'cordis', 'skill-reload-reminder.mjs');
const REAL_CALLED_FILES = join(SKILL_ROOT, 'scripts', 'called-files.mjs');
const KIND = 'skill-reload-reminder';
const TRIGGER = 'agent-swarm';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'skill-reload-reminder-test-')));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let folderCount = 0;
const newDir = () => { const dir = join(root, `t${++folderCount}`); mkdirSync(dir); return dir; };

const reminderModule = await import(pathToFileURL(REMINDER).href);

// ---- a session log, with the event shapes of a real one -----------------------------------------------------------------
const HEADERS = {
  top: { type: 'session', version: 4, id: 'session-aaaaaaaa-0000-4000-8000-000000000001', cwd: 'C:\\work', isSeeded: false, delegationDepth: 0, agentPreset: 'standard' },
  sub: { type: 'session', version: 4, id: 'bbbbbbbb-0000-4000-8000-000000000002', cwd: 'C:\\work', parentSession: 'session-aaaaaaaa-0000-4000-8000-000000000001', isSeeded: false, origin: 'subagent', delegationDepth: 1, agentPreset: 'standard' },
  sub2: { type: 'session', version: 4, id: 'cccccccc-0000-4000-8000-000000000003', cwd: 'C:\\work', parentSession: 'bbbbbbbb-0000-4000-8000-000000000002', isSeeded: false, origin: 'subagent', delegationDepth: 2, agentPreset: 'standard' },
};
let idCount = 0;

class Sess {
  constructor(kind = 'top') {
    this.header = { ...HEADERS[kind], id: `${HEADERS[kind].id.slice(0, -4)}${String(++idCount).padStart(4, '0')}` };
    this.events = [];
    this.nextSeq = 1;
    this.stepCount = 0;
    this.lastSummary = undefined; // seq of the latest compaction/summary
    this.agent = { id: this.header.id, session: this };
  }
  add(type, data) {
    const event = { type, seq: this.nextSeq++, time: Date.now(), data };
    this.events.push(event);
    return event.seq;
  }
  /** A message of the log: `kind` is the source kind. */
  message(kind, text, source = {}) {
    return this.add('user/message', { role: 'user', content: [{ type: 'text', text }], source: { kind, ...source }, id: `m${this.nextSeq}` });
  }
  user(text) { return this.message('user', text); }
  hook(text) { return this.message('hooks-claude-code', text); }
  assistant(text = 'ok') { return this.add('assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text }] } }); }
  /** A `skill` tool call and its result; returns the seqs of both. `ok: false` is a result with isError true. */
  skillLoad(name, { ok = true } = {}) {
    const callId = `toolu_${this.nextSeq}`;
    const call = this.add('tool/call', { turn: 1, step: 1, callId, name: 'skill', arguments: JSON.stringify({ name }) });
    const text = ok ? `<skill_content name="${name}">\nthe steps of ${name}\n</skill_content>` : `Error: could not load ${name}`;
    const result = this.add('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, content: [{ type: 'text', text }], isError: !ok, id: `r${this.nextSeq}` } });
    return { call, result };
  }
  /** A successful call of another tool, with a `name` argument. */
  otherTool(tool, name) {
    const callId = `toolu_${this.nextSeq}`;
    const call = this.add('tool/call', { turn: 1, step: 1, callId, name: tool, arguments: JSON.stringify({ name }) });
    const result = this.add('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, content: [{ type: 'text', text: `ran ${tool} ${name}` }], isError: false, id: `r${this.nextSeq}` } });
    return { call, result };
  }
  /** A /name invocation: the message DSH logs with source kind skill-invocation. */
  invoke(name) {
    return this.message('skill-invocation', `<skill_content name="${name}">\nthe steps of ${name}\n</skill_content>`, { name, form: 'instructions' });
  }
  /** A compaction/summary that replaces the seqs from..to (default: after the previous summary, to the last event so far). */
  compact({ from, to, id } = {}) {
    from ??= this.lastSummary === undefined ? this.events[0].seq : this.lastSummary + 1;
    to ??= this.nextSeq - 1;
    const shadowedSeqs = this.events.filter(e => e.seq >= from && e.seq <= to).map(e => e.seq);
    const compactionId = id ?? `compaction-${this.nextSeq}`;
    this.lastSummary = this.add('compaction/summary', {
      compactionId, summary: [{ type: 'text', text: 'a summary of the replaced part' }], shadowedRange: { start: from, end: to }, shadowedSeqs, shadowedTokenCount: 1000,
    });
    return { seq: this.lastSummary, compactionId };
  }
}

// ---- the stand-in host --------------------------------------------------------------------------------------------------
const textOf = message => (message.content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n');
const reminders = messages => messages.filter(message => message?.source?.kind === KIND);
const sameMessage = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

async function makeHost(config = {}) {
  const listeners = new Map();
  const projections = [];
  const logs = [];
  const registry = {
    async register(definition) {
      projections.push(definition);
      const cells = new WeakMap();
      const handle = {
        stateOf(session) {
          let cell = cells.get(session);
          if (cell === undefined) cells.set(session, cell = { state: definition.init(session.header, 0), at: 0 });
          while (cell.at < session.events.length) cell.state = definition.apply(cell.state, session.events[cell.at++]);
          return cell.state;
        },
        readerFor(session) { return () => handle.stateOf(session); },
        async dispose() {},
      };
      return handle;
    },
  };
  const log = level => (...args) => { logs.push([level, args.map(String).join(' ')]); };
  const ctx = {
    logger: { info: log('info'), warn: log('warn'), error: log('error'), debug: log('debug') },
    on(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
      return () => {};
    },
    effect(fn) { return fn(); },
    sessionProjections: registry,
  };
  await reminderModule.apply(ctx, config);
  await sleep(5); // the events of a test come after the plugin's load
  const host = {
    ctx, projections, logs, listeners,
    /**
     * One `agent/pre-step` of `session`. `claimed` are the messages the step claims; `during` runs inside the waterfall's last
     * function (a compaction made by a plugin whose handler sits below the reminder's); `log: false` leaves what the plugin
     * added out of the log (a step that did not go on). Returns { decision, added: reminder messages, extra: other additions }.
     */
    async step(session, { turn = 1, step, claimed = [], during, log: logAdded = true, agent = session.agent } = {}) {
      step ??= ++session.stepCount + 1; // a step in the middle of a turn: a compaction is made between tool rounds
      const handlers = listeners.get('agent/pre-step') ?? [];
      const payload = { agent, messages: claimed, turn, step, signal: new AbortController().signal };
      const run = index => index < handlers.length
        ? handlers[index](payload, () => run(index + 1))
        : Promise.resolve().then(() => { during?.(); return { kind: 'enter', messages: [...claimed] }; });
      const decision = await run(0);
      const added = decision.kind === 'enter' ? decision.messages.filter(m => !claimed.some(c => sameMessage(c, m))) : [];
      if (decision.kind === 'enter' && logAdded) {
        session.add('step/start', { turn, step });
        for (const message of added) session.add('user/message', { ...message });
      }
      return { decision, added: reminders(added), extra: added.filter(m => m?.source?.kind !== KIND), kept: decision.messages ?? [] };
    },
  };
  return host;
}

const KINDS = ['top', 'sub'];
const N = { a: 'plan-alpha', b: 'plan-beta', c: 'plan-gamma', d: 'plan-delta', e: 'plan-epsilon', f: 'plan-zeta' };
const named = (text, names = Object.values(N)) => names.filter(name => text.includes(name));
const oneReminder = (result, what = 'the step') => {
  assert.equal(result.added.length, 1, `${what} should add one skill-reload-reminder message, added ${result.added.length}`);
  return textOf(result.added[0]);
};

/** A session in which `loads` are loaded in the first part, then a compaction replaces everything so far. */
function compactedSession(kind, loads = [N.a]) {
  const session = new Sess(kind);
  session.user('please do the work');
  for (const name of loads) { session.skillLoad(name); session.assistant(); }
  session.compact();
  return session;
}

// ---- S7: the reading order of a called session --------------------------------------------------------------------------
const CALLED_MD = join(homedir(), '.dsh', 'skills', TRIGGER, 'references', 'called.md');
const orderHook = type => `${TRIGGER}: you are a ${type}. Before your first act on the Task, in this order:\n1. Read ${CALLED_MD}\n2. Read ${join(dirname(CALLED_MD), `${type}.md`)}`;
const dispatchOf = type => `${TRIGGER}: ${type}\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`;

/** A stub of called-files.mjs in a folder of its own: it logs each call and prints a text of its own, per type. */
function makeStub() {
  const dir = newDir();
  const logPath = join(dir, 'calls.jsonl');
  const file = join(dir, 'stub-called-files.mjs');
  writeFileSync(file, `import { appendFileSync, readFileSync } from 'node:fs';
let stdin = '';
try { stdin = readFileSync(0, 'utf8'); } catch {}
const argv = process.argv.slice(2);
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ argv, stdin }) + '\\n');
let input = {};
try { input = JSON.parse(stdin); } catch {}
const event = input.hook_event_name ?? argv.find(a => /^(Compacted|UserPromptSubmit|SubagentStart)$/.test(a)) ?? 'none';
const prompt = input.prompt ?? argv.find(a => a.includes(${JSON.stringify(TRIGGER + ':')})) ?? '';
const type = (/${TRIGGER}:\\s*(?:trial\\s+)?([a-z-]+)/.exec(prompt) ?? [])[1] ?? 'unknown';
const text = event === 'Compacted'
  ? \`STUBORDER-\${type}: a compaction removed your type's files from your context. Before your next act, in this order:\\n1. Read C:\\\\stub\\\\called.md\\n2. Read C:\\\\stub\\\\\${type}.md\`
  : \`STUBWRONGEVENT-\${event}\`;
if (argv.includes('--print')) process.stdout.write(text + '\\n');
else process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
`);
  return { file, calls: () => existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [] };
}

/** A called session of `type`: the dispatch, the hook message that gave the order, a skill load; then the compaction. */
function calledSession(type, { loads = [N.a], compactFrom, kind = 'sub' } = {}) {
  const session = new Sess(kind);
  session.user(dispatchOf(type));
  session.hook(orderHook(type));
  for (const name of loads) { session.skillLoad(name); session.assistant(); }
  session.compact({ from: compactFrom });
  return session;
}

// The tests below, but S7.10, run at the same time: each makes its own host, its own sessions and (S7) its own stub folder, and waits for the
// processes the plugin starts (called-files.mjs or a stub of it) without holding the others. The tests are not indented.
describe('the skill reload reminder, the tests at the same time', { concurrency: true }, () => {

// ---- S1: one user message, at the first model step after a compaction ---------------------------------------------------
for (const kind of KINDS) {
  test(`S1.1 [${kind}] the first step after a compaction adds one user message of source kind ${KIND}`, async () => {
    const host = await makeHost();
    const session = compactedSession(kind);
    const result = await host.step(session);
    assert.equal(result.added.length, 1, `one ${KIND} message expected at the first step after the compaction, got ${result.added.length}`);
    const message = result.added[0];
    assert.equal(message.role, 'user', 'the added message is a user message');
    assert.equal(message.source.kind, KIND);
    assert.ok(Array.isArray(message.content) && message.content.some(part => part.type === 'text' && part.text.length > 0), 'it has text content');
    assert.equal(result.extra.length, 0, 'it adds that one message and no other');
  });

  test(`S1.2 [${kind}] a step before any compaction adds nothing, even with a skill loaded; the control for the absence checks`, async () => {
    const host = await makeHost();
    const session = new Sess(kind);
    session.user('please do the work');
    session.skillLoad(N.a);
    const before = await host.step(session);
    assert.equal(before.added.length, 0, 'no compaction yet: no message');
    assert.equal(before.extra.length, 0);
    session.compact();
    const after = await host.step(session);
    assert.equal(after.added.length, 1, 'the same session, after the compaction, gets the message');
  });

  test(`S1.3 [${kind}] a compaction made inside the step's own pre-step (below the reminder's handler) gets its message in that step`, async () => {
    const host = await makeHost();
    const session = new Sess(kind);
    session.user('please do the work');
    session.skillLoad(N.a);
    session.assistant();
    const result = await host.step(session, { during: () => session.compact() });
    assert.equal(result.added.length, 1, 'the compaction is made while this step is prepared; this is the first model step after it');
    assert.ok(textOf(result.added[0]).includes(N.a));
  });

  test(`S1.4 [${kind}] it adds to the step's messages and keeps the messages the step claimed`, async () => {
    const host = await makeHost();
    const session = compactedSession(kind);
    const claimed = [{ role: 'user', content: [{ type: 'text', text: 'the user typed this' }], source: { kind: 'user' }, id: 'claimed-1' }];
    const result = await host.step(session, { claimed });
    assert.equal(result.added.length, 1);
    assert.ok(result.kept.some(m => sameMessage(m, claimed[0])), 'the claimed message is still in the step');
    assert.equal(result.kept.length, claimed.length + 1, 'one message added to the step, none taken out');
  });
}

test('S1.6 the first step of a later turn, which claims the user\'s message, is a first model step after a compaction too', async () => {
  const host = await makeHost();
  const session = compactedSession('top');
  const claimed = [{ role: 'user', content: [{ type: 'text', text: 'the next thing' }], source: { kind: 'user' }, id: 'next-turn' }];
  const result = await host.step(session, { turn: 3, step: 1, claimed });
  assert.equal(result.added.length, 1);
  assert.ok(result.kept.some(m => sameMessage(m, claimed[0])), 'the claimed message is kept');
});

test('S1.7 a compaction logged just before the plugin was (re)loaded, with no model step since, still gets its message at the first step after it', async () => {
  const session = compactedSession('top');      // the compaction is logged first ...
  await sleep(10);
  const host = await makeHost();                // ... the plugin loads after it (a save of the plugin's file reloads it), no step ran in between
  assert.ok(!session.events.some(e => e.type === 'step/start'), 'the control: no step ran since the compaction');
  const result = await host.step(session);
  assert.equal(result.added.length, 1, 'the first model step after the compaction is this one, and nothing was added for the compaction yet');
});

test('S1.5 one message for a compaction that replaced several skills, not one message per skill', async () => {
  const host = await makeHost();
  const session = compactedSession('top', [N.a, N.b, N.c]);
  const result = await host.step(session);
  assert.equal(result.added.length, 1, `got ${result.added.length} messages for 3 skills`);
});

// ---- S2: the skills named ----------------------------------------------------------------------------------------------
for (const kind of KINDS) {
  test(`S2.1 [${kind}] it names a skill whose successful skill tool result fell in the replaced range`, async () => {
    const host = await makeHost();
    const session = compactedSession(kind, [N.a]);
    assert.deepEqual(named(oneReminder(await host.step(session))), [N.a]);
  });

  test(`S2.2 [${kind}] it names a skill invoked with /name (a user/message of source kind skill-invocation) in the replaced range`, async () => {
    const host = await makeHost();
    const session = new Sess(kind);
    session.user('please do the work');
    session.invoke(N.b);
    session.assistant();
    session.compact();
    assert.deepEqual(named(oneReminder(await host.step(session))), [N.b]);
  });
}

test('S2.3 it names every skill of the replaced range: loaded by the tool and by /name, three different names in one message', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.invoke(N.b);
  session.skillLoad(N.c);
  session.assistant();
  session.compact();
  assert.deepEqual(named(oneReminder(await host.step(session))), [N.a, N.b, N.c]);
});

test('S2.4 a skill loaded after the compaction is not named', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  session.skillLoad(N.d);
  session.invoke(N.e);
  const text = oneReminder(await host.step(session));
  assert.ok(text.includes(N.a), 'the skill the compaction removed is named');
  assert.deepEqual(named(text), [N.a], `a skill loaded after the compaction is named: ${named(text)}`);
});

test('S2.5 a skill whose latest load lies outside the replaced range is not named: the load kept in the tail after the range', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);                       // loaded before the range ends, never again
  session.skillLoad(N.b);
  session.assistant();
  const end = session.nextSeq - 1;
  session.skillLoad(N.c);                       // kept: after the range, before the summary
  session.invoke(N.d);                          // kept: a /name invocation after the range
  session.compact({ to: end });
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.a, N.b], `named: ${named(text)}; the loads after the range are still in the context`);
});

test('S2.6 a skill loaded in the range and again after it (its latest load outside) is not named', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.skillLoad(N.b);
  session.assistant();
  const end = session.nextSeq - 1;
  session.skillLoad(N.a);                       // loaded again, in the kept tail
  session.compact({ to: end });
  assert.deepEqual(named(oneReminder(await host.step(session))), [N.b]);
});

test('S2.6b the latest load decides across both kinds of load: a tool load in the range and a /name invocation after it, and the other way round', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);                       // by the tool, in the range
  session.invoke(N.b);                          // by /name, in the range
  session.skillLoad(N.c);                       // control: loaded once, in the range
  session.assistant();
  const end = session.nextSeq - 1;
  session.invoke(N.a);                          // again by /name, after the range
  session.skillLoad(N.b);                       // again by the tool, after the range
  session.compact({ to: end });
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.c], `named: ${named(text)}`);
});

test('S2.7 a skill loaded before the range and loaded again inside it is named (the latest load decides)', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);                       // before the range
  session.assistant();
  const from = session.nextSeq;
  session.skillLoad(N.a);                       // again, inside the range
  session.skillLoad(N.b);
  session.assistant();
  session.compact({ from });
  assert.deepEqual(named(oneReminder(await host.step(session))), [N.a, N.b]);
});

test('S2.8 a skill whose only load in the range failed (isError true) is not named: its text was not loaded', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a, { ok: false });
  session.skillLoad(N.b);
  session.assistant();
  session.compact();
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.b], `named: ${named(text)}`);
});

test('S2.9 the latest successful load decides: a failed load after the range does not move it out of the range', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);                       // successful, in the range
  session.assistant();
  const end = session.nextSeq - 1;
  session.skillLoad(N.a, { ok: false });        // a later load that failed: its text never came
  session.compact({ to: end });
  assert.deepEqual(named(oneReminder(await host.step(session))), [N.a]);
});

test('S2.10 a call of another tool with a name argument loads no skill', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.otherTool('read', N.f);
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  assert.deepEqual(named(oneReminder(await host.step(session))), [N.a]);
});

test('S2.11 a skill loaded twice inside the range is named once', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.assistant();
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  const text = oneReminder(await host.step(session));
  assert.equal(text.split(N.a).length - 1, 1, `${N.a} appears ${text.split(N.a).length - 1} times in the message`);
});

test('S2.12 the ends of the range count: loads at its first and last seq are named, loads just outside it are not', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.d);                       // the pair just before the range
  const from = session.nextSeq;
  session.skillLoad(N.a);                       // the pair at the first seqs of the range
  session.assistant();
  session.skillLoad(N.b);                       // the pair at the last seqs of the range
  const to = session.nextSeq - 1;
  session.skillLoad(N.e);                       // the pair just after the range
  session.compact({ from, to });
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.a, N.b], `named: ${named(text)}`);
});

test('S2.13 the literal reading: a skill tool result outside the range is not named even when its call lies inside', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.assistant();
  const callId = 'toolu_split';
  const callSeq = session.add('tool/call', { turn: 1, step: 1, callId, name: 'skill', arguments: JSON.stringify({ name: N.b }) });
  const to = callSeq;                           // the range ends with the call
  session.add('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, content: [{ type: 'text', text: `the steps of ${N.b}` }], isError: false, id: 'r-split' } });
  session.compact({ to });
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.a], `the loaded text of ${N.b} is the tool result, which the compaction did not replace; named: ${named(text)}`);
});

// ---- S3: the ask --------------------------------------------------------------------------------------------------------
test('S3.1 the message asks the model to load the skills again with the skill tool', async () => {
  const host = await makeHost();
  const text = oneReminder(await host.step(compactedSession('top', [N.a, N.b])));
  assert.match(text, /\bagain\b/i, 'it says to load again');
  assert.match(text, /`skill`|\bskill tool\b|\bskill\b.{0,20}\btool\b|\btool\b.{0,20}\bskill\b/i, 'it names the skill tool as the way to load');
  assert.match(text, /\b(load|call|reload)\w*\b/i);
});

test('S3.2 the ask is for the ones whose work is still going, not for every named skill', async () => {
  const host = await makeHost();
  const text = oneReminder(await host.step(compactedSession('top', [N.a, N.b])));
  assert.match(text, /\bwork\b/i, 'it speaks of the work of the skills');
  assert.match(text, /\bstill\b|\bgoes? on\b|\bgoing\b|\bongoing\b|\bcontinu\w+\b|\bnot (yet )?(done|finished|complete\w*)\b/i, 'it conditions the reload on the work going on');
});

test('S3.3 the names and the ask are in the same message', async () => {
  const host = await makeHost();
  const result = await host.step(compactedSession('top', [N.a, N.b]));
  const text = oneReminder(result);
  assert.deepEqual(named(text), [N.a, N.b]);
  assert.match(text, /\bagain\b/i);
});

// ---- S4: once per compaction --------------------------------------------------------------------------------------------
for (const kind of KINDS) {
  test(`S4.1 [${kind}] a second step and a third step after the same compaction add no second message`, async () => {
    const host = await makeHost();
    const session = compactedSession(kind);
    const first = await host.step(session);
    assert.equal(first.added.length, 1);
    assert.ok(session.events.some(e => e.type === 'user/message' && e.data.source.kind === KIND), 'the first message is in the log');
    const second = await host.step(session);
    assert.equal(second.added.length, 0, `a second step after the same compaction added ${second.added.length}`);
    const third = await host.step(session, { claimed: [{ role: 'user', content: [{ type: 'text', text: 'go on' }], source: { kind: 'user' } }] });
    assert.equal(third.added.length, 0, 'a third step, with a claimed message, added another');
  });

  test(`S4.2 [${kind}] a second compaction gets a message of its own, naming its own skills`, async () => {
    const host = await makeHost();
    const session = new Sess(kind);
    session.user('please do the work');
    session.skillLoad(N.a);
    session.skillLoad(N.b);
    session.assistant();
    session.compact();
    const first = await host.step(session);
    const firstText = oneReminder(first, 'the step after the first compaction');
    assert.deepEqual(named(firstText), [N.a, N.b]);
    session.assistant();
    session.skillLoad(N.a);                    // loaded again after the first compaction; N.b is not
    session.skillLoad(N.c);                    // new after the first compaction
    session.assistant();
    session.compact();                         // the second compaction replaces what came after the first summary
    const second = await host.step(session);
    const secondText = oneReminder(second, 'the step after the second compaction');
    assert.deepEqual(named(secondText), [N.a, N.c], `the second message names ${named(secondText)}`);
    const third = await host.step(session);
    assert.equal(third.added.length, 0, 'and no third message');
  });
}

test('S4.3 the proof is the logged message: a message that was added but never logged is added again at the next step', async () => {
  const host = await makeHost();
  const session = compactedSession('top');
  const first = await host.step(session, { log: false });
  assert.equal(first.added.length, 1);
  assert.equal(session.events.filter(e => e.type === 'user/message' && e.data.source.kind === KIND).length, 0, 'the harness logged nothing');
  const second = await host.step(session);
  assert.equal(second.added.length, 1, 'no logged message for the compaction yet: the next step adds it');
  const third = await host.step(session);
  assert.equal(third.added.length, 0, 'now the message is logged');
});

test('S4.4 the proof is the message of that compaction: the logged message of an earlier compaction is no proof for the next', async () => {
  const host = await makeHost();
  const session = new Sess('top');
  session.user('please do the work');
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  assert.equal((await host.step(session)).added.length, 1);
  session.skillLoad(N.b);
  session.assistant();
  session.compact();
  const second = await host.step(session);
  assert.deepEqual(named(oneReminder(second, 'the step after the second compaction')), [N.b]);
});

test('S4.5 the first message of a compaction is added at its first step, whether or not that step claims a message', async () => {
  const host = await makeHost();
  const session = compactedSession('top');
  const claimed = [{ role: 'user', content: [{ type: 'text', text: 'go on' }], source: { kind: 'user' }, id: 'c1' }];
  const first = await host.step(session, { claimed, turn: 2, step: 1 });
  assert.equal(first.added.length, 1);
  const other = compactedSession('top', [N.b]);
  const second = await host.step(other, { turn: 2, step: 3, claimed: [] });
  assert.equal(second.added.length, 1, 'a step with nothing claimed (a step after tool results)');
});

// ---- S5: top-level row, every agent -------------------------------------------------------------------------------------
test('S5.1 a subagent session of depth 1 and one of depth 2 are reached as a top-level session is', async () => {
  const host = await makeHost();
  for (const kind of ['top', 'sub', 'sub2']) {
    const session = compactedSession(kind, [N.a, N.b]);
    const result = await host.step(session);
    assert.deepEqual(named(oneReminder(result, `the ${kind} session`)), [N.a, N.b], kind);
    assert.equal((await host.step(session)).added.length, 0, `${kind}: once`);
  }
});

test('S5.2 one plugin serves a top-level and a subagent session at the same time: each gets its own message with its own skills', async () => {
  const host = await makeHost();
  const top = new Sess('top');
  const sub = new Sess('sub');
  top.user('top task'); sub.user('sub task');
  top.skillLoad(N.a); sub.skillLoad(N.b);
  top.assistant(); sub.assistant();
  top.compact();
  const subFirst = await host.step(sub);                 // the subagent steps before its own compaction
  assert.equal(subFirst.added.length, 0, 'the top-level compaction is no compaction of the subagent');
  sub.compact();
  const topResult = await host.step(top);
  const subResult = await host.step(sub);
  assert.deepEqual(named(oneReminder(topResult, 'top-level session')), [N.a]);
  assert.deepEqual(named(oneReminder(subResult, 'subagent session')), [N.b]);
  assert.equal((await host.step(top)).added.length, 0);
  assert.equal((await host.step(sub)).added.length, 0);
});

// ---- S6: the projection -------------------------------------------------------------------------------------------------
test('S6.1 it registers a session projection with the key skillReloadReminder, host-only (no client view)', async () => {
  const host = await makeHost();
  const definition = host.projections.find(d => d.key === 'skillReloadReminder');
  assert.ok(definition, `registered keys: ${host.projections.map(d => d.key).join(', ') || 'none'}`);
  assert.equal(definition.wire, undefined, 'a host-only unit has no wire (client view)');
  assert.equal(typeof definition.init, 'function');
  assert.equal(typeof definition.apply, 'function');
});

test('S7.1 a called session whose compaction replaced the order message gets what called-files.mjs prints for the event Compacted', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const text = oneReminder(await host.step(calledSession('investigator')));
  assert.ok(text.includes('STUBORDER-investigator'), `the order text of the script is not in the message:\n${text}`);
  const calls = stub.calls();
  assert.equal(calls.length, 1, `the script was run ${calls.length} times for one message`);
  assert.ok(JSON.stringify(calls[0]).includes('Compacted'), `the script was not given the event Compacted: ${JSON.stringify(calls[0])}`);
  assert.ok(!text.includes('STUBWRONGEVENT'), 'the script was run with another event');
});

test('S7.2 the order is the one of the session\'s own type: the script is given the first line of the dispatch', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const first = oneReminder(await host.step(calledSession('reviewer')));
  const second = oneReminder(await host.step(calledSession('test-writer')));
  assert.ok(first.includes('STUBORDER-reviewer') && !first.includes('STUBORDER-test-writer'), first);
  assert.ok(second.includes('STUBORDER-test-writer') && !second.includes('STUBORDER-reviewer'), second);
});

test('S7.3 the order is in the same message as the skills, not a message of its own', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const result = await host.step(calledSession('implementer', { loads: [N.a, N.b] }));
  const text = oneReminder(result);
  assert.deepEqual(named(text), [N.a, N.b]);
  assert.ok(text.includes('STUBORDER-implementer'));
  assert.equal(result.extra.length, 0);
});

test('S7.4 a compaction that replaced the order message alone (no skill loaded) gives the session its order again', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const result = await host.step(calledSession('helper', { loads: [] }));
  const text = oneReminder(result, 'a called session whose compaction took its order out');
  assert.ok(text.includes('STUBORDER-helper'), text);
});

test('S7.5 a compaction that did not replace the order message does not add the order, and does not run the script', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const session = new Sess('sub');
  session.user(dispatchOf('investigator'));
  session.hook(orderHook('investigator'));
  session.assistant();
  session.skillLoad(N.a);
  session.assistant();
  // the range starts after the order message: it is kept
  session.compact({ from: 3 });
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.a]);
  assert.ok(!text.includes('STUBORDER'), `the order was added though the compaction kept it:\n${text}`);
  assert.equal(stub.calls().length, 0, 'the script was run for a compaction that left the order in place');
});

test('S7.6 the order is given again after each compaction that removed it: the message that gave it again is itself replaced by the next one', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const session = calledSession('investigator');
  const first = oneReminder(await host.step(session));
  assert.ok(first.includes('STUBORDER-investigator'));
  session.assistant();
  session.skillLoad(N.b);
  session.assistant();
  session.compact();                              // replaces the reminder message that carried the order
  const second = oneReminder(await host.step(session), 'the step after the second compaction');
  assert.ok(second.includes('STUBORDER-investigator'), 'the second compaction took the order out again');
  assert.deepEqual(named(second), [N.b]);
});

test('S7.7 a session whose first line is not the trigger gets no order, though its compaction replaced a message with order lines', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const session = new Sess('top');
  session.user('please do the work, and later talk about the trigger');
  session.hook(orderHook('investigator'));
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  const text = oneReminder(await host.step(session));
  assert.deepEqual(named(text), [N.a]);
  assert.ok(!text.includes('STUBORDER'), `an order was added to a session that is not a called one:\n${text}`);
});

test('S7.8 the trigger counts on the first line only: a dispatch whose second line holds it is no called session (real called-files.mjs)', async () => {
  const host = await makeHost({ calledFiles: REAL_CALLED_FILES });
  const session = new Sess('sub');
  session.user(`Task: first the task\n${dispatchOf('investigator')}`);
  session.hook(orderHook('investigator'));
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  const text = oneReminder(await host.step(session));
  assert.ok(!/Read .*called\.md/.test(text), `the reading order was added though the first line is not the trigger:\n${text}`);
});

test('S7.9 the script that runs is the one the config key calledFiles names, and its words are added as printed', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const text = oneReminder(await host.step(calledSession('designer')));
  const printed = `STUBORDER-designer: a compaction removed your type's files from your context. Before your next act, in this order:\n1. Read C:\\stub\\called.md\n2. Read C:\\stub\\designer.md`;
  assert.ok(text.includes(printed), `what the script printed is not in the message as printed:\n${text}`);
});

test('S7.11 a called session whose dispatch follows a working-directory message (as a real child session does) gets its order', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const session = new Sess('sub');
  session.message('working-directory', 'The working directory changed from "C:\\a" to "C:\\b".');
  session.user(dispatchOf('reviewer'));
  session.hook(orderHook('reviewer'));
  session.skillLoad(N.a);
  session.assistant();
  session.compact();
  const text = oneReminder(await host.step(session));
  assert.ok(text.includes('STUBORDER-reviewer'), text);
});

test('S7.12 a session whose first line starts with a longer name that ends in the trigger (`affordable-agent-swarm: investigator`) is no called session: no order is added and the script is not run; the trigger alone gets the order (control)', async () => {
  const stub = makeStub();
  const host = await makeHost({ calledFiles: stub.file });
  const sessionOf = (name) => {
    const session = new Sess('sub');
    session.user(`${name}: investigator\nPiece: 1 of 1 — a test fixture\nTask: do the thing\nReturn: RETURN`);
    session.hook(orderHook('investigator'));
    session.skillLoad(N.a);
    session.assistant();
    session.compact();
    return session;
  };
  const longer = oneReminder(await host.step(sessionOf(`affordable-${TRIGGER}`)));
  assert.deepEqual(named(longer), [N.a]);
  assert.ok(!longer.includes('STUBORDER'), `an order was added to a session whose first line has a longer name:\n${longer}`);
  assert.equal(stub.calls().length, 0, 'the script was run for a first line that holds the trigger only at the end of a longer name');
  const control = oneReminder(await host.step(sessionOf(TRIGGER)));
  assert.ok(control.includes('STUBORDER-investigator'), `control: the trigger alone gets the order:\n${control}`);
});

}); // the end of the describe of the tests that run at the same time

// S7.10 changes DSH_HOME of this process while it runs, so it runs alone, after the tests above (a test after a describe starts when the describe has ended).
/** What the real called-files.mjs prints for the event Compacted and the dispatch of `type`, run as a process of its own (the plugin starts it the same way). */
async function realOrderText(type) {
  const run = await new Promise((done) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(process.execPath, [REAL_CALLED_FILES], { windowsHide: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { stderr += String(e); });
    child.on('close', (status) => done({ status, stdout, stderr }));
    child.stdin.on('error', () => { /* the script ended before it read its input */ });
    child.stdin.end(JSON.stringify({ hook_event_name: 'Compacted', prompt: dispatchOf(type), cwd: '' }));
  });
  assert.equal(run.status, 0, `called-files.mjs exited ${run.status}: ${run.stderr}`);
  const text = JSON.parse(run.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /Read .*called\.md/, 'the control: the real script prints a reading order for this dispatch');
  return text;
}

test('S7.10 with no config the plugin runs the skill\'s own scripts\\called-files.mjs: the message holds what it prints for Compacted', async () => {
  // No skill of the PC that runs the test is read: DSH_HOME names a scratch home with the skill folder in it, for the run of this
  // process and the plugin's run alike (the plugin starts the script with this process's environment).
  const dshHome = newDir();
  const skillDir = join(dshHome, 'skills', TRIGGER);
  mkdirSync(join(skillDir, 'references'), { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), `---\nname: ${TRIGGER}\n---\n`);
  for (const file of ['called', 'lead', 'test-writer']) writeFileSync(join(skillDir, 'references', `${file}.md`), `# ${file}\n`);
  const saved = process.env.DSH_HOME;
  process.env.DSH_HOME = dshHome;
  try {
    const host = await makeHost({});
    await Promise.all(['lead', 'test-writer'].map(async (type) => {
      const expected = await realOrderText(type);
      const text = oneReminder(await host.step(calledSession(type)));
      assert.ok(text.includes(expected), `the real order for ${type} is not in the message.\nexpected:\n${expected}\nmessage:\n${text}`);
    }));
  } finally {
    if (saved === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = saved;
  }
});
