// plan-lib.mjs - the logic of the plan hooks, as exported functions with no code that runs at import. Four entry
// files call it: plan-file.mjs (UserPromptSubmit), plan-dispatch.mjs (PreToolUse on `subagent`), plan-write.mjs
// (PostToolUse on `write` and `edit`) and the command plan-make.mjs (a session makes its own plan); cc-hook.mjs calls reloadPlan
// (read only) for its `reload` route, the text after a compaction of main. Spec:
// the spec of the plan hooks and its later designs, which are not in this repository.
//
// What it is for: a session the human talks to (id `session-<uuid>`), and a subagent that made its own plan with
// plan-make.mjs, keeps a plan `<cwd>\plan\<id8>\PLAN.md` and, beside it, a spec file `SPEC-<id>.md` per step; the session
// writes the spec files itself. The hooks act for a session in the folder it works in (`cwd` of the payload), and no file
// put in that folder is read to decide: they act for a session the human talks to, and for a subagent session when its
// plan folder exists. The plan of a session the human talks to is made at its first message (hook A), as the package
// does; a subagent makes its own with plan-make.mjs (a lead and a designer keep a plan).
//   Hook A, at a message: cleans up the plan folders of other sessions that were not written in for 24 hours (in a folder
//     that has `plan\`), makes the plan of a session the human talks to when it has no plan, and prints what the model
//     should know about the plan and the spec files beside it (the lines not filled in per file, how many items the check
//     of a write finds per file, steps held for review; line 1 names the later plan when a file PLAN-LATER.md stands
//     beside the plan; for the main session of Claude Code, after those lines, a reminder when he has typed 5 messages
//     since the plan or a spec last changed, counted by dump-transcript.cjs --human over the payload's transcript);
//     for a session the human talks to whose plan file was removed
//     after it was made in this folder, a line that says so, and no new plan.
//   Hook B, at a `subagent` call: makes the plan of a session the human talks to when it has no plan; refuses the call
//     while the Steps table of the plan has no filled row (R1), and while a step that sends out two or more sessions has no
//     review by a reviewer (R2).
//   Hook C, after a write of PLAN.md, SPEC-<id>.md, step-*.md or PLAN-LATER.md: prints the items of the checks K1 to K15 and P4 that the
//     file on disk has (writeItems), at a write as long as the item stands. K1 a date or a time in a line, K2 a heading that
//     is not a field, K3 a table that is not the template's, K4 a table cell over 200 chars, K5 a State cell that is not a
//     state, K6 a spec file and a plan row that name different steps (and a plan block with no row), K7 a requirement with
//     no message of his and no (mine), K8 an id gone since the last write, K9 a size over the bound, K10 a requirement no
//     method meets, K11 a step in work of the plan whose block has no `Path:` line, K12 a requirement with no `because`,
//     K13 a rule of the plan with no `because`, K14 a Steps row whose Reason changed and whose Step did not since the last write,
//     K15 a filled Steps row with no Reason, P4 a Who cell that stands for several sessions. K8 compares the ids with the last
//     `ids` record of the file in the session's state file; K14 compares the rows (planStepRows) with the last `rows` record of the file.
//     The later plan, PLAN-LATER.md, holds the work whose turn has not come and reads K9 alone, with a text of its own.
// A hook that meets an error prints no byte, writes one line to errors.log and exits 0: the message and the call go
// through. Output: Claude Code's JSON on stdout, exit 0 (a deny at UserPromptSubmit would drop the human's message).
// Two harnesses read what these print: DSH, and Claude Code by the front script cc-hook.mjs, whose translate adds `harness:
// 'claude-code'` to the payload (spec R3, R8). The texts that name a tool or a way of DSH (hook A's line of a held step, hook B's
// R2, and the two lines of err of the command plan-make.mjs) have a form for each; a payload with no such field gets DSH's, as ever.
// The command gets no payload: it takes Claude Code's form when DSH_SESSION_ID is not set and CLAUDECODE is `1`.
// State: one JSON-lines file per session under <user home>\.agent-swarm\state\, outside the skill's folder
// (PLAN_FILE_STATE_DIR moves it for the tests); the clock
// is PLAN_FILE_NOW (an ISO time) when set, for the tests. PLAN_FILE_CLOCK=node makes the local time node's own, with no
// powershell.exe start, for the tests that do not check Windows's time.
// Local time: shown as `yyyy-mm-dd hh:mm` and equal to `Get-Date -Format "yyyy-MM-dd HH:mm"`. Node's own local time
// is not used on Windows: its bundled tz data (ICU) can hold a rule for the PC's zone that Windows does not
// hold yet (a zone that dropped daylight time), so node can show the local time one hour
// late. Windows is asked (powershell.exe, 3 seconds) when a `made` record is written: the text
// goes into the record's field `local`, and the line that shows the time of a record prints that field. A run that
// writes no record starts no second process. Where powershell.exe fails or runs past its 3 seconds, the text written
// is node's time followed by ` (clock of node)`, with a line in errors.log.
// The plan folder is `<home>\plan\<id8>`: `<home>` is the run's `cwd`, unless the session moved and its plan did not.
import {
  readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, readdirSync, rmSync, statSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
export const TEMPLATE_FILE = join(HERE, 'plan-template.md');
export const SPEC_TEMPLATE_FILE = join(HERE, 'spec-template.md');
export const MAKE_FILE = join(HERE, 'plan-make.mjs');
export const stateDir = () => process.env.PLAN_FILE_STATE_DIR || join(homedir(), '.agent-swarm', 'state');
const DAY_MS = 24 * 60 * 60 * 1000;
const GITIGNORE_NAME = '.gitignore';
const GITIGNORE_TEXT = '*\n';
const POWERSHELL_MS = 3000;
const CLOCK_OF_NODE = ' (clock of node)';
// `session-<uuid>` is a session the human talks to; a bare uuid is a subagent (fact 1).
const SESSION_RE = /^(session-)?([0-9a-f]{8})/;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const fileHash = (file) => sha256(readFileSync(file));
const textHash = (text) => sha256(Buffer.from(text, 'utf8'));
const safeName = (id) => String(id).replace(/[^\w.-]/g, '_');

// ---- errors, input, output -----------------------------------------------------------------------------------------

const notes = [];
/** Lines a hook run wants in errors.log although it still answers (a fallback it took). */
export const takeNotes = () => notes.splice(0);

export function logError(hook, sessionId, message) {
  try {
    mkdirSync(stateDir(), { recursive: true });
    let at;
    try { at = now().toISOString(); } catch { at = new Date().toISOString(); }
    const text = String(message).replace(/\s*\r?\n\s*/g, ' ');
    appendFileSync(join(stateDir(), 'errors.log'), `${at} ${hook} ${sessionId || '-'} ${text}\n`);
  } catch { /* a failed write of errors.log is passed over */ }
}

/** The payload from stdin, BOM stripped (Windows PowerShell 5.1 prepends one). Throws when it is no JSON object. */
export function readPayload() {
  const raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, '');
  if (raw.trim() === '') return {};
  const payload = JSON.parse(raw);
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('the payload is not a JSON object');
  }
  return payload;
}

/** Runs `answer(payload)`, prints its string (when it gives one) and exits 0; an error prints no byte and is logged. */
export function runHook(name, answer) {
  let sessionId = '';
  let out = null;
  try {
    const input = readPayload();
    if (typeof input.session_id === 'string') sessionId = input.session_id;
    out = answer(input);
  } catch (e) {
    out = null;
    logError(name, sessionId, `${e?.message ?? e}${e?.code ? ` (${e.code})` : ''}`);
  }
  for (const n of takeNotes()) logError(name, sessionId, n);
  if (out) { try { process.stdout.write(out); } catch { /* the pipe is closed */ } }
  process.exitCode = 0;
}

const answerA = (text) => JSON.stringify({
  hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text },
});
const deny = (reason) => JSON.stringify({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
});

/**
 * Whether a payload is Claude Code's: its field `harness` is `claude-code` (cc-hook.mjs, translate, sets it). A payload with no such
 * field, or with another value, is DSH's. A Claude Code payload gets the texts of hooks A and B in Claude Code's words (the dispatch
 * tool is the `Agent` call, the type a reviewer is called by is its `subagent_type`); a DSH payload gets the texts of DSH, as they were.
 */
const isClaudeCode = (input) => input.harness === 'claude-code';
/** The `subagent_type` of the reviewer's agent file (the plugin's agent of the type reviewer), the way a Claude Code call names a reviewer. */
const CC_REVIEWER_TYPE = 'agent-swarm:agent-swarm-reviewer';

// ---- time ----------------------------------------------------------------------------------------------------------

/** "Now": the ISO time in PLAN_FILE_NOW when set, else the clock. */
export function now() {
  const e = process.env.PLAN_FILE_NOW;
  if (e) {
    const d = new Date(e);
    if (Number.isNaN(d.getTime())) throw new Error(`PLAN_FILE_NOW is not a time: ${e}`);
    return d;
  }
  return new Date();
}

const p2 = (n) => String(n).padStart(2, '0');
/** Node's own local time (not Windows's: see the header). */
const nodeLocal = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;

let starts = 0;
/** How many times this process started powershell.exe (for the test that a run with no new record starts no process). */
export const powershellStarts = () => starts;

/**
 * Local time `yyyy-mm-dd hh:mm` of each Date, as Windows shows it (Get-Date); one powershell.exe call for the list, which
 * gets 3 seconds. When it fails or runs past them, the text is node's time followed by ` (clock of node)`, and a line
 * goes to errors.log (section 9).
 */
