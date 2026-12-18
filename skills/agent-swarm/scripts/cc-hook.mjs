// cc-hook.mjs - the front script of the Claude Code plugin of the skill agent-swarm. Claude Code's hook rows
// (hooks\hooks.json at the plugin's root) start it as
//   node "<this file>" <arg>        with a Claude Code hook payload (JSON) on stdin.
// <arg> is the file name of one of the six hook scripts in this folder, or one of `agent-type`, `map`, `timer`,
// `timer-start`, `timer-stop`, `moments`, `reload`, `summary`.
//
// A hook script's file name (plan-file.mjs, called-files.mjs, dispatch-guard.mjs, plan-dispatch.mjs, plan-write.mjs,
// scope-words-guard.mjs): the payload is changed into the shape the scripts read (translate below), the script
// is run with node from this folder with the changed payload on stdin, and its stdout, stderr and exit code are the
// ones this script gives. The six scripts are not edited; a file name that is not one of the six runs no file.
// `dispatch-guard.mjs` and `plan-dispatch.mjs` act, on a PreToolUse payload of an Agent call, when the call's `subagent_type`
// is missing, empty, `general-purpose`, `claude` or `fork`, or begins with `agent-swarm`. For any other type (an agent of another
// plugin, a built-in one, the user's own) no file runs: exit code 0, no byte. The name is read in lower case, with blanks and `_`
// as `-`. `agent-type` acts on the seven types alone, so it needs no such check.
// `agent-type`: a PreToolUse payload of an Agent call whose `subagent_type` is one of the seven agents of this plugin gets the
//   decision `allow` with `updatedInput`: the call's tool_input with the type's model and effort of the user's settings
//   (settings.mjs), and, for a call made by a called agent, the caller's line at the end of the prompt; `additionalContext`
//   says when a set value replaced a model or lowered an effort the call named. A problem in the type's model or effort
//   setting gives the decision `deny` with its line. A payload of another kind gets no byte.
// `map`: a SessionStart payload of main gets the problems of the user's settings as `systemMessage`, one line each, and no
//   byte when there are none.
// `moments`, `reload`: a SessionStart payload gets the text of hook-texts.mjs as additionalContext; another event, no byte.
//   For main, `moments` ends with the line of the timer's minutes (MARKS_TEXT filled from the user's settings), which is left
//   out when settings.mjs cannot be loaded or read. For main, `reload` gives CC_RELOAD filled with the path of main's PLAN.md and
//   the names of the spec files beside it (CC_RELOAD_NO_SPEC with the path alone when none stands there), found from the payload's
//   session id and cwd by `reloadPlan` of plan-lib.mjs, which makes no file; a session with no plan, or with the plan the plugin
//   made and nobody filled in, gets no byte. For a called agent, of this plugin or not, `reload` gives the prompt its caller sent,
//   word for word from the agent's own log, or CC_PROMPT_LOST with the log's path when the log gives none that fits.
// `summary`: a PreCompact payload gets CC_SUMMARY, or CC_SUMMARY_AGENT in a called agent, as plain text: Claude Code adds the stdout
//   of this event to the instructions for the summary. Another event, no byte.
// `timer`, `timer-start`, `timer-stop`: the payload as Claude Code gave it goes to the functions of cc-timer.mjs, for `timer` with
//   the marks of the user's settings.
// A bad argument: one line on stderr (it lists the arguments), exit code 1, no byte on stdout. A payload that is not a JSON
// object, or an error inside the route: the same for a hook script, `agent-type` and `map`; for `timer`, `timer-start`,
// `timer-stop`, `moments`, `reload` and `summary` the line is the same and the exit code is 0 (the hooks design shared part 4).
// settings.mjs, hook-texts.mjs, plan-lib.mjs (`reload` of main) and cc-timer.mjs are imported by the argument that uses them, at
// its call; a hook script's route imports none of them.
// The layout and the rows: the plugin's interface design; the reasons: spec M2, M7, M13; spec M5, M25.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK_SCRIPTS = new Set(['plan-file.mjs', 'called-files.mjs', 'dispatch-guard.mjs', 'plan-dispatch.mjs',
  'plan-write.mjs', 'scope-words-guard.mjs']);
