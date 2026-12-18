// dispatch-guard.mjs - PreToolUse command hook in Claude Code's format, run by DeepSeek Harness through its Claude Code
// hooks bridge (profiles\claude\claude-hooks\hooks.json) on the subagent tools, and run for Claude Code's `Agent` tool by
// cc-hook.mjs. The key `harness: 'claude-code'` on a payload marks it as Claude Code's; a payload without it is DSH's.
//
// A payload without `harness` (DSH). It enforces the three invariants of the `agent-swarm` skill that a mechanical check
// can decide from the payload alone and that no instruction from the human makes right. The skill's other rules (the effort
// floor, the model choice, the section list, the header order) are defaults the human can override, so they stay in the
// skill, except the model and the effort of a type that the user set in the settings file: R5 holds a call to those.
// The profile has one delegation tool, `subagent`, whose call picks the model and effort; the other
// names stay matched so that a re-added tool is checked too.
//   R2 `subagent_fork` with a line `agent-swarm: reviewer` is denied. A fork inherits this conversation, so
//      it is the author's context re-reading the author's work; labelling that a review makes the log claim a review
//      that did not happen. The same call without that line passes.
//   R3 `subagent` sets the `provider`, `model` and `reasoning_effort` arguments. Without them `subagent` runs the
//      session model at the session effort: the model and the effort were left to a default instead of decided
//      (SKILL.md sections 8 and 9). The values are free, and the prompt is not read for them: the models the session
//      may pick are the ones `list_subagent_models` reports, and the human can ask for an effort the skill does not
//      name. R3 applies to `subagent`; the other subagent tools are checked by R2 and R4. A call of a type whose set
//      effort is `none` (R5) is not asked for `reasoning_effort`.
//   R4 `subagent`, `subagent_claude_code`, `subagent_fork`, `subagent_reader`, `subagent_opus`, `subagent_sonnet`: the
//      prompt has a line `Piece: <value>`. The value is free (`2 of 3 — ...` for one piece of a split, `whole — ...`
//      with what ties the work together). A missing line means the session dispatched without the skill's form, or
//      sent one subagent the task without writing down its pieces (SKILL.md sections 2 and 3).
//   R5 `subagent` whose prompt's first line with text is `agent-swarm: <type>` (a type of the seven): the type's model and
//      effort are read through readSettings({ harness: 'dsh' }) (settings.mjs; the file AGENT_SWARM_SETTINGS, else
//      ~/.agent-swarm/settings.json), and a key the user did not set is not checked. Refused, in this order: a problem in
//      the type's model or effort key; a `model` (and a `provider`, when the set value names one) that is not the set one;
//      a `reasoning_effort` above the set effort (low < medium < high < xhigh < max); a `reasoning_effort` when the set
//      effort is `none`. The texts are the settings design (2) and (3). A prompt with no such first line gets R3 as it was.
//      The model refusal names the file as the reader's fix line names it for the same environment (dshWhere of settings.mjs).
//      settings.mjs is loaded by an import() where R5 calls the reader, and nowhere else in this file: a payload that does not
//      reach R5 is answered with no load of it. A copy of this folder without settings.mjs ends a payload that reaches R5 with
//      exit code 1 and no byte on stdout.
// `workflow` builds its prompts inside a script; a text check cannot apply R2-R4 per dispatch, so it is not matched.
//
// A payload with `harness: 'claude-code'` is checked by these rules alone, in this order, and the first refusal is the one
// given: its prompt has a `Piece:` line (R4, worded for an `Agent` call); `tool_input.subagent_type` is one of the seven
// `agent-swarm:agent-swarm-<type>`; when that type is designer, lead or investigator, the prompt has a line
// `Opened: <value>` (R6, a rule of this payload alone). The value is free (a place and the part of the Reason as it stands
// there, or `no source — <why>`); a missing line means the session sent a question or an open piece with the human's words
// for the thing, and opened no place for the parts of its Reason (SKILL.md 10.5). `run_in_background` is not read: a
// missing value, `true`, `false` and any other value pass. R2, R3 and R5 do not apply: no provider, model or effort is
// checked, no settings file is read, and settings.mjs is not loaded.
// Output: Claude Code's JSON decision on stdout, exit 0 (https://code.claude.com/docs/en/hooks, "JSON output");
// exit 2 does not block through Windows PowerShell 5.1.
import { readFileSync } from 'node:fs';

