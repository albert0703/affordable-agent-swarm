# 2. The coordination loop, with the human in it

A job spread over sessions and the human has to be cut, sent, checked and stopped, and a step that lowers one term of the bill raises another. In this skill one loop in main takes these steps, and it counts the human as one of the contexts it sends to, the dearest of the three to switch: it goes back to him for his intention, early and once, and sends him no work.

An org chart carries the price list of people, and around a model the prices run the other way: a handover starts a session from zero, a review is a new context that goes through the work from its start, and the one in charge is the slowest context to reload. So on the bill of the common framing a step of the loop is a trade. A cut sets history against reading again and mismatches. A check sets its own tokens against redo. A question sets the human's switch of context against a job built to the wrong target. Asked at the steps of a job, the human is most of its cost; left out, the job is built wrong. So the loop goes back to him for his intention, early and once, and checks catch the rest.

The author's figures for a job of 5M tokens show both ways to lose. A swarm led by the hand costs $133 and more, of which the human is $100. A swarm that guesses costs $153 and more, after a wrong target took the job to 10M tokens. This skill costs $68 to $91, with the human in 2 or 3 blocks of focus. The bill does not give the designs: the author found a stop from failures in live work, and a design below says what its stop buys and pays. A stop reaches a session as a count, such as one compaction or two rounds. Time has no term in the bill, and shows in the clock of the last design.

## Design 1. Main hands work to a role, and a role has its reason

Main hands work to a role, such as a lead or a designer, and keeps what a few calls finish. A role is named by its work, where an org gives a session a title, and a role has its reason.

The file of a role says what to do on a piece, so the session starts on the work and plays no org; a session with no role thinks the job out from zero. The roles, which the skill calls types, and the reason of a role:

- a lead, for a piece that has to be read before it can be cut: the lead reads, plans its piece and sends its own agents, so that reading is spent in its context and not in main's;
- a designer, for a decision whose trade-offs constrain one another, such as storage against failure handling;
- an investigator, for a missing fact that takes reading and a judgment;
- an implementer, for code whose complete spec can be written now, and a test writer who works from that spec and does not open the code;
- a helper, for the same mechanical work over a list of items;
- a reviewer, fresh, where the checks cannot show a result right and a wrong result is dear.

The role sets the model. Main runs on the better model, since it writes the plan and the spec and talks with the human; the roles that judge get the strong model, and mechanical work gets the cheap one and is checked.

**Not an org of titles.** Claude-Code-Game-Studios holds 49 agents in three tiers. One agent file opens `You are the Creative Director`; another holds a line `**Reports to**:` with the name of the agent above it. gstack tells a session `You are a CEO/founder advisor`. The author does not choose it: a session there spends tokens on what its title should do and on coordination, which works with endless tokens and not with his.

**Not a model that the session picks.** superpowers tells its session `Use the least powerful model that can handle each role to conserve cost and increase speed.` The author does not choose it: told to mind tokens, a session cuts until the work fails, or spends more on the weighing than it saves.

What holds the roles in the skill:

- **The cut by task.** Section 4 of `SKILL.md` asks seven questions about a piece in order, and the first yes decides who does it; one asks whether a command yields the piece, another whether a fact is missing that takes reading and a judgment.
- **Seven types, named by their work.** The `subagent_type` of a dispatch names the type, and the file of a type says what a session of that type does; part 3 tells how the file reaches the session.
- **The model by type.** The defaults of the settings of 8.2 give Opus to the types that judge, such as the reviewer, and Sonnet to the types that do mechanical work, such as the helper.
- **A call names its model.** The hook `cc-hook.mjs agent-type` puts the type's model and effort of the user's settings into an `Agent` call.
- **Work on another model is checked.** By 8.3, code written in place of the type's model gets a fresh reviewer.
- **Who may call.** Main calls the seven types (section 11). By `references\called.md` a lead and a designer call some of them, and the other five types call no agent. A called session returns to the session that called it.

A piece for a role is cut where the work is not tied: pieces that change no file in common, do not read one another's output, and share no running state. What touches stays together. Coupled work stays in one session, up to one compaction and inside the timer, and the author holds a forced split of coupled work worse than one compaction.

