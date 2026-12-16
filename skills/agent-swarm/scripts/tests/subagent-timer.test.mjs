// Tests for ../../cordis/subagent-timer.mjs (the subagent timer), held against a description of it
// (not in this repository; the sentences below quote it).
// Written from that description, one or more tests per sentence that states a behaviour. A test asserts what the description
// says: where the code does something else the test fails, and it stays failing (spec B4, M3: the failing sentences are
// the list of what the code built here does not do).
//
// How it runs: plain node, no DSH. `apply(ctx, config)` is driven with a stand-in `ctx` (`on`, `effect`, `agents.get`,
// `logger`) and stand-in agents (`status`, `session.header.parentSession`, `inbox`, `steer`, `inject`). The clock is the mock
// timers of node:test (setTimeout and Date, set to a day of 2026), so a mark of 59 minutes costs no time. The events DSH
// emits are `subagent/start` ({ id, runId, local }) and `subagent/end` the same way. `dataDir` is a fresh temp folder per
// test: no test writes ~\.dsh\subagent-timer\timer.log.
// A message counts by what the description says of it (words it names: "TIMER CHECK:", "RETURN timeout", `interrupt_agent`,
// the recipient: the child, its direct parent), not by the method that delivers it (`steer` or `inject`).
//
// SUBAGENT_TIMER_PATH (env) points the file at another copy of the timer (the mutant copies of the check of the tests). The timer
// imports `../scripts/hook-texts.mjs` (the hooks design, shared part 1) and `../scripts/settings.mjs` (the reader of the marks), so a copy
// must lie in a folder whose `..\scripts\hook-texts.mjs` and `..\scripts\settings.mjs` both exist, `cordis\` for one; in another
// folder every test fails at the import. The sections "A reader that throws" and "The texts come from hook-texts.mjs" below
// build such a folder themselves (a temp `cordis\` and `scripts\`), from the copy this variable names or from the timer of this repository.
//
// The marks come from the user's settings place (row HA of the hooks design, "Cut into pieces"; the settings design, "The cut", row HA): the
// timer reads `readSettings({ harness: 'dsh' }).marks` when a run opens, from the file `AGENT_SWARM_SETTINGS` names. So every world
// below points that variable at a file of its own in a temp folder (the file of the user's home is never read), and the world writes
// the marks its `config` holds into that file as `check_minutes`, `close_minutes` and `overdue_minutes` (minutes): a case of
// sentences 1 to 9 states its marks in `config` as it did, and the marks the timer acts on are the same on the timer of `main`, which
// reads `config`, and on the timer that reads the file. A case of the section "The settings file" gives the world a file of its own.
// Run: node --test scripts\tests\subagent-timer.test.mjs
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TIMER_PATH = process.env.SUBAGENT_TIMER_PATH || join(HERE, '..', '..', 'cordis', 'subagent-timer.mjs');
const timer = await import(pathToFileURL(TIMER_PATH).href);

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 13, 12, 0, 0);
// Marks that no default of the plugin equals, so a mark read from config and one read from a default differ.
// The figures 17, 43 and 59 (minutes) stand in no sentence of the plugin's other texts.
const MARKS = { thinkMs: 17 * MIN, closeMs: 43 * MIN, overdueMs: 59 * MIN };
const OTHER_MARKS = { thinkMs: 11 * MIN, closeMs: 29 * MIN, overdueMs: 37 * MIN };

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

// The words of a message, and nothing else of the object: DSH's input messages are { role, content: [{ type, text }], source, id };
// `source` (kind, mark, run) is not words the agent reads, and a test must not find "close" in `source.mark`.
const textOf = (m) => {
  if (typeof m === 'string') return m;
  const t = m?.text ?? m?.message ?? m?.content;
  if (typeof t === 'string') return t;
  if (Array.isArray(t)) return t.map((p) => (typeof p === 'string' ? p : (p?.text ?? ''))).join('\n');
  return JSON.stringify(m);
};
const kindOf = (text) => (text.includes('TIMER CHECK:') ? 'think'
  : text.includes('RETURN timeout') ? 'close'
  : text.includes('interrupt_agent') ? 'overdue' : 'other');

// The settings file of a world: the marks `config` holds, in minutes, under the keys of the settings place (the settings design (1)).
// A config with no mark gives no file: the world then has no settings file, and the defaults act.
const settingsOfRow = (config) => {
  const out = {};
  if ('thinkMs' in config) out.check_minutes = config.thinkMs / MIN;
  if ('closeMs' in config) out.close_minutes = config.closeMs / MIN;
  if ('overdueMs' in config) out.overdue_minutes = config.overdueMs / MIN;
  return Object.keys(out).length > 0 ? out : null;
};

// A stand-in world: ctx, agents, the events, the clock. `body(world)` runs after `apply`.
// `settings`: the content of the world's settings file (an object, or a string written as it stands); `undefined` = the marks of
// `config` (settingsOfRow); `null` = no file.
// `world.warns` holds the warn calls of the timer's logger, each as one string.
// `timerModule`: the timer module the world drives (the one this file imported, unless a case loads a copy of its own).
async function withWorld(config, body, { settings, timerModule = timer } = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 });
  const dataDir = mkdtempSync(join(tmpdir(), 'subagent-timer-test-'));
  const settingsDir = mkdtempSync(join(tmpdir(), 'subagent-timer-settings-'));
  const settingsFile = join(settingsDir, 'settings.json');
  const savedSettingsPath = process.env.AGENT_SWARM_SETTINGS;
  process.env.AGENT_SWARM_SETTINGS = settingsFile;
  const settingsContent = settings === undefined ? settingsOfRow(config) : settings;
  if (settingsContent !== null) writeFileSync(settingsFile, typeof settingsContent === 'string' ? settingsContent : JSON.stringify(settingsContent));
  const warns = [];
  const handlers = new Map();
  const disposers = [];
  const agents = new Map();
  let clock = 0;
  const known = {
    agents: { get: (id) => agents.get(id) },
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      const off = () => { const l = handlers.get(event); const i = l ? l.indexOf(fn) : -1; if (i >= 0) l.splice(i, 1); };
      disposers.push(off);
      return off;
    },
    effect(fn) {
      const d = fn(ctx);
      const off = typeof d === 'function' ? d : (d && typeof d.dispose === 'function' ? () => d.dispose() : () => {});
      disposers.push(off);
      return d;
    },
    logger: { warn: (...args) => { warns.push(args.map(String).join(' ')); }, info() {}, debug() {}, error() {} },
  };
  const ctx = new Proxy(known, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol' || key === 'then') return undefined;
      throw new Error(`stand-in ctx has no ${String(key)}`);
    },
  });
  const world = {
    dataDir,
    settingsFile,
    warns,
    // Write the world's settings file again with `content` (an object), for a case that changes the file while the plugin is loaded.
    writeSettings(content) { writeFileSync(settingsFile, JSON.stringify(content)); },
    // The text of the timer's log file, '' when there is none.
    logText() { const file = join(dataDir, 'timer.log'); return existsSync(file) ? readFileSync(file, 'utf8') : ''; },
    ctx,
    config: { ...config, dataDir },
    agent(id, { parent, status = 'running' } = {}) {
      const a = {
        id,
        status,
        session: { header: { id, parentSession: parent } },
        inbox: { nextTurn: [], nextStep: [], pending: [], remove() {} },
        received: [],
        steer(m) { a.received.push({ how: 'steer', text: textOf(m), at: Date.now() - T0 }); return { messageId: `m${a.received.length}` }; },
        inject(m) { a.received.push({ how: 'inject', text: textOf(m), at: Date.now() - T0 }); return { messageId: `m${a.received.length}` }; },
      };
      agents.set(id, a);
      return a;
    },
    async emit(event, info) {
      for (const fn of [...(handlers.get(event) ?? [])]) await fn(info);
      await flush();
    },
    start: (id, runId) => world.emit('subagent/start', { id, runId, local: true }),
    end: (id, runId) => world.emit('subagent/end', { id, runId, local: true }),
    // Move the clock to `ms` after T0 (absolute) and let the async work after each timer finish.
    async at(ms) {
      assert.ok(ms >= clock, `the test moves the clock back: ${ms} < ${clock}`);
      mock.timers.tick(ms - clock);
      clock = ms;
      await flush();
    },
    // The messages an agent got since the last `drain` of it, each { how, text, at, kind }.
    drain(id) {
      const a = agents.get(id);
      const out = a.received.splice(0).map((m) => ({ ...m, kind: kindOf(m.text) }));
      return out;
    },
    dispose() { for (const off of disposers.splice(0).reverse()) { try { off(); } catch { /* a dispose that throws is not under test */ } } handlers.clear(); },
  };
  try {
    await timerModule.apply(ctx, world.config);
    await body(world);
  } finally {
    world.dispose();
    mock.timers.reset();
    if (savedSettingsPath === undefined) delete process.env.AGENT_SWARM_SETTINGS; else process.env.AGENT_SWARM_SETTINGS = savedSettingsPath;
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(settingsDir, { recursive: true, force: true });
  }
}