// The arguments that answer on their own, in the order the error line lists them. SOFT ones end with exit code 0 on an error.
const ANSWERS = ['agent-type', 'map'];
const SOFT = ['timer', 'timer-start', 'timer-stop', 'moments', 'reload', 'summary'];
const ARGUMENTS = [...HOOK_SCRIPTS, ...ANSWERS, ...SOFT];
const PLUGIN = 'agent-swarm';
const TYPES = ['lead', 'designer', 'investigator', 'implementer', 'test-writer', 'reviewer', 'helper'];
const AGENT_FILE = new RegExp(`^${PLUGIN}:${PLUGIN}-(${TYPES.join('|')})$`); // `subagent_type` and `agent_type` of the seven
// The Agent types, besides a name that begins with PLUGIN, on which the hook scripts of PASS_FOREIGN act; for any other type they end at once.
const ACTED_TYPES = new Set(['general-purpose', 'claude', 'fork']);
const PASS_FOREIGN = new Set(['dispatch-guard.mjs', 'plan-dispatch.mjs']); // the hook scripts that end at once for another type
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']; // lowest first
const LEAD_TYPES = new Set(['lead', 'designer']); // the two agent files that preload the skill (a compaction drops its text)
// Where the `reload` text of an agent ends and its caller's line begins, the same for the prompt of a call, and where the
// `moments` text ends and the line of the timer's minutes begins.
const RELOAD_JOIN = '\n';
const PROMPT_JOIN = '\n\n';
const MOMENTS_JOIN = '\n\n';
const CONTEXT_LIMIT = 10_000; // the most characters a hook can add to the context

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isAgentCall = (p) => p.tool_name === 'Agent' || p.tool_name === 'Task';
const hasAgentId = (p) => typeof p.agent_id === 'string' && p.agent_id !== '';
const isCalledAgent = (p) => hasAgentId(p) && p.agent_type !== 'fork'; // a fork carries main's conversation
const importHere = (name) => import(pathToFileURL(join(HERE, name)).href);

function fail(text) {
  process.stderr.write(`cc-hook.mjs: ${text}\n`);
  process.exitCode = 1;
}

// A fault of an argument that must refuse nothing: the line, exit code 0, no byte on stdout.
function failSoft(text) {
  process.stderr.write(`cc-hook.mjs: ${text}\n`);
  process.exitCode = 0;
}

function readPayload() {
  let raw;
  try { raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { throw new Error(`cannot read stdin: ${e.message}`); }
  let payload;
  try { payload = JSON.parse(raw); } catch { throw new Error('the payload on stdin is not JSON'); }
  if (!isObject(payload)) throw new Error('the payload on stdin is not a JSON object');
  return payload;
}

// Claude Code's payload in the shape the six scripts read: their input shape.
function translate(payload) {
  const out = { ...payload };
  // `Agent` and its alias `Task` are the scripts' `subagent`; another tool name stays.
  if (isAgentCall(payload)) out.tool_name = 'subagent';
  // The scripts take main's session id as `session-<uuid>` and a called agent's as its bare id; Claude Code gives the main
  // session's bare uuid in both, and `agent_id` in a called agent.
  if (typeof payload.agent_id === 'string' && payload.agent_id !== '') out.session_id = payload.agent_id;
  else if (typeof payload.session_id === 'string' && payload.session_id !== '') out.session_id = `session-${payload.session_id}`;
  return out;
}

// True for a PreToolUse payload of an Agent call whose `subagent_type` is not one the hook scripts act on. The type is read trimmed, in
// lower case, with each blank and `_` as `-`; a type that is missing, empty or not text is none, and the scripts act on it.
function isForeignCall(payload) {
  if (payload.hook_event_name !== 'PreToolUse' || !isAgentCall(payload)) return false;
  const type = isObject(payload.tool_input) ? payload.tool_input.subagent_type : undefined;
  const name = typeof type === 'string' ? type.trim().toLowerCase().replace(/[\s_]/g, '-') : '';
  return name !== '' && !ACTED_TYPES.has(name) && !name.startsWith(PLUGIN);
}

function runScript(name, payload) {
  const r = spawnSync(process.execPath, [join(HERE, name)], {
    input: JSON.stringify(translate(payload)),
    stdio: ['pipe', 'inherit', 'inherit'],
    windowsHide: true,
  });
  if (r.error) return fail(`cannot run ${name}: ${r.error.message}`);
  if (r.status === null) return fail(`${name} ended on the signal ${r.signal}`);
  process.exitCode = r.status;
}

// The type of an Agent call, or null: the type of its `subagent_type` when that is one of the seven. A Claude Code prompt has no
// `agent-swarm: <type>` line, so the prompt is not read.
function typeOfCall(input) {
  const m = typeof input.subagent_type === 'string' ? AGENT_FILE.exec(input.subagent_type) : null;
  return m ? m[1] : null;
}

const settingsKey = (type) => type.replace('-', '_'); // test-writer -> test_writer

// The PreToolUse answer for an Agent call of one of the seven types (the settings design (2), (3); the hooks design shared part 4).
async function agentTypeAnswer(payload) {
  if (payload.hook_event_name !== 'PreToolUse' || !isAgentCall(payload)) return '';
  const input = payload.tool_input;
  if (!isObject(input)) return '';
  const type = typeOfCall(input);
  if (type === null) return '';
  const key = settingsKey(type);
  const settings = (await importHere('settings.mjs')).readSettings();

  const problems = settings.problems.filter((p) => p.key === `${key}_model` || p.key === `${key}_effort`);
  if (problems.length > 0) {
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: problems.map((p) => `agent-swarm settings: ${p.line}`).join('\n'),
      },
    });
  }

  const updated = { ...input };
  const lines = [];
  const set = settings.types[type];
  // The model: a set one goes in, also over the model the call names; an unset one leaves the call's. The reader accepts the
  // four aliases alone (`inherit` is a problem there), so `inherit` never reaches `updatedInput`.
  if (set.modelSet) {
    updated.model = set.model;
    const named = typeof input.model === 'string' ? input.model : undefined;
    if (named !== undefined && named.trim() !== '' && named.trim().toLowerCase() !== set.model) {
      lines.push(`agent-swarm settings: this ${type} agent runs on ${set.model}, the user's setting ${key}_model, not on ${named} as the call named.`);
    }
  }
  // The effort: a set one is the most the type uses. The call's own stays when it is one of the five and not above the set one;
  // else (none named, or a word that is none of the five, or one above) the set one goes in, with a line for the one above.
  if (set.effortSet) {
    const named = typeof input.effort === 'string' ? input.effort : undefined;
    const rank = named === undefined ? -1 : EFFORTS.indexOf(named.trim().toLowerCase());
    if (rank === -1) updated.effort = set.effort;
    else if (rank > EFFORTS.indexOf(set.effort)) {
      updated.effort = set.effort;
      lines.push(`agent-swarm settings: this ${type} agent runs at effort ${set.effort}, the most the user's setting ${key}_effort allows, not at ${named} as the call named.`);
    }
  }
  // The caller's line: a called agent's call tells the new agent who called it.
  if (hasAgentId(payload) && typeof input.prompt === 'string') {
    const { CLAUDE_CODE, fill } = await importHere('hook-texts.mjs');
    updated.prompt = `${input.prompt}${PROMPT_JOIN}${fill(CLAUDE_CODE.CALLER_LINE, { caller: payload.agent_id })}`;
  }

  if (JSON.stringify(updated) === JSON.stringify(input)) return '';
  const output = { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: updated };
  if (lines.length > 0) output.additionalContext = lines.join('\n');
  return JSON.stringify({ hookSpecificOutput: output });
}