**Not a fresh agent per small task.** superpowers starts a new implementer per task of its plan: `A dispatch prompt describes one task, not the session's history.` The author does not choose it: a fresh session reads again, about three times over on coupled code, and the work of the agents mismatches where it meets.

**Not one long session.** On its path, Claude-Code-Game-Studios has the session the human talks to build the game, and says of its build files `Read them again if the conversation was compacted`. The author does not choose it: a session that holds the job pays for its history per call, makes things up more past 250k, and after a second compaction works from a summary of a summary.

**Not a chain of handovers.** ruflo hands a feature from one agent to the next: `Wait for 'architect'. Implement it. SendMessage to 'tester'.` The author does not choose it: a handover starts a session from zero, so parts that need one another's result stay with one agent.

What holds the cut in the skill:

- **The cut by ties.** Section 3 of `SKILL.md` names what ties two pieces and what the tie does to their order, such as one file that both change, or a piece that needs the other's result.
- **One piece, one agent.** By 3.5 the work stays with one agent when the parts edit the same lines, or when a part needs the result of the part before.
- **One compaction.** By 2.5 a piece that would make its agent compact more than once is cut by its items.
- **One product per piece.** By 2.2 a piece whose product joins two objects, or names a plural with no count, is opened into one piece per product.
- **A piece smaller than its hand-out joins another.** By 2.3 the hand-out is the dispatch, what a fresh agent reads before its first edit, and the check of its RETURN.
- **What is no tie.** By 2.4, "it fits my context" and "I can do it" keep no work together.
- **Main keeps about three edits.** By 4.2 and 2.6 main does what about three edits and one check finish, and its own pieces count together.

On the bill this design lowers `C_exec`, since no session plays an org and mechanical work runs on the cheap model, and the cut moves k and the mismatch (B): one compaction costs about $0.19, and coupled code cut into small tasks pays about three times in re-reads. It pays the check of what the cheap model wrote, the author's upkeep of the type files, the loss of one compaction and the tokens of a plan.

Considered: its types read like roles. Solved: a type names work on a piece; a title names a place.

Considered: saying a division by title fails. Solved: it works; it costs tokens the author does not have.

Considered: some stacks name the task, no persona. Solved: the point is the logic; a stack is an instance.

## Design 2. Main routes the job, and the human types no command

The human talks to one session, main, and main routes the job by what it notices, such as a RETURN that arrives or a product that is accepted. He types no command per stage, and he does not have to know which step comes next.

**Not a command that the human types.** A stack of commands makes the human the router. On its path, spec-kit has the user type 9 commands, and gstack 5. spec-kit's README has him run its skills `one at a time, reviewing each result before continuing.` The author does not choose it: the human has to know which command comes when and hold the pipeline in mind, and a user who does not code cannot be expected to launch commands right.

**Not a fixed sequence of stages.** wshobson/agents tells the session of its feature command `**Execute steps in order.** Do NOT skip ahead, reorder, or merge steps.` The author does not choose it: a sequence run whatever the job holds token price and time free, which is right for a user whose tokens are free and whose hour is dear.

What holds it in the skill:

- **Main routes, and the human types no command.** The table at the top of `SKILL.md` has a row per thing main notices, with what main does, the sections that say how, and the bar that shows the step done.
- **The loop closes without the human.** By row 4 of that table an accepted product starts the pieces that waited for it, or sends main back to the plan when a fact or the approach changed.
- **A called session's message comes first.** By section 11, main answers a message that is no RETURN before an act of its own, such as a question or a proposed split.
- **A lead routes its own piece.** A lead keeps a plan of its piece and sends it to main, which answers `holds` or the change in one message (6.1; `references\lead.md`).
- **A small task has no loop.** By the table's first row main does a task itself when it can name the few tool calls that finish it.

On the bill this design lowers `C_human`: the human routes no stage and holds no pipeline in mind.

Considered: non-technical users as a second target. Solved: left open; the target stays people who understand code.

Considered: some stacks need a single typed command. Solved: the point is the logic; a stack is an instance.

Considered: "waterfall" as a sequence with no way back. Solved: that test is wrong; the word is unimportant.

## Design 3. A wrong intention is the dearest redo, so a session first finds out what it can and asks the human when it is needed