// `checks`: [label, regexp] pairs; a failure names every label the text lacks and quotes the text.
function assertText(text, checks, what) {
  const lacks = checks.filter(([, re]) => !re.test(text)).map(([label]) => label);
  assert.deepEqual(lacks, [], `${what} lacks: ${lacks.join('; ')}. It reads: ${JSON.stringify(text)}`);
}
const only = (list, what) => {
  assert.equal(list.length, 1, `${what}: expected exactly 1 message, got ${list.length}: ${JSON.stringify(list.map((m) => m.text))}`);
  return list[0];
};
const none = (list, what) => assert.equal(list.length, 0, `${what}: expected no message, got ${list.length}: ${JSON.stringify(list.map((m) => m.text))}`);

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 1: "subagent-timer.mjs keeps one wall clock per subagent run (subagent/start .. subagent/end ...)"
// ---------------------------------------------------------------------------------------------------------------------

test('B1a one clock per run: the marks count from that run\'s subagent/start, not from the load of the plugin', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.at(5 * MIN);                       // the plugin has been loaded for 5 minutes when the run starts
    await w.start('C', 'r1');
    await w.at(5 * MIN + MARKS.thinkMs - 1);
    none(w.drain('C'), 'child, 1 ms before thinkMs after its start');
    await w.at(5 * MIN + MARKS.thinkMs);
    const m = only(w.drain('C'), 'child, at thinkMs after its start');
    assert.equal(m.kind, 'think', `the message at thinkMs is not the think message: ${JSON.stringify(m.text)}`);
    await w.at(5 * MIN + MARKS.closeMs - 1);
    none(w.drain('C'), 'child, 1 ms before closeMs after its start');
    await w.at(5 * MIN + MARKS.closeMs);
    assert.equal(only(w.drain('C'), 'child, at closeMs after its start').kind, 'close');
    await w.at(5 * MIN + MARKS.overdueMs - 1);
    none(w.drain('P'), 'parent, 1 ms before overdueMs after the start');
    await w.at(5 * MIN + MARKS.overdueMs);
    assert.equal(only(w.drain('P'), 'parent, at overdueMs after the start').kind, 'overdue');
  });
});

test('B1b the clock closes at subagent/end: a run that ended before a mark gets no message at it or after it', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C1', { parent: 'P' }); w.agent('C2', { parent: 'P' });
    await w.start('C1', 'r1'); await w.start('C2', 'r2');
    await w.at(10 * MIN);                      // before thinkMs (17 min)
    await w.end('C1', 'r1');
    await w.at(30 * MIN);                      // after thinkMs, before closeMs (43 min)
    await w.end('C2', 'r2');
    assert.deepEqual(w.drain('C1').map((m) => m.kind), [], 'C1 ended before thinkMs: no message while it ran');
    assert.deepEqual(w.drain('C2').map((m) => m.kind), ['think'], 'C2 ended between thinkMs and closeMs: the think message and nothing else yet');
    await w.at(3 * 60 * MIN);                  // 3 hours: past every mark
    assert.deepEqual(w.drain('C1').map((m) => m.kind), [], 'C1 after its end: no close message');
    assert.deepEqual(w.drain('C2').map((m) => m.kind), [], 'C2 after its end: no close message');
    none(w.drain('P'), 'parent, for two runs that ended: no overdue message');
  });
});

test('B1c one clock per run: two children started at different times each get their marks from their own start', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('A', { parent: 'P' }); w.agent('B', { parent: 'P' });
    await w.start('A', 'rA');
    await w.at(5 * MIN);
    await w.start('B', 'rB');
    await w.at(MARKS.thinkMs);                 // 17 min: A's mark
    assert.deepEqual(w.drain('A').map((m) => m.kind), ['think'], 'A at 17 min');
    none(w.drain('B'), 'B at 17 min (its own mark is at 22 min)');
    await w.at(5 * MIN + MARKS.thinkMs - 1);
    none(w.drain('B'), 'B 1 ms before its own thinkMs');
    await w.at(5 * MIN + MARKS.thinkMs);       // 22 min: B's mark
    assert.deepEqual(w.drain('B').map((m) => m.kind), ['think'], 'B at 22 min');
    none(w.drain('A'), 'A at 22 min: nothing new');
  });
});

test('B1d the end of one run leaves the clock of another run going', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('A', { parent: 'P' }); w.agent('B', { parent: 'P' });
    await w.start('A', 'rA'); await w.start('B', 'rB');
    await w.at(10 * MIN);
    await w.end('A', 'rA');
    await w.at(MARKS.thinkMs);
    none(w.drain('A'), 'A, ended');
    assert.deepEqual(w.drain('B').map((m) => m.kind), ['think'], 'B, still running, at thinkMs');
    await w.at(MARKS.overdueMs);
    assert.deepEqual(w.drain('B').map((m) => m.kind), ['close'], 'B, still running, at overdueMs: the close message came; its only other message');
    assert.deepEqual(w.drain('P').map((m) => m.kind), ['overdue'], 'parent: one overdue message, for B');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 2: "a send_message to a child that already finished is a new run with a fresh clock"
// What DSH emits for it: a second `subagent/start` of the same child with a new runId, after the `subagent/end` of the first.
// ---------------------------------------------------------------------------------------------------------------------

test('B2a a second subagent/start of a finished child (new runId) is a new run: its marks count from that start', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(10 * MIN);
    await w.end('C', 'r1');
    await w.at(12 * MIN);
    await w.start('C', 'r2');                  // the parent sent it a message: a new run at 12 min
    await w.at(12 * MIN + MARKS.thinkMs - 1);
    none(w.drain('C'), 'child, 1 ms before thinkMs after the second start');
    await w.at(12 * MIN + MARKS.thinkMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'child, at thinkMs after the second start');
    await w.at(12 * MIN + MARKS.closeMs - 1);
    none(w.drain('C'), 'child, 1 ms before closeMs after the second start');
    await w.at(12 * MIN + MARKS.closeMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['close'], 'child, at closeMs after the second start');
    await w.at(12 * MIN + MARKS.overdueMs - 1);
    none(w.drain('P'), 'parent, 1 ms before overdueMs after the second start');
    await w.at(12 * MIN + MARKS.overdueMs);
    assert.deepEqual(w.drain('P').map((m) => m.kind), ['overdue'], 'parent, at overdueMs after the second start');
  });
});

test('B2b a finished child that is continued after more than closeMs gets a full new clock, not the old run\'s end state', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.closeMs - 1 * MIN);       // the first run ends just before its close
    await w.end('C', 'r1');
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'first run: think only');
    await w.at(2 * 60 * MIN);                  // 2 hours later the parent sends a message
    await w.start('C', 'r2');
    await w.at(2 * 60 * MIN + MARKS.thinkMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'second run: a think message again at its own thinkMs');
    await w.at(2 * 60 * MIN + MARKS.overdueMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['close'], 'second run: the close message');
    assert.deepEqual(w.drain('P').map((m) => m.kind), ['overdue'], 'second run: the overdue message to the parent');
  });
});

test('B2c the clock of the first run does not carry into the second: a start at 12 min is silent at the first run\'s thinkMs', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(10 * MIN);
    await w.end('C', 'r1');
    await w.at(12 * MIN);
    await w.start('C', 'r2');
    await w.at(MARKS.thinkMs);                 // 17 min: the first run's mark, it ended
    none(w.drain('C'), 'child at 17 min, a time that belongs to the closed first run');
    await w.at(12 * MIN + MARKS.thinkMs);      // 29 min
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'child at 29 min: one think message of the second run');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 3: "at start, when `startNotice: true` is set (off by default ...), a notice of the limit to the child"
// ---------------------------------------------------------------------------------------------------------------------

test('B3a startNotice: true: at the start, before any mark, the child gets one notice and nobody else gets a message', async () => {
  await withWorld({ ...MARKS, startNotice: true }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');                  // no time has passed
    const m = only(w.drain('C'), 'child at its start with startNotice: true');
    assert.equal(m.kind, 'other', `the notice is not a think, close or overdue message: ${JSON.stringify(m.text)}`);
    none(w.drain('P'), 'parent at the start');
  });
});

test('B3b the notice states the limit: a figure of the run\'s marks (17, 43 or 59 minutes, or the same in seconds or ms)', async () => {
  await withWorld({ ...MARKS, startNotice: true }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    const m = only(w.drain('C'), 'child at its start with startNotice: true');
    const figure = /(?<!\d)(17|43|59|1020|2580|3540|1020000|2580000|3540000)(?!\d)/;
    assert.match(m.text, figure, `the notice names no figure of the limit (marks of this run: 17, 43, 59 min). It reads: ${JSON.stringify(m.text)}`);
    assert.ok(!/RETURN timeout|TIMER CHECK:|interrupt_agent/.test(m.text),
      `a notice of the limit is not the close, think or overdue message. It reads: ${JSON.stringify(m.text)}`);
  });
});

test('B3c startNotice is off by default: no message at the start with the key unset, and none before thinkMs (control: the same lookup finds the notice with startNotice: true)', async () => {
  // control: the lookup (messages of the child after its start, before any mark) finds the notice when it is sent
  await withWorld({ ...MARKS, startNotice: true }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    assert.equal(w.drain('C').length, 1, 'control: with startNotice: true the lookup finds the notice');
  });
  await withWorld({ ...MARKS }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    none(w.drain('C'), 'child at its start, startNotice not set');
    none(w.drain('P'), 'parent at the start, startNotice not set');
    await w.at(MARKS.thinkMs - 1);
    none(w.drain('C'), 'child 1 ms before thinkMs, startNotice not set');
  });
});

