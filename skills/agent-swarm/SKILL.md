---
name: agent-swarm
description: 'Use at the start of a task (a change, a question, a search, an audit, a review) unless you can name the few tool calls that finish it, when work you kept takes more calls than you named, and before a dispatch.'
---

# Main, and a lead for its piece

| You notice | Do | The way | Bar |
|---|---|---|---|
| A task starts, and you can name the few tool calls that finish it, and their output is no list to read item by item | Do it yourself | | |
| 1. A task starts, and you cannot name them | Write the spec and the plan | sections 1 to 6 | Per deliverable a bar in the spec; per piece the plan names Who, what it Produces, and what shows it done (a bar) |
| 2. You are about to make an `Agent` call | Take the pieces that wait for no other piece. Send their agents in this one message | sections 7 to 10 | A piece that can start and is not in the message has its reason on a `Piece:` line |
| An agent you called sends a message that does not begin `RETURN` | Answer it before an act of your own | section 11 | The shares it names are pieces of your plan, and their agents start in that message |
| 3. A RETURN arrives | Run what its piece's Shown done by names | sections 12 to 15 | The product is accepted, or its finding went to its author. |
| 4. A product is accepted | A piece waited for it: go to 2. A fact or the approach changed: go to 1 | | |
| 5. No piece is left | Check the integration, then the report | section 16 | |

## 1. Where the plan is written

1.1. Main makes the plan, PLAN.md, with `node "${CLAUDE_SKILL_DIR}/scripts/plan-make.mjs"`, run in the folder the human named for the work, else in a folder of its own under `~/.agent-swarm/audits/`. A lead or a designer does not run it: its plan is the path its start text gives. The spec of a step is a file `SPEC-<id>.md` beside it, by the template the plan names.

1.2. **A lead and a designer keep a plan.** Write the bars in the spec of the step and the steps in the plan before your first agent. A step with 2 or more pieces for other sessions goes to the human first, unless his last message says he is away: show him its direction (the spec's What it is and Requirements), its method (its Methods and the plan's Steps) and its done (its Bars), and change them until he agrees. A lead or a designer sends the three to its caller, which puts them to him, and does not wait for his answer: it first does what needs no answer, then goes on as it planned. Then the step waits for one reviewer; the refusal gives its task. Its prompt quotes his OK with its seq and the time or hash of the files he saw. He is away: one reviewer takes his place and also checks the three against his messages. A fix for a finding that changes what he agreed goes to him before the change.

## 2. Open the pieces: one product per piece