A job built to the wrong intention is the dearest redo: 5M tokens become 10M. So a session first finds out what it can, and the load does not fall on the human in full. It asks him when it is needed, with what it found, so a wrong intention is caught before work builds on it. It does not ask at the steps of the job, since a switch of context costs the human, and it sends him no work.

**Not the questions up front.** grill-me interviews the user in rounds before a build: `Ask the whole frontier in one round: number each question and give your recommended answer.` Its docs say `Forty-six questions across four rounds is an ordinary session.` The author does not choose it: it relies on the problems being named before the work, when the context to decide them does not exist yet.

**Not an approval per stage.** elephant-goldfish-model stops after a section of its draft: `Please review. How would you like to proceed?` It asks the human at 22 points of its path. The author does not choose it: a question costs the human a switch of context, and his judgment drops when he skims.

**Not a guess.** superpowers has its controller decide an unclear point itself and log it: `Ruling: <what you decided> — <why> — <what it costs if wrong>`. The author does not choose it: that is right for a job where a wrong target is cheap, and here a guess at the human's intent turns a job of 5M tokens into 10M.

**Not work for the human.** With no subagents, BMAD-METHOD has the human run its review prompts: `Ask the human to run each in a separate session (ideally a different LLM) and paste back the findings.` The author does not choose it: a switch of the human costs $13, and an agent answers the question for $2.

What holds it in the skill:

- **A pick goes to the human, and work does not.** By 4.3 of `SKILL.md`, a direction or a preference the human has not given is asked before the pieces that depend on it. By 16.4, what main puts to him is a pick he makes, and a split, more agents or more reading is a piece.
- **The human is one of five marks.** By 13.2, main marks an item of a RETURN's lists, such as a piece or the human's; time, cost and "later" are no reasons to drop an item.
- **The facts first.** By 2.1, the reading that the pieces need is the first pieces of the plan, sent before the rest is planned.
- **A product he will judge goes to him first.** By 16.3 he previews it before a further pass of writers or reviewers.
- **A called session does not pick for him.** A lead sends a direction up (4.9). A reviewer marks a finding that rests on a fact the human holds `for the human`, with the readings and no pick (`references\reviewer.md`). A lead's RETURN puts a question so that it reads alone, with the options and what an option changes (`references\lead.md`).
- **A problem does not stop the job.** By section 11, when a called session reports a possible problem that the human's words do not settle, main tells him in its next reply and answers the session `go on` or `stop`.

On the bill this design sets K and the switch S against a build to the wrong intent (D): by the author's figures, it holds the human to 2 or 3 blocks for a job of 5M tokens, and pays no $13 switch for a question an agent answers for $2. It pays a switch when it goes back to him, and a wait, and asks more input of the human than a skill that guesses.

Considered: grill-me's session names the decisions. Solved: whoever names them, they are named before the work.

Considered: a reader who wants a guess. Solved: he probably cannot afford a Max plan, and uses Pro.

## Design 4. The cheapest check runs first, and a reviewer stands where a fault is dear

A product gets the cheapest check that can show it wrong, and a fresh reviewer where a wrong result wastes millions of tokens and hours. Several sessions build on a fault of main's, so one reviewer reads main's plan before it goes out, and a called session holds its task against the human's last ten messages.

**Not a review after a task, whatever the task.** superpowers starts a reviewer when a task of its plan is done, and tells its controller `Never skip the task review`. The author does not choose it: a task then pays a review session in tokens and in time.

**Not several reviewers on one product.** elephant-goldfish-model starts 10 reviewer agents for one review. Of an earlier run with 6 reviewers its FAQ reports 20,196 to 38,044 tokens per reviewer. The author does not choose it: a reviewer is a new context that goes through the work from its start, and ten are paid ten times.

**Not the word of the session that did the work.** spec-kit has that session check its own phase: `**Validation checkpoints**: Verify each phase completion before proceeding`. The author does not choose it: a session does not see its own misreading, and a wrong read then runs through the waves that follow.

**Not the caller's brief alone.** In ECC a started agent gets the prompt that its caller writes: `Agent(subagent_type: "ecc:planner", prompt: "...")`. The author does not choose it: a wrong read by main costs hours and millions of tokens across several sessions, so a called session reads the human's own words.