// The problems of the user's settings (the settings design (2)) as the systemMessage of a SessionStart of main, one line each; no byte
// when there are none.
async function mapAnswer(payload) {
  if (payload.hook_event_name !== 'SessionStart' || hasAgentId(payload)) return '';
  const { problems } = (await importHere('settings.mjs')).readSettings();
  if (problems.length === 0) return '';
  return JSON.stringify({ systemMessage: problems.map((p) => `agent-swarm settings: ${p.line}`).join('\n') });
}

// The id of an agent's caller when that is an agent (the `.parent` file of cc-timer.mjs holds an agent id, or `main`), else null.
async function callerOf(payload) {
  const parent = (await importHere('cc-timer.mjs')).readParent(payload, process.env);
  const id = typeof parent === 'string' ? parent.trim() : '';
  return id !== '' && id !== 'main' ? id : null;
}

// The line of the timer's minutes: MARKS_TEXT filled with the check and close marks of the user's settings (no settings
// file: env alone). '' when settings.mjs cannot be loaded or read; the text it ends then stands without it.
async function marksLine(texts) {
  try {
    const { marks } = (await importHere('settings.mjs')).readSettings();
    return texts.fill(texts.CLAUDE_CODE.MARKS_TEXT, { think: texts.fmtMin(marks.thinkMs), close: texts.fmtMin(marks.closeMs) });
  } catch {
    return '';
  }
}

// The `reload` text of main: CC_RELOAD with main's PLAN.md and the spec files beside it (CC_RELOAD_NO_SPEC when there is none); '' when the
// session has no plan or only the blank one. The payload goes through `translate` so that the plan is found as hook A finds it.
async function mainReloadText(texts, payload) {
  const found = (await importHere('plan-lib.mjs')).reloadPlan(translate(payload));
  if (found === null) return '';
  if (found.specs.length === 0) return texts.fill(texts.CC_RELOAD_NO_SPEC, { plan: found.plan });
  return texts.fill(texts.CC_RELOAD, { plan: found.plan, specs: found.specs.join(', ') });
}

// The text of a log's row that is a message to the agent; '' for another row and for a tool result.
function messageText(row) {
  if (!isObject(row) || row.type !== 'user' || !isObject(row.message)) return '';
  const { content } = row.message;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content) || content.some((part) => part.type === 'tool_result')) return '';
  return content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
}

