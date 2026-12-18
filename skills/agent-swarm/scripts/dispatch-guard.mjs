// dispatch-guard.mjs - PreToolUse command hook in Claude Code's format for Claude Code's `Agent` tool, run by cc-hook.mjs. The hook
// scripts read the payload in the shape cc-hook.mjs translates to: tool_name `subagent` for an `Agent` (or `Task`) call, the other
// tool names as Claude Code gives them.
//
// A call to `subagent` is checked by these rules alone, in this order, and the first refusal is the one given: its prompt has a
// `Piece:` line (worded for an `Agent` call); `tool_input.subagent_type` is one of the seven `agent-swarm:agent-swarm-<type>`; when
// that type is designer, lead or investigator, the prompt has a line `Opened: <value>`. The value is free (a place and the part of
// the Reason as it stands there, or `no source — <why>`); a missing line means the session sent a question or an open piece with the
// human's words for the thing, and opened no place for the parts of its Reason (SKILL.md 10.5). `run_in_background` is not read: a
// missing value, `true`, `false` and any other value pass. No provider, model or effort is checked, no settings file is read, and
// settings.mjs is not loaded.
// Output: Claude Code's JSON decision on stdout, exit 0 (https://code.claude.com/docs/en/hooks, "JSON output");
// exit 2 does not block through Windows PowerShell 5.1.
import { readFileSync } from 'node:fs';

const SUBAGENT = /^subagent$/i;
// `[ \t]*`, not `\s*`: the value must be on the Piece line itself, not the next line's first word.
const PIECE_LINE = /^[ \t]*Piece:[ \t]*\S/m;
// A Claude Code prompt has no `agent-swarm:` line: `subagent_type` names the type.
const TEMPLATE = 'Piece: <n> of <N> — <the plan\'s path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this '
  + 'one shares with them, the pieces that wait and why> | whole — <the plan\'s path, step and piece; what ties the work '
  + 'together>\n'
  + 'His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages; '
  + 'then what this piece gives him toward it>\n'
  + 'Task: ...\nContext: ...\nAcceptance: ...\nReturn: ...\nDo not: ...';
const CC_TYPE = /^agent-swarm:agent-swarm-(lead|designer|investigator|implementer|test-writer|reviewer|helper)$/;
// The types whose prompt has a line `Opened: <value>`, and that line. `[ \t]*` as in PIECE_LINE: the value is on the line itself.
const OPEN_TYPES = ['designer', 'lead', 'investigator'];
const OPENED_LINE = /^[ \t]*Opened:[ \t]*\S/m;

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

const NO_PIECE = 'the Agent prompt has no "Piece:" line. Load the agent-swarm skill and write down the pieces of '
  + 'the work first (its section 2: one product per piece). Its section 3 says which pieces start together and which '
  + 'work stays with one agent. Then dispatch in its format:\n'
  + TEMPLATE;

const noOpened = (name, type) => `the ${name} prompt for ${type === 'investigator' ? 'an' : 'a'} ${type} has no "Opened:" line in its Context. `
  + 'A question or an open piece goes out with the step\'s Reason, how the thing runs now (input -> current behavior -> reader or caller), its parts named as they stand where they live, seen by you. '
  + 'His words for the thing are not its Reason. Open the places until you have seen the parts, and stop there: past the Reason the work is the agent\'s. '
  + 'Then, per part of the Reason, a line in Context:\n'
  + 'Opened: <its place: a path with its lines, an address, or the command that shows it> — <the part as it stands there>\n'
  + 'When you opened no source for this piece:\n'
  + 'Opened: no source — <why>';

const call = input.tool_input ?? {};
if (!PIECE_LINE.test(prompt)) deny(NO_PIECE);
if (typeof call.subagent_type !== 'string' || !CC_TYPE.test(call.subagent_type)) {
  deny(`the Agent call names subagent_type "${String(call.subagent_type ?? '')}". With the plugin agent-swarm on, a call with no type, `
    + 'or of type general-purpose, claude or fork, is written as one of the seven agents agent-swarm:agent-swarm-<type> '
    + '(designer, lead, investigator, implementer, test-writer, reviewer, helper) and in the skill\'s form:\n'
    + TEMPLATE);
}
const type = CC_TYPE.exec(call.subagent_type)[1];
if (OPEN_TYPES.includes(type) && !OPENED_LINE.test(prompt)) deny(noOpened('Agent', type));
process.exit(0);