**Not five rounds.** superpowers bounds the fix loop of a task: `Five rounds maximum per task:`. The author does not choose it: a finding still open after two rounds points at the cut or the spec, which the holder of the plan can change and the product's author cannot.

What holds it in the skill:

- **The cheapest check runs first, with a reviewer where a fault is dear.** Section 5 of `SKILL.md` gives the order: a command, then a read of the evidence at its file and line, then one fresh reviewer when the checks cannot show the result right and a wrong result is costly or hard to undo. Per kind of product it says what shows it done: tests, for one, fail on the code without the change.
- **A plan is reviewed before a fan-out.** By 1.2 a step with two or more pieces for other sessions waits for one reviewer, and the hook `plan-dispatch.mjs` refuses the call until the review has text.
- **A called session holds its task against the human's last ten messages.** By `references\called.md` it reads them in its start text before its first act and writes down his request as it stands, the lines of its dispatch that rule out a way, and per message whether he would still write it. A possible problem goes to its caller, and the session goes on. It reads ten messages and not the full log, so that it sees main go wrong and does not think past its task.
- **The return is evidence.** By 10.2 a dispatch asks for what main can check without the agent's context, such as a diff or a file at a line. By 14.1 main opens the lines a RETURN cites.
- **A reviewer is fresh.** By 14.2 main's own reading of a product is not its review, and the review prompt carries the product and its standard and not the author's reasons.
- **Two rounds.** By section 15 a finding goes word for word to the product's author and the check runs once more; what is still open goes up to the holder of the plan, and there is no third round.

On the bill the checks stand in `C_exec` and what they prevent in `C_redo`: the skill accepts local redo (A) of 12% to 20%, and puts its reviewers on downstream redo (C) of 1M to 4M tokens and on a build to the wrong intent (D). It pays some local redo and a wait before a fan-out.

Considered: zero redo. Solved: $60 to $100 of the human's time would save $4 to $8.

## Design 5. A session runs against a clock, and what is left becomes smaller pieces

Pieces with no tie start in one message, up to the size of the pool. A timer runs on the wall clock for a called session: at 30 minutes the session proposes a split, at 60 it returns what it has, and the rest becomes smaller pieces, with no replay of the large one.

**Not a session with no clock.** gstack's review says of a deadline `/review sets none; only an invoker-supplied EARLIER_UTC counts.` The author does not choose it: a session left to finish a large piece runs into a second compaction, or stalls with no sign.

**Not the same piece again.** elephant-goldfish-model starts a reviewer that failed or timed out again as it was: `Retry it once.` The author does not choose it: a piece that ran out was cut too large, and sent again as it was it runs out again.

**Not the pieces in turn.** superpowers tells its controller `Never dispatch multiple implementation subagents in parallel (conflicts).` The author does not choose it: pieces run in turn take the sum of their times, and pieces cut by their ties share no file to conflict on.

What holds it in the skill:

- **A clock at 30 and 60 minutes.** The plugin's settings `check_minutes` and `close_minutes`. The plugin keeps one wall clock per run of a called session, and a message to a session that finished starts a new run; at the first mark it asks the session to choose between finishing, starting agents for the rest, and proposing a split, and at the second it tells the session to close and send `RETURN timeout`.
- **A piece is sized to the clock.** By 2.5 of `SKILL.md` a piece whose work runs past the first mark is cut by its items. By `references\called.md` a called session times one item, multiplies by the count, and sends its caller the shares when the work will not end before the close.
- **A split.** By 11.1 the shares a session names become pieces of its caller's plan, and the session keeps the shares that end before its close.
- **No replay.** By 12.2 the unfinished items of a `RETURN timeout` become two or more pieces, sent at the next call and not held for the human. By 11.2 a piece that fails twice is cut or its dispatch rewritten, with no third send of that prompt.
- **Pieces start together.** By row 2 of the table and 7.1 the agents of the pieces that wait for no other piece go out in one message, and by 3.4 a check that needs another piece's result starts with that piece.
- **The pool.** `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` sets how many agents run at one time, and counts the agents that agents start. By 4.8 and 11.3 a piece past that count waits for a slot, and pieces are not joined to fit.

Time has no term in the bill, and this design holds it. It holds k as well, since a session stops before a second compaction. It pays with more sessions at one time, so the limit of a Max plan comes sooner in the hour.
