# 3. What a session needs, when it needs it

A session acts on what stands in its window, and what stands there is billed again on a call and fades as the window fills. So the skill gives a session what its next act needs and no more, at the moment it needs it: its own prompt when its work starts, a brief job at its spawn, and a hook's message at the mistake.

Both halves show on the bill. The limit on what is delivered lowers `C_exec`, the term for history, re-reads and checks: text that sits in a window is history, sent again with a call. The author sets an aim under that term, `Zero steady-state prompt tax`, for the rules a script can check: they move from the prompt into hooks that `cost zero tokens when runs are clean`, and the prompt keeps the rules of judgment. The moment of delivery lowers `C_exec` too, since a called session starts from zero once per piece and its start is paid many times in a job. And it lowers `C_redo`: a session that is told its exact work does not build on a guess, and a rule that speaks at the act stops the fault there.

## Design 1. A session loads its own prompt, not the full skill

The author built the skill's text in layers, to cut tokens. Main loads the skill's body when a task needs it. A called session loads two files, its own layer: one that holds for a called session of whatever type, and the file of its type.

**Not the stack's text in a session from the install.**

At the install, ECC puts 174,027 bytes in a session before its first request, and this skill puts about 2,500. ECC's README counts what the install gives as `Access to 72 agents, 328 skills, and 99 legacy command shims`, and says of its rule files: `Always loaded, so install them selectively`.

Not chosen: skills and tool definitions that sit in a session before the first request are billed on a call and crowd the window.

**Not skill text that adds up in the window along the path.**

gstack registers 9,100 bytes at the install, and its skill files tell the session `Read a section in full before doing its step; do not work from memory.` After its first stage, `/office-hours`, a session has read 92,873 bytes of skill files, and after its last stage 681,155. gstack's own account of the bill says that `every later turn re-sends that entry body as cached input tokens until compaction or session end`.

Not chosen: a heavy stack is expensive and hard to learn, and loading it burdens the model.

What holds it in the skill:

- The install registers one description, line 3 of `SKILL.md`, and one per agent file, seven, and the hook `moments` names at a session's start the moments that send a session to the skill. Together they put about 2,500 bytes in a session before its first request: about 210 for the description of the skill, about 1,100 for those of the agents, and about 1,200 for the text of `moments`.
- Main gets the body by a load of the skill, in full: about 19,000 bytes, and main stands at about 22,000 after it.
- The `subagent_type` of a dispatch names the type: `agent-swarm:agent-swarm-<type>`. The agent file of the type holds `called.md`, then the file of the type, and the hook `called-files.mjs` gives the session its start text at its start.
- The files are small. `called.md` has about 8,700 bytes, and a type file runs from about 200 bytes, `helper.md`, to about 5,100, `test-writer.md`.
- A type that calls no agent, such as the investigator or the helper, is sent to no line of `SKILL.md`. A lead calls agents, so its agent file loads the skill.
- After a compaction the plugin's `compact` row runs the same hook, and the start text comes back. Main is told to read its plan and the spec files beside it before its next act, when its plan is filled in. A called agent gets the prompt of its caller back, word for word from its log. Before the compaction the row `PreCompact` tells the one who writes the summary to leave out what comes back, since a second and shorter version of a rule or a task would stand beside the real one.

Considered: five of ten stacks load little at install. Solved: the point names the heavy stacks, gstack and ECC.

Considered: its types and "you are" hook read as titles. Solved: a type names the work on one piece.

## Design 2. A caller spawns a subagent from a template, with a brief job, and does not micro-control it

A called session starts from zero, and a gap in what it is told gets guessed. So the author chose to say what to do, and to say it briefly. The caller fills a template of seven lines, among them the task with what it is for, the judge itself as acceptance, and the evidence to return. The caller's reasoning, its guess of the answer and its story stay out: a reason leaks into the session, and a session that knows more than its task needs overthinks and detours.

**Not micro control.**