test('B3d startNotice: false sends no notice either', async () => {
  await withWorld({ ...MARKS, startNotice: false }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    none(w.drain('C'), 'child at its start, startNotice: false');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 4: "at thinkMs a message asking the child to choose between finishing, starting helpers and proposing a split,
//              answered to its parent with 'TIMER CHECK:'"
// ---------------------------------------------------------------------------------------------------------------------

test('B4a at thinkMs the child gets one message and the parent none; 1 ms before, nobody', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs - 1);
    none(w.drain('C'), 'child 1 ms before thinkMs'); none(w.drain('P'), 'parent 1 ms before thinkMs');
    await w.at(MARKS.thinkMs);
    only(w.drain('C'), 'child at thinkMs');
    none(w.drain('P'), 'parent at thinkMs');
  });
});

test('B4b the think message asks to choose between finishing, starting helpers and proposing a split, answered to the parent with "TIMER CHECK:"', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    const m = only(w.drain('C'), 'child at thinkMs');
    assertText(m.text, [
      ['the answer prefix "TIMER CHECK:"', /TIMER CHECK:/],
      ['the choice to finish', /finish/i],
      // "starting helpers": the child starts agents of its own; the description's word is "helpers", any wording of that act counts
      ['the choice to start helpers (agents of its own)', /helper|agents? of (your|its) own|(start|spawn|call)\w*\s+(\w+\s+)?(sub-?)?agents?/i],
      ['the choice to propose a split', /split/i],
      ['the parent as the one it is answered to', /parent/i],
    ], 'the think message');
  });
});

test('B4c the think message is not the close order: it does not say "RETURN timeout", and it is sent once', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    const m = only(w.drain('C'), 'child at thinkMs');
    assert.ok(!m.text.includes('RETURN timeout'), `the think message tells the child to return "RETURN timeout": ${JSON.stringify(m.text)}`);
    await w.at(MARKS.closeMs - 1);
    none(w.drain('C'), 'child between thinkMs and closeMs: the think message is sent once');
  });
});

test('B4d a child that is idle with an empty inbox, its run still open, gets the think message at thinkMs (the description gives no wait)', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P', status: 'idle' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    const m = only(w.drain('C'), 'idle child at thinkMs');
    assert.equal(m.kind, 'think', `the message at thinkMs is not the think message: ${JSON.stringify(m.text)}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 5: "at closeMs a message telling the child to close and return "RETURN timeout""
// ---------------------------------------------------------------------------------------------------------------------

test('B5a at closeMs the child gets one message (the parent none); 1 ms before it, none', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    w.drain('C');
    await w.at(MARKS.closeMs - 1);
    none(w.drain('C'), 'child 1 ms before closeMs');
    await w.at(MARKS.closeMs);
    only(w.drain('C'), 'child at closeMs');
    none(w.drain('P'), 'parent at closeMs');
  });
});

test('B5b the close message tells the child to close and to return "RETURN timeout"', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    const think = only(w.drain('C'), 'child at thinkMs');
    await w.at(MARKS.closeMs);
    const m = only(w.drain('C'), 'child at closeMs');
    assertText(m.text, [
      ['the return line "RETURN timeout"', /RETURN timeout/],
      ['the order to close', /clos/i],
    ], 'the close message');
    assert.notEqual(m.text, think.text, 'the close message is the same text as the think message');
  });
});

test('B5c a child that is idle with an empty inbox, its run still open, gets the close message at closeMs (the description gives no wait)', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P', status: 'idle' });
    await w.start('C', 'r1');
    await w.at(MARKS.closeMs - 1);
    w.drain('C');
    await w.at(MARKS.closeMs);
    const m = only(w.drain('C'), 'idle child at closeMs');
    assert.equal(m.kind, 'close', `the message at closeMs is not the close message: ${JSON.stringify(m.text)}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 6: "at overdueMs, when the run has not ended, a message telling the direct parent to interrupt_agent and divide again"
// ---------------------------------------------------------------------------------------------------------------------

test('B6a at overdueMs, with the run open, the direct parent gets one message; 1 ms before it, none; the child gets none then', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.closeMs);
    w.drain('C');
    none(w.drain('P'), 'parent before overdueMs');
    await w.at(MARKS.overdueMs - 1);
    none(w.drain('P'), 'parent 1 ms before overdueMs');
    await w.at(MARKS.overdueMs);
    only(w.drain('P'), 'parent at overdueMs');
    assert.deepEqual(w.drain('C').filter((m) => m.kind === 'overdue'), [], 'the child got the message that is the parent\'s');
  });
});

test('B6b the overdue message tells the parent to interrupt_agent (the child by its id) and to divide again', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('child-7f3a91c2', { parent: 'P' });
    await w.start('child-7f3a91c2', 'r1');
    await w.at(MARKS.overdueMs);
    const m = only(w.drain('P'), 'parent at overdueMs');
    assertText(m.text, [
      ['the tool name interrupt_agent', /interrupt_agent/],
      // "divide again": the description's word is "divide"; an order to cut the child's remainder into pieces says the same
      ['the order to divide again (cut what is left into pieces)', /divid|cut\b[^.]*\binto\b|split|pieces|shares/i],
      ['the id of the child that is overdue', /child-7f3a91c2/],
    ], 'the overdue message');
  });
});

test('B6c the message goes to the direct parent, not to the grandparent above it', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('G');                              // the top session
    w.agent('P', { parent: 'G' });             // P is G's child; no run of P is started here
    w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.overdueMs);
    assert.deepEqual(w.drain('P').map((m) => m.kind), ['overdue'], 'the direct parent P at overdueMs');
    none(w.drain('G'), 'the grandparent G at overdueMs');
  });
});

test('B6d when the run has ended before overdueMs (after the close message) the parent gets no message (control: B6a, the same schedule without the end)', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.closeMs + 5 * MIN);       // 48 min: the child closed after its close message
    await w.end('C', 'r1');
    w.drain('C');
    await w.at(MARKS.overdueMs + 10 * MIN);
    none(w.drain('P'), 'parent after the run ended and overdueMs passed');
  });
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.closeMs + 5 * MIN);
    w.drain('C');
    await w.at(MARKS.overdueMs + 10 * MIN);
    assert.equal(w.drain('P').length, 1, 'control: the same schedule with the run still open gives the parent its message');
  });
});

test('B6e two overdue runs under one parent: each message names its own child, not the other', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('child-aaaa1111', { parent: 'P' }); w.agent('child-bbbb2222', { parent: 'P' });
    await w.start('child-aaaa1111', 'rA');
    await w.at(3 * MIN);
    await w.start('child-bbbb2222', 'rB');
    await w.at(MARKS.overdueMs);
    const first = only(w.drain('P'), 'parent at the overdueMs of the first child');
    assert.match(first.text, /child-aaaa1111/, `message for the first child lacks its id: ${JSON.stringify(first.text)}`);
    assert.doesNotMatch(first.text, /child-bbbb2222/, `message for the first child names the other child: ${JSON.stringify(first.text)}`);
    await w.at(3 * MIN + MARKS.overdueMs);
    const second = only(w.drain('P'), 'parent at the overdueMs of the second child');
    assert.match(second.text, /child-bbbb2222/, `message for the second child lacks its id: ${JSON.stringify(second.text)}`);
    assert.doesNotMatch(second.text, /child-aaaa1111/, `message for the second child names the first: ${JSON.stringify(second.text)}`);
  });
});