// The first message in an agent's log, which is the prompt its caller sent; '' when the log has none or cannot be read.
function firstMessage(log) {
  try {
    for (const line of readFileSync(log, 'utf8').split('\n')) {
      const text = line.trim() === '' ? '' : messageText(JSON.parse(line));
      if (text !== '') return text;
    }
  } catch { /* '' makes `reload` name the log */ }
  return '';
}

// The `reload` text of a called agent: its prompt, which the summary shortens, put back from its log (`transcript_path` is main's, also in
// an agent). A prompt that an agent sent ends with the caller's line (agentTypeAnswer), so that line goes in by itself only when the
// prompt does not. The two types that preload the skill are told to load it again.
async function agentReloadText(texts, payload) {
  const m = typeof payload.agent_type === 'string' ? AGENT_FILE.exec(payload.agent_type) : null;
  const skill = m && LEAD_TYPES.has(m[1]) ? [texts.CC_RELOAD_AGENT] : [];
  const log = join(payload.transcript_path.replace(/\.jsonl$/, ''), 'subagents', `agent-${payload.agent_id}.jsonl`);
  const prompt = firstMessage(log);
  const back = [...skill, `${texts.CC_PROMPT_BACK}${PROMPT_JOIN}${prompt}`].join(RELOAD_JOIN);
  if (prompt !== '' && back.length <= CONTEXT_LIMIT) return back;
  const caller = m ? await callerOf(payload) : null;
  const line = caller === null ? [] : [texts.fill(texts.CLAUDE_CODE.CALLER_LINE, { caller })];
  return [...skill, texts.fill(texts.CC_PROMPT_LOST, { log }), ...line].join(RELOAD_JOIN);
}

// The instructions for the summary of a compaction, on PreCompact.
async function summaryAnswer(payload) {
  if (payload.hook_event_name !== 'PreCompact') return '';
  const texts = await importHere('hook-texts.mjs');
  return isCalledAgent(payload) ? texts.CC_SUMMARY_AGENT : texts.CC_SUMMARY;
}

// the hooks design M21 and M6: the SessionStart texts `moments` and `reload`.
async function sessionAnswer(arg, payload) {
  if (payload.hook_event_name !== 'SessionStart') return '';
  const texts = await importHere('hook-texts.mjs');
  let text = '';
  if (arg === 'moments') {
    if (!hasAgentId(payload)) {
      const line = await marksLine(texts);
      text = line === '' ? texts.CC_MOMENTS : `${texts.CC_MOMENTS}${MOMENTS_JOIN}${line}`;
    }
  } else if (!hasAgentId(payload)) {
    text = await mainReloadText(texts, payload);
  } else if (isCalledAgent(payload)) {
    text = await agentReloadText(texts, payload);
  }
  if (text === '') return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
}

// the hooks design M5: the timer's three arguments. The payload goes to cc-timer.mjs as Claude Code gave it. `timer` takes the
// marks of the user's settings (read from env alone: no settings file); the other two take none.
async function timerRoute(arg, payload) {
  const timer = await importHere('cc-timer.mjs');
  if (arg === 'timer-stop') {
    const answer = timer.stopRecord(payload, process.env);
    return answer === null || answer === undefined ? '' : JSON.stringify(answer);
  }
  if (arg === 'timer-start') {
    timer.startRecord(payload, process.env, Date.now());
    return '';
  }
  const { marks } = (await importHere('settings.mjs')).readSettings();
  const answer = timer.timerAnswer(payload, process.env, Date.now(), marks);
  return answer === null || answer === undefined ? '' : JSON.stringify(answer);
}

async function main() {
  const arg = process.argv[2];
  if (!ARGUMENTS.includes(arg)) return fail(`the argument must be one of ${ARGUMENTS.join(', ')}; got ${JSON.stringify(arg ?? null)}`);
  const soft = SOFT.includes(arg);
  let payload;
  try { payload = readPayload(); } catch (e) { return (soft ? failSoft : fail)(e.message); }
  try {
    if (PASS_FOREIGN.has(arg) && isForeignCall(payload)) return;
    if (HOOK_SCRIPTS.has(arg)) return runScript(arg, payload);
    let out;
    if (arg === 'agent-type') out = await agentTypeAnswer(payload);
    else if (arg === 'map') out = await mapAnswer(payload);
    else if (arg === 'moments' || arg === 'reload') out = await sessionAnswer(arg, payload);
    else if (arg === 'summary') out = await summaryAnswer(payload);
    else out = await timerRoute(arg, payload);
    if (out) process.stdout.write(out);
    if (process.exitCode === undefined) process.exitCode = 0;
  } catch (e) {
    (soft ? failSoft : fail)(e && e.message ? e.message : String(e));
  }
}

await main();
