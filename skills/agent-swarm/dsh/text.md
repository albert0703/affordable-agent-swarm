# DSH's lines of this skill

The files of this skill hold Claude Code's text. This file holds the lines where DSH's text differs, and `scripts/make-text.mjs` builds DSH's text from the files and these items. The build changes no file of the skill and has no item for a file that DSH lacks.

An item is a heading, free lines that say why the two texts differ, a `Claude Code:` label with a block, and a `DSH:` label with a block. The heading is `## <file> <label>`: `<file>` is a `.md` file of the skill, relative to its folder and written with `/`, and `<label>` is free text; the heading is unique in this file. A block is the lines between a line of four tildes and the next line of four tildes. The `Claude Code:` block holds lines of `<file>` as the file holds them, found once in it; the `DSH:` block holds the lines DSH reads in their place, and 0 lines when DSH has none. Two items of one file share no line, and an item's two blocks are not equal.

The two blocks of an item change in one edit. When a line of a file that an item holds changes, the item's `Claude Code:` block takes the new lines of the file, and its `DSH:` block takes DSH's matching change, in the same edit. `--check` finds a source line changed with no change of its item (the lines are not found in the file). It does not find an item whose `Claude Code:` block was changed with its source line while its `DSH:` block was left: the build then keeps the old DSH lines, so the blocks are changed together.

A sentence added to a file for Claude Code that has no item is built into DSH's text unchanged. When the sentence holds a name that Claude Code has and DSH lacks, the mirror test (`scripts/tests/dsh-text.test.mjs`) finds it. Where DSH needs other words, the sentence gets an item.

Commands, run in the skill's folder:

- `node scripts/make-text.mjs --check` reads this file and the files, applies the items in memory, and prints `ok: <n> items apply to <m> files`; exit 1 and a line per fault on stderr when an item does not apply.
- `node scripts/make-text.mjs --out <folder>` writes DSH's text of the files to `<folder>`.

## SKILL.md the description
T3 and T18 (spec R8, M7). In Claude Code the prompt has no `agent-swarm:` first line, since the type is `subagent_type`, and an agent's rules are its body, so the sentence on the first line and the hook message drops. DSH keeps it: its hook message gives the reading order.
Claude Code:
~~~~
description: 'Use at the start of a task (a change, a question, a search, an audit, a review) unless you can name the few tool calls that finish it, when work you kept takes more calls than you named, and before a dispatch.'
~~~~
DSH:
~~~~
description: 'Use at the start of a task (a change, a question, a search, an audit, a review) unless you can name the few tool calls that finish it, when work you kept takes more calls than you named, and before a dispatch. A session whose first line is "agent-swarm: <type>" loads it when its hook message says.'
~~~~

## SKILL.md the table, row 2
T1 (spec M19, map:7). The dispatch tool is DSH's `subagent`; in Claude Code it is an `Agent` call.
Claude Code:
~~~~
| 2. You are about to make an `Agent` call | Take the pieces that wait for no other piece. Send their agents in this one message | sections 7 to 10 | A piece that can start and is not in the message has its reason on a `Piece:` line |
~~~~
DSH:
~~~~
| 2. You are about to call `subagent` | Take the pieces that wait for no other piece. Send their agents in this one message | sections 7 to 10 | A piece that can start and is not in the message has its reason on a `Piece:` line |
~~~~

## SKILL.md 1.1
T15, T17, T20 (spec M23; the caller's O5). Three words differ on this line. The skill's folder is `${CLAUDE_SKILL_DIR}` in Claude Code and `<this skill's base directory>` in DSH. The folder of the plans without a named folder is `~/.agent-swarm/audits/` there and `~/.dsh/audits/` in DSH. In Claude Code a hook makes a lead's or a designer's plan and its start text gives the path, so only main runs the command (a sentence DSH lacks, where a lead or a designer runs it).
Claude Code:
~~~~
1.1. Main makes the plan, PLAN.md, with `node "${CLAUDE_SKILL_DIR}/scripts/plan-make.mjs"`, run in the folder the human named for the work, else in a folder of its own under `~/.agent-swarm/audits/`. A lead or a designer does not run it: its plan is the path its start text gives. The spec of a step is a file `SPEC-<id>.md` beside it, by the template the plan names.
~~~~
DSH:
~~~~
1.1. Make the plan, PLAN.md, with `node "<this skill's base directory>/scripts/plan-make.mjs"`, run in the folder the human named for the work, else in a folder of its own under `~/.dsh/audits/`. The spec of a step is a file `SPEC-<id>.md` beside it, by the template the plan names.
~~~~

## SKILL.md 2.5
T14 (spec M5, R15, R18; the settings design, row TC, TE, TF, TG, TP). Claude Code names the timer's check with no setting and no number: the plugin gives the minutes at the agent's start. DSH names the user's setting `check_minutes`, which `settings.mjs --print dsh` prints, in place of 49b33be's `thinkMs` on the `subagent-timer` row (the settings design, «The cut», row TP).
Claude Code:
~~~~
2.5. A piece whose work runs past the timer's check (the plugin gives its minutes at your start), or would make its agent compact more than once, is cut by its items into pieces that end before it.
~~~~
DSH:
~~~~
2.5. A piece whose work runs past the subagent timer's check message (`check_minutes` of the user's settings, which `settings.mjs --print dsh` prints), or would make its agent compact more than once, is cut by its items into pieces that end before it.
~~~~