test('B6f a child that is idle with an empty inbox, its run still open, has its parent told at overdueMs (the description gives no wait)', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P', status: 'idle' });
    await w.start('C', 'r1');
    await w.at(MARKS.overdueMs - 1);
    w.drain('C'); none(w.drain('P'), 'parent 1 ms before overdueMs');
    await w.at(MARKS.overdueMs);
    const m = only(w.drain('P'), 'parent at overdueMs, the child idle');
    assert.equal(m.kind, 'overdue', `the message at overdueMs is not the overdue message: ${JSON.stringify(m.text)}`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 7: "`overrides` gives the runs under one parent session other marks ({ parentSession, thinkMs, closeMs, overdueMs })"
// ---------------------------------------------------------------------------------------------------------------------

const withOverrides = {
  ...MARKS,
  overrides: [
    { parentSession: 'P-first', thinkMs: 2 * MIN, closeMs: 3 * MIN, overdueMs: 4 * MIN },
    { parentSession: 'P-over', ...OTHER_MARKS },
    { parentSession: 'P-last', thinkMs: 5 * MIN, closeMs: 6 * MIN, overdueMs: 7 * MIN },
  ],
};

test('B7a the runs under the parent an override names take its think, close and overdue marks, and the entry is the one with that parentSession (middle of three)', async () => {
  await withWorld(withOverrides, async (w) => {
    w.agent('P-over'); w.agent('C', { parent: 'P-over' });
    await w.start('C', 'r1');
    await w.at(OTHER_MARKS.thinkMs - 1);
    none(w.drain('C'), 'child 1 ms before the override thinkMs');
    await w.at(OTHER_MARKS.thinkMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'child at the override thinkMs');
    await w.at(OTHER_MARKS.closeMs - 1);
    none(w.drain('C'), 'child 1 ms before the override closeMs');
    await w.at(OTHER_MARKS.closeMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['close'], 'child at the override closeMs');
    await w.at(OTHER_MARKS.overdueMs - 1);
    none(w.drain('P-over'), 'parent 1 ms before the override overdueMs');
    await w.at(OTHER_MARKS.overdueMs);
    assert.deepEqual(w.drain('P-over').map((m) => m.kind), ['overdue'], 'parent at the override overdueMs');
  });
});

test('B7b a run under a parent that no override names keeps the config marks, while a run under the overridden parent has its own', async () => {
  await withWorld(withOverrides, async (w) => {
    w.agent('P-over'); w.agent('P-plain'); w.agent('Co', { parent: 'P-over' }); w.agent('Cp', { parent: 'P-plain' });
    await w.start('Co', 'r1'); await w.start('Cp', 'r2');
    await w.at(OTHER_MARKS.thinkMs);           // 11 min: the override's think
    assert.deepEqual(w.drain('Co').map((m) => m.kind), ['think'], 'overridden child at 11 min');
    none(w.drain('Cp'), 'plain child at 11 min (its think is at 17 min)');
    await w.at(MARKS.thinkMs);                 // 17 min
    none(w.drain('Co'), 'overridden child at 17 min');
    assert.deepEqual(w.drain('Cp').map((m) => m.kind), ['think'], 'plain child at 17 min');
    await w.at(MARKS.overdueMs);
    assert.deepEqual(w.drain('P-plain').map((m) => m.kind), ['overdue'], 'plain child\'s parent at 59 min');
    assert.deepEqual(w.drain('P-over').map((m) => m.kind), ['overdue'], 'overridden child\'s parent: one overdue message (its mark is 37 min)');
  });
});

test('B7c with no overrides key the marks of every run are the config marks', async () => {
  await withWorld({ ...MARKS }, async (w) => {
    w.agent('P-over'); w.agent('C', { parent: 'P-over' });
    await w.start('C', 'r1');
    await w.at(OTHER_MARKS.thinkMs);
    none(w.drain('C'), 'child at 11 min with no overrides');
    await w.at(MARKS.thinkMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'child at 17 min with no overrides');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 8: "The marks below (1800000, 3600000, 4200000) restate the plugin's defaults"
// ---------------------------------------------------------------------------------------------------------------------

const ROW = { thinkMs: 1800000, closeMs: 3600000, overdueMs: 4200000 };

// The kinds of the messages the child and its parent got at each step of the clock.
async function scheduleOf(config) {
  const out = [];
  await withWorld(config, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    for (const step of [ROW.thinkMs - 1, ROW.thinkMs, ROW.closeMs - 1, ROW.closeMs, ROW.overdueMs - 1, ROW.overdueMs]) {
      await w.at(step);
      out.push([step, w.drain('C').map((m) => m.kind), w.drain('P').map((m) => m.kind)]);
    }
  });
  return out;
}

test('B8a with no marks in config the plugin\'s defaults are 1800000, 3600000 and 4200000 ms', async () => {
  const s = await scheduleOf({});
  assert.deepEqual(s, [
    [1799999, [], []],
    [1800000, ['think'], []],
    [3599999, [], []],
    [3600000, ['close'], []],
    [4199999, [], []],
    [4200000, [], ['overdue']],
  ]);
});

test('B8b the config of the row (1800000, 3600000, 4200000) gives the same schedule as no marks at all', async () => {
  const withRow = await scheduleOf({ ...ROW });
  const withDefaults = await scheduleOf({});
  assert.deepEqual(withRow, withDefaults);
});

// ---------------------------------------------------------------------------------------------------------------------
// Sentence 9: "Timers live in memory: a change to this row reloads the plugin and drops the clocks of the runs in flight."
// A reload is the unload of the plugin (its disposers run) and a new `apply`.
// ---------------------------------------------------------------------------------------------------------------------

test('B9a after the plugin unloads, a run in flight gets no mark; a plugin applied again does not know the run', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(10 * MIN);
    w.dispose();                               // the unload of the first load
    await w.at(MARKS.overdueMs + 10 * MIN);
    none(w.drain('C'), 'child after the unload, past every mark');
    none(w.drain('P'), 'parent after the unload, past overdueMs');
    // the reload
    await timer.apply(w.ctx, w.config);
    await w.at(MARKS.overdueMs + 10 * MIN + 3 * 60 * MIN);
    none(w.drain('C'), 'child after the reload: the new plugin has no clock for the run in flight');
    none(w.drain('P'), 'parent after the reload');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Isolation: the tests give `dataDir`, so the log of a test run is in the temp folder and not in the live log.
// ---------------------------------------------------------------------------------------------------------------------

test('dataDir: the log of a run is <dataDir>\\timer.log (the tests write nowhere else)', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(MARKS.thinkMs);
    const file = join(w.dataDir, 'timer.log');
    assert.ok(existsSync(file), `no timer.log in ${w.dataDir}`);
    assert.ok(readFileSync(file, 'utf8').length > 0, 'timer.log is empty');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// DSH's texts as a DSH session reads them (spec R8, last sentence: "A DSH session reads the text it reads today";
// the hooks design shared part 1: `DSH` is "moved word for word from subagent-timer.mjs:53-78"). The words are lines 53-78 of
// `git show 49b33be:skills/agent-swarm/cordis/subagent-timer.mjs`, copied as they stand into the block below by a script; the fill
// is the `fill` of 49b33be:84. A case of this section holds on `main` (it keeps today's words) and on the branch that moves them.
// ---------------------------------------------------------------------------------------------------------------------
const DSH_TODAY = (() => {
const START_NOTICE_TEXT = `<system-reminder>
Subagent timer: this run is asked how it stands at <think> minutes and is closed at <close> minutes. Your task stays as it was given.
</system-reminder>`;

const THINK_TEXT = `<system-reminder>
Subagent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your parent (send_message to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:
TIMER CHECK: finishing - what is left ends before the close.
TIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.
TIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your parent sends the shares you do not keep.
</system-reminder>`;

// The sentence of the close text that holds `<below>`; it is left out when no run is open below the child.
const CLOSE_BELOW_SENTENCE = ' Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.';
const CLOSE_TEXT = `<system-reminder>
Subagent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your parent (send_message to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.
</system-reminder>`;

// The call sentence of the overdue text. With open runs below the child, BELOW_SENTENCE (which holds `<below>`) takes its place.
const CALL_SENTENCE = ' Call interrupt_agent for <child>.';
const BELOW_SENTENCE = ' Agents below it still run: <below>. <child> stays open while one of them runs, and interrupt_agent for <child> does not stop them: call interrupt_agent for the agents below it first. While <child> is idle, interrupt_agent for it stops nothing, and the stop notices of those agents start a turn of it. When list_agents shows <child> running, call interrupt_agent for <child>.';
// The send sentence of the overdue text. When the timer's close message already went to the parent's own run, CLOSED_SEND_SENTENCE takes its place.
const SEND_SENTENCE = ' and send them at your next subagent call.';
const CLOSED_SEND_SENTENCE = ' and send them to your parent in a message that begins RETURN. The timer closed your own run: start no agent for them.';
const OVERDUE_TEXT = `<system-reminder>
Subagent timer: your agent <child> has run <overdue> minutes and its run has not ended.${CALL_SENTENCE} Then cut what <child> had left into two or more pieces, from its file and the end of its log,${SEND_SENTENCE}
</system-reminder>`;
  return { START_NOTICE_TEXT, THINK_TEXT, CLOSE_BELOW_SENTENCE, CLOSE_TEXT, CALL_SENTENCE, BELOW_SENTENCE, SEND_SENTENCE, CLOSED_SEND_SENTENCE, OVERDUE_TEXT };
})();

const fillToday = (text, vars) => text.replace(/<(think|close|overdue|parent|child|below)>/g, (whole, key) => (key in vars ? String(vars[key]) : whole));
// Ids longer than the 8 characters of a short id, so that a text filled with the wrong field or a cut id shows.
const PARENT_ID = 'parent-9c41e7a2';
const CHILD_ID = 'child-3d27b8f0';
const WORDS = { think: '17', close: '43', overdue: '59' };           // MARKS in minutes, as `fmtMin` writes them

test('W1 the think message is DSH\'s THINK_TEXT of 49b33be word for word, filled with the run\'s think and close marks and its parent\'s id', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    await w.at(MARKS.thinkMs);
    const m = only(w.drain(CHILD_ID), 'child at thinkMs');
    assert.equal(m.text, fillToday(DSH_TODAY.THINK_TEXT, { think: WORDS.think, close: WORDS.close, parent: PARENT_ID }));
  });
});

test('W2 the close message, no run open below the child, is DSH\'s CLOSE_TEXT of 49b33be without its CLOSE_BELOW_SENTENCE, word for word, filled with the close mark and the parent\'s id', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    await w.at(MARKS.thinkMs);
    w.drain(CHILD_ID);
    await w.at(MARKS.closeMs);
    const m = only(w.drain(CHILD_ID), 'child at closeMs');
    assert.equal(m.text, fillToday(DSH_TODAY.CLOSE_TEXT.replace(DSH_TODAY.CLOSE_BELOW_SENTENCE, ''), { close: WORDS.close, parent: PARENT_ID }));
  });
});

test('W3 the close message, runs open below the child, is DSH\'s CLOSE_TEXT of 49b33be with its CLOSE_BELOW_SENTENCE, word for word, <below> the ids of the two open runs in the order they started, joined by ", "', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    w.agent('grand-first-51aa', { parent: CHILD_ID }); w.agent('grand-second-72bb', { parent: CHILD_ID });
    await w.start(CHILD_ID, 'r1');
    await w.start('grand-first-51aa', 'rg1'); await w.start('grand-second-72bb', 'rg2');
    await w.at(MARKS.closeMs);
    const closes = w.drain(CHILD_ID).filter((m) => m.kind === 'close');
    const m = only(closes, 'close messages of the child at closeMs');
    assert.equal(m.text, fillToday(DSH_TODAY.CLOSE_TEXT, { close: WORDS.close, parent: PARENT_ID, below: 'grand-first-51aa, grand-second-72bb' }));
  });
});