superpowers writes the plan for its implementing agent as steps, one action to a step: `"Write the failing test" - step`, then `"Run it to make sure it fails" - step`. A step holds the test as code, or the command to run with the output that shows a pass, and it counts as done `when the implementer can write exactly one reasonable thing`. The controller cuts one task with its steps out of the plan and hands it to the agent as `your requirements, with the exact values to use verbatim`.

Not chosen: steering a leaf's work down to the step costs more than the retries it saves.

**Not a role and a line.**

ECC's main session starts an agent by its type, with a prompt it writes: `Agent(subagent_type: "ecc:planner", prompt: "...")`. The file of the type tells the session who it is: `You are an expert planning specialist focused on creating comprehensive, actionable implementation plans.` spec-kit hands a research agent one line per open point: `Task: "Research {unknown} for {feature context}"`.

Not chosen: a session told one line guesses the work.

**Not the full plan, for the session to read through.**

BMAD-METHOD starts its implementing agent with `Read {plan_file} fully and implement it — the plan is the sole source of truth.` wshobson-agents fills the prompt of an agent with a full file of the step before: `[Insert full contents of .full-stack-feature/01-requirements.md]`.

Not chosen: a session told the caller's full story pays for it per call, and the reasons in it make the session overthink and detour from its task.

What holds it in the skill:

- `SKILL.md` 10.6 gives the template, seven lines in their order: `Piece:`, `His request:`, `Task:`, `Context:`, `Acceptance:`, `Return:`, `Do not:`.
- The template has no line for the steps of the work. `Task:` asks for `what to produce, break or explain, and what it is for`, and 10.5 gives the prompt `the Task and the bar`.
- 10.5 keeps the caller's reasoning, its guess and its story out of the prompt.
- 10.1 gives acceptance as `what will judge the work downstream, given as itself, not as your paraphrase`. 10.2 and 10.3 ask for evidence the caller can check without the agent's context, and give the agent the tools that evidence needs.
- `Context:` holds `paths, not prose`, and `Return:` sends a long report to a file. So the caller's window gets lines and a path back, and not the work.
- `His request:` carries the caller's reading of the human, with the numbers of his messages. The called session holds that line against his words; that check stands in part 2.
- The model and the effort are the user's settings, and the plugin puts them into the call (8.2). The template has no line for them.
- The hook `dispatch-guard.mjs` refuses an `Agent` call whose prompt has no `Piece:` line, and its refusal prints the template.

The design pays the caller's care per dispatch. And since the author's reasons stay in his head, a text for people needs him.

Considered: superpowers and elephant-goldfish keep a hand-out short too. Solved: the point is the logic, not a stack.

## Design 3. The general direction stays in the prompt. The failure and warning messages stay in hooks: a hook fires when a session makes the mistake, and guides the session how to do it right

A session does not follow a prompt for sure, whatever its kind or length. So the skill's prompt holds the general way to do the work, and a failure seen in live work becomes a hook. A hook applies at the moment of the act, whether or not the session recalls the rule, and its message guides the session: it names the fault and, for a refused call, how to make the call right. The author keeps the hooks up.

**Not a rule in the prompt, with more prompt after a failure.**

superpowers states its rule on tests as prompt text, `NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST`, and sets beside it a table of excuses with their answers, such as `"Too simple to test"` against `Simple code breaks. Test takes 30 seconds.`, and a list headed `## Red Flags - STOP and Start Over`. Its guide for writing a skill names the form for a session that `Skips/violates a rule under pressure (knows better, does it anyway)`: `Prohibition + rationalization table + red flags`. Its one hook runs at the start of a session and refuses no call.

Not chosen: one more paragraph of prompt is billed per call, and the session can miss it like the rest.

**Not a hook that warns with no mistake made, and leaves the weighing to the session.**

ECC's hook watches the context and the cost of a session and writes to it. When the context runs low: `Be aware that context is getting limited. Avoid starting new complex work.` Above a set sum: `COST CRITICAL: session total ~$`, with the words `Informational only — not an instruction to stop.`

