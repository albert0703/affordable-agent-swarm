# 1. Spec and plan, kept during the session

A job of 5M to 1B tokens outlasts the window of the session that runs it, and what the human asked wears away in the chat on the way. The spec and the plan are how main keeps the job and talks it over with the human while the work runs: the target stands in two files, and stays the one he gave.

**On the bill.** The dearest redo is a job built to the wrong target, the term D of `C_redo`: by the author's figures, 5M tokens become 10M. The target wears away in the chat, so it stands in two files. That also keeps main's window small, so less history is sent again on a call, and it gives the human one place to align, so he aligns once. The part pays tokens and time per update of the files.

A design opens with its statement. What stands under the statement is for a session that works from the part: the other ways, with a stack that takes one and why the author does not, and what holds the design in the skill.

## Design 1. The session actively maintains the spec and the plan

The session keeps the two files current while it works. Neither the session nor the human writes them in full at the beginning, and they are not left for the end, when the session breaks. So a session that has just compacted reads the plan and the spec and goes on, and does not start from scratch.

The plan holds the steps and who does a piece; a spec per step holds what the thing is and the bar that checks it. No session is kept to hold the job. A file is read when it is needed and lasts through a compaction, while a session pays on a call for what it holds, and holds it worse from 250k. A file lasts, and goes stale unless someone keeps it. Main keeps the two: it holds his words, so no second session takes the request in again, and it stays under 250k and runs on the better model to do it. Work goes out from the files: a session goes out after the plan has its steps and the spec its bars, its dispatch names its piece in the plan, and its product is checked against a bar of the spec. A fault of main's risks hours and millions of tokens, since several sessions build on it, so what they build on stands in a file, where a second session can read it before they do.

**Another way: it is written at the beginning, once.** In spec-kit the human types a command per stage, `/speckit-specify`, then `/speckit-plan`, and the README has him run them `one at a time, reviewing each result before continuing.` A stage writes its file once: the last stage, converge, must not ``modify `spec.md` or `plan.md` in any way;``. In ECC he types `/ecc:plan "describe the feature"`, and when the plan proves unclear during the build the session is to `record the concern and the chosen interpretation in the evidence report`. superpowers writes its plan before the build by a rule, with no command, and when the plan proves wrong its main session is to `rule on the correction, ledger it, and re-dispatch with the ruling carried in the dispatch`: the correction goes into a ledger beside the plan. In gstack he types `/office-hours`, and a later design points back at the one before: ``add a `Supersedes:` field referencing it so design revisions chain across office hours sessions.``

The author does not choose it: a plan written once, up front, goes stale, and before the work the context to decide its problems does not exist yet.

Considered: spec-kit's optional clarify stage rewrites the spec. Solved: it is one more command the human types.

**Another way: the session writes it at the end.** In grill-me the talk comes first and the file last: after the questions the human can call to-spec, where the session is to `just synthesize what you already know.` The stack's own page says of that spec: `Nothing keeps it in sync. In practice it is a snapshot of what you knew at that moment,`. ECC's save-session command, outside the path its card follows, has the session `write it to a dated file so the next session can pick up exactly where this one left off.` wshobson-agents has, outside its card's path too, a session-end agent that is to `Add or update work blocks, known-issues lists, and next-up lines.` in a state document.

The author does not choose it: a file written at the end holds what the session still has by then, so what wore away in the chat on the way is missing from it, and the human had no file to align on while the work ran.

**Another way: another session writes the plan, or sums the job up.** ECC has a planner agent, `You are an expert planning specialist focused on creating comprehensive, actionable implementation plans.`, and a rule that calls it with `No user prompt needed:` for `Complex feature requests`. For the summary of a session its hooks start a second session, `spawnSync('claude', ['--model', getLLMModel(), '-p']` (`scripts/lib/llm-summary.js`). In elephant-goldfish an agent that the session starts writes the brief of the brainstorm: `You are the **EGM Synthesizer Persona**.`

The author does not choose it: a planner holds a title, a second session takes the request in again and is paid twice, and at the end of the job, where the planner has to remember the most, its context is near the limit.

Considered: ECC's plan command runs inline by default. Solved: its rule still sends a complex feature to the planner.

**Another way: the chat carries the job.** grill-me questions the human until the two agree, and says of itself: `It writes no files and leaves no workspace behind.` ECC's plan command, given a request in plain text, is to `Produce an inline plan`: the plan stands in the conversation, and a plan file is written when the human hands the command a requirements document. ruflo's loop for the session makes planning a step, `4. Plan acceptance criteria, safety envelope, ownership, and validation.` The step names no file.