test('W4 the overdue message, no run open below the child, its parent\'s run not closed, is DSH\'s OVERDUE_TEXT of 49b33be word for word, filled with the overdue mark and the child\'s id', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    await w.at(MARKS.overdueMs);
    const m = only(w.drain(PARENT_ID), 'parent at overdueMs');
    assert.equal(m.text, fillToday(DSH_TODAY.OVERDUE_TEXT, { overdue: WORDS.overdue, child: CHILD_ID }));
  });
});

test('W5 the overdue message with runs open below the child has DSH\'s BELOW_SENTENCE of 49b33be in the place of its CALL_SENTENCE, word for word', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    w.agent('grand-first-51aa', { parent: CHILD_ID }); w.agent('grand-second-72bb', { parent: CHILD_ID });
    await w.start(CHILD_ID, 'r1');
    await w.start('grand-first-51aa', 'rg1'); await w.start('grand-second-72bb', 'rg2');
    await w.at(MARKS.overdueMs);
    const m = only(w.drain(PARENT_ID), 'parent at overdueMs');
    assert.equal(m.text, fillToday(DSH_TODAY.OVERDUE_TEXT.replace(DSH_TODAY.CALL_SENTENCE, () => DSH_TODAY.BELOW_SENTENCE),
      { overdue: WORDS.overdue, child: CHILD_ID, below: 'grand-first-51aa, grand-second-72bb' }));
  });
});

test('W6 the overdue message to a parent whose own run had its close message has DSH\'s CLOSED_SEND_SENTENCE of 49b33be in the place of its SEND_SENTENCE, word for word', async () => {
  await withWorld(MARKS, async (w) => {
    w.agent('top-level-0e11'); w.agent(PARENT_ID, { parent: 'top-level-0e11' }); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(PARENT_ID, 'rp');
    await w.start(CHILD_ID, 'r1');
    await w.at(MARKS.closeMs);                  // the parent's own run gets its close message
    assert.equal(w.drain(PARENT_ID).filter((m) => m.kind === 'close').length, 1, 'the parent\'s own close message went');
    await w.at(MARKS.overdueMs);
    const m = only(w.drain(PARENT_ID).filter((x) => x.kind === 'overdue'), 'overdue messages of the parent at overdueMs');
    assert.equal(m.text, fillToday(DSH_TODAY.OVERDUE_TEXT.replace(DSH_TODAY.SEND_SENTENCE, () => DSH_TODAY.CLOSED_SEND_SENTENCE),
      { overdue: WORDS.overdue, child: CHILD_ID }));
  });
});