export function localTimes(dates) {
  if (dates.length === 0) return [];
  if (process.platform !== 'win32' || process.env.PLAN_FILE_CLOCK === 'node') return dates.map(nodeLocal);
  starts++;
  const ms = dates.map((d) => Math.trunc(d.getTime()));
  const script = `$ErrorActionPreference = 'Stop'; foreach ($ms in @(${ms.join(',')})) { `
    + "[DateTimeOffset]::FromUnixTimeMilliseconds([long]$ms).LocalDateTime.ToString('yyyy-MM-dd HH:mm') }";
  const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const r = spawnSync(existsSync(exe) ? exe : 'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', timeout: POWERSHELL_MS, windowsHide: true });
  const out = (r.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (r.status === 0 && out.length === dates.length && out.every((s) => /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s))) return out;
  notes.push(`the local time could not be read from Windows (${r.error?.message ?? `status ${r.status}`}); node's time is written, marked (clock of node)`);
  return dates.map((d) => `${nodeLocal(d)}${CLOCK_OF_NODE}`);
}

// ---- when a hook acts ----------------------------------------------------------------------------------------------

/**
 * The session of a payload when a hook acts on it, else null: a session the human talks to (`human`, id `session-<uuid>`)
 * in the folder `cwd` of the payload, and a subagent (bare uuid) when its plan folder exists; a payload with no session id
 * of that form, no `cwd`, or (hook B, hook C) another tool is not acted on. `subagentCall` is hook B, `writeCall` hook C
 * (a `write` or `edit` tool). No file in `cwd` is read to decide.
 */
export function actContext(input, { subagentCall = false, writeCall = false } = {}) {
  const sessionId = typeof input.session_id === 'string' ? input.session_id : '';
  const m = SESSION_RE.exec(sessionId);
  if (!m) return null;
  if (subagentCall && !String(input.tool_name ?? '').startsWith('subagent')) return null;
  if (writeCall && !/^(write|edit)$/i.test(String(input.tool_name ?? ''))) return null;
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  if (cwd === '') return null;
  const ctx = sessionPaths(sessionId, cwd, homeOf(sessionId, m[2], cwd));
  if (!ctx.human && !isDir(ctx.planDir)) return null;
  return ctx;
}

/**
 * `<home>` of a session (section 2): the folder `<cwd>`, except when the last of its `made` and `cleaned` records is a
 * `made` whose `cwd` is another folder and the `PLAN.md` made there still exists: the session moved, its plan did not.
 */
function homeOf(sessionId, id8, cwd) {
  const last = lastMadeOrCleaned(readRecords(sessionId));
  if (last?.event === 'made' && typeof last.cwd === 'string' && last.cwd !== '' && normDir(last.cwd) !== normDir(cwd)
    && existsSync(join(last.cwd, 'plan', id8, 'PLAN.md'))) return last.cwd;
  return cwd;
}

/**
 * The paths of a session, from its id, the folder a run works in (`cwd`, where the clean up goes over `plan`) and the
 * folder of its plan (`home`, `cwd` when not told).
 */
export function sessionPaths(sessionId, cwd, home = cwd) {
  const m = SESSION_RE.exec(sessionId);
  if (!m) return null;
  const id8 = m[2];
  const planDir = join(home, 'plan', id8);
  return {
    sessionId, id8, human: m[1] !== undefined, cwd, home, planDir, planFile: join(planDir, 'PLAN.md'),
  };
}

function isDir(path) {
  try { return statSync(path).isDirectory(); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false; throw e; }
}

// ---- state ---------------------------------------------------------------------------------------------------------

const stateFileOf = (sessionId) => join(stateDir(), `${safeName(sessionId)}.jsonl`);

function readRecordsFile(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    // A line cut short by a killed process is skipped.
    try { const r = JSON.parse(line); return r !== null && typeof r === 'object' ? [r] : []; } catch { return []; }
  });
}