The author does not choose it: what stands in the chat is lost at a compaction, and after a second one a session works from a summary of a summary.

Considered: superpowers says `Conversation memory does not survive compaction.` and keeps a ledger file. Solved: the same choice.

**Another way: the task goes out from the chat.** grill-me, with the job in the conversation, has its session `dispatch a sub-agent with a fresh context window to find it` when a question needs a fact; its line names no file for that sub-agent. ECC's rule shows the call of an agent as `Agent(subagent_type: "ecc:planner", prompt: "...")`: the agent gets a prompt that the main session writes. ruflo's session kicks off its agents with a message, `SendMessage({ to: "researcher", summary: "Start", message: "[task context]" })`.

The author does not choose it: a task that stands in main's window alone is read by no second session before several sessions build on it.

**Another way: the human approves the file before the build.** superpowers: `Nothing gets built until your human partner approves the design`. ECC: `This command will **NOT** write any code until you explicitly confirm the plan`. spec-kit's implement stage stops at an open checklist and asks `Do you want to proceed with implementation anyway? (yes/no)`. BMAD-METHOD halts after the plan and gives the user a choice, `**Approve and continue**`. claude-code-game-studios, at its brief: `Only an explicit Build it goes on.` In the README of gstack he says `You:    Approve plan. Build it.`

The author does not choose it: an approval per file is a switch of the human per stage, and reading a plan for its faults is work; a pick goes to the human, and work does not.

**Another way: one session is kept to remember.** elephant-goldfish calls its Elephant `the persistent conversation session that generated the target document`, and goes back to it `to recall earlier reasoning and craft higher-quality fixes.` Its README gives the Elephant's context as `Your project, requirements, and earlier decisions`.

The author does not choose it: the Elephant has 250k too, almost no more than a goldfish.

Considered: elephant-goldfish keeps memory in files too. Solved: its Elephant is still kept to recall earlier reasoning.

Considered: elephant-goldfish states no window size for its Elephant. Solved: it has the real limit too.

Considered: a session that remembers still helps. Solved: at trillions of tokens it does; the author's session has 250k.

**What holds it in the skill.**

- **Two files, and a command that makes the first.** `plan-make.mjs` makes `PLAN.md` in the folder of the work, and the session writes `SPEC-<id>.md` beside it from a template (SKILL.md 1.1).
- **What to deliver stands apart from who does what.** The top table of the skill asks `Per deliverable a bar in the spec; per piece the plan names Who, what it Produces, and what shows it done`. The reviewer of a plan looks for `A line of PLAN.md that says what to deliver or how it is checked, or a line of the spec that says who does what.` (`plan-lib.mjs`).
- **A spec holds one step.** After a write of either file a hook reads the file and prints what breaks its form; it refuses no write (`plan-write.mjs`). One item it prints is a heading of the spec that names a second step: `a spec holds one step` (check K2).
- **A session that sends out sessions keeps a plan too.** `A lead and a designer keep a plan.` (SKILL.md 1.2).
- **Main keeps the files, with no planner.** A dispatch names one of seven types of session, and no type plans (SKILL.md 10.6). Main writes `the bars in the spec of the step and the steps in the plan before your first agent` (SKILL.md 1.2).
- **The plan changes when the work does.** The top table of the skill sends main back to the plan: `A fact or the approach changed: go to 1`, and its row 1 is `Write the spec and the plan`.
- **At a message of the human, main gets the state of its files.** A hook prints where the plan is and which specs stand beside it, the lines not filled in, how many items the check of a write finds per file, the steps held for a review, and, for the main of Claude Code, a reminder to hold his messages against the plan when 5 of them came since the plan or a spec last changed on disk, and again for each 5 more (`plan-file.mjs`; the count is `dump-transcript.cjs --human`, which leaves out slash commands and messages other sessions sent). Its first line starts `Plan of this session:`, so a main that has just compacted is handed the path of the file to read. After a compaction the `compact` row does it at once (`cc-hook.mjs reload`): a main whose plan is filled in is handed the path of the plan and the names of the spec files beside it, and is asked to read them before its next act.
- **After a compaction a called session goes on from its file.** It writes into its file as it goes, and `A stop, an interrupt, a restart or a compaction leaves what you wrote; after one, go on from the file.` (`called.md`).
- **The files stand before a session goes out.** `Write the bars in the spec of the step and the steps in the plan before your first agent.` (SKILL.md 1.2). A hook refuses a call for a session while the plan has no step: `Write the steps, then send this call again.` (`plan-dispatch.mjs`).
- **A dispatch names its place in the plan.** Its first line is `Piece: <n> of <N>` with `the plan's path, step and piece` (SKILL.md 10.6).
- **A requirement has its method, and a deliverable its bar.** The check of a write prints a requirement that `no method meets` (check K10), and a piece of the plan names what shows it done: `<a bar id, or the check>` (the template of the plan).
- **One reviewer reads the plan before two or more sessions go out.** It stands in the part on the coordination loop, with the checks.