test('W7 the start notice (startNotice: true) is DSH\'s START_NOTICE_TEXT of 49b33be word for word, filled with the think and close marks', async () => {
  await withWorld({ ...MARKS, startNotice: true }, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    const m = only(w.drain(CHILD_ID), 'child at its start with startNotice: true');
    assert.equal(m.text, fillToday(DSH_TODAY.START_NOTICE_TEXT, { think: WORDS.think, close: WORDS.close }));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The settings file: the marks come from `readSettings({ harness: 'dsh' }).marks` (the hooks design shared part 1, last paragraph but
// one; the settings design (2), the row `cordis\subagent-timer.mjs`, and "The cut", row HA). The file is the one `AGENT_SWARM_SETTINGS`
// names, which every world of this file points at a temp file. Its keys are `check_minutes`, `close_minutes`, `overdue_minutes`,
// in minutes, as a number or as a string of a number. The row's `thinkMs`, `closeMs` and `overdueMs` are no longer read.
// A case below gives the world a file of its own (`settings`) and a row (`config`) whose marks differ from the file's, so that a
// timer that reads the row, or falls back to it, acts on other marks than the right one.
// ---------------------------------------------------------------------------------------------------------------------

const minutesToMs = (c, cl, o) => ({ thinkMs: c * MIN, closeMs: cl * MIN, overdueMs: o * MIN });
const DEFAULT_MS = minutesToMs(30, 60, 70);                          // the settings design (2): the table's last column; 49b33be:43
const FILE_MARKS = { check_minutes: 11, close_minutes: 29, overdue_minutes: 37 };
const FILE_MS = minutesToMs(11, 29, 37);

// The schedule of one child under one parent, over the steps around each of its marks: [step, child's kinds, parent's kinds].
const stepsOf = (m) => [m.thinkMs - 1, m.thinkMs, m.closeMs - 1, m.closeMs, m.overdueMs - 1, m.overdueMs];
const scheduleOfMarks = (m) => [
  [m.thinkMs - 1, [], []], [m.thinkMs, ['think'], []], [m.closeMs - 1, [], []], [m.closeMs, ['close'], []], [m.overdueMs - 1, [], []], [m.overdueMs, [], ['overdue']],
];
async function actualSchedule(config, settings, steps) {
  const out = [];
  await withWorld(config, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    for (const step of steps) {
      await w.at(step);
      out.push([step, w.drain('C').map((m) => m.kind), w.drain('P').map((m) => m.kind)]);
    }
  }, { settings });
  return out;
}
async function assertActsOn(marks, config, settings) {
  assert.deepEqual(await actualSchedule(config, settings, stepsOf(marks)), scheduleOfMarks(marks));
}

test('F1 marks from the settings file: check_minutes 11, close_minutes 29, overdue_minutes 37 (numbers) and no mark in the row -> think at 11, close at 29, the parent told at 37 minutes', async () => {
  await assertActsOn(FILE_MS, {}, FILE_MARKS);
});

test('F2 marks from the settings file as strings of numbers ("11", "29", "37"), as `configure` saves them', async () => {
  await assertActsOn(FILE_MS, {}, { check_minutes: '11', close_minutes: '29', overdue_minutes: '37' });
});

test('F3 a mark of a fraction of a minute: "0.5", "1", "1.5" -> 30000, 60000, 90000 ms', async () => {
  await assertActsOn({ thinkMs: 30000, closeMs: 60000, overdueMs: 90000 }, {}, { check_minutes: '0.5', close_minutes: '1', overdue_minutes: '1.5' });
});

test('F4 a key the file leaves out or leaves empty is the default: check_minutes "" and overdue_minutes absent, close_minutes 45 -> 30, 45, 70 minutes', async () => {
  await assertActsOn(minutesToMs(30, 45, 70), {}, { check_minutes: '', close_minutes: 45 });
});

test('F5 the file\'s marks are used, not the row\'s: a row of 17, 43, 59 minutes and a file of 11, 29, 37 -> the schedule of the file', async () => {
  await assertActsOn(FILE_MS, { ...MARKS }, FILE_MARKS);
});

test('F6 the row\'s marks are no longer read: a row of 17, 43, 59 minutes and no settings file -> the defaults 30, 60, 70 minutes', async () => {
  await assertActsOn(DEFAULT_MS, { ...MARKS }, null);
});

// Marks that do not increase, a mark that is no number above 0, a file that is no object: the three defaults act (the settings design (2),
// the checks: "The three increase (check < close < overdue)", "equal marks do not increase"; (3): "the three marks take their defaults").
// The row holds increasing marks of its own, so that a timer that falls back to the row when the file is bad acts on them.
for (const [name, file] of [
  ['check above close: 40, 30, 100', { check_minutes: 40, close_minutes: 30, overdue_minutes: 100 }],
  ['check equals close: 20, 20, 90', { check_minutes: 20, close_minutes: 20, overdue_minutes: 90 }],
  ['close equals overdue: 10, 20, 20', { check_minutes: 10, close_minutes: 20, overdue_minutes: 20 }],
  ['overdue below close: 10, 50, 40', { check_minutes: 10, close_minutes: 50, overdue_minutes: 40 }],
  ['the strings "40", "30", "100"', { check_minutes: '40', close_minutes: '30', overdue_minutes: '100' }],
]) {
  test(`F7 marks that do not increase (${name}) -> the three default marks act, not the row's and not the file's`, async () => {
    await assertActsOn(DEFAULT_MS, { ...MARKS }, file);
  });
}

for (const bad of ['ten', '-5', '0', 0, true]) {
  test(`F8 a mark that is no number above 0 (close_minutes ${JSON.stringify(bad)}, the other two good: 10, 100) -> the three default marks act`, async () => {
    await assertActsOn(DEFAULT_MS, { ...MARKS }, { check_minutes: 10, close_minutes: bad, overdue_minutes: 100 });
  });
}

for (const [name, raw] of [['not JSON', '{ check_minutes: 11,'], ['a JSON array', '[11, 29, 37]'], ['a JSON string', '"11, 29, 37"']]) {
  test(`F9 a settings file that is ${name} -> the three default marks act, the timer still opens its run`, async () => {
    await assertActsOn(DEFAULT_MS, { ...MARKS }, raw);
  });
}

test('F10 the marks are read when a run opens: a file written after the plugin loaded gives its marks to a run that opens after it, and each run takes the file as it stands at its opening', async () => {
  const AT_LOAD = FILE_MS;                          // 11, 29, 37: the file when the plugin loaded
  const SECOND = minutesToMs(13, 31, 41);
  const THIRD = minutesToMs(15, 33, 43);
  await withWorld({}, async (w) => {
    w.agent('P'); w.agent('C1', { parent: 'P' }); w.agent('C2', { parent: 'P' });
    w.writeSettings({ check_minutes: 13, close_minutes: 31, overdue_minutes: 41 });
    await w.start('C1', 'r1');                      // at 0
    await w.at(AT_LOAD.thinkMs);
    none(w.drain('C1'), 'run 1 at the think mark the file had when the plugin loaded (11 minutes)');
    await w.at(SECOND.thinkMs - 1);
    none(w.drain('C1'), 'run 1, 1 ms before the think mark the file had when the run opened (13 minutes)');
    await w.at(SECOND.thinkMs);
    assert.deepEqual(w.drain('C1').map((m) => m.kind), ['think'], 'run 1 at the think mark of the file as it stood at its opening');
    await w.end('C1', 'r1');
    w.writeSettings({ check_minutes: 15, close_minutes: 33, overdue_minutes: 43 });
    await w.start('C2', 'r2');                      // at 13 minutes
    await w.at(SECOND.thinkMs + SECOND.thinkMs - 1);
    none(w.drain('C2'), 'run 2, at 13 + 13 minutes less 1 ms: the marks of the run before it');
    await w.at(SECOND.thinkMs + THIRD.thinkMs - 1);
    none(w.drain('C2'), 'run 2, 1 ms before 13 + 15 minutes');
    await w.at(SECOND.thinkMs + THIRD.thinkMs);
    assert.deepEqual(w.drain('C2').map((m) => m.kind), ['think'], 'run 2 at the think mark of the file as it stood at its opening');
  }, { settings: FILE_MARKS });
});

test('F11 overrides keep their reading over the file: a run under the overridden parent has the override\'s marks, one under another parent has the file\'s', async () => {
  const FILE = minutesToMs(13, 31, 41);
  await withWorld({ overrides: [{ parentSession: 'P-over', ...OTHER_MARKS }] }, async (w) => {
    w.agent('P-over'); w.agent('P-plain'); w.agent('Co', { parent: 'P-over' }); w.agent('Cp', { parent: 'P-plain' });
    await w.start('Co', 'r1'); await w.start('Cp', 'r2');
    await w.at(OTHER_MARKS.thinkMs);                // 11 minutes
    assert.deepEqual(w.drain('Co').map((m) => m.kind), ['think'], 'overridden child at the override think mark');
    none(w.drain('Cp'), 'plain child at 11 minutes');
    await w.at(FILE.thinkMs);                       // 13 minutes
    none(w.drain('Co'), 'overridden child at the file\'s think mark');
    assert.deepEqual(w.drain('Cp').map((m) => m.kind), ['think'], 'plain child at the file\'s think mark');
    await w.at(OTHER_MARKS.overdueMs);              // 37 minutes
    assert.deepEqual(w.drain('P-over').map((m) => m.kind), ['overdue'], 'overridden parent at the override overdue mark');
    none(w.drain('P-plain'), 'plain parent at 37 minutes');
    await w.at(FILE.overdueMs);                     // 41 minutes
    assert.deepEqual(w.drain('P-plain').map((m) => m.kind), ['overdue'], 'plain parent at the file\'s overdue mark');
  }, { settings: { check_minutes: 13, close_minutes: 31, overdue_minutes: 41 } });
});

test('F12 the start notice carries the file\'s think and close marks (11 and 29), word for word', async () => {
  await withWorld({ startNotice: true }, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    const m = only(w.drain(CHILD_ID), 'child at its start with startNotice: true');
    assert.equal(m.text, fillToday(DSH_TODAY.START_NOTICE_TEXT, { think: '11', close: '29' }));
  }, { settings: FILE_MARKS });
});

test('F13 the messages carry the file\'s marks as `fmtMin` writes them: "0.25", "1.25", "1.75" minutes in the think and overdue texts, word for word', async () => {
  await withWorld({}, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    await w.at(15000);
    assert.equal(only(w.drain(CHILD_ID), 'child at 15 s').text, fillToday(DSH_TODAY.THINK_TEXT, { think: '0.25', close: '1.25', parent: PARENT_ID }));
    await w.at(105000);
    const m = only(w.drain(PARENT_ID), 'parent at 105 s');
    assert.equal(m.text, fillToday(DSH_TODAY.OVERDUE_TEXT, { overdue: '1.75', child: CHILD_ID }));
  }, { settings: { check_minutes: '0.25', close_minutes: '1.25', overdue_minutes: '1.75' } });
});

// A row that holds marks gets the warn line of the settings design (3), last row: "the timer's log gets one warn line". The log is the
// logger's `warn` and the file `timer.log`; the line is found in either, once in each at most, with the words of the table.
const WARN_LINE = 'the subagent-timer row\'s thinkMs, closeMs and overdueMs are no longer read: set check_minutes, close_minutes and overdue_minutes in %USERPROFILE%\\.agent-swarm\\settings.json (TUNING.md)';
const warnPlaces = (w) => ({
  logger: w.warns.filter((line) => line.includes(WARN_LINE)).length,
  file: w.logText().split(/\r?\n/).filter((line) => line.includes(WARN_LINE)).length,
});
const assertWarned = (w, what) => {
  const places = warnPlaces(w);
  assert.ok(places.logger + places.file >= 1, `${what}: the line is in neither the logger's warn calls ${JSON.stringify(w.warns)} nor timer.log ${JSON.stringify(w.logText())}`);
  assert.ok(places.logger <= 1 && places.file <= 1, `${what}: "one warn line", found ${JSON.stringify(places)}`);
};

for (const [name, row] of [
  ['thinkMs alone', { thinkMs: 17 * MIN }],
  ['closeMs alone', { closeMs: 43 * MIN }],
  ['overdueMs alone', { overdueMs: 59 * MIN }],
  ['the three', { ...MARKS }],
]) {
  test(`F14 a row that holds marks (${name}) gets the warn line, word for word, once, after a run opened`, async () => {
    await withWorld(row, async (w) => {
      w.agent('P'); w.agent('C', { parent: 'P' });
      await w.start('C', 'r1');
      assertWarned(w, `row with ${name}`);
    }, { settings: FILE_MARKS });
  });
}

test('F15 a row that holds marks and no settings file: the warn line, and the defaults act', async () => {
  await withWorld({ ...MARKS }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    assertWarned(w, 'row with marks and no file');
    await w.at(DEFAULT_MS.thinkMs - 1);
    none(w.drain('C'), 'child 1 ms before the default think mark');
    await w.at(DEFAULT_MS.thinkMs);
    assert.deepEqual(w.drain('C').map((m) => m.kind), ['think'], 'child at the default think mark');
  }, { settings: null });
});

test('F16 a row with no mark (startNotice and overrides only) gets no warn line; control: the same lookup finds it with one mark in the row', async () => {
  await withWorld({ thinkMs: 17 * MIN }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    assertWarned(w, 'control, a row with thinkMs');
  }, { settings: FILE_MARKS });
  await withWorld({ startNotice: true, overrides: [{ parentSession: 'P-over', ...OTHER_MARKS }] }, async (w) => {
    w.agent('P'); w.agent('C', { parent: 'P' });
    await w.start('C', 'r1');
    await w.at(FILE_MS.overdueMs);
    assert.deepEqual(warnPlaces(w), { logger: 0, file: 0 }, `the row holds no mark: ${JSON.stringify(w.warns)}`);
  }, { settings: FILE_MARKS });
});

// ---------------------------------------------------------------------------------------------------------------------
// Copies of the timer built in a temp folder (ruling A2, the fix round). The timer imports `../scripts/hook-texts.mjs` and
// `../scripts/settings.mjs`, so a copy lies in `<dir>\cordis\` with `<dir>\scripts\hook-texts.mjs` and `<dir>\scripts\settings.mjs`
// beside it. The timer file is the one this run tests (TIMER_PATH); the two files beside it re-export the files of the repository
// (the folder `..\scripts\` of TIMER_PATH) with every name they have, and a case replaces one name where its input needs it:
// `readSettings` by a throw (A1), `DSH` by other words (clause #2 of the HA table).
// ---------------------------------------------------------------------------------------------------------------------
const REAL_SCRIPTS = join(dirname(TIMER_PATH), '..', 'scripts');
const REAL_HOOK_TEXTS_URL = pathToFileURL(join(REAL_SCRIPTS, 'hook-texts.mjs')).href;
const REAL_SETTINGS_URL = pathToFileURL(join(REAL_SCRIPTS, 'settings.mjs')).href;
const realTexts = await import(REAL_HOOK_TEXTS_URL);
const realReader = await import(REAL_SETTINGS_URL);