Not chosen: the weighing costs tokens too, and a goal to mind them stands as a reason in the window, which makes the session overthink and detour.

What holds it in the skill:

- A hook holds a rule that `a mechanical check can decide from the payload alone and that no instruction from the human makes right`, in the words of `dispatch-guard.mjs`. A rule the human can override stays in the skill's text, as a default.
- Six scripts of the skill stand in the plugin's `hooks\hooks.json`, at five moments. Before an `Agent` call run `dispatch-guard.mjs` and `plan-dispatch.mjs`. After a Write or an Edit of a `.md` file in a folder under a `plan` folder run `plan-write.mjs` and `scope-words-guard.mjs` (an `if` on each handler). At a message runs `plan-file.mjs`. At the start of an agent of the seven types (a matcher on the event) and after a compaction runs `called-files.mjs`.
- A hook refuses where the act can still be stopped: the two before an `Agent` call deny it. After a write, `plan-write.mjs` does not deny; it prints what it found, as long as the item stands. At a message, `plan-file.mjs` does not deny, since a deny at that event drops the human's message.
- A hook's message says how to do the thing right. For a prompt with no `Piece:` line, the refusal of `dispatch-guard.mjs` reads `Load the agent-swarm skill and write down the pieces of` the work first, and it prints the template. For a step with several pieces and no review, `plan-file.mjs` tells the session that an `Agent` call `is refused until` a file it names `has text`.
- The three hooks that check an act, `dispatch-guard.mjs`, `plan-dispatch.mjs` and `plan-write.mjs`, print no byte when they find no fault. Two hooks print lines of their own: `plan-file.mjs` prints the path of the session's plan when the plan exists, and `called-files.mjs` prints the start text at a called session's start. A hook that meets an error of its own prints no byte and lets the call go through.
- The rules these hooks hold belong to the other parts: what a line of the plan and the spec may be, in part 1, and the hold of a fan-out until its plan is reviewed, in part 2. This part holds how such a rule reaches the session.

The design pays the author's upkeep of hooks and checks, and a refusal costs the session a turn.

Considered: gstack and ECC have refusing hooks too. Solved: the point is the logic; a stack is an instance.

Considered: the skill is bound to this harness. Solved: an export of its hooks and settings is in work.

## Design 4. The skill relies on the human's edit, not on a session's own memory

A learning that a session writes is loaded into the sessions that follow, and takes room in their context. In the author's use such learnings took up context with no input from the human. So the skill keeps no store of them. After a failure the author opens a session for it, run with this skill, and changes the skill: a hook, or a line of prompt.

**Not a store that a session writes and later sessions load.**

gstack's `/office-hours` tells its session what to do with a pattern, a pitfall or an insight it found: `this session, log it for future sessions:`. The start command of gstack's skills then prints three of the stored learnings into a session. ECC's hook at the end of a session writes a summary of the transcript, to `Persist learnings during active sessions`, and its hook at the next start `Loads the most recent session` into the context.

Not chosen: such a learning is loaded into the sessions that follow, and takes room in their context.

**Not a check of the repo as the judge of a lesson.**

ruflo's hook records a turn of the main loop and is to `decide its outcome only from a test, build, typecheck or lint command's exit status after the turn's last edit`. A turn verified this way gives a lesson, and a later prompt gets `at most three cited lessons the CLI learned`. gstack's script turns away an entry whose `insight contains suspicious instruction-like content, rejected`, and no human approves an entry before it loads.

Not chosen: no human has judged the lesson, and it still takes room in a context.

What holds it in the skill:

- The skill's path has no store that a session writes and a later session loads. The plan folder holds the state of one job, under the id of its session.
- A failure reaches a hook through that road. The human reported that a session's spec and plan fill with lines that have no reader. Among five real files, three specs held 30, 31 and 40 lines with a date or a time. The check of a write now prints such a line as item K1, and a spec of the session in which he reported it stands among the hook's test files.

Considered: self-learning helps at trillions of tokens. Solved: there, yes; the reader has one or two Max plans.