Considered: plan files are common among the stacks. Solved: what differs is who keeps them, and to what form.

Considered: BMAD-METHOD amends the plan in review: `the non-frozen sections that contain the root cause`. Solved: the same choice.

Considered: claude-code-game-studios keeps the brief in step, `With every change, in the game's brief`. Solved: the same choice.

Considered: spec-kit and superpowers refuse a build with no plan file, by a script. Solved: the same choice here.

Considered: the agent gets the path: BMAD-METHOD `Read {plan_file} fully and implement it`, claude-code-game-studios `prototypes/<name>/brief.md`. Solved: the same choice.

## Design 2. A requirement does not carry the human's words

The session rewrites what he said into its requirement, and three things are written into it:

1. what matters of what he said, so it is kept;
2. the context his words need, since a session cannot carry the chat they were said in;
3. his stance, so a session does not have to guess it again.

The rewrite stays tied to him, by a pointer to his message and not by his words. In the spec a requirement is the human's, with the message it comes from, or it carries the mark of the session that wrote it. A requirement of his stays from one write of the file to the next, until he withdraws it. So a session's assumption does not stand as his word, and his latest message does not push out an earlier one.

**Another way: the file carries his words as he typed them.** claude-code-game-studios keeps a field of its brief for `their words exactly as typed`, and at a change the session is to `add what they said, word for word`. spec-kit's specify stage puts the human's text once at the head of the spec, `**Input**: User description: "$ARGUMENTS"`.

The author does not choose it: his words as typed do not say which of them matter, a session that reads them does not have the chat they were said in, and it has to guess his stance from them again.

Considered: claude-code-game-studios marks a field the session filled; `unmarked means they said it.` Solved: the same choice as `(mine)`.

Considered: a called session still reads his last 10 messages. Solved: to check its caller's reading of him.

**Another way: the session fills what he did not say with a guess.** spec-kit's specify stage has the session write the requirements with `Make informed guesses based on context and industry standards`, and `Use reasonable defaults for unspecified details (document assumptions in Assumptions section)`. A point it leaves open gets a marker, with `**LIMIT: Maximum 3 [NEEDS CLARIFICATION] markers total**`.

The author does not choose it: a guess builds the job to the wrong target, and a guess written as a requirement reads as his word.

Considered: spec-kit lists its assumptions in a section. Solved: its requirement lines carry no mark of whose word.

Considered: superpowers marks what the session settled `as your call`. Solved: the same choice; the skill checks it.

Considered: BMAD-METHOD says `never write an intent gap into the frozen block as an assumption`. Solved: the same choice.

**Another way: the latest answer replaces what stood.** spec-kit's clarify stage, outside the path its card follows, has the session judge that an answer cancels an earlier statement, and then `replace that statement instead of duplicating; leave no obsolete contradictory text.`

The author does not choose it: a main that answers the latest message loses the earlier ones, and a file with no trace of what left does not show the loss.

Considered: elephant-goldfish stops at a request against earlier goals, and asks. Solved: the same choice.

Considered: BMAD-METHOD freezes a block, `human-owned intent`; `only the human can change it.` Solved: the same choice, per block.

Considered: gstack's autoplan says `carry forward unchanged accepted requirements; never replace them with None.` Solved: the same choice.

**What holds it in the skill.**

- **A requirement is written for a reader without the chat.** The template of the spec says who reads it: `Read by the one who builds or checks the thing and has not read the conversation.` A requirement line states `what holds for the thing, in its current form`.
- **A requirement says whose word it is, and stays until the human withdraws it.** The template of the spec opens with `A requirement is his, with the seq of his messages in [ ], or it is marked (mine).`
- **The check of a write prints a requirement with no mark.** It lists the requirements that `name no message of his ([seq]) and are not marked (mine).` (`plan-lib.mjs`, check K7).
- **The check of a write prints a requirement that left.** It holds the ids of the spec against those of the last write: `gone since the last write`, and `Put back what he did not withdraw and you did not merge.` (check K8).
- **A called session reads the two marks apart.** Where its task and the human's words differ, ``A line with the seq of his messages in `[ ]` answers it. A line marked `(mine)` does not.`` (`called.md`). The hold of a task against his messages stands in the part on the coordination loop.
- **The plan has a place for what he asked.** The template of the plan holds the line `To think through: <what he asked the session to work out for this step>` and the section `How he wants the work done`. The template of the spec holds an `Open` list with `Settled by: <him, or the fact to find>`.