function appendRecordFile(file, record) {
  mkdirSync(dirname(file), { recursive: true });
  // A file that does not end with a line end (a run that was killed) gets one before the record: the cut line stays a
  // line of its own, and the record is not glued to it.
  let prefix = '';
  try {
    const buf = readFileSync(file);
    if (buf.length > 0 && buf[buf.length - 1] !== 10) prefix = '\n';
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  appendFileSync(file, `${prefix}${JSON.stringify(record)}\n`);
}

export const readRecords = (sessionId) => readRecordsFile(stateFileOf(sessionId));
// A session under a file sandbox cannot write in the profile: the record is lost, the run goes on and prints its lines.
export const appendRecord = (sessionId, record) => {
  try {
    appendRecordFile(stateFileOf(sessionId), record);
  } catch (e) {
    notes.push(`the ${record.event} record could not be written (${e?.code ?? e?.message ?? e}); the run goes on without it`);
  }
};

// ---- the plan file: template, making -------------------------------------------------------------------------------

export function readTemplate(file = TEMPLATE_FILE) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/** The plan template (or another template, given its file) with `{session}`, `{time}` and `{spec-template}` (the absolute path of spec-template.md) filled. */
export const fillTemplate = (session, time, file = TEMPLATE_FILE) => readTemplate(file)
  .replaceAll('{session}', () => session).replaceAll('{time}', () => time).replaceAll('{spec-template}', () => SPEC_TEMPLATE_FILE);

/** Writes `text` to `file` when it is not there; false when it is (the exclusive create is what two runs at one moment race on). */
function createFile(file, text) {
  try {
    writeFileSync(file, text, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
  return true;
}

/**
 * Makes the plan folder, a `.gitignore` in it that holds the line `*` (git then leaves the folder out of its list of untracked
 * files, the `.gitignore` too; none is written in `plan\` itself), and PLAN.md from the plan template; appends the `made` record
 * when PLAN.md was made. Returns `{ plan }`: whether this run made the file. A file that is there is not changed, the
 * `.gitignore` too (the exclusive create is also what two runs at the same moment race on: one makes, the other finds it); a
 * `.gitignore` that cannot be written is noted and the plan is made without it. No spec file is made: the session writes them.
 */
export function makePlan(ctx, t) {
  if (existsSync(ctx.planFile)) return { plan: false };
  const [local] = localTimes([t]);
  mkdirSync(ctx.planDir, { recursive: true });
  try {
    createFile(join(ctx.planDir, GITIGNORE_NAME), GITIGNORE_TEXT);
  } catch (e) {
    notes.push(`the ${GITIGNORE_NAME} of ${ctx.planDir} could not be written (${e?.code ?? e?.message ?? e}); the plan is made without it`);
  }
  const planText = fillTemplate(ctx.sessionId, local);
  const plan = createFile(ctx.planFile, planText);
  if (plan) appendRecord(ctx.sessionId, { event: 'made', time: t.toISOString(), local, cwd: ctx.home, hash: textHash(planText) });
  return { plan };
}

/** The text a line prints for the time of a `made` record: its field `local`. A record with no such field is an error. */
function localOf(record) {
  if (typeof record.local !== 'string' || record.local === '') {
    throw new Error(`the ${record.event} record of ${record.time} in the state file has no field local`);
  }
  return record.local;
}

/** The last of the `made` and `cleaned` records of a state file (a record of another event, as the `map` records an earlier version wrote, is passed over), or undefined. */
const lastMadeOrCleaned = (records) => records.filter((r) => r.event === 'made' || r.event === 'cleaned').at(-1);

// ---- reading a plan file -------------------------------------------------------------------------------------------

const splitLines = (text) => {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
};

/** The trimmed lines of the two templates that hold both `<` and `>`: a plan or spec line equal to one is not filled in. */
export function unfilledSet() {
  return new Set([readTemplate(), readTemplate(SPEC_TEMPLATE_FILE)].flatMap((t) => t.split('\n'))
    .filter((l) => l.includes('<') && l.includes('>')).map((l) => l.trim()));
}

/** 1-based numbers of the lines not filled in. */
const unfilledNumbers = (lines, unfilled) => lines.flatMap((l, i) => (unfilled.has(l.trim()) ? [i + 1] : []));

const isRow = (line) => line.trim().startsWith('|');
function cellsOf(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}
const isSeparator = (line) => isRow(line) && cellsOf(line).every((c) => /^:?-+:?$/.test(c));

/** The tables in lines[from, to): a header row, a row of `---` cells, the data rows up to a line not starting with `|`. */
function tablesIn(lines, from, to) {
  const out = [];
  let i = from;
  while (i < to) {
    if (isRow(lines[i]) && i + 1 < to && isSeparator(lines[i + 1])) {
      const rows = [];
      let j = i + 2;
      for (; j < to && isRow(lines[j]); j++) rows.push({ text: lines[j], cells: cellsOf(lines[j]) });
      out.push({ header: cellsOf(lines[i]), rows, firstLine: i + 2 });
      i = j;
    } else i++;
  }
  return out;
}

/** A cell with `*` and backticks removed, trimmed. */
const bare = (cell) => String(cell ?? '').replace(/[*`]/g, '').trim();
/** A header cell as compared: bare, lower case. */
const headerOf = (cell) => bare(cell).toLowerCase();
/** A cell is filled when it is not empty and is not `<...>`. */
const isFilled = (cell) => {
  const t = bare(cell);
  return t !== '' && !/^<.*>$/.test(t);
};
/** A data row is a template row when no cell other than its first and its last is filled. */
const isTemplateRow = (cells) => !cells.slice(1, -1).some(isFilled);

/** The sections `## <heading>`: `{ name, first, start, end }` (0-based lines; the heading is at `start`). */
function sectionsOf(lines) {
  const heads = [];
  lines.forEach((l, i) => {
    const m = /^## (.*)$/.exec(l);
    if (m) heads.push({ i, text: m[1] });
  });
  return heads.map((h, k) => {
    const name = h.text.trim().replace(/^\d+(\.\d+)*\.?\s+/, '').replace(/^the\s+/i, '').toLowerCase();
    return { name, first: /^\p{L}*/u.exec(name)[0], start: h.i, end: k + 1 < heads.length ? heads[k + 1].i : lines.length };
  });
}

/**
 * The filled rows of the first table of the section Steps (a heading `## Steps`, numbered or with `The`): `{ rows, header,
 * stateCol }`. A row is filled when a cell other than its first and last is filled and its step cell (the column whose
 * header starts with `Step`, else the second) is filled.
 */
export function stepRowsOf(lines) {
  const section = sectionsOf(lines).find((s) => s.first === 'steps');
  const table = section ? tablesIn(lines, section.start + 1, section.end)[0] : undefined;
  if (!table) return { rows: [], header: null, stateCol: -1 };
  const h = table.header.map(headerOf);
  let col = h.findIndex((c) => c.startsWith('step'));
  if (col < 0) col = 1;
  const rows = table.rows
    .map((r, i) => ({ ...r, line: table.firstLine + i + 1 }))
    .filter((r) => !isTemplateRow(r.cells) && isFilled(r.cells[col]));
  return { rows, header: table.header, stateCol: h.findIndex((c) => c.startsWith('state')) };
}

/** A Who cell is the session itself when it is one of these, or starts with one and then a character that is no letter. */
const SELF_WHO = /^(?:me|i|myself|holder|this session)(?!\p{L})/u;
/** A step in work: `##` or `###` `Step <id> ... in work`; an id starts with a digit (`8a`, `3.1`). */
const STEP_IN_WORK = /^#{2,3}\s*Step\s+([0-9][0-9A-Za-z.]*)\b.*\bin work\b/i;

/** The ids a Piece cell names: it may name several, split on `,` and spaces (`4, 5, 6`). */
export const pieceIds = (cell) => bare(cell).split(/[,\s]+/).filter(Boolean);

/** The Who cells that name a count with an `x`: `x 5`, `× 5`, `5 x`. The count is group 1. */
const WHO_X_COUNTS = [/(?<!\p{L})x\s*(\d+)/gu, /×\s*(\d+)/g, /(\d+)\s*x\b/g];
/** The number of sessions a Who cell names with an `x` form (the largest), 0 when it has none. */
export function whoCount(who) {
  const t = bare(who);
  let n = 0;
  for (const re of WHO_X_COUNTS) for (const m of t.matchAll(re)) n = Math.max(n, Number(m[1]));
  return n;
}

/**
 * The steps in work of one file's lines: `{id, file, line, foreign, pieces}`. A step in work is a line that matches
 * STEP_IN_WORK, with its block up to the next line that starts with `## `. `foreign` counts the pieces for other sessions:
 * per piece row whose Who is filled and is not the session's own, the largest of 1, the ids its Piece cell names and the
 * count its Who cell names with an `x` form. `pieces` are the rows read (`{ line, piece, who, foreign }`; `line` is 1-based).
 */
function stepBlocks(lines, file) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = STEP_IN_WORK.exec(lines[i]);
    if (!m) continue;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j++) if (lines[j].startsWith('## ')) { end = j; break; }
    const block = lines.slice(i, end);
    const table = tablesIn(block, 1, block.length).find((t) => {
      const h = t.header.map(headerOf);
      return h.includes('piece') && h.includes('who');
    });
    const pieces = [];
    let foreign = 0;
    if (table) {
      const who = table.header.map(headerOf).indexOf('who');
      for (const [k, row] of table.rows.entries()) {
        if (isTemplateRow(row.cells)) continue;
        const cell = row.cells[who];
        const isForeign = isFilled(cell) && !SELF_WHO.test(bare(cell).toLowerCase());
        const count = isForeign ? Math.max(1, pieceIds(row.cells[0]).length, whoCount(cell)) : 0;
        foreign += count;
        pieces.push({ line: i + table.firstLine + k + 1, piece: bare(row.cells[0]), who: cell ?? '', foreign: count });
      }
    }
    out.push({ n: m[1].replace(/\.$/, ''), file, line: i + 1, foreign, pieces });
  }
  return out;
}

/** Natural order of step ids: 8 < 8a < 9 < 10. */
function naturalCompare(a, b) {
  const ta = String(a).toLowerCase().match(/\d+|\D+/g) ?? [];
  const tb = String(b).toLowerCase().match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(ta.length, tb.length); i++) {
    const nx = /^\d/.test(ta[i]);
    const ny = /^\d/.test(tb[i]);
    if (nx && ny) {
      const dx = BigInt(ta[i]);
      const dy = BigInt(tb[i]);
      if (dx !== dy) return dx < dy ? -1 : 1;
    } else if (nx !== ny) return nx ? -1 : 1;
    else if (ta[i] !== tb[i]) return ta[i] < tb[i] ? -1 : 1;
  }
  return Math.sign(ta.length - tb.length);
}

/** The name of a spec file: `SPEC-<id>.md` in this letter case; group 1 is its id (`1`, `2a`, `3.1`). */
const SPEC_NAME = /^SPEC-([0-9][0-9A-Za-z.]*)\.md$/;

/** The id of a spec file, read from the last part of the path alone (`2a` for `C:\tmp\SPEC-2a.md`), else null. */
export function specStepId(file) {
  const m = SPEC_NAME.exec(String(file ?? '').replace(/^.*[\\/]/, ''));
  return m ? m[1] : null;
}

/** True when `path` is a file (a link is followed); a folder, or a path that cannot be read, is not. */
function isFileAt(path) {
  try { return statSync(path).isFile(); } catch { return false; }
}

/** The spec files standing in a plan folder: `{ id, name }`, in the natural order of their ids (`SPEC-2.md` before `SPEC-10.md`). An entry that is not a file (a folder named `SPEC-1.md`) is left out. */
function specFilesOf(dir) {
  return readdirSync(dir).flatMap((name) => { const id = specStepId(name); return id === null || !isFileAt(join(dir, name)) ? [] : [{ id, name }]; })
    .sort((a, b) => naturalCompare(a.id, b.id));
}

/** Two step ids are the same step when they are equal after one `.` at the end is cut and the letter case is set aside. */
const sameStepId = (a, b) => String(a).replace(/\.$/, '').toLowerCase() === String(b).replace(/\.$/, '').toLowerCase();

const sameStep = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const reviewPath = (ctx, n) => join(ctx.planDir, `review-step-${n}.md`);
function hasReview(ctx, n) {
  const file = reviewPath(ctx, n);
  return existsSync(file) && readFileSync(file, 'utf8').trim() !== '';
}

/** The steps in work of the plan file and of its folder's `step-*.md` files. */
function stepsInWork(ctx, planLines) {
  const blocks = stepBlocks(planLines, ctx.planFile);
  for (const f of readdirSync(ctx.planDir).filter((x) => /^step-.*\.md$/i.test(x)).sort()) {
    const file = join(ctx.planDir, f);
    blocks.push(...stepBlocks(splitLines(readFileSync(file, 'utf8')), file));
  }
  return blocks;
}

/** The steps held for review, first in natural order of the ids: `{n, file, k, review}` (`k` pieces for other sessions). */
export function heldSteps(ctx, planLines) {
  const blocks = stepsInWork(ctx, planLines);
  const seen = new Set();
  const held = [];
  for (const b of blocks) {
    if (b.foreign < 2 || seen.has(b.n.toLowerCase()) || hasReview(ctx, b.n)) continue;
    seen.add(b.n.toLowerCase());
    held.push({ n: b.n, file: b.file, k: b.foreign, review: reviewPath(ctx, b.n) });
  }
  return held.sort((a, b) => naturalCompare(a.n, b.n));
}

const readPlanLines = (ctx) => splitLines(readFileSync(ctx.planFile, 'utf8'));

// ---- clean up (section 7) ------------------------------------------------------------------------------------------

const normDir = (s) => String(s ?? '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

/** Removes the plan folders of other sessions that were not written in and are 24 hours old; see section 7. */
export function cleanUp(ctx, t) {
  // An error inside the clean up (a folder that cannot be removed, a state file that cannot be read) is noted, for
  // errors.log, and the run goes on: with the next folder, then with step 2 and the lines. Section 7, last paragraph.
  const plans = join(ctx.cwd, 'plan');
  const dir = stateDir();
  let entries;
  let stateFiles;
  try {
    try { entries = readdirSync(plans, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    stateFiles = existsSync(dir) ? readdirSync(dir) : [];
  } catch (e) {
    notes.push(`clean up: ${e?.message ?? e}${e?.code ? ` (${e.code})` : ''}`);
    return;
  }
  for (const entry of entries) {
    const x = entry.name;
    if (!entry.isDirectory() || !/^[0-9a-f]{8}$/.test(x) || x === ctx.id8) continue;
    try {
      cleanFolder(ctx, t, x, stateFiles, dir);
    } catch (e) {
      notes.push(`clean up of ${join(plans, x)}: ${e?.message ?? e}${e?.code ? ` (${e.code})` : ''}`);
    }
  }
}

/** True when `path` is a file that holds what makePlan writes into a plan folder's `.gitignore`, byte for byte. */
const isMadeGitignore = (path) => isFileAt(path) && readFileSync(path, 'utf8') === GITIGNORE_TEXT;

/**
 * The five conditions of section 7 for the folder `<cwd>\plan\<x>`; removes it and appends `cleaned` when they hold. The
 * `.gitignore` that makePlan writes, as it was written, is not a file written in: the folder holds PLAN.md alone, or PLAN.md
 * and that `.gitignore`.
 */
function cleanFolder(ctx, t, x, stateFiles, dir) {
  const named = stateFiles.filter((f) => f.startsWith(`session-${x}`) || f.startsWith(x));
  if (named.length !== 1) return;
  const file = join(dir, named[0]);
  const last = lastMadeOrCleaned(readRecordsFile(file));
  if (last?.event !== 'made' || normDir(last.cwd) !== normDir(ctx.cwd)) return;
  const folder = join(ctx.cwd, 'plan', x);
  const inside = readdirSync(folder).filter((name) => name !== GITIGNORE_NAME || !isMadeGitignore(join(folder, name)));
  if (inside.length !== 1 || inside[0] !== 'PLAN.md') return;
  if (fileHash(join(folder, 'PLAN.md')) !== last.hash) return;
  if (!(t.getTime() - Date.parse(last.time) >= DAY_MS)) return;
  rmSync(folder, { recursive: true, force: true });
  appendRecordFile(file, { event: 'cleaned', time: t.toISOString() });
}

// ---- hook A (section 5) --------------------------------------------------------------------------------------------

/** `Not filled in, <name>: lines 1, 7.` for the lines of `lines` that equal a placeholder line of the templates, or null. */
function notFilledLine(name, lines, unfilled) {
  const bad = unfilledNumbers(lines, unfilled);
  if (bad.length === 0) return null;
  const shown = bad.slice(0, 12).join(', ');
  return `Not filled in, ${name}: lines ${shown}${bad.length > 12 ? ` and ${bad.length - 12} more` : ''}.`;
}

/**
 * Hook A's line with the counts of the items of the check of a write (writeItems, K8 and P4 aside) per file: the spec files
 * (`specs`: `{ id, name, text }`, in the order of line 1) first, then the plan; a file with no item is left out. The items of
 * a spec file are those of a spec write with the plan beside it, the items of the plan those of a plan write with no spec
 * file named, so that a K6 item of a spec file is counted once, under its file. Null when no file has an item.
 */
function checkLine(specs, planText) {
  const counts = [
    ...specs.map((s) => [s.name, writeItems('spec', s.text, { id: s.id, other: planText })]),
    ['PLAN.md', writeItems('plan', planText)],
  ].map(([name, items]) => [name, items.filter((g) => g.key !== 'P4').length]).filter(([, n]) => n > 0);
  if (counts.length === 0) return null;
  const parts = counts.map(([name, n], i) => (i === 0 ? `${n} item(s) in ${name}` : `${n} in ${name}`));
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `The check of a write finds ${list}; the next write of ${counts.length > 1 ? 'a' : 'the'} file prints them.`;
}

/** A file named LATER_NAME, in that letter case, stands in the plan folder `dir`: line 1 of hook A then names the later plan. */
const laterStands = (dir) => readdirSync(dir).includes(LATER_NAME) && isFileAt(join(dir, LATER_NAME));

const DUMP_FILE = join(HERE, 'dump-transcript.cjs');
/** The reminder comes when the count of his messages since the last change of the plan or a spec is this many, and again for each this many more. */
const REMIND_EVERY = 5;
/** The reminder names the seqs of the newest this many of the counted messages. */
const REMIND_SEQS = 10;
const remindText = (n, seqs) => `agent-swarm: ${n} messages of the human since your plan or a spec last changed (seq ${seqs}). Hold them against the plan: what he decided, corrected or asked for goes into the plan or the spec with its seq.`;

/** The seq and the time (epoch milliseconds) of each message `dump-transcript.cjs --human` prints for `transcript`; throws when the reader does not exit 0. */
function humanHeads(transcript) {
  const r = spawnSync(process.execPath, [DUMP_FILE, '--transcript', transcript, '--human'], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (r.status !== 0 || typeof r.stdout !== 'string') throw new Error(`dump-transcript.cjs failed (${r.error?.message ?? `status ${r.status}`})`);
  return [...r.stdout.matchAll(/^\[seq (\d+)\] (\S+) (?:human|answer)$/gm)].map((m) => ({ seq: Number(m[1]), ms: Date.parse(m[2]) }));
}

/**
 * The reminder line of hook A, or null. It counts the messages the reader prints (his typed messages and his answers to a question
 * box) whose time is later than the newest change time of PLAN.md and the spec files `specs`, both as epoch milliseconds. It comes
 * when the count is REMIND_EVERY or more and REMIND_EVERY or more above the count of the session's last `reminder` record, which is
 * taken as 0 when its `change` is not the newest change time now (the plan or a spec changed since); it then appends a `reminder`
 * record with the count and that change time. A payload with no `transcript_path`, and any error (the reader fails, the transcript
 * or a plan file is not there), give null.
 */
function reminderLine(input, ctx, specs) {
  const transcript = typeof input.transcript_path === 'string' ? input.transcript_path : '';
  if (transcript === '') return null;
  try {
    const change = Math.max(...[ctx.planFile, ...specs.map((s) => join(ctx.planDir, s.name))].map((f) => statSync(f).mtimeMs));
    const seqs = humanHeads(transcript).filter((h) => h.ms > change).map((h) => h.seq);
    const last = readRecords(ctx.sessionId).filter((r) => r.event === 'reminder').at(-1);
    const kept = last?.change === change ? last.count : 0;
    if (seqs.length < REMIND_EVERY || seqs.length - kept < REMIND_EVERY) return null;
    appendRecord(ctx.sessionId, { event: 'reminder', time: now().toISOString(), count: seqs.length, change });
    return remindText(seqs.length, seqs.slice(-REMIND_SEQS).join(', '));
  } catch {
    return null;
  }
}

/**
 * The stdout of hook A for a UserPromptSubmit payload, or null (no byte). A session the human talks to with no plan file
 * gets it made (makePlan), unless the last of its made and cleaned records is a `made` with this folder (a record of another
 * event is passed over; a `made` in another folder whose file is gone is not such a record: `home` is then this folder):
 * then it prints the line `This session has no plan file`. With the plan file there it prints the lines about the plan,
 * line 1 with `(made now)` when this run made it. A subagent session gets no plan made. The line of a step held for review says
 * "an `Agent` call is refused" for a Claude Code payload (isClaudeCode) and "a subagent call is refused" for another. For the
 * main session of a Claude Code payload whose plan is filled in, the last line is the reminder (reminderLine) when it comes.
 */
export function planFileAnswer(input) {
  const ctx = actContext(input);
  if (!ctx) return null;
  const t = now();
  cleanUp(ctx, t);
  let made = { plan: false };
  if (ctx.human && !existsSync(ctx.planFile)) {
    // Not made again when the last of the made and cleaned records is a `made` with this folder (a record of another
    // event is passed over; a `made` in another folder whose file is gone counts as not made: `home` is then this folder).
    const last = lastMadeOrCleaned(readRecords(ctx.sessionId));
    const madeHere = last?.event === 'made' && normDir(last.cwd) === normDir(ctx.home);
    if (!madeHere) made = makePlan(ctx, t);
  }
  const out = [];
  if (existsSync(ctx.planFile)) {
    const unfilled = unfilledSet();
    const planText = readFileSync(ctx.planFile, 'utf8');
    const specs = specFilesOf(ctx.planDir).map((s) => ({ ...s, text: readFileSync(join(ctx.planDir, s.name), 'utf8') }));
    const lines = splitLines(planText);
    out.push(`Plan of this session: ${ctx.planFile}${made.plan ? ' (made now)' : ''}. ${specs.length > 0 ? `Specs beside it: ${specs.map((s) => s.name).join(', ')}.` : 'No spec beside it.'}${laterStands(ctx.planDir) ? ` Later plan beside it: ${LATER_NAME}.` : ''}`);
    const bad = [notFilledLine('PLAN.md', lines, unfilled), ...specs.map((s) => notFilledLine(s.name, splitLines(s.text), unfilled))].filter(Boolean);
    out.push(...bad);
    const found = checkLine(specs, planText);
    if (found !== null) out.push(found);
    // The dispatch tool is `subagent` in DSH's words, the `Agent` call in Claude Code's (the payload's `harness`).
    const call = isClaudeCode(input) ? 'an `Agent` call' : 'a subagent call';
    for (const h of heldSteps(ctx, lines).slice(0, 3)) {
      out.push(`Step ${h.n} has ${h.k} pieces for other sessions and no review: ${call} is refused until ${h.review} has text. Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first; after his OK, send one reviewer, which writes its findings there. He asked to pass the review: write his words and their seq into ${h.review}.`);
    }
    // The reminder: main of Claude Code, a plan that is filled in (line 1, the title, is not the template's).
    if (ctx.human && isClaudeCode(input) && !unfilledNumbers(lines, unfilled).includes(1)) {
      const reminder = reminderLine(input, ctx, specs);
      if (reminder !== null) out.push(reminder);
    }
  } else if (ctx.human) {
    const last = lastMadeOrCleaned(readRecords(ctx.sessionId));
    if (last?.event === 'made' && normDir(last.cwd) === normDir(ctx.home)) {
      out.push(`This session has no plan file: the one made ${localOf(last)} was removed. For new work make it again: node "${MAKE_FILE}"`);
    }
  }
  return out.length > 0 ? answerA(out.join('\n')) : null;
}

/**
 * The plan of the session a payload names, for the text that cc-hook.mjs `reload` gives main after a compaction: `{ plan, specs }`,
 * the path of its PLAN.md and the names of the spec files beside it (as hook A's first line names them), or null when the payload is
 * not acted on (actContext), the plan file is not there, or the plan is blank: hook A's check (unfilledNumbers) finds the title line,
 * line 1, still the template's. It reads files and the state file and makes none, and does not clean up.
 */
export function reloadPlan(input) {
  const ctx = actContext(input);
  if (!ctx || !existsSync(ctx.planFile)) return null;
  if (unfilledNumbers(splitLines(readFileSync(ctx.planFile, 'utf8')), unfilledSet()).includes(1)) return null;
  return { plan: ctx.planFile, specs: specFilesOf(ctx.planDir).map((s) => s.name) };
}

// ---- hook B (section 6) --------------------------------------------------------------------------------------------

/** What R1 gives as its reason: the Steps table of the plan has no filled row (stepRowsOf). */
const R1_WHY = 'the Steps table has no filled row';
const r1 = (ctx, why) => `Blocked by plan-dispatch.mjs: ${ctx.planFile}: ${why}. Write the steps, then send this call again.`;

/** The spec file of the plan folder whose id is the same step as `n` (sameStepId), by the name it has on disk; the first in the natural order of the ids when two match; else null. */
function specFileOfStep(ctx, n) {
  const hit = specFilesOf(ctx.planDir).find((s) => sameStepId(s.id, n));
  return hit ? join(ctx.planDir, hit.name) : null;
}

/** R2's refusal: `cc` is true for a Claude Code payload, which names the reviewer by its `subagent_type`; DSH's names it by the first line of its prompt. */
function r2(ctx, step, cc) {
  const reviewerIs = cc ? `its \`subagent_type\` is \`${CC_REVIEWER_TYPE}\`` : 'its prompt\'s first line is "agent-swarm: reviewer"';
  const specFile = specFileOfStep(ctx, step.n);
  const reads = specFile !== null
    ? `It reads ${ctx.planFile} and the spec of the step, ${specFile}, and writes ${step.review}.`
    : `It reads ${ctx.planFile} and writes ${step.review}.`;
  return [
    `Blocked by plan-dispatch.mjs: step ${step.n} of ${step.file} has ${step.k} pieces for other sessions and no ${step.review}.`,
    `Unless you are a lead or a designer, or he said he is away, show him the step's direction, method and done first, and change them until he agrees. Then send one reviewer: ${reviewerIs}, and it quotes his OK with its seq (he is away: it also checks the direction, method and done against his messages). ${reads} Its task:`,
    '1. A bar of the spec no step reaches when the steps are done as written; a step whose Reason cell does not say how the system runs (input -> current behavior -> reader or caller), or says only what a file lacks.',
    `2. What it would have to ask before it could do the first piece of step ${step.n} from these files.`,
    '3. A wrong result of a piece that its Shown done by passes.',
    '4. A row that stands for the work of several sessions.',
    '5. A line that stands because the template has a place for it and gives no act.',
    '6. A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.',
    'A finding names its case. Change the plan for the findings, then send this call again.',
    `He asked to pass the review: write his words and their seq into ${step.review}, then send this call again.`,
  ].join('\n');
}

/**
 * Whether the call (`ti`, its `tool_input`) is a reviewer's. A DSH payload: the first line with text of its prompt starts with
 * `agent-swarm: reviewer` (case not counted). A Claude Code payload (`cc`): its `subagent_type` is `agent-swarm:agent-swarm-reviewer`,
 * and its prompt's first line is not read (a call with that line and no such type, or another type, is not a reviewer's).
 */
function reviewerCall(ti, cc) {
  if (cc) return ti.subagent_type === CC_REVIEWER_TYPE;
  const first = String(ti.prompt ?? '').split(/\r?\n/).find((l) => l.trim() !== '');
  return first !== undefined && /^agent-swarm\s*:\s*reviewer\b/i.test(first);
}

/** The step id that the prompt's first `Piece:` line names as `step <id>` (an id as STEP_IN_WORK reads it), or null. */
function pieceStep(prompt) {
  const line = String(prompt ?? '').split(/\r?\n/).find((l) => /^\s*Piece\s*:/i.test(l));
  const m = line === undefined ? null : /\bstep\s+([0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*)\b/i.exec(line);
  return m ? m[1] : null;
}

/**
 * The stdout of hook B for a PreToolUse payload: a deny, or null (no byte, the call goes on). A session the human talks to
 * that has no plan file gets PLAN.md made from the template (makePlan), and the call is then refused by R1; a subagent
 * session with no plan file is not acted on. A call whose `Piece:` line names a step in work waits for the review of that
 * step alone; a call that names no step in work waits for the review of the held steps. A reviewer's call goes through a held
 * step: by the first line of its prompt for a DSH payload, by its `subagent_type` for a Claude Code payload (reviewerCall), and
 * the refusal's text names the reviewer in that payload's way (r2).
 */
export function planDispatchAnswer(input) {
  const ctx = actContext(input, { subagentCall: true });
  if (!ctx) return null;
  const t = now();
  if (!existsSync(ctx.planFile)) {
    if (!ctx.human) return null;
    makePlan(ctx, t);
  }
  const lines = readPlanLines(ctx);
  if (stepRowsOf(lines).rows.length === 0) return deny(r1(ctx, R1_WHY));
  const ti = input.tool_input !== null && typeof input.tool_input === 'object' ? input.tool_input : {};
  let held = heldSteps(ctx, lines);
  const step = pieceStep(ti.prompt);
  if (step !== null && stepsInWork(ctx, lines).some((b) => sameStep(b.n, step))) {
    held = held.filter((h) => sameStep(h.n, step));
  }
  const cc = isClaudeCode(input);
  if (held.length > 0 && !reviewerCall(ti, cc)) return deny(r2(ctx, held[0], cc));
  return null;
}

// ---- hook C: the checks after a write -------------------------------------------------------------------------------

/** The lines with the lines of fenced code blanked: a heading or a table quoted in a fence is no heading or table. */
function outsideFences(lines) {
  let fence = null;
  return lines.map((l) => {
    const m = /^\s*(```|~~~)/.exec(l);
    if (m) {
      fence = fence === null ? m[1] : (fence === m[1] ? null : fence);
      return '';
    }
    return fence === null ? l : '';
  });
}

const CELL_MAX = 200; // chars of one table cell (K4)
const SPEC_MAX = 10000; // chars of a spec file (K9)
const PLAN_MAX = 10000; // chars of the plan file (K9)
const LATER_MAX = 10000; // chars of the later plan file (K9)
/** The name of the later plan, beside PLAN.md in the plan folder of a session: it holds the work whose turn has not come (K9_MOVE). */
export const LATER_NAME = 'PLAN-LATER.md';
/** The fields of a spec file (headings of level 2), and of a plan at level 2 (a step in work is read by STEP_IN_WORK). */
const SPEC_FIELDS = /^(What it is|Requirements|Methods|Bars|Open)$/;
/** A level 2 heading of a spec file that names a step: the text of K2 for it says a spec holds one step. */
const SPEC_STEP_HEADING = /^Step (\S+): \S/;
/** The heading of the plan's section of his rules: K13 reads its list lines. */
const RULES_H2 = /^How he wants the work done$/;
const PLAN_H2 = [/^Steps$/, RULES_H2];
/** The word that starts a reason in a requirement line and a rule line (K12, K13). */
const BECAUSE = /\bbecause\b/i;
/** The header rows of the tables of the two templates: the cells trimmed, lower case, joined with `|`. */
const TEMPLATE_HEADERS = {
  spec: ['#|what it does|why it holds|where it stops|meets', '#|deliverable|checked by|passes when'],
  plan: ['#|reason|step|proved by|state', 'piece|who|produces|shown done by|state'],
};
const STEP_STATE = /^(outline|in work|waits for \S.*)$/;
const PIECE_STATE = /^(waits for \S.*|in work|runs: \S+|passed)$/;
/** A time (`10:53`, `9:05`, `09:5x`) or a date (`2026-12-10`, `12-10`). */
const WHEN = /\b\d{1,2}:\d[\dx]\b|\b\d{4}-\d\d-\d\d\b|\b(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/;

/** `a, b, c` for the first `cap` of `list`, then ` and <m> more`. */
const listOf = (list, cap) => list.slice(0, cap).join(', ') + (list.length > cap ? ` and ${list.length - cap} more` : '');
/** Whether line `n` (1-based) of `f` is a placeholder line of a template: `unfilled` is unfilledSet(). */
const isPlaceholder = (unfilled, f, n) => unfilled.has(f.lines[n - 1].trim());

/** A file read for the checks: its lines, its lines outside fences, its headings (`#` to `######`) and its tables. */
function scanFile(kind, text) {
  const lines = splitLines(text);
  const flat = outsideFences(lines);
  const heads = [];
  flat.forEach((l, i) => {
    const m = /^(#{1,6})\s+(.*?)\s*$/.exec(l);
    if (m) heads.push({ line: i + 1, level: m[1].length, marks: m[1], text: m[2] });
  });
  return { kind, text, lines, flat, heads, tables: tablesIn(flat, 0, flat.length) };
}

/** K1: one item per file when a line outside fences, not a `Holder:` line, holds a time or a date once its backtick spans are removed. */
function k1(f) {
  const at = [];
  f.flat.forEach((l, i) => {
    if (!/^Holder:/.test(l) && WHEN.test(l.replace(/`[^`]*`/g, ''))) at.push(i + 1);
  });
  if (at.length === 0) return [];
  return [{ key: 'K1', text: `a date or a time in ${at.length} line(s): ${listOf(at, 12)}. A line says what holds now, not when it was said or done.` }];
}

/** Whether a heading is a field of the file's kind. */
function isField(f, h) {
  if (f.kind === 'spec') return h.level === 2 && SPEC_FIELDS.test(h.text);
  return h.level === 2 && (PLAN_H2.some((re) => re.test(h.text)) || STEP_IN_WORK.test(f.lines[h.line - 1]));
}

/**
 * K2: one item per heading of level 2 to 6, outside fences, that is not a field. The level-1 title is not read. A level 2
 * heading `Step <id>: <name>` of a spec file gives the text that says a spec holds one step, unless `<id>` is the file's own
 * id (`id`, the same step as under K6): that heading gets the text of the other headings.
 */
function k2(f, unfilled, id) {
  return f.heads.filter((h) => h.level >= 2 && !isField(f, h) && !isPlaceholder(unfilled, f, h.line)).map((h) => {
    const quoted = `"${h.marks} ${h.text}"`;
    const step = f.kind === 'spec' && h.level === 2 ? SPEC_STEP_HEADING.exec(h.text) : null;
    if (step !== null && !(id !== null && sameStepId(step[1], id))) {
      return { key: 'K2', line: h.line, text: `${quoted}: a spec holds one step. The lines of another step go into its own SPEC-${step[1]}.md.` };
    }
    return { key: 'K2', line: h.line, text: `${quoted} is not a field. Its lines go into a field, or leave.` };
  });
}

/**
 * K3, K4 and K5 over the tables of a file. K3: one item per table whose header is not one of the template's (with its
 * columns that no template table of the kind has). K4: one item per file for the cells of body rows over CELL_MAX chars.
 * K5 (plan, tables with a template header): one item per row whose last cell is not a state of its table.
 */
function tableItems(f) {
  const own = TEMPLATE_HEADERS[f.kind];
  const known = new Set(own.flatMap((t) => t.split('|')));
  const k3 = [];
  const long = [];
  const k5 = [];
  for (const t of f.tables) {
    const head = t.header.map((c) => c.toLowerCase());
    const key = head.join('|');
    const mine = own.includes(key);
    if (!mine) {
      const extra = head.filter((c) => c !== '' && !known.has(c));
      k3.push({ key: 'K3', line: t.firstLine - 1, text: `a table that is not the template's${extra.length > 0 ? `; its columns: ${extra.join(', ')}` : ''}.` });
    }
    t.rows.forEach((r, k) => {
      const n = t.firstLine + k + 1;
      for (const c of r.cells) if (c.length > CELL_MAX) long.push(`line ${n} (${c.length})`);
      if (f.kind !== 'plan' || !mine) return;
      const state = r.cells[r.cells.length - 1] ?? '';
      const steps = key === own[0];
      if ((steps ? STEP_STATE : PIECE_STATE).test(state)) return;
      k5.push({
        key: 'K5',
        line: n,
        text: steps
          ? `the state "${state.slice(0, 40)}" is not \`outline\`, \`in work\` or \`waits for <what>\`. A finished step has no row: delete its row, its block and its spec.`
          : `the state "${state.slice(0, 40)}" is not \`waits for <what>\`, \`in work\`, \`runs: <agent id>\` or \`passed\`.`,
      });
    });
  }
  const k4 = long.length === 0 ? [] : [{ key: 'K4', text: `${long.length} cell(s) over ${CELL_MAX} chars: ${listOf(long, 8)}. One statement per cell.` }];
  return { k3, k4, k5 };
}

/** The requirement lines of a spec file: the lines `- R<n>.` outside fences that are not placeholder lines, as `{ id, line }` (`line` is 1-based). */
function requirementLines(f, unfilled) {
  const out = [];
  f.flat.forEach((l, i) => {
    const m = /^- (R\d+)\./.exec(l);
    if (m && !isPlaceholder(unfilled, f, i + 1)) out.push({ id: m[1], line: i + 1 });
  });
  return out;
}

/** The ids `R<n>` of a spec file in the order of the file, an id that stands twice once, at its first place. */
const idsOf = (f, unfilled) => [...new Set(requirementLines(f, unfilled).map((r) => r.id))];

/** The ids of the spec text, as hook C keeps them in an `ids` record. */
export const specIds = (text) => idsOf(scanFile('spec', text), unfilledSet());

/** The Steps table of a plan (the table with the template's header), or undefined. */
const stepsTable = (plan) => plan.tables.find((t) => t.header.map((c) => c.toLowerCase()).join('|') === TEMPLATE_HEADERS.plan[0]);

/**
 * K6, the plan's own: a step in work (STEP_IN_WORK) at level 2 of the plan whose row is missing or is `outline`, at the plan's
 * line (a step that waits keeps its block).
 */
function k6Plan(plan) {
  const state = new Map((stepsTable(plan)?.rows ?? []).map((r) => [r.cells[0], r.cells[r.cells.length - 1]]));
  const out = [];
  for (const h of plan.heads) {
    const m = h.level === 2 ? STEP_IN_WORK.exec(plan.lines[h.line - 1]) : null;
    if (m === null) continue;
    const id = m[1].replace(/\.$/, '');
    const st = state.get(id);
    if (st === undefined) out.push({ key: 'K6', file: 'PLAN.md', line: h.line, text: `the block of step ${id} stands, and the Steps table has no row ${id}.` });
    else if (st === 'outline') out.push({ key: 'K6', file: 'PLAN.md', line: h.line, text: `the block of step ${id} stands, and its row is \`outline\`.` });
  }
  return out;
}

/** K6 of a spec file `SPEC-<id>.md`: the Steps table of the plan has no row `<id>` (the same step: sameStepId). The item has no line. */
function k6Spec(id, plan) {
  if ((stepsTable(plan)?.rows ?? []).some((r) => sameStepId(r.cells[0], id))) return [];
  return [{ key: 'K6', file: `SPEC-${id}.md`, text: `step ${id} has no row in PLAN.md. The spec of a finished step is deleted.` }];
}

/** K7: one item per file for the `- R<n>.` lines that end with no `[<seq>, ...]` and do not hold `(mine`. */
function k7(f, unfilled) {
  const missing = requirementLines(f, unfilled).filter((r) => {
    const l = f.flat[r.line - 1];
    return !/\[\d+(?:\s*,\s*\d+)*\]\s*$/.test(l) && !/\(mine\b/.test(l);
  }).map((r) => r.id);
  return missing.length === 0 ? [] : [{ key: 'K7', text: `${listOf(missing, 12)} name no message of his ([seq]) and are not marked (mine).` }];
}

/** K8: one item for the ids of `before` (the ids of the last `ids` record of the file) that are not in `now`. */
function k8(now, before) {
  const lost = before.filter((id) => !now.includes(id));
  return lost.length === 0 ? [] : [{ key: 'K8', text: `gone since the last write: ${lost.join(', ')}. Put back what he did not withdraw and you did not merge.` }];
}

/** K9: one item, with no line, when the text is over `max` chars; `tail` is what the item says after the count and the bound. */
/** The parts of the K9 text that the plan and a spec share: K9_HEAD stands first, K9_MOVE and K9_ORDER stand after the kinds. */
const K9_HEAD = "A file passes the bound by three things: a line that changes no reader's act stays, work that is not for now stays, and a new line goes in after the last one. Shorter wording is no mend for them.\nAsk, per step, piece and line of the plan, and per requirement of the spec of the step the work is on, whether it is important now: whether what he asks for now, or the work in hand, needs it. What is not important now is one of two, handled in this order.\nFirst, a line that changes no reader's act, now or at a later turn. Handle it here, before a line moves: it leaves. ";
const K9_MOVE = "\nThen, work whose turn has not come. It is written in the later plan, `" + LATER_NAME + "` beside `PLAN.md`: a step's block, a piece's row or a line moves there as the mends left it, under the heading of its step, and moves back when its turn comes. The later plan takes work still to do, and no line the mends above name: that line is mended here. A line you are not sure of is checked first, at the file or the run it names, and is not moved to spare the judgment. A step that moves keeps its row in the Steps table, with the state `waits for its turn`. A requirement stays in its spec, and the pieces that serve it move.";
const K9_ORDER = "\nThen put what stays in the order the work goes, not the order its lines came in. First stands what he needs soonest and what other lines wait for; a thing that waits stands after what it waits for. This holds for the rows of the Steps table, the blocks of the steps, the rows of a pieces table and the lines of a block. A new line goes in at its place in that order, not at the end; new work that is not for now goes into the later plan.";
const K9_PLAN_TAIL = K9_HEAD + "Find these lines, in this order, and mend them:\n1. A rule made from what he said for one act, one answer or one condition: it goes, or stays with its act or condition.\n2. A line that says again what the skill or a template says, other than the template's own lines: it goes.\n3. A line that is not the plan's. The plan holds the steps, the pieces, the order of the work, its material, and how you work with him within this plan. What the thing is, its requirements, methods and bars go to the spec of their step. A line both files hold stays in the file it belongs to and goes from the other; a line on how you work with him belongs here, also when a spec holds it. A passed step, the list lines of a RETURN once their marks are carried out, and the story of what was done go.\n4. A reason that gives no act, such as what happened or who said it: it goes, the act stays. A reason that says what breaks without its line stays.\n5. His words copied in place of your line, or a line under his seq that says more than his message: after 1 to 4, what stands goes in your words: the line is yours, his seq points to his message, and what his message does not hold is marked (mine)." + K9_MOVE + K9_ORDER + "\nA line that changes a reader's act stays, also when the file is still over the bound. Then go on with the work, at what stands first.";
const K9_SPEC_TAIL = K9_HEAD + "Find these lines, in this order, and mend them:\n1. A requirement made from what he said for one act, one answer, one condition or one question: it goes, or what of it holds for the thing stays.\n2. A line that says again what the skill or a template says, other than the template's own lines: it goes.\n3. A line that is not the spec's. The spec holds what the thing is, its requirements, methods and bars. How you work with him, who does what, the order of the work, and the material you read and what it holds go to the plan. A line both files hold stays in the file it belongs to and goes from the other; a line on how you work with him belongs to the plan. The story of what was done goes.\n4. A reason in What it is or in a requirement that gives no act, such as what happened or who said it: it goes, the act stays. A reason that says what breaks without its line stays.\n5. His words copied in place of a requirement, or a line under his seq that says more than his message: after 1 to 4, what holds for the thing goes in your words: the line is yours, his seq points to his message, and what his message does not hold is marked (mine).\n6. A line that no longer holds: the methods and bars of a dropped approach, an Open line already settled, a line he said to replace. It goes, or what of it still holds stays.\nMerge requirements that say one thing into one, keeping the seqs of each. An id these mends delete stays out when the next check names it gone." + K9_MOVE + K9_ORDER + "\nA line that changes a reader's act stays, also when the file is still over the bound. Then go on with the work the spec plans.";
/** What K9 says of the later plan itself (kind `later`), after the count and the bound. */
const K9_LATER_TAIL = "The later plan holds work whose turn has not come. First handle what is no such work: a line that is done, that he withdrew, that the plan or a spec also holds, or that tells what happened, leaves. Then a line whose turn has come moves to the plan, at its place in the order of the work. Then, of his wants that still wait here, your next reply asks him which still hold, and one he withdraws leaves. A line that waits for its turn stays, also when the file is still over the bound.";
const k9 = (text, max, tail) => (text.length > max ? [{ key: 'K9', text: `${text.length} chars (bound ${max}). ${tail}` }] : []);

/**
 * K10: one item, with no line, for the ids of the requirement lines that no method meets, in the order of the file, the first 12
 * and then ` and <m> more`. A met id is a match of `\bR\d+\b` in the last cell of a body row of a Methods table (the table with the
 * template's header; a file with two has the rows of the two together); a placeholder row meets no id.
 */
function k10(f, unfilled) {
  const ids = idsOf(f, unfilled);
  if (ids.length === 0) return [];
  const met = new Set();
  for (const t of f.tables) {
    if (t.header.map((c) => c.toLowerCase()).join('|') !== TEMPLATE_HEADERS.spec[0]) continue;
    t.rows.forEach((r, k) => {
      if (isPlaceholder(unfilled, f, t.firstLine + k + 1)) return;
      for (const m of (r.cells[r.cells.length - 1] ?? '').matchAll(/\bR\d+\b/g)) met.add(m[0]);
    });
  }
  const unmet = ids.filter((id) => !met.has(id));
  return unmet.length === 0 ? [] : [{ key: 'K10', text: `no method meets ${listOf(unmet, 12)}.` }];
}

/** A line with its backtick spans removed: a word quoted in backticks is not the line's own reason (K12, K13). */
const unquoted = (l) => l.replace(/`[^`]*`/g, '');

/** The lines of the block under heading `k` of `h2` (the headings of level 2 of `f`), as `[from, to)` 0-based indexes of `f.flat`. */
const blockOf = (f, h2, k) => [h2[k].line, k + 1 < h2.length ? h2[k + 1].line - 1 : f.flat.length];

/**
 * K11: one item per step in work at level 2 of the plan (STEP_IN_WORK), at the line of its heading, when its block, up to the
 * next heading of level 2, has no line outside fences that starts with `Path:` and goes on with text. The template's own
 * `Path:` line counts as one: hook A names it as not filled in.
 */
function k11(plan) {
  const h2 = plan.heads.filter((h) => h.level === 2);
  return h2.flatMap((h, k) => {
    const m = STEP_IN_WORK.exec(plan.lines[h.line - 1]);
    if (m === null) return [];
    const [from, to] = blockOf(plan, h2, k);
    if (plan.flat.slice(from, to).some((l) => /^Path:\s*\S/.test(l))) return [];
    return [{ key: 'K11', line: h.line, text: `the block of step ${m[1].replace(/\.$/, '')} has no \`Path:\` line: the goal > its part > the unit of this step > the file in hand.` }];
  });
}

/**
 * K12: the requirement lines of a spec that do not hold the word `because`, by their ids, the first 12 and then ` and <m> more`,
 * as one item with no line. A line is read with its backtick spans removed.
 */
function k12(f, unfilled) {
  const missing = [...new Set(requirementLines(f, unfilled).filter((r) => !BECAUSE.test(unquoted(f.flat[r.line - 1]))).map((r) => r.id))];
  return missing.length === 0 ? [] : [{ key: 'K12', text: `${listOf(missing, 12)} give no reason: a requirement says, after \`because\`, the reader, caller or invariant that needs it.` }];
}

/**
 * K13: the rule lines of a plan that do not hold the word `because`, by their line numbers, the first 12 and then ` and <m> more`,
 * as one item with no line. A rule line is a line that starts with `- ` in the section `How he wants the work done`, outside
 * fences, that is not a placeholder line; it is read with its backtick spans removed.
 */
function k13(plan, unfilled) {
  const h2 = plan.heads.filter((h) => h.level === 2);
  const missing = [];
  h2.forEach((h, k) => {
    if (!RULES_H2.test(h.text)) return;
    const [from, to] = blockOf(plan, h2, k);
    for (let i = from; i < to; i++) {
      if (!plan.flat[i].startsWith('- ') || isPlaceholder(unfilled, plan, i + 1)) continue;
      if (!BECAUSE.test(unquoted(plan.flat[i]))) missing.push(i + 1);
    }
  });
  return missing.length === 0 ? [] : [{ key: 'K13', text: `${missing.length} rule(s) with no \`because\`: line(s) ${listOf(missing, 12)}. A rule says, after \`because\`, how the system runs that makes it hold: input -> current behavior -> reader or caller.` }];
}

/** A cell with its runs of white space made one space and trimmed. */
const oneSpace = (cell) => String(cell ?? '').replace(/\s+/g, ' ').trim();

/**
 * The filled rows (stepRowsOf) of the Steps table of a plan whose header is the template's (TEMPLATE_HEADERS.plan[0]), as
 * `{ n, reason, step, line }`: `n` the bare `#` cell, `reason` and `step` the cells in one space (oneSpace), `line` 1-based. A plan
 * whose Steps table has another header has no such row.
 */
function templateStepRows(lines) {
  const { rows, header } = stepRowsOf(lines);
  if (header === null || header.map((c) => c.toLowerCase()).join('|') !== TEMPLATE_HEADERS.plan[0]) return [];
  return rows.map((r) => ({ n: bare(r.cells[0]), reason: oneSpace(r.cells[1]), step: oneSpace(r.cells[2]), line: r.line }));
}

/** The rows of the plan text, as hook C keeps them in a `rows` record: `[{ n, reason, step }]` (templateStepRows, lines in fences left out). */
export const planStepRows = (text) => templateStepRows(outsideFences(splitLines(text))).map(({ n, reason, step }) => ({ n, reason, step }));

/**
 * K14: one item per filled Steps row, at the row's line, whose `#` is in `before` (the `rows` of the last `rows` record of the
 * file) with a reason there (isFilled: a cell left as the template's placeholder has none), whose Reason differs from that one
 * and whose Step is the same. With `before` null no row is read.
 */
function k14(rows, before) {
  if (before === null) return [];
  const was = new Map(before.map((r) => [r.n, r]));
  return rows.filter((r) => {
    const b = was.get(r.n);
    return b !== undefined && isFilled(b.reason) && b.reason !== r.reason && b.step === r.step;
  }).map((r) => ({ key: 'K14', line: r.line, text: `step ${r.n}: the Reason changed and the Step did not since the last write. A step kept under a new reason makes the reason an excuse: drop the step and reply with the reason before a new one.` }));
}

/** K15: one item per filled Steps row with no reason in its Reason cell (empty, or the template's `<...>`), at the row's line. */
const k15 = (rows) => rows.filter((r) => !isFilled(r.reason)).map((r) => ({ key: 'K15', line: r.line, text: `step ${r.n} has no reason: the Reason cell says input -> current behavior -> reader or caller.` }));

/** P4: per piece row of a step in work whose Who cell stands for several sessions (a number and a role word, a plural role word, or an `x` count). */
const ROLE_WORDS = ['helper', 'investigator', 'implementer', 'reviewer', 'designer', 'lead', 'test writer'];
const roleRe = (suffix) => ROLE_WORDS.map((w) => w.replace(' ', '\\s+') + suffix).join('|');
/** A Who cell with a digit followed by a role word (`3 helpers`), or a plural role word (`helpers`, `test writers`). */
const WHO_DIGIT_ROLE = new RegExp(`\\d\\s*(?:${roleRe('s?')})(?!\\p{L})`, 'iu');
const WHO_PLURAL_ROLE = new RegExp(`(?<!\\p{L})(?:${roleRe('s')})(?!\\p{L})`, 'iu');
export function p4Items(lines) {
  const out = [];
  for (const b of stepBlocks(lines, '')) {
    for (const p of b.pieces) {
      const who = bare(p.who);
      if (isFilled(p.who) && (WHO_DIGIT_ROLE.test(who) || WHO_PLURAL_ROLE.test(who) || whoCount(who) > 0)) {
        out.push({ key: 'P4', line: p.line, text: 'Who stands for several sessions: one row per session.' });
      }
    }
  }
  return out;
}

/**
 * The items of a write of `kind` ('spec', 'plan' or 'step'): `{ key, line?, text, file? }`, in the order K1 to K15, then P4. `key` is
 * `K1` to `K15` or `P4`; `line` is 1-based and absent for an item of the file; `file` is `PLAN.md` for the plan, `SPEC-<id>.md` for
 * a spec given its `id` (else no `file`), and a step file has no `file`. For a spec: `id` is the step id of the file; `other` is the text
 * of the PLAN.md beside it, or null: with `id` and `other` K6 is read (the item of this spec file alone); `ids` is the array of the
 * last `ids` record of the file, or null: with it K8 is read. For a plan: `specs` is the array of the ids of the spec files beside it
 * (`[]` when left out): their K6 items stand after the plan's own, in the natural order of the ids; `rows` is the array of the last
 * `rows` record of the file, or null: with it K14 is read. A step file reads P4 alone.
 * Kind `later`, the later plan (LATER_NAME), reads K9 alone, at LATER_MAX chars and with its own text; its items have `file` LATER_NAME.
 * A line that is a placeholder line of a template (unfilledSet) gives no item.
 */
export function writeItems(kind, text, { id = null, other = null, ids = null, specs = [], rows = null } = {}) {
  if (kind === 'step') return p4Items(splitLines(text));
  if (kind === 'later') return k9(text, LATER_MAX, K9_LATER_TAIL).map((g) => ({ file: LATER_NAME, ...g }));
  if (kind !== 'spec' && kind !== 'plan') throw new Error(`writeItems: unknown kind ${kind}`);
  const unfilled = unfilledSet();
  const f = scanFile(kind, text);
  const { k3, k4, k5 } = tableItems(f);
  let k6Items;
  let rest;
  if (kind === 'spec') {
    k6Items = id === null || other === null ? [] : k6Spec(id, scanFile('plan', other));
    rest = [...k7(f, unfilled), ...(ids === null ? [] : k8(idsOf(f, unfilled), ids)), ...k9(text, SPEC_MAX, K9_SPEC_TAIL), ...k10(f, unfilled), ...k12(f, unfilled)];
  } else {
    k6Items = [...k6Plan(f), ...[...specs].sort(naturalCompare).flatMap((sid) => k6Spec(sid, f))];
    const stepRows = templateStepRows(f.flat);
    rest = [...k9(text, PLAN_MAX, K9_PLAN_TAIL), ...k11(f), ...k13(f, unfilled), ...k14(stepRows, rows), ...k15(stepRows), ...p4Items(f.lines)];
  }
  const name = kind === 'plan' ? 'PLAN.md' : (id === null ? null : `SPEC-${id}.md`);
  const items = [...k1(f), ...k2(f, unfilled, id), ...k3, ...k4, ...k5, ...k6Items, ...rest];
  return name === null ? items : items.map((g) => ({ file: name, ...g }));
}

/** The kind of a file written: 'plan', 'spec' or 'step' for `<home>\\plan\\<id8>\\PLAN.md`, `SPEC-<id>.md`, `step-*.md`, and 'later' for `PLAN-LATER.md` there; else null. */
export function writtenKind(file) {
  const m = /[\\/]plan[\\/][0-9a-f]{8}[\\/]([^\\/]+)$/i.exec(String(file ?? ''));
  if (!m) return null;
  if (m[1] === 'PLAN.md') return 'plan';
  if (m[1] === LATER_NAME) return 'later';
  if (SPEC_NAME.test(m[1])) return 'spec';
  return /^step-.*\.md$/i.test(m[1]) ? 'step' : null;
}

const answerC = (text) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } });
/** The most item lines hook C prints; the others are named by a count. */
const MAX_ITEM_LINES = 12;

/**
 * The stdout of hook C for a PostToolUse payload of `write` or `edit` by a session a hook acts on (actContext: a session the
 * human talks to in its folder, a subagent whose plan folder exists): the items of the file on disk (writeItems), the first 12
 * of them with a count of the rest, or null (no byte) when the file gives no item. A spec write also reads K6 against the PLAN.md beside it and K8 against the last
 * `ids` record of the file in the session's state file; after its checks it appends an `ids` record when the ids differ from
 * that one. A plan write reads K6 for the spec files beside it and K14 against the last `rows` record of the file; after its checks
 * it appends a `rows` record (planStepRows) when the rows differ from that one.
 */
export function planWriteAnswer(input) {
  const ctx = actContext(input, { writeCall: true });
  if (!ctx) return null;
  const ti = input.tool_input !== null && typeof input.tool_input === 'object' ? input.tool_input : {};
  const path = ti.file_path ?? ti.path;
  const kind = writtenKind(path);
  if (kind === null || !existsSync(path) || (kind === 'spec' && !isFileAt(path))) return null;
  const file = normDir(path);
  const text = readFileSync(path, 'utf8');
  let items;
  if (kind === 'spec') {
    const planBeside = join(dirname(path), 'PLAN.md');
    const other = existsSync(planBeside) ? readFileSync(planBeside, 'utf8') : null;
    const last = readRecords(ctx.sessionId).filter((r) => r.event === 'ids' && r.file === file).at(-1);
    items = writeItems(kind, text, { id: specStepId(path), other, ids: last?.ids ?? null });
    const ids = specIds(text);
    if (last === undefined || JSON.stringify(last.ids) !== JSON.stringify(ids)) appendRecord(ctx.sessionId, { event: 'ids', time: now().toISOString(), file, ids });
  } else if (kind === 'plan') {
    const last = readRecords(ctx.sessionId).filter((r) => r.event === 'rows' && r.file === file).at(-1);
    items = writeItems(kind, text, { specs: specFilesOf(dirname(path)).map((s) => s.id), rows: last?.rows ?? null });
    const rows = planStepRows(text);
    if (last === undefined || JSON.stringify(last.rows) !== JSON.stringify(rows)) appendRecord(ctx.sessionId, { event: 'rows', time: now().toISOString(), file, rows });
  } else {
    items = writeItems(kind, text);
  }
  if (items.length === 0) return null;
  const name = path.replace(/^.*[\\/]/, '');
  const shown = items.slice(0, MAX_ITEM_LINES);
  const lines = ['plan-write.mjs (the write went as written):',
    ...shown.map((g) => `${g.file ?? name}${g.line === undefined ? '' : `:${g.line}`}: ${g.text}`)];
  if (items.length > shown.length) lines.push(`and ${items.length - shown.length} more.`);
  if (shown.some((g) => g.key === 'K2' || g.key === 'K3')) lines.push(`The fields and the tables of ${name}: ${kind === 'spec' ? SPEC_TEMPLATE_FILE : TEMPLATE_FILE}.`);
  return answerC(lines.join('\n'));
}

// ---- the command plan-make.mjs (section 12) ------------------------------------------------------------------------

/**
 * The plan of the session `--id <id>` names, else `DSH_SESSION_ID`, else `session-<CLAUDE_CODE_SESSION_ID>`, in `cwd`.
 * An empty variable counts as not set. `argv` is the command's arguments. Returns `{code, out, err}`: out is the lines
 * for stdout, err the line for stderr (exit 1: no id, an id that does not match, a file that cannot be written). The command gets no
 * payload: its two lines of err for an id are Claude Code's words when DSH_SESSION_ID is not set (empty counts as not set) and
 * CLAUDECODE is `1` (Claude Code sets it in the subprocesses it starts); else they are DSH's, as they were.
 */
export function makeOwnPlan(env, cwd, argv = []) {
  const i = argv.indexOf('--id');
  const claude = env.CLAUDE_CODE_SESSION_ID;
  const id = i >= 0 ? argv[i + 1] : (env.DSH_SESSION_ID || (claude ? `session-${claude}` : undefined));
  const cc = !env.DSH_SESSION_ID && String(env.CLAUDECODE) === '1';
  if (id === undefined || id === '') {
    return { code: 1, out: [], err: cc ? 'plan-make.mjs: no session id: pass --id <id>, or set CLAUDE_CODE_SESSION_ID.' : 'plan-make.mjs: no session id: pass --id <id>, or set DSH_SESSION_ID. CLAUDE_CODE_SESSION_ID is read when DSH_SESSION_ID is not set.' };
  }
  const ctx = sessionPaths(id, cwd);
  if (ctx === null) {
    return { code: 1, out: [], err: cc ? `plan-make.mjs: the session id "${id}" does not start with 8 characters from 0-9 and a-f, after an optional "session-".` : `plan-make.mjs: the session id "${id}" does not match ^(session-)?([0-9a-f]{8}).` };
  }
  const out = [];
  try {
    const made = makePlan(ctx, now());
    const was = (m) => (m ? ' (made now)' : ' (it was there)');
    out.push(`Plan of this session: ${ctx.planFile}${was(made.plan)}.`);
  } catch (e) {
    return { code: 1, out: [], err: `plan-make.mjs: cannot write in ${ctx.planDir}: ${e.message}` };
  }
  return { code: 0, out, err: '' };
}
