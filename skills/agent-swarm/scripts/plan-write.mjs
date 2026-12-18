// plan-write.mjs - PostToolUse command hook in Claude Code's format, run by DeepSeek Harness through its Claude Code
// hooks bridge (profiles\claude\claude-hooks\hooks.json) on the `write` and `edit` tools. Hook C of the plan hooks; the
// logic is in plan-lib.mjs beside this file.
//
// After a write of `<home>\plan\<id8>\PLAN.md`, `SPEC-<id>.md`, `step-*.md` or `PLAN-LATER.md` by a session the human talks to
// (`session-<uuid>`), in the folder it works in, or by a subagent session whose plan folder exists, it reads the file on
// disk and prints, in `additionalContext`, the items the checks find in it (plan-lib.mjs, writeItems):
//   K1  a date or a time in a line;            K2  a heading that is not a field of the template;
//   K3  a table that is not the template's;    K4  a table cell over 200 chars;
//   K5  a State cell that is not a state (plan);
//   K6  a spec file and a plan row that name different steps, and a plan block with no row (needs the PLAN.md beside a spec);
//   K7  a requirement of the spec with no message of his and no (mine);
//   K8  an id of the spec gone since the last write (against the last `ids` record of the file);
//   K9  a spec over 10,000 chars, a plan over 10,000, a later plan (`PLAN-LATER.md`) over 10,000, which reads K9 alone;
//   K10 a requirement of the spec that no method meets;
//   K11 a step in work of the plan whose block has no `Path:` line (the goal > its part > the unit of this step > the file in hand);
//   K12 a requirement of the spec with no `because`;   K13 a rule of the plan's `How he wants the work done` with no `because`;
//   K14 a Steps row of the plan whose Reason changed and whose Step did not since the last write (against the last `rows` record of the file);
//   K15 a filled Steps row of the plan with no Reason;
//   P4  a Who cell that stands for several sessions (a step file reads P4 alone).
// It denies nothing. An item is printed at a write of its file as long as it stands (12 lines at most, then `and <k> more.`);
// a K2 or K3 item adds a last line with the path of the file's template. A file of another name, a session that is not acted
// on, and an error print no byte (an error is logged to errors.log in the plan state folder, plan-lib.mjs stateDir); exit 0.
import { runHook, planWriteAnswer } from './plan-lib.mjs';

runHook('plan-write.mjs', planWriteAnswer);