const SUBAGENT = /^subagent(_claude_code|_fork|_reader|_opus|_sonnet)?$/i;
// `[ \t]*`, not `\s*`: the value must be on the Piece line itself, not the next line's first word.
const PIECE_LINE = /^[ \t]*Piece:[ \t]*\S/m;
const REVIEWER_LINE = /^\s*agent-swarm\s*:\s*reviewer\b/im;
const R3_ARGS = ['provider', 'model', 'reasoning_effort'];
const TEMPLATE = 'agent-swarm: designer | lead | investigator | implementer | test-writer | reviewer | helper\n'
  + 'Piece: <n> of <N> — <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this '
  + 'one shares with them, the pieces that wait and why> | whole — <the plan\'s path, step and piece; what ties the work '
  + 'together>\n'
  + 'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; '
  + 'then what this piece gives him toward it>\n'
  + 'Task: ...\nContext: ...\nAcceptance: ...\nReturn: ...\nDo not: ...';
// A Claude Code prompt has no `agent-swarm:` line: `subagent_type` names the type.
const CC_TEMPLATE = TEMPLATE.slice(TEMPLATE.indexOf('\n') + 1);
const CC_TYPE = /^agent-swarm:agent-swarm-(lead|designer|investigator|implementer|test-writer|reviewer|helper)$/;
// R6: the types whose prompt has a line `Opened: <value>`, and that line. `[ \t]*` as in PIECE_LINE: the value is on the line itself.
const OPEN_TYPES = ['designer', 'lead', 'investigator'];
const OPENED_LINE = /^[ \t]*Opened:[ \t]*\S/m;
// The first line with text of a DSH prompt: `agent-swarm: <type>`. The type words and the end of the word are those of
// typeOfPrompt in cc-hook.mjs and of called-files.mjs, which read the same line; `trial` after the colon is not read here.
const PROMPT_TYPE = /^\s*agent-swarm\s*:\s*(lead|designer|investigator|implementer|test[ _-]?writer|reviewer|helper)(?![\p{L}\p{N}_-])/iu;
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];

let input = {};
// Strip a byte-order mark: Windows PowerShell 5.1 prepends one when it pipes text to a program.
try { input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch { process.exit(0); }
if (String(input.hook_event_name ?? '') !== 'PreToolUse') process.exit(0);
const tool = String(input.tool_name ?? '');
if (!SUBAGENT.test(tool)) process.exit(0);
const prompt = String(input.tool_input?.prompt ?? '');

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `Blocked by dispatch-guard.mjs: ${reason}`,
    },
  }));
  process.exit(0);
}

const leftOut = (v) => v === undefined || v === null || v === '';

// The text of R4: the call's name, and the template that goes with its harness.
const noPiece = (name, template) => `the ${name} prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces of `
  + 'the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which '
  + 'work stays with one agent. Then dispatch in its format:\n'
  + template;

const noOpened = (name, type) => `the ${name} prompt for ${type === 'investigator' ? 'an' : 'a'} ${type} has no "Opened:" line in its Context. `
  + 'A question or an open piece goes out with the step\'s Reason, how the thing runs now (input -> current behavior -> reader or caller), its parts named as they stand where they live, seen by you. '
  + 'His words for the thing are not its Reason. Open the places until you have seen the parts, and stop there: past the Reason the work is the agent\'s. '
  + 'Then, per part of the Reason, a line in Context:\n'
  + 'Opened: <its place: a path with its lines, an address, or the command that shows it> — <the part as it stands there>\n'
  + 'When you opened no source for this piece:\n'
  + 'Opened: no source — <why>';

if (input.harness === 'claude-code') {
  const call = input.tool_input ?? {};
  if (!PIECE_LINE.test(prompt)) deny(noPiece('Agent', CC_TEMPLATE));
  if (typeof call.subagent_type !== 'string' || !CC_TYPE.test(call.subagent_type)) {
    deny(`the Agent call names subagent_type "${String(call.subagent_type ?? '')}". With the plugin agent-swarm on, a call with no type, `
      + 'or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '
      + '(designer, lead, investigator, implementer, test-writer, reviewer, helper) and in the skill\'s form:\n'
      + CC_TEMPLATE);
  }
  const ccType = CC_TYPE.exec(call.subagent_type)[1];
  if (OPEN_TYPES.includes(ccType) && !OPENED_LINE.test(prompt)) deny(noOpened('Agent', ccType));
  process.exit(0);
}