Considered: ECC's plan command opens with `**Restate Requirements**`. Solved: the same choice, in an inline plan.

## Design 3. The session does not over-plan ahead

Planning ahead occupies tokens with what does not matter yet. So a step the work has not reached stays an outline, a finished step leaves the plan, and the two files have a bound.

The two files hold the job as it stands. A decision is taken where the work reaches it: the plan stays live, and a pick goes to the human at that point. A finished step leaves the plan, with its block and its spec; a line says what holds now, and not when it was said or done. So the active context stays small, and the human has one file to read.

**Another way: the job is planned down to its tasks before the build.** spec-kit's tasks stage is to `Generate an actionable, dependency-ordered tasks.md for the feature`, and its implement stage works that list off. ECC's planner agent is made for `comprehensive, actionable implementation plans`.

The author does not choose it: a plan made ahead occupies tokens with what does not matter yet, and before the work the context to decide a later step does not exist yet.

Considered: BMAD-METHOD sizes a plan at `**900–1600 tokens**`, and `**Neither limit is a gate.**` Solved: the same choice.

Considered: claude-code-game-studios's brief template says `Keep it to one screen`. Solved: the same choice.

Considered: the skill plans a later piece now when no result holds it. Solved: that piece starts now.

**Another way: a finished task stays in the file, ticked.** spec-kit's implement stage says `**IMPORTANT** For completed tasks, make sure to mark the task off as [X] in the tasks file.` wshobson-agents keeps a state file, and a finished step is added to a list in it: ``Update `state.json`: set `current_step` to 3, add step 2 to `completed_steps`.`` BMAD-METHOD has the session mark its plan file at step 5, ``tick `- [x]` every completed execution task``. gstack's ship step is to ``Move proven completions to `## Completed` ``, with a version and a date.

The author does not choose it: a finished step that stays is sent again on a call, and he deletes it so that the active context stays small.

Considered: a deleted step loses its record. Solved: its product and the log keep it.

**Another way: a log or a state file that grows.** spec-kit's converge stage is `**APPEND-ONLY, NEVER REWRITE**`: a round adds a phase of tasks at the bottom of the task file, and must not `rewrite, renumber, reorder, or delete any existing task`. superpowers' main session adds a line per finished task to a ledger, `Task <N>: complete (commits <base7>..<head7>, review clean)`, and deletes the ledger when the plan is done. BMAD-METHOD keeps a log of plan changes in the plan file, `Append-only. Populated by step-04 during review loops. Do not modify or delete existing entries.`

The author does not choose it: such a file fills with lines that have no reader, and a long document goes unread, by a session and by him.

Considered: wshobson-agents caps its context files at about 150 lines. Solved: the same choice, for other files.

**What holds it in the skill.**

- **A step the work has not reached is a row of the plan, with no pieces.** The template of the plan gives a new step the state `outline`, and the check of a write prints a step whose block of pieces `stands, and its row is` outline (check K6). Reading that the pieces need comes first, `sent before the rest is planned` (SKILL.md 2.1).
- **A step has three states, and no state for done.** `outline`, `in work` or `waits for <what>` (`plan-lib.mjs`).
- **A finished step leaves, and a file has a size.** The check of a write says `A finished step has no row: delete its row, its block and its spec.` and `The spec of a finished step is deleted.` A table cell holds 200 characters, a spec 10,000 and a plan 10,000; past the bound the check prints `A line that changes no reader's act leaves.` (`plan-lib.mjs`; the first sentence is check K5, the second K6, the third K9).
- **A line says what holds now.** The check prints a date or a time in a line: `A line says what holds now, not when it was said or done.` (check K1). The template of the spec says `A line is true of the thing when it is built.`
- **A file keeps to its fields.** A heading that the template does not have `is not a field. Its lines go into a field, or leave.` (check K2).
- **A plan folder goes when its work is done.** Main removes the plan folder of a lead when it accepts the lead's last return (SKILL.md 12.4).