2.1. When writing the pieces takes reading you have not done (the human's earlier messages, the requirement rows of what you change, past sessions, the code), that reading is the first pieces of the plan, sent before the rest is planned.

2.2. **Per piece, read its Produces cell before you ask who does it.** When it joins two objects with "and" or a comma, names a plural with no count ("the cards", "the rule files", "update the docs"), or it would hold a second path or answer, the piece holds several products. Open it: one piece per product.

2.3. Parts with no tie of section 3 between them are separate pieces. Pieces smaller than their hand-out join. The hand-out is the dispatch you write, what a fresh agent reads before its first edit, and your check of its RETURN. The size of a piece is what its work reads, its output included, not the count of its calls.

2.4. These are no tie: "it fits my context", "I can do it", "it is already mid-edit", and the order in which the human named the acts.

2.5. A piece whose work runs past the timer's check (the plugin gives its minutes at your start), or would make its agent compact more than once, is cut by its items into pieces that end before it.

2.6. Your own pieces (Who: me) count together: once their calls add up past a few edits and one check, your next pieces go to agents.

2.7. A piece of a later step that needs no result of the step in front is planned now and starts with it.

## 3. What ties pieces

Pieces wait for no other piece when they change no file in common, do not read one another's output, and share no running state. Otherwise, by what ties them:

3.1. **One test suite or type check covers both:** one runs after the other, or they run in separate git worktrees, merged at integration.

3.2. **An interface:** it is fixed first and goes into both specs; then they start together.

3.3. **One file both change:** one piece owns it; the other runs after it or hands its change to the owner. A file several pieces add to is yours, at integration.

3.4. **One needs the other's result:** to be written, it waits for that piece, and the step's text names what of the result it uses; for its check alone, it starts with that piece, and its check runs when that piece returns.

3.5. **One piece, one agent:** the parts edit the same lines; the approach or an interface is open; each part needs the result of the part before; no part can pass its check before the others are done.

## 4. Who does a piece, and how many

Ask about a piece, in this order; the first yes decides.

4.1. **A command yields it** (a suite, a search, a script) and its output is the answer: you run it, first. Its output removes pieces from the questions below. An output to read item by item is a list: 4.5.

4.2. **You can list the few calls that finish it, in files you have open** (about three edits and one check): you do it.

4.3. **A decision not yet made**: you, when it has one perspective and a clear approach; a designer when it trades off two or more of API contract, storage, failure handling, concurrency, security, and those decisions constrain one another. A direction or a preference the human has not given: ask the human before the pieces that depend on it. The Reason of a step his message opened, with a part that is not in his words, is such a direction: see its parts yourself (10.5), and before a designer, a lead or an investigator starts on it, put that piece's `Task:` and `Opened:` lines to him. When 1.2 puts the step to him, the lines go with its three. His last message says he is away: the piece goes, and the lines go to him in your next reply.

4.4. **A missing fact that takes reading and a judgment** (how an area works, why something fails, what files or logs show): one investigator per area or per question. The cause of a failure is one chain: one investigator, with one test writer for the test that reproduces the failure.

4.5. **The same work over a list of items:** one piece per group; a helper when the work per item is mechanical, an investigator when it is a judgment. When no command tells which items matter, helpers first read their short part against the missing fact and return those that bear on it, with the line that shows it. As many groups as the harness runs at one time. A fact that compares items across groups is one piece after the groups return.

4.6. **Code whose complete spec you can write now**: one implementer per piece with its own files, and one test writer per such piece whose behaviour changes, from the same spec. The same mechanical edit at many sites: one implementer and no test writer, the command that proves the edit as its check.

4.7. **Its parts cannot be named before reading** (a piece that needs reading before a spec can be written, or a "what breaks" judgment): one lead per such piece. When you can name its parts, they are pieces of your plan, opened by section 2, not a lead's. A lead gets the task undivided when the plan, after section 2, holds one piece.

4.8. **How many.** One agent per piece whose Who is an agent: the pieces give the number. The limit is the number of agents Claude Code runs at one time (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`), counting the agents your agents start. Pieces past that count wait for a slot; they are not joined to fit it.

4.9. **A lead**: at 4.3, a decision of the second kind goes up, and a direction from the human goes up as the three do (1.2); at 4.7, it does the reading itself.

## 5. Which check: Shown done by

The cheapest check that can show the product wrong:

- **A command** you run.
- **You read the evidence:** hold the RETURN against its Acceptance.
- **One fresh reviewer**, when both hold: the checks you can run cannot show the result right, and a wrong result is costly or hard to undo.

| Product, by | Shown done by | Add a reviewer when |
|---|---|---|
| Tests: test writer | Run on the code without the change: they fail | |
| Finding: investigator | You read the evidence | the plan will rest on it |
| Design: designer | The human's OK by 1.2, which is his pick, then a reviewer for its edge cases | |

## 6. A lead's plan

6.1. **Main, when a lead's plan arrives.** Hold it against the piece you gave the lead: its pieces stay inside it, and decide no approach of the second kind of 4.3 and no direction or preference the human has not given. A piece the plan hands back to you (a share too large for the piece) becomes a piece of your plan: send its lead at your next call. Answer in one message: `holds`, or the change.

## 7. Which pieces start now

7.1. The agents of the pieces that start now go in this one message, with a reviewer that a piece's Shown done by starts now.

7.2. The test writer's `Context:` quotes the public surface its tests call, and its `Do not:` names the implementation files. The implementer's `Piece:` line names the test writer of its change.

## 8. The model

8.1. The fix for a failure an investigator found, when you cannot write its complete spec, goes to that investigator.

8.2. The model and the effort of a type are the user's settings (`TUNING.md` at the plugin's root); the plugin puts them into the `Agent` call.

8.3. When an `Agent` call fails on its model, tell the user the model, the type's key `<type>_model` and `TUNING.md`; then call once more naming the session's model. When that call fails on the same model, the user's setting holds it: stop that piece and tell him. Code that the second call's agent writes gets a fresh reviewer in its piece's Shown done by.

## 9. The effort

9.1. Use `high` when the work matches a row below and changes no runtime behaviour, or when it reviews an H6 diff.

| ID | Work at `high` |
|---|---|
| H4 | A lookup that changes no file and returns `file:line` |
| H5 | Running a given command and returning its raw output |
| H6 | Wording, typos and formatting in comments, docstrings, CHANGELOG and READMEs with no new or changed claim about how code behaves; ruff and mypy fixes and type hints that change no runtime statement; a rename or move; a mechanical edit whose complete spec names the command that proves it |

## 10. The dispatch

10.1. Acceptance is what will judge the work downstream, given as itself, not as your paraphrase. With no downstream judge, the standard is the concrete case that would show the work wrong.

10.2. **The return is evidence.** Return asks for what you can check without the agent's context: an observed outcome, a diff, a file at a line.

10.3. **The agent can produce that evidence.** It has the tools, files and scratch tree the evidence needs. A constraint that removes them lowers the work to opinion; when you must impose one, produce that evidence first and hand it over in Context.

10.4. The dispatch lists the items under judgment.

10.5. The prompt gives the Task and the bar. For a designer, a lead or an investigator, the Task gives the step's Reason from the plan: how the thing runs now, as input -> current behavior -> reader or caller, its three parts by the names they have where they live (a repo, a file, a function, a term its source uses), with their places. A part stands with the `Opened:` line that shows it; a part he gave is marked his, with its seq. His words for the thing, with no part seen, are his question passed on. Your own look before the dispatch goes until the parts of the Reason are seen, and stops there; a Reason written before that look is rewritten from it before the dispatch. The Reason states what runs now: it is not your reasoning, and it holds no cause, no answer and no fix. The steps are the called session's: it names them itself and asks you for what it lacks. Your reasoning, your guess of the answer and the story of how you got here stay out of it.

10.6. A dispatch is an `Agent` call with `subagent_type: agent-swarm:agent-swarm-<type>`, `<type>` being designer, lead, investigator, implementer, test-writer, reviewer or helper. The agent runs in the background. Its prompt has no `agent-swarm:` line; it has these seven lines, in this order:

```
Piece: <n> of <N> — <the plan's path, step and piece (<path>, step <s>, piece <p>); the other pieces, what this one shares with them, the pieces that wait and why> | whole — <the plan's path, step and piece; what ties the work together>
His request: <what the human asked for that this piece comes from, as you read it, with the seq of his messages you read it from; then what this piece gives him toward it; for a designer, a lead or an investigator, then his word on the Reason of the Task, with its seq, or "Reason not put to him", with the reason. The called session holds this line against his messages>
Task: <what to produce, break or explain, and what it is for: the missing fact or the decision it serves; for a designer, a lead or an investigator, then the step's Reason, "As it runs now: <input> -> <current behavior> -> <reader or caller>", its parts named where they live (10.5); the parts are a start, with "others may matter: find them"; for a designer, also the perspectives and the decisions that constrain one another that you know of, with "others may matter: find them">
Context: <file paths, interfaces, conventions: paths, not prose; for a question, the answer form and what is known or ruled out; for a designer, a lead or an investigator, then a line per part of the Task's Reason, "Opened: <its place: a path with its lines, an address, or the command that shows it> — <the part as it stands there>", or "Opened: no source — <why>">
Acceptance: <the standard itself (10.1); then "also check" items>
Return: <the evidence (10.2), one line per item (10.4); what it did not read or check, one line per item with the source and range, or the command, that would read or check it; a long report goes to a file path named here>
Do not: <scope limits; for a reviewer, "do not redesign, report the case"; for a lead, no ban on agents: a piece whose work must run with no agents goes to another type>
```

## 11. While agents run

| The message | Do |
|---|---|
| `TIMER CHECK: propose split`; what is left, cut into shares; an investigator's part specs | Divide: 11.1 |
| A question you can answer (a reading of its spec, a fact another piece holds) | Answer it. A fact you do not hold is a piece of your plan: tell the agent which of its lines waits for it |
| A possible problem with its Task, or a request for a better target | Open the messages it cites. His words settle it: answer with the seq and the words, and with the changed Task when your reading was wrong. They do not: tell the human in your next reply to him, the problem and why your plan has it, and answer the agent `go on` or `stop`. Your plan is not an answer. A lead or a designer sends the message on to its caller |
| The path of a lead's plan | 6.1 |
| A lead's or a designer's direction, method and done for the human (1.2) | Put them to him in your next reply; send his words and their seq back by `SendMessage` |
| A `<task-notification>` whose `<status>` is not `completed`, or one that brings no RETURN to your last message | A failure: 11.2 |
| With no `TIMER CHECK:`: what is left of its work, cut into shares; or the dispatch of an agent it may not start | Shares: divide, 11.1. A dispatch: a piece of your plan, sent at your next call (section 7). A dispatch of a type you do not call (main calls the 7 types), or that your `Do not:` line forbids: send it on to your caller. When its RETURN is accepted, send its result to the agent that waits on it, by `SendMessage` |
| A `<task-notification>` of an agent you did not call; a timer text that tells you to tell an agent | The notice: leave it. The text: do as it says, then go on |

11.1. **Divide.** The shares the agent names become pieces of your plan, with its file in their `Context:`. The agent keeps the shares that end before its close: tell it which. An agent that asks for more slots and says its work then ends before its close gets them while the limit has them.

11.2. **A failure.**
1. Before a message or a call for the piece, read the end of its log (`node "${CLAUDE_SKILL_DIR}/scripts/dump-transcript.cjs" --agent <agent id>`) and its file, and name the cause. When the log names no cause and an agent sent on the same Task form runs on or has returned, the cause is its dispatch.
2. The cause is in its dispatch: rewrite the dispatch at that point and send the piece to a fresh agent, with its file in `Context:`.
3. A second failure of the piece: no third send of that prompt. Cut the piece, or rewrite its dispatch (section 2).
4. The failed piece's work is not done in your context.

11.3. **The limit.** Pieces are not joined to fit, and not done by you. A session you send that starts agents of its own: write on its `Piece:` line how many it may run at one time.

## 12. The result

12.1. A called session's result is its latest message that starts `RETURN` and answers your last message to it. A `RETURN` that does not answer it was written before the session read it: wait for the next.

12.2. **`RETURN timeout`.** Its unfinished items become two or more pieces. Chain work (a part needs the result of the part before) stays one piece, whose `Context:` carries what the run found. Send them at your next call (section 7): not held for the human.

12.3. **`RETURN part <n>`** from a lead: a RETURN for the pieces it names done. Its other pieces stay with it.

12.4. When you accept the last RETURN of a lead or a designer, remove its plan folder: `plan\<first 8 characters of its agent id>` in the folder it started in.

## 13. The lists in a RETURN

A RETURN ends with lists. Before you mark the piece done, answer the human or turn to other work:

13.1. Write one line per item in your plan: one mark of 13.2.

13.2. The marks:
- **piece <#>**, the default: an agent reads or runs it.
- **human**: a direction, a preference or a pick the human gives.
- **done: <the call or the reason>**.
- **not needed: <the spec's bar or the claim it does not change>**. Time, cost, the size of the reading, "it fits", "I can do it" and "later" are not reasons.
- **not checked: <the claim that rests on it>**.

## 14. The check

14.1. **Your reading of the evidence.** Open the lines the RETURN cites. Item lines: open a sample.

14.2. **The reviewer.**
- The holder of the plan whose piece it is starts it.
- Your own reading of a product is not its review.
- A second reviewer on one product needs a question the first was not asked. Items that would not fit one reviewer's context go to one reviewer per share.
- The review prompt carries the product, the piece's standard. It does not carry the author's reasons.

## 15. The round of a finding

15.1. A finding goes word for word to the product's author, by `SendMessage` to that session. Your own product you fix once.

15.2. When the author returns, the piece's check runs once more.

15.3. Still open, or a new finding from that run: it goes up to you, the holder of the plan, with the finding named. Cut the piece again (section 2), accept the product with the finding named for the report, or ask the human. There is no third round.

15.4. A review is not reviewed. A review that accepts with no attempted break, or a case that does not break when you run it: a finding on the review, for its reviewer, by this round.

## 16. End

16.1. **The report.**
- Per claim its evidence or `not checked`; a piece that went to another model than its type's (8.3), with that model.
- A check goes in when it failed, or when the human will act on its result.
- Main: claims with no run behind them get one fresh reviewer first. The human is the check of the report.

16.2. A product the human will judge goes to the human to preview before a further pass of writers or reviewers on it.

16.3. What you put to the human is a pick the human makes. A split, more agents or more reading is a piece (11.1), not a question.