// The type a DSH prompt names on its first line with text (`test-writer` for `test_writer`, `test writer`), or null.
function typeOfPrompt(text) {
  const first = text.split(/\r?\n/).find((line) => /\S/.test(line));
  const m = first === undefined ? null : PROMPT_TYPE.exec(first);
  return m ? m[1].toLowerCase().replace(/^test[ _-]?writer$/, 'test-writer') : null;
}

// R5. Refuses a call that differs from what the user set for the type, in the order of the head of this file; resolves to true
// when the type's set effort is `none`, for which R3 asks no `reasoning_effort`. A value the call leaves out is R3's to refuse.
// It loads settings.mjs here, at the call, so that the checks that come before it do not depend on that file.
async function holdToSettings(type, args) {
  const { readSettings, dshWhere } = await import('./settings.mjs');
  const settings = readSettings({ harness: 'dsh' });
  const key = type.replace('-', '_');
  const set = settings.types[type];
  const problem = settings.problems.find((p) => p.key === `${key}_model` || p.key === `${key}_effort`);
  if (problem) deny(`agent-swarm settings: ${problem.line}`);
  if (set.modelSet && !leftOut(args.model)) {
    const providerDiffers = set.provider !== undefined && !leftOut(args.provider) && args.provider !== set.provider;
    if (args.model !== set.model || providerDiffers) {
      const setValue = set.provider === undefined ? set.model : `${set.provider}/${set.model}`;
      const named = set.provider === undefined || leftOut(args.provider) ? args.model : `${args.provider}/${args.model}`;
      const again = set.provider === undefined ? `model ${set.model}` : `provider ${set.provider} and model ${set.model}`;
      deny(`the user's setting ${key}_model is ${setValue}, and this call names ${named}. Call again with ${again}. `
        + `To run ${type} agents on another model, the user changes ${key}_model in ${dshWhere(undefined, process.env)} (TUNING.md).`);
    }
  }
  if (!set.effortSet) return false;
  if (set.effort === 'none') {
    if (!leftOut(args.reasoning_effort)) deny(`the user's setting ${key}_effort is none: a ${type} call leaves out reasoning_effort.`);
    return true;
  }
  if (!leftOut(args.reasoning_effort)
    && EFFORT_ORDER.indexOf(String(args.reasoning_effort).toLowerCase()) > EFFORT_ORDER.indexOf(set.effort)) {
    deny(`the user's setting ${key}_effort is ${set.effort}, the most a ${type} call uses, and this call names ${args.reasoning_effort}. `
      + `Call again with ${set.effort} or a lower effort.`);
  }
  return false;
}

if (!PIECE_LINE.test(prompt)) {
  deny(noPiece(tool, TEMPLATE));
}
if (/^subagent_fork$/i.test(tool) && REVIEWER_LINE.test(prompt)) {
  deny('a subagent_fork inherits this conversation, so it is not a fresh context and cannot be the reviewer the '
    + 'agent-swarm skill means. For a review, use a fresh subagent. For a fork that re-reads the plan, '
    + 'leave out the line "agent-swarm: reviewer".');
}
if (/^subagent$/i.test(tool)) {
  const args = input.tool_input ?? {};
  const type = typeOfPrompt(prompt);
  const effortNone = type !== null && await holdToSettings(type, args);
  const required = effortNone ? R3_ARGS.filter((k) => k !== 'reasoning_effort') : R3_ARGS;
  const missing = required.filter((k) => leftOut(args[k]));
  if (missing.length) {
    deny(`a subagent call sets provider, model and reasoning_effort, but the call leaves out ${missing.join(', ')}. `
      + 'Set the provider that list_subagent_models names, the model by section 8 of the skill agent-swarm (list_subagent_models '
      + 'shows the models this session may pick) and the effort by its section 9.');
  }
}
process.exit(0);