// Section R of the fix round: a run of the reader reads its places from temp folders, and the variables of this PC it could read are
// removed (`DSH_*`, `CLAUDE*`, `AGENT_SWARM*`, `PLAN_FILE*`). The world of a case then sets `AGENT_SWARM_SETTINGS` to its own file.
async function withCleanEnv(body) {
  const saved = { ...process.env };
  const home = mkdtempSync(join(tmpdir(), 'subagent-timer-home-'));
  for (const name of Object.keys(process.env)) if (/^(DSH_|CLAUDE|AGENT_SWARM|PLAN_FILE)/i.test(name)) delete process.env[name];
  Object.assign(process.env, {
    USERPROFILE: home, HOME: home, CLAUDE_PLUGIN_ROOT: join(home, 'plugin-root'), CLAUDE_PLUGIN_DATA: join(home, 'plugin-data'),
    CLAUDE_CONFIG_DIR: join(home, 'claude-config'), PLAN_FILE_STATE_DIR: join(home, 'state'),
  });
  try {
    return await body(home);
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    rmSync(home, { recursive: true, force: true });
  }
}

const reexport = (url) => `export * from ${JSON.stringify(url)};\n`;
// `hookTexts` and `settings`: the source of the copy's two files; a file left out re-exports the repository's file as it stands.
async function loadCopy({ hookTexts, settings } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'subagent-timer-copy-'));
  mkdirSync(join(dir, 'cordis'));
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(TIMER_PATH, join(dir, 'cordis', 'subagent-timer.mjs'));
  writeFileSync(join(dir, 'scripts', 'hook-texts.mjs'), hookTexts ?? reexport(REAL_HOOK_TEXTS_URL));
  writeFileSync(join(dir, 'scripts', 'settings.mjs'), settings ?? reexport(REAL_SETTINGS_URL));
  const loaded = await import(pathToFileURL(join(dir, 'cordis', 'subagent-timer.mjs')).href);
  return { module: loaded, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

// What the real reader gives for a settings file, called as the timer calls it (harness 'dsh', the file named by AGENT_SWARM_SETTINGS),
// with the env of the case's temp folders.
const readerOn = (file, home) => realReader.readSettings({ harness: 'dsh', env: { AGENT_SWARM_SETTINGS: file, USERPROFILE: home, HOME: home } });

// ---------------------------------------------------------------------------------------------------------------------
// A reader that throws (ruling A1; the marks notes OQ7, pick b). A throw of `readSettings({ harness: 'dsh' })` is caught in the timer:
// that run gets the default marks (30, 60, 70 minutes), and the timer writes one warn line that names the error. The form's rule for
// a problem is that the defaults act (the settings design (3)), and a run with no clock loses the overdue message its caller waits for.
// The copy's `settings.mjs` re-exports every name of the real file (`DEFAULTS`, `KEYS`, `ccFilePath`) and replaces `readSettings` by
// a function that throws while the global named below is set, and reads the real file otherwise.
// ---------------------------------------------------------------------------------------------------------------------
const THROW_SWITCH = '__subagentTimerTestReaderThrows';
const READER_ERROR = 'the reader exploded, probe 5d2c';
const THROWING_SETTINGS = `import { readSettings as realReadSettings } from ${JSON.stringify(REAL_SETTINGS_URL)};
${reexport(REAL_SETTINGS_URL)}export function readSettings(...args) {
  if (globalThis.${THROW_SWITCH}) throw new Error(globalThis.${THROW_SWITCH});
  return realReadSettings(...args);
}
`;
const linesWith = (text, needle) => text.split(/\r?\n/).filter((line) => line.includes(needle));

test('A1a a throw of readSettings: the run gets the default marks (30, 60, 70 minutes, the three the reader gives with no settings file, not the row\'s 17, 43, 59), its start notice says 30 and 60, and the timer writes one warn line that names the error', async () => {
  await withCleanEnv(async (home) => {
    const copy = await loadCopy({ settings: THROWING_SETTINGS });
    globalThis[THROW_SWITCH] = READER_ERROR;
    try {
      await withWorld({ ...MARKS, startNotice: true }, async (w) => {
        const noFile = readerOn(join(w.dataDir, 'no-such-settings.json'), home).marks;
        assert.deepEqual(noFile, DEFAULT_MS, 'the reader with no settings file gives 30, 60, 70 minutes');
        w.agent('P'); w.agent('C', { parent: 'P' });
        await w.start('C', 'r1');
        const atStart = w.drain('C');
        const schedule = [];
        for (const step of stepsOf(noFile)) {
          await w.at(step);
          schedule.push([step, w.drain('C').map((m) => m.kind), w.drain('P').map((m) => m.kind)]);
        }
        assert.deepEqual(schedule, scheduleOfMarks(noFile), 'the run after a throw of the reader acts on the three default marks: think at 30, close at 60, the parent told at 70 minutes');
        assert.equal(only(atStart, 'child at its start').text, fillToday(DSH_TODAY.START_NOTICE_TEXT, { think: '30', close: '60' }));
        const inLogger = linesWith(w.warns.join('\n'), READER_ERROR).length;
        const inFile = linesWith(w.logText(), READER_ERROR).length;
        assert.ok(inLogger + inFile >= 1, `no warn line names the error: logger ${JSON.stringify(w.warns)}, timer.log ${JSON.stringify(w.logText())}`);
        assert.ok(inLogger <= 1 && inFile <= 1, `"one warn line": the error is named ${inLogger} times in the logger and ${inFile} times in timer.log`);
      }, { settings: FILE_MARKS, timerModule: copy.module });
    } finally {
      delete globalThis[THROW_SWITCH];
      copy.remove();
    }
  });
});

test('A1b a throw is that run\'s: the run that opens after it reads the reader again (file 11, 29, 37 minutes), the run that met the throw keeps the defaults (30, 60, 70)', async () => {
  await withCleanEnv(async () => {
    const copy = await loadCopy({ settings: THROWING_SETTINGS });
    try {
      await withWorld({}, async (w) => {
        w.agent('P'); w.agent('C1', { parent: 'P' }); w.agent('C2', { parent: 'P' });
        globalThis[THROW_SWITCH] = READER_ERROR;
        await w.start('C1', 'r1');
        delete globalThis[THROW_SWITCH];
        await w.start('C2', 'r2');
        const kinds = (id) => w.drain(id).map((m) => m.kind);
        const seen = [];
        for (const [step, label] of [
          [FILE_MS.thinkMs, 'the file\'s think mark (11 minutes)'], [FILE_MS.closeMs, 'the file\'s close mark (29)'], [DEFAULT_MS.thinkMs, 'the default think mark (30)'],
          [FILE_MS.overdueMs, 'the file\'s overdue mark (37)'], [DEFAULT_MS.closeMs, 'the default close mark (60)'], [DEFAULT_MS.overdueMs, 'the default overdue mark (70)'],
        ]) {
          await w.at(step);
          seen.push([label, { C1: kinds('C1'), C2: kinds('C2'), P: kinds('P') }]);
        }
        assert.deepEqual(seen, [
          ['the file\'s think mark (11 minutes)', { C1: [], C2: ['think'], P: [] }],
          ['the file\'s close mark (29)', { C1: [], C2: ['close'], P: [] }],
          ['the default think mark (30)', { C1: ['think'], C2: [], P: [] }],
          ['the file\'s overdue mark (37)', { C1: [], C2: [], P: ['overdue'] }],
          ['the default close mark (60)', { C1: ['close'], C2: [], P: [] }],
          ['the default overdue mark (70)', { C1: [], C2: [], P: ['overdue'] }],
        ]);
      }, { settings: FILE_MARKS, timerModule: copy.module });
    } finally {
      delete globalThis[THROW_SWITCH];
      copy.remove();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The reader's problem line in the timer's log (the marks notes OQ4, pick a, kept as built: the fix round, "The other items classed
// `open` ... stand as built"; the settings design (3), `<what>` is "the same in each place it goes", and "the problems reach the user ...
// in the print and the timer's log in DSH"). A problem of the three mark keys or of the file itself (`settings.json`) puts its `<what>`
// text in `timer.log`, beside the run's lines; a problem of a model, an effort or an unknown key does not: the timer acts on the marks.
// The expected text is the reader's own, got by calling it on the world's file with the env the case set: a problem of the reader
// is `{ key, line, ... }`, its `line` is `<what>. Fix: <fix>`, and the `<what>` before ". Fix: " is the text the places share.
const whatOf = (problem) => {
  const cut = problem.line.lastIndexOf('. Fix: ');
  assert.ok(cut > 0, `the problem line has no ". Fix: ": ${JSON.stringify(problem)}`);
  return problem.line.slice(0, cut);
};
// ---------------------------------------------------------------------------------------------------------------------
for (const [name, key, content] of [
  ['a mark that is no number (close_minutes "ten")', 'close_minutes', { check_minutes: 10, close_minutes: 'ten', overdue_minutes: 100 }],
  ['marks that do not increase (40, 30, 100)', 'check_minutes', { check_minutes: 40, close_minutes: 30, overdue_minutes: 100 }],
  ['overdue_minutes past the bound of the DSH timer (40000)', 'overdue_minutes', { overdue_minutes: 40000 }],
  ['a settings file that is not JSON', 'settings.json', '{ check_minutes: 11,'],
]) {
  test(`P1 the reader's problem line is in timer.log: ${name}, its text as the reader gives it`, async () => {
    await withCleanEnv(async (home) => {
      await withWorld({}, async (w) => {
        w.agent('P'); w.agent('C', { parent: 'P' });
        await w.start('C', 'r1');
        const mine = readerOn(w.settingsFile, home).problems.filter((p) => p.key === key);
        assert.equal(mine.length, 1, `the input holds one problem of the key ${key}: ${JSON.stringify(mine)}`);
        assert.ok(w.logText().includes(whatOf(mine[0])), `timer.log lacks the problem text ${JSON.stringify(whatOf(mine[0]))}; it reads ${JSON.stringify(w.logText())}`);
      }, { settings: content });
    });
  });
}

test('P2 a problem of a model, an effort or an unknown key is not in the timer\'s log (OQ4 pick a, kept as built); control: the mark problem of the same file is', async () => {
  await withCleanEnv(async (home) => {
    const file = { lead_model: 'gpt-4', helper_effort: 'huge', lead_modle: 'opus', check_minutes: 10, close_minutes: 'ten', overdue_minutes: 100 };
    await withWorld({}, async (w) => {
      w.agent('P'); w.agent('C', { parent: 'P' });
      await w.start('C', 'r1');
      const problems = readerOn(w.settingsFile, home).problems;
      assert.deepEqual(problems.map((p) => p.key).sort(), ['close_minutes', 'helper_effort', 'lead_modle', 'lead_model'].sort(), 'the input holds the four problems the case means');
      const everywhere = `${w.logText()}\n${w.warns.join('\n')}`;
      for (const p of problems) {
        if (p.key === 'close_minutes') assert.ok(w.logText().includes(whatOf(p)), `control: timer.log lacks the mark problem ${JSON.stringify(whatOf(p))}; it reads ${JSON.stringify(w.logText())}`);
        else assert.ok(!everywhere.includes(whatOf(p)), `the timer's log holds the problem of ${p.key}: ${JSON.stringify(whatOf(p))}`);
      }
    }, { settings: file });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The texts come from hook-texts.mjs (clause #2 of the HA table, "lines 41 and 53-84 become the import", the hooks design).
// W1 to W7 hold the words the timer sends against the words of 49b33be, and a timer that keeps its own copy of the texts passes them
// too: the copy is those words. So a case loads the timer on a copy of `hook-texts.mjs` whose `DSH` has one text changed (a marker word
// at its start), and holds the seven messages a run gets, W1 to W7's scenes, against the changed words: a text of the timer's own
// stays the old words and its message fails. A text that holds another (CLOSE_TEXT holds CLOSE_BELOW_SENTENCE; OVERDUE_TEXT holds
// CALL_SENTENCE and SEND_SENTENCE) is changed in both places, so that the timer's own substitutions still find their sentences.
// `fill` and `fmtMin` are the other names of lines 41 and 53-84 the timer imports; their copy counts how often the timer calls them.
// ---------------------------------------------------------------------------------------------------------------------
const GRAND_IDS = ['grand-first-51aa', 'grand-second-72bb'];
const ALL_DSH_KEYS = Object.keys(realTexts.DSH);

function changedDsh(key) {
  const marker = `SWAP-${key}-3b9e`;
  const old = realTexts.DSH[key];
  const at = old.startsWith('<system-reminder>\n') ? '<system-reminder>\n'.length : old.length - old.trimStart().length;
  const changed = `${old.slice(0, at)}${marker} ${old.slice(at)}`;
  const dsh = { ...realTexts.DSH, [key]: changed };
  for (const other of ALL_DSH_KEYS) if (other !== key && realTexts.DSH[other].includes(old)) dsh[other] = realTexts.DSH[other].replace(old, () => changed);
  return { dsh, marker };
}
const hookTextsWith = (dsh) => `${reexport(REAL_HOOK_TEXTS_URL)}export const DSH = Object.freeze(${JSON.stringify(dsh)});\n`;

// The scenes of W1 to W7, on the timer module `loaded`: the message each gets.
async function dshMessagesOf(loaded) {
  const got = {};
  await withWorld({ ...MARKS, startNotice: true }, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(CHILD_ID, 'r1');
    got.startNotice = only(w.drain(CHILD_ID), 'child at its start').text;
    await w.at(MARKS.thinkMs);
    got.think = only(w.drain(CHILD_ID), 'child at thinkMs').text;
    await w.at(MARKS.closeMs);
    got.close = only(w.drain(CHILD_ID), 'child at closeMs').text;
    await w.at(MARKS.overdueMs);
    got.overdue = only(w.drain(PARENT_ID), 'parent at overdueMs').text;
  }, { timerModule: loaded });
  await withWorld(MARKS, async (w) => {
    w.agent(PARENT_ID); w.agent(CHILD_ID, { parent: PARENT_ID });
    for (const id of GRAND_IDS) w.agent(id, { parent: CHILD_ID });
    await w.start(CHILD_ID, 'r1');
    await w.start(GRAND_IDS[0], 'rg1'); await w.start(GRAND_IDS[1], 'rg2');
    await w.at(MARKS.thinkMs);
    w.drain(CHILD_ID);
    await w.at(MARKS.closeMs);
    got.closeBelow = only(w.drain(CHILD_ID), 'child at closeMs, runs below it').text;
    await w.at(MARKS.overdueMs);
    got.overdueBelow = only(w.drain(PARENT_ID), 'parent at overdueMs, runs below the child').text;
  }, { timerModule: loaded });
  await withWorld(MARKS, async (w) => {
    w.agent('top-level-0e11'); w.agent(PARENT_ID, { parent: 'top-level-0e11' }); w.agent(CHILD_ID, { parent: PARENT_ID });
    await w.start(PARENT_ID, 'rp');
    await w.start(CHILD_ID, 'r1');
    await w.at(MARKS.closeMs);
    w.drain(PARENT_ID);
    await w.at(MARKS.overdueMs);
    got.overdueClosed = only(w.drain(PARENT_ID).filter((m) => m.text.includes('has run')), 'overdue message of the parent whose own run was closed').text;
  }, { timerModule: loaded });
  return got;
}

// The messages W1 to W7 expect, from the texts `S` (an object of the nine keys of DSH).
function expectedDshMessages(S) {
  const below = GRAND_IDS.join(', ');
  return {
    startNotice: fillToday(S.START_NOTICE_TEXT, { think: WORDS.think, close: WORDS.close }),
    think: fillToday(S.THINK_TEXT, { think: WORDS.think, close: WORDS.close, parent: PARENT_ID }),
    close: fillToday(S.CLOSE_TEXT.replace(S.CLOSE_BELOW_SENTENCE, ''), { close: WORDS.close, parent: PARENT_ID }),
    overdue: fillToday(S.OVERDUE_TEXT, { overdue: WORDS.overdue, child: CHILD_ID }),
    closeBelow: fillToday(S.CLOSE_TEXT, { close: WORDS.close, parent: PARENT_ID, below }),
    overdueBelow: fillToday(S.OVERDUE_TEXT.replace(S.CALL_SENTENCE, () => S.BELOW_SENTENCE), { overdue: WORDS.overdue, child: CHILD_ID, below }),
    overdueClosed: fillToday(S.OVERDUE_TEXT.replace(S.SEND_SENTENCE, () => S.CLOSED_SEND_SENTENCE), { overdue: WORDS.overdue, child: CHILD_ID }),
  };
}
function assertMessages(got, expected, what) {
  const differ = Object.keys(expected).filter((k) => got[k] !== expected[k]);
  assert.deepEqual(differ, [], `${what}: the message of ${differ.join(', ')} is not the words of hook-texts.mjs. It reads ${JSON.stringify(differ.map((k) => [k, got[k]]))}`);
}

test('C2-0 control: the timer on a copy whose hook-texts.mjs holds the repository\'s words sends the seven messages of W1 to W7 (the copy mechanism changes nothing)', async () => {
  await withCleanEnv(async () => {
    const copy = await loadCopy();
    try {
      assertMessages(await dshMessagesOf(copy.module), expectedDshMessages(realTexts.DSH), 'copy with the real texts');
    } finally { copy.remove(); }
  });
});

for (const key of ALL_DSH_KEYS) {
  test(`C2 ${key}: with that text of hook-texts.mjs changed, the messages of W1 to W7 carry the changed words (a timer that holds its own copy of ${key} sends the old ones)`, async () => {
    await withCleanEnv(async () => {
      const { dsh, marker } = changedDsh(key);
      const expected = expectedDshMessages(dsh);
      assert.ok(Object.values(expected).some((text) => text.includes(marker)), `the change of ${key} reaches none of the seven messages the case holds`);
      const copy = await loadCopy({ hookTexts: hookTextsWith(dsh) });
      try {
        assertMessages(await dshMessagesOf(copy.module), expected, `${key} changed`);
      } finally { copy.remove(); }
    });
  });
}

const CALLS = '__subagentTimerTestImportCalls';
for (const name of ['fill', 'fmtMin']) {
  test(`C2 ${name}: the timer calls the ${name} it imports from hook-texts.mjs (a timer that holds its own copy of ${name} never calls it)`, async () => {
    await withCleanEnv(async () => {
      globalThis[CALLS] = 0;
      const counting = `import * as real from ${JSON.stringify(REAL_HOOK_TEXTS_URL)};\n${reexport(REAL_HOOK_TEXTS_URL)}export const ${name} = (...args) => { globalThis.${CALLS}++; return real.${name}(...args); };\n`;
      const copy = await loadCopy({ hookTexts: counting });
      try {
        assertMessages(await dshMessagesOf(copy.module), expectedDshMessages(realTexts.DSH), `${name} counted`);
        assert.ok(globalThis[CALLS] >= 1, `the timer called the imported ${name} ${globalThis[CALLS]} times in seven messages`);
      } finally { delete globalThis[CALLS]; copy.remove(); }
    });
  });
}
