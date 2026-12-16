// plan-dispatch.mjs - PreToolUse command hook in Claude Code's format, run by DeepSeek Harness through its Claude Code
// hooks bridge (profiles\claude\claude-hooks\hooks.json) on the `subagent` tools. Hook B of the plan hooks; the logic is
// in plan-lib.mjs beside this file.
//
// For a session the human talks to (`session-<uuid>`), in the folder it works in, and for a subagent session whose plan
// folder exists, a `subagent` call is refused in two cases, so that work is not sent out before the plan has its steps, and
// a step that sends out several sessions is not started before a second session has read it:
//   R1 the Steps table of PLAN.md has no filled row (a session the human talks to gets PLAN.md made here from the template
//      when it has no plan, and its call is refused; no spec file is made);
//   R2 a step in work sends out two or more sessions and no `review-step-<n>.md` has text, unless the call is a
//      reviewer's: its prompt starts with `agent-swarm: reviewer`, or, for a Claude Code payload (which comes through
//      cc-hook.mjs, on `Agent`), its `subagent_type` is `agent-swarm:agent-swarm-reviewer` and the prompt's first line
//      is not read. A call whose `Piece:` line names a step in work (`step <n>`) is held by that step's review alone.
// A subagent session is acted on when its plan folder exists; without the folder, no byte and the call goes on. An error
// prints no byte, is logged to errors.log in the plan state folder (plan-lib.mjs, stateDir), and exits 0.
// Output: Claude Code's JSON decision on stdout, exit 0 (https://code.claude.com/docs/en/hooks, "JSON output");
// exit 2 does not block through Windows PowerShell 5.1.
import { runHook, planDispatchAnswer } from './plan-lib.mjs';

runHook('plan-dispatch.mjs', planDispatchAnswer);