## SKILL.md 4.8
T12 (spec M22). The limit of agents at one time: Claude Code's is `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`; DSH's is `maxActiveSubagents` on the `dsh-subagent` row of `cordis.patch.yml`. Both count the agents an agent starts.
Claude Code:
~~~~
4.8. **How many.** One agent per piece whose Who is an agent: the pieces give the number. The limit is the number of agents Claude Code runs at one time (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`), counting the agents your agents start. Pieces past that count wait for a slot; they are not joined to fit it.
~~~~
DSH:
~~~~
4.8. **How many.** One agent per piece whose Who is an agent: the pieces give the number. The harness runs `maxActiveSubagents` agents at one time (the `dsh-subagent` row of the profile's `cordis.patch.yml`), counting the agents your agents start. Pieces past that count wait for a slot; they are not joined to fit it.
~~~~

## SKILL.md 7.1
T2 (spec M24, R16): an `Agent` call without the key runs in the background for main and in the foreground for a called agent, so the sentence names `run_in_background: true`; it holds in both and under the dispatch guard. The sentence is added to 7.1 on the same line (the line count stays). DSH has no such sentence: its dispatch tool returns at once. DSH block: 49b33be:96.
Claude Code:
~~~~
7.1. The agents of the pieces that start now go in this one message, with a reviewer that a piece's Shown done by starts now. An `Agent` call sets `run_in_background: true`.
~~~~
DSH:
~~~~
7.1. The agents of the pieces that start now go in this one message, with a reviewer that a piece's Shown done by starts now.
~~~~

## SKILL.md 8, the table
T4, TP (spec R18; the settings design, (2), row "Text a session reads"; «The cut», row TP). In Claude Code the model of a type is the user's setting and the plugin's hook puts it into the call, so the file has no table of models: its heading is followed by 8.1. In DSH a session reads the settings with `settings.mjs --print dsh`, and one sentence stands where 49b33be's table stood. The Claude Code block is the heading line (found once in SKILL.md); the DSH block is the heading, an empty line and that sentence (lines DSH has and Claude Code lacks, as the item of the H8 row has).
Claude Code:
~~~~
## 8. The model
~~~~
DSH:
~~~~
## 8. The model

The model and the effort of a type are the user's settings: `node <skill>\scripts\settings.mjs --print dsh` prints them, with their defaults (`TUNING.md`).
~~~~

## SKILL.md 8.2
T4, TP (P41; spec R18, M25; the settings design, (2), row "Text a session reads"; «The cut», row TP): in Claude Code the model and the effort of a type are the user's settings, and the plugin's hook puts them into the call; `list_subagent_models` has no counterpart (map:11). In DSH the session runs `settings.mjs --print dsh` and calls each type with what it prints.
Claude Code:
~~~~
8.2. The model and the effort of a type are the user's settings (`TUNING.md` at the plugin's root); the plugin puts them into the `Agent` call.
~~~~
DSH:
~~~~
8.2. Before the first dispatch of a session, read `list_subagent_models` and run `node <skill>\scripts\settings.mjs --print dsh`. Call each type with the model and the effort it prints; on a 9.1 row, `high` when the printed effort is above it; an effort `none` leaves out `reasoning_effort`.
~~~~

## SKILL.md 8.3
T4 (P41; the settings design, (2), the model rule, case 2): a call that fails on the type's set model fails the same way on the second call, so the user reads the failure and changes the setting. The Claude Code line is T4's words and one sentence of the caller's (second pass of TD, "(mine)"): "Code that the second call's agent writes gets a fresh reviewer in its piece's Shown done by." It keeps the rule of 49b33be:112 that no setting replaces (spec R18: what the skill does is no setting, "when a reviewer runs"). 49b33be:112 also holds "a designer piece of a Fable session to an Opus designer", which stays out: the designer's model is the setting `designer_model`. DSH block: two sentences of TP before 49b33be:112 (the settings design, «The cut», row TP): the setting holds a piece when the guard refuses a call for it or a call fails on a set model or effort, and a model with no efforts gets `<type>_effort` `none`.
Claude Code:
~~~~
8.3. When an `Agent` call fails on its model, tell the user the model, the type's key `<type>_model` and `TUNING.md`; then call once more naming the session's model. When that call fails on the same model, the user's setting holds it: stop that piece and tell him. Code that the second call's agent writes gets a fresh reviewer in its piece's Shown done by.
~~~~
DSH:
~~~~
8.3. When the guard refuses a call for the user's setting, or a call fails on a set model or effort, tell the user the value, its key and `TUNING.md`, and stop that piece: the setting holds it. When DSH refuses the effort of a model that `list_subagent_models` shows with no efforts, tell him to set `<type>_effort` to `none`. When the model a piece needs is missing from the list, or its call fails, the piece goes to an agent on the session's model, and a designer piece of a Fable session to an Opus designer. Code written in place of Sonnet gets a fresh reviewer in its piece's Shown done by.
~~~~

## SKILL.md 9.1
T4, TP (the settings design, (2), row "Text a session reads": "Section 9 names no default effort"; «The cut», row TP). The effort of a type is the user's setting, so Claude Code's 9.1 names no default and keeps `high` for the rows below it. In DSH the effort a session calls with is the one `settings.mjs --print dsh` prints, so 9.1 says that in place of 49b33be's "`xhigh` is the default". The line names the H6 diff, and the table below holds the rows H4 to H6 in Claude Code's file and H4 to H6 and H8 in DSH's text (the item of the H8 row), so the line names no row that a side lacks.
Claude Code:
~~~~
9.1. Use `high` when the work matches a row below and changes no runtime behaviour, or when it reviews an H6 diff.
~~~~
DSH:
~~~~
9.1. The printed effort is the default. Use `high` when the work matches a row below and changes no runtime behaviour, or when it reviews an H6 diff.
~~~~

## SKILL.md 9, the H8 row
T20 (the caller, O6): the H8 row names a skill of DSH's `skill-changes`, and no Claude Code part stands for it, so the row stands in DSH's text alone. The Claude Code block is the H6 row (found once in SKILL.md); the DSH block is the H6 row and the H8 row after it (a line DSH has and Claude Code lacks: W2a of the text design). In Claude Code's file the table ends at H6, and every line after it has a number one less than at 3d1051a (the file has 227 lines, 49b33be's has 228).
Claude Code:
~~~~
| H6 | Wording, typos and formatting in comments, docstrings, CHANGELOG and READMEs with no new or changed claim about how code behaves; ruff and mypy fixes and type hints that change no runtime statement; a rename or move; a mechanical edit whose complete spec names the command that proves it |
~~~~
DSH:
~~~~
| H6 | Wording, typos and formatting in comments, docstrings, CHANGELOG and READMEs with no new or changed claim about how code behaves; ruff and mypy fixes and type hints that change no runtime statement; a rename or move; a mechanical edit whose complete spec names the command that proves it |
| H8 | One trial of a skill, by `~/.dsh/skills/skill-changes/references/tests.md` |
~~~~

## SKILL.md 10.6, the dispatch and its seven lines
T2, T3. In Claude Code the dispatch is an `Agent` call; the type is its `subagent_type`, so the template has no first line `agent-swarm: <type>` and holds seven lines, and the call sets `run_in_background: true` (T2).
DSH keeps 49b33be's line 137 and the template's first line (line 140 there).
Claude Code:
~~~~
10.6. A dispatch is an `Agent` call with `subagent_type: agent-swarm:agent-swarm-<type>`, `<type>` being designer, lead, investigator, implementer, test-writer, reviewer or helper. An `Agent` call sets `run_in_background: true`. Its prompt has no `agent-swarm:` line; it has these seven lines, in this order:

```
~~~~
DSH:
~~~~
10.6. A dispatch has these eight lines, in this order:

```
agent-swarm: designer | lead | investigator | implementer | test-writer | reviewer | helper
~~~~

## SKILL.md 10.7, the Context of a lead or a designer
T15. In Claude Code the hook makes a lead's or a designer's plan and its start text gives the path, so a Context names no folder for it, and a line that says what a Context does not name gives its reader no act: Claude Code's text has no 10.7.
The Claude Code block is the template's last line, its closing fence and the blank line after it (the lines before where 10.7 stood); the DSH block adds 49b33be's 10.7 and a blank line after them.
Claude Code:
~~~~
Do not: <scope limits; for a reviewer, "do not redesign, report the case"; for a lead, no ban on agents: a piece whose work must run with no agents goes to another type>
```

~~~~
DSH:
~~~~
Do not: <scope limits; for a reviewer, "do not redesign, report the case"; for a lead, no ban on agents: a piece whose work must run with no agents goes to another type>
```

10.7. The Context of a lead or a designer names the folder where it makes its plan (1.1).

~~~~

## SKILL.md 11, the direction row
T5. The tool that carries his words back to the agent: `SendMessage` in Claude Code, `send_message` in DSH.
Claude Code:
~~~~
| A lead's or a designer's direction, method and done for the human (1.2) | Put them to him in your next reply; send his words and their seq back by `SendMessage` |
~~~~
DSH:
~~~~
| A lead's or a designer's direction, method and done for the human (1.2) | Put them to him in your next reply; send his words and their seq back by `send_message` |
~~~~

## SKILL.md 11, the failure row
T11. Claude Code: a failure is a `<task-notification>` whose `<status>` is not `completed`, or one that brings no RETURN to your last message. DSH: its finish and failure notice words, and `[inactive]` in `list_agents`.
Claude Code:
~~~~
| A `<task-notification>` whose `<status>` is not `completed`, or one that brings no RETURN to your last message | A failure: 11.2 |
~~~~
DSH:
~~~~
| A finish notice with no RETURN to your last message; "failed before it finished"; "was stopped"; `[inactive]` in `list_agents` with no such RETURN | A failure: 11.2 |
~~~~

## SKILL.md 11, the row with no TIMER CHECK
T5. The tool that hands a result to the agent that waits on it: `SendMessage` in Claude Code, `send_message` in DSH.
Claude Code:
~~~~
| With no `TIMER CHECK:`: what is left of its work, cut into shares; or the dispatch of an agent it may not start | Shares: divide, 11.1. A dispatch: a piece of your plan, sent at your next call (section 7). A dispatch of a type you do not call (main calls the 7 types), or that your `Do not:` line forbids: send it on to your caller. When its RETURN is accepted, send its result to the agent that waits on it, by `SendMessage` |
~~~~
DSH:
~~~~
| With no `TIMER CHECK:`: what is left of its work, cut into shares; or the dispatch of an agent it may not start | Shares: divide, 11.1. A dispatch: a piece of your plan, sent at your next call (section 7). A dispatch of a type you do not call (main calls the 7 types), or that your `Do not:` line forbids: send it on to your caller. When its RETURN is accepted, send its result to the agent that waits on it, by `send_message` |
~~~~

## SKILL.md 11, main's row for a notice of an agent it did not call
T11, O9. A new row for main, in Claude Code only: a notice of an agent main did not call (a lead's agent: the notice names no lead) is left, and a timer text that tells main to send a text to an agent or to tell an agent is done as it says (`RELAY_TEXT`, `STOPPED_TEXT` of the hooks design, «Shared part 1»). DSH has no such row: its block is 0 lines.
Claude Code:
~~~~
| A `<task-notification>` of an agent you did not call; a timer text that tells you to send a text to an agent, or to tell an agent | The notice: leave it. The text: do as it says, then go on |
~~~~
DSH:
~~~~
~~~~

## SKILL.md 11.2, the command that reads a failed agent's log
T10, T17. The reader and the folder name: `dump-transcript.cjs --agent <agent id>` under `${CLAUDE_SKILL_DIR}` in Claude Code; `dump-session.cjs <id>` under `$env:USERPROFILE\.dsh\skills\agent-swarm` in DSH.
Claude Code:
~~~~
1. Before a message or a call for the piece, read the end of its log (`node "${CLAUDE_SKILL_DIR}/scripts/dump-transcript.cjs" --agent <agent id>`) and its file, and name the cause. When the log names no cause and an agent sent on the same Task form runs on or has returned, the cause is its dispatch.
~~~~
DSH:
~~~~
1. Before a message or a call for the piece, read the end of its log (`node "$env:USERPROFILE\.dsh\skills\agent-swarm\scripts\dump-session.cjs" <id>`) and its file, and name the cause. When the log names no cause and an agent sent on the same Task form runs on or has returned, the cause is its dispatch.
~~~~

## SKILL.md 12.4, the plan folder of a lead or a designer whose last RETURN is accepted
T15, T16. Claude Code: the plan folder is `plan\<first 8 characters of its agent id>` in the folder the agent started in (its hook made it). DSH: `its id`, and the folder where the agent ran the plan command.
Claude Code:
~~~~
12.4. When you accept the last RETURN of a lead or a designer, remove its plan folder: `plan\<first 8 characters of its agent id>` in the folder it started in.
~~~~
DSH:
~~~~
12.4. When you accept the last RETURN of a lead or a designer, remove its plan folder: `plan\<first 8 characters of its id>` in the folder where it ran the command.
~~~~

## SKILL.md 15.1, the tool that carries a finding
T5. `SendMessage` in Claude Code, `send_message` in DSH.
Claude Code:
~~~~
15.1. A finding goes word for word to the product's author, by `SendMessage` to that session. Your own product you fix once.
~~~~
DSH:
~~~~
15.1. A finding goes word for word to the product's author, by `send_message` to that session. Your own product you fix once.
~~~~

## references/called.md The human's words
T9, W5. DSH's agent reads his last 10 messages by a command; Claude Code's SubagentStart hook puts them in the start text (spec M18, R12: no line tells the agent to fetch them).
Claude Code:
~~~~
**The human's words.** Before your first act on the Task, read the human's last 10 messages: they are in your start text. Your `His request:` line is your caller's reading of him: the request your job comes from, and what the job gives him toward it. His words do not name the things of your job, and a thing they do not name is no problem: your caller turned his request into the job. What you check is whether your caller read him wrong. Your dispatch states its reading as settled whatever the reading was, so its own words are no evidence for it. In your file, write these three, from his messages:
~~~~
DSH:
~~~~
**The human's words.** Before your first act on the Task, print the human's last 10 messages: `node "$env:USERPROFILE\.dsh\skills\agent-swarm\scripts\dump-session.cjs" $env:DSH_SESSION_ID --top --human --last 10`. Your `His request:` line is your caller's reading of him: the request your job comes from, and what the job gives him toward it. His words do not name the things of your job, and a thing they do not name is no problem: your caller turned his request into the job. What you check is whether your caller read him wrong. Your dispatch states its reading as settled whatever the reading was, so its own words are no evidence for it. In your file, write these three, from his messages:
~~~~

## references/called.md Your file
T16, W5. DSH's agent names its note file by its id; Claude Code gives a called agent no id in its shell, and its start text names the id and the note file.
Claude Code:
~~~~
**Your file.** Before your first judgment, create your file: the path the dispatch names for your product or report. A piece that produces code, data or a command's output, or whose dispatch names no such path, has the note file your start text names (`<type>-<first 8 characters of your agent id>.md`; your agent id is the one your start text gives), in your caller's plan folder, beside the `PLAN.md` your `Piece:` line names; that folder is yours to write in under any `Do not:` line. Write into it as you go: an item's line when the item is done, a section when it is written, and the point you reached. An item counts as done by its line in the file, not by what you remember. A progress message names the file. A stop, an interrupt, a restart or a compaction leaves what you wrote; after one, go on from the file.
~~~~
DSH:
~~~~
**Your file.** Before your first judgment, create your file: the path the dispatch names for your product or report. A piece that produces code, data or a command's output, or whose dispatch names no such path, has `<type>-<first 8 characters of your id>.md` in your caller's plan folder, beside the `PLAN.md` your `Piece:` line names; that folder is yours to write in under any `Do not:` line. Write into it as you go: an item's line when the item is done, a section when it is written, and the point you reached. An item counts as done by its line in the file, not by what you remember. A progress message names the file. A stop, an interrupt, a restart or a compaction leaves what you wrote; after one, go on from the file.
~~~~

## references/called.md Your RETURN
T5, T6. DSH's agent sends its RETURN with `send_message` to the parent id its first message names. In Claude Code the id is on the caller's line of the Task (`Your caller's agent id: <caller>.`), an agent of main gives its RETURN as its final text, and this line holds the address rule once.
Claude Code:
~~~~
**Your RETURN.** Your RETURN is your last message that starts with `RETURN`. Your messages to your caller, your RETURN among them, go by `SendMessage` to the id on your caller's line, `Your caller's agent id: <caller>.`, the last line of your Task. A Task with no such line is the main session's call: your messages go to `main`, and your RETURN is your final text, which sends `main` no message of its own. After the `SendMessage` of a RETURN, end your turn with one line: that the RETURN went, and its first line. The first line is the one the Return line asks, else the word `RETURN`, with `RETURN timeout` in place of `RETURN` when the timer closed the run; after its words come the marks: `compacted`, with the items judged before it, or `not compacted`; `run`, or `read, not run` with the evidence missing. The Return line decides the order and the items it asks; the skeleton of your type's file gives the lines it does not name. Besides the skeleton's lines, the RETURN carries, on lines of their own: the path of your file, a change you need in another piece, a change of the way the Task names with the error that forced it, and what you lack. Collect the background jobs you need before you send it: the RETURN is the last act of your turn, and a turn that ends while a job you need still runs ends your work with no RETURN.
~~~~
DSH:
~~~~
**Your RETURN.** Your RETURN is your last message that starts with `RETURN`: a `send_message` to the parent agent id your first message names, or your final text when it names no parent. The first line is the one the Return line asks, else the word `RETURN`, with `RETURN timeout` in place of `RETURN` when the timer closed the run; after its words come the marks: `compacted`, with the items judged before it, or `not compacted`; `run`, or `read, not run` with the evidence missing. The Return line decides the order and the items it asks; the skeleton of your type's file gives the lines it does not name. Besides the skeleton's lines, the RETURN carries, on lines of their own: the path of your file, a change you need in another piece, a change of the way the Task names with the error that forced it, and what you lack. Collect the background jobs you need before you send it: the RETURN is the last act of your turn, and a turn that ends while a job you need still runs ends your work with no RETURN.
~~~~

## references/called.md A fact from its source
T10. DSH's reader is `dump-session.cjs` with a session id; Claude Code's is `dump-transcript.cjs`, which reads the main session's transcript by `CLAUDE_CODE_SESSION_ID` when no id is given. The path is `${CLAUDE_PLUGIN_ROOT}/...` because the line becomes an agent file's body (T17).
Claude Code:
~~~~
- **A fact from its source.** A session's event, or the human's words, from the log at its seq (`node "${CLAUDE_PLUGIN_ROOT}/skills/agent-swarm/scripts/dump-transcript.cjs" --from N --to N --full`); code from its line; a behaviour from a run. A summary, a note, a fact sheet or another agent's RETURN is a claim until you open its source: mark it `<whose> claim, not opened`. Give a claim's evidence in a form your caller opens in one call (a path with its lines, the log command with its range, the command that reruns it), marked `run` or `read`. A claim that something did not change is a hash or an empty diff; a count or a time is a run's output.
~~~~
DSH:
~~~~
- **A fact from its source.** A session's event, or the human's words, from the log at its seq (`node "$env:USERPROFILE\.dsh\skills\agent-swarm\scripts\dump-session.cjs" <id> --from N --to N --full`); code from its line; a behaviour from a run. A summary, a note, a fact sheet or another agent's RETURN is a claim until you open its source: mark it `<whose> claim, not opened`. Give a claim's evidence in a form your caller opens in one call (a path with its lines, the log command with its range, the command that reruns it), marked `run` or `read`. A claim that something did not change is a hash or an empty diff; a count or a time is a run's output.
~~~~

## references/investigator.md A new question is not a finding on your claims
A Claude Code agent's body is `references/called.md` followed by this file, so the agent has no folder to read `references/called.md` from, and its body holds the text. The line names the section "Size and time" of "A called session" in place of the path. DSH reads the files of the skill and keeps the path.
Claude Code:
~~~~
**A new question is not a finding on your claims.** Another count or more cases is a new question. Size it the way the section "Size and time" of "A called session" says.
~~~~
DSH:
~~~~
**A new question is not a finding on your claims.** Another count or more cases is a new question. Size it the way `references/called.md` says under Size and time.
~~~~

## references/lead.md 2, step 2
T14 (P41). DSH names the user's settings `check_minutes` and `close_minutes`, which `settings.mjs --print dsh` prints, in place of 49b33be's `thinkMs` and `closeMs` on the `subagent-timer` row of `cordis.patch.yml` (the settings design, «The cut», row TP). Claude Code's text says "the timer's check" and "the timer's close", with no number: its start text gives the minutes.
Claude Code:
~~~~
2. Time the piece against the timer's check and the timer's close, whose minutes your start text gives: as many pieces run at one time as you have slots, and the piece ends before the close.
~~~~
DSH:
~~~~
2. Time the piece against the subagent timer (`check_minutes` and `close_minutes` of the user's settings, which `settings.mjs --print dsh` prints): as many pieces run at one time as you have slots, and the piece ends before the close.
~~~~

## references/lead.md 3, the limit row
T12, T11. Claude Code's refusal is written in full, `Concurrent subagent limit reached` (the short form is a DSH name). A lead counts an agent done when its RETURN message comes; it gets no `<task-notification>` of its agents (those go to main), so the running agents are the ones whose RETURN message has not come, and the DSH `list_agents` and the DSH finish notice have no Claude Code word.
Claude Code:
~~~~
| `Concurrent subagent limit reached` | the agents you started whose RETURN message has not come | Call again after one of your agents is done (an agent is done when its RETURN message comes) and frees a slot, not before. Meanwhile do the work that needs no slot: specs, your own pieces, the checks of returned products. When the wait would pass the timer's close, send `RETURN part 1` (next row). |
~~~~
DSH:
~~~~
| `subagent limit reached` | your running agents (`list_agents`) | Call again after a notice that one of your agents finished ("Background subagent <id> finished …") frees a slot, not before. Meanwhile do the work that needs no slot: specs, your own pieces, the checks of returned products. When the wait would pass the timer's close, send `RETURN part 1` (next row). |
~~~~

## references/lead.md 4, the last line
T6, T5. DSH ends the lead's turn after `send_message`. In Claude Code the way of the RETURN depends on the caller: a lead that main called has no caller's line and its final text is the RETURN (it sends main no message); a lead that an agent called sends the RETURN by `SendMessage` to the id on its caller's line.
Claude Code:
~~~~
With no caller's line in your Task, your RETURN is your final text, and you send main no message. With a caller's line, send your caller a message that begins `RETURN` (`SendMessage` to the id on your caller's line); then end your turn with one line: that the RETURN went, and its first line.
~~~~
DSH:
~~~~
After the `send_message`, your turn ends with one line: that the RETURN went, and its first line.
~~~~

## references/reviewer.md What you need is not here, first bullet
W2. The text does not write "subagent": one noun, "agent". DSH keeps its line, which names a subagent.
Claude Code:
~~~~
- *The case needs an agent as its subject* (a trial of a skill text on a fresh session, an agent's live behaviour), *or a run your dispatch forbids.* Write the case so it can be run: the prompt or command, the files, the arms (before / after), and the result that would break it. Send it to your caller when you meet it, in a message that does not begin `RETURN`, and go on with the items that do not rest on it.
~~~~
DSH:
~~~~
- *The case needs an agent as its subject* (a trial of a skill text on a fresh session, a subagent's live behaviour), *or a run your dispatch forbids.* Write the case so it can be run: the prompt or command, the files, the arms (before / after), and the result that would break it. Send it to your caller when you meet it, in a message that does not begin `RETURN`, and go on with the items that do not rest on it.
~~~~

## references/reviewer.md Mechanical evidence over many items
The pointer, as in the item of `references/investigator.md`: the body of a Claude Code agent holds "A called session", so the line names its section "Size and time" and not the path `references/called.md`. DSH keeps the path.
Claude Code:
~~~~
- *Mechanical evidence over many items that will not be done before the timer's close* (a run per test with its code reverted, K citations to open): send your caller at once its shares, the way the section "Size and time" of "A called session" says, in a message that does not begin `RETURN`: the items, the command and the output you expect, as a helper's Task.
~~~~
DSH:
~~~~
- *Mechanical evidence over many items that will not be done before the timer's close* (a run per test with its code reverted, K citations to open): send your caller at once its shares, the way `references/called.md` says under Size and time, in a message that does not begin `RETURN`: the items, the command and the output you expect, as a helper's Task.
~~~~
