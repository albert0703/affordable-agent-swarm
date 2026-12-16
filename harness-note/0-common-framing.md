# The common framing, and the three parts under it

The framing that the parts share, as a list of its points, and the parts as they stand so far. The part files stand beside this file.

State: the human held a list of five parts, with the statement and the lines under a part. He then joined them to three: the early route back to the human went into the coordination loop, and hook maintenance and call prompt inject became one part. What he held under the five stands under the three. Points 1 to 4 of the common framing follow the order he gave, point 3 names the two kinds of common stack as he gave them, and point 5 is his answer to three readers.

## The common framing

1. **A session has about 250k tokens it can trust.** Past that it makes things up, and a call sends its history again, so a long history is paid many times. What is built around a model manages its context, and there are three contexts to manage: a session's window, what a called session is given, and the human's attention. The human's central claim under this point: the limits that give a session more context, such as memory, GPU and computation, grow in a line, and the need for context grows as an exponent. So the work sticks at context, now and in the future, and one point that sticks dominates the rest. A model provider will not suddenly ship a model that is capable over a window of 1M: the human does not call it impossible, but the cost comes down in a line, and so does the provider's cost. So context is not solved by magic, and this is the link to the rest: the harness around a model manages context, and that work stays important. It is written in full in `0-1-context-is-scarce.md`.
2. **So a long job is spread, and the spread has a bill.** One session cannot do a job of 5M to 1B tokens easily, so it is spread over sessions and the human. The spread is paid in four factors that pull one another: accuracy, human load, token price and time. Lowering one raises another, and no formula gives the balance. The author's equation is the bill, at the rate of a reader with one or two Max plans: `Total cost = C_base(W) + C_exec(N, k) + C_redo(A + B + C + D) + C_human(K, S, τ)`. The equation is the bill, in dollars, and the designs do not come from it. Time has no term in it; time shows in the stops. Its terms are the base work; history, re-reads and checks; redo, which is local (A), a mismatch between agents (B), downstream through the waves that follow (C), or a build to the wrong intent (D); and the human's switch floor and focus time. A term lowered blind raises another. Coupled code cut into small tasks saves history and pays about three times in re-reads, and in mismatches. A review per small task burns tokens and time, and a guess at the human's intent turns a job of 5M tokens into 10M. A question to the human per wave pays a switch of about 20 minutes, $13, per question.
3. **The common stacks are an org chart, or a set of commands that the human routes.** An org chart gives a session a title and a stage, with a review per stage, and the session spends tokens on the title and on coordination. A set of commands has no routing of its own: the human picks the next command and holds the pipeline in mind, so the effort lands on the human. Either way a factor is treated as free: the tokens that titles and a review per stage cost, or the human's attention that the routing costs. And the balance of cost is left to the session, through a prompt and a meter. That is right at the rate of their authors, whose tokens are free.
4. **In this skill the author set the balance in the structure, ahead of the work.** For the reader of point 2 no factor is free, and a session does not find the balance in its window. So the author weighed it once, from failures in live work, and a session gets a threshold it can count.
5. **The skill is for one band of readers, and the pushback comes from outside it.** Three readers push back. One wants a single sentence and an agent that guesses the rest, where the skill does not guess the human's intent and sends a pick back to him. One runs jobs of 50k to 200k tokens and sees no use for a plan, a split and a timer. The human's answer to both: they are on a Pro plan and not on Max, below the band, where one session does the job. For the first reader there is a second half, which holds on a Max plan too: a guess is cheap on a small task, where a wrong target costs little, and on a job of 5M tokens it doubles the bill. The third defends a session that learns by itself and a planner that remembers, which the skill cuts. The human's answer: that reader has tokens with no limit and runs trillions of them; at that scale memory does help, and at that level.

## How the three parts follow

The structure of point 4 has three parts. A part answers one thing that points 1 to 3 leave open.

1. No session holds a job of that size to its end. So the job stands in a plan and a spec, which main keeps current and aligns with the human while it works.
2. The work still has to be cut and run, and the human is one of the contexts it runs over. So one loop does it, weighed on the bill and held to a clock: it cuts the work by what ties the pieces, sends a pick to the human early and work to a session, runs the cheapest check, and stops a session at a count.
3. A session acts on what is in its window, and what is in its window is paid on a call. So a session gets what it needs and no more, when it needs it: its task in its first lines, a rule at the act that would break it, and the rest kept out of its window.

## The three parts, as they stand

Under a part, a paragraph is a statement the human held, and the lines after it are mechanisms. The part's own framing in 1 or 2 lines is not written yet, and its designs are not written yet. A part holds more mechanisms than the lines here.

### 1. Spec and plan, kept during the session

The dearest redo is a job built to the wrong target: 5M tokens become 10M. The target wears away in the chat, so it stands in two files. That also keeps main's window small and gives the human one place to align.

- Main keeps the files, with no planner.
- A requirement says whose word it is, and stays until the human withdraws it.
- A finished step leaves, and a file has a size.
- The files stand before a session goes out.

The human's example of this part's framing: the spec and the plan are how a session actively keeps the job and discusses it with the human.

The human's example of a design of this part: the session keeps the spec and the plan current while it works with the human, in main. Not another session that summarizes. Not the session at the end. Not the human asking for it at the beginning. Per other way he asks for an instance from the stacks, and the reason he does not choose it.

### 2. The coordination loop, with the human in it

The human joined two parts here: the loop includes the human, and the equation is its frame. The designs do not come from the equation, and time has no term in it: the loop is weighed on the bill, and its time shows in the clock.

Held for the early route back to the human, and checks: The human's switch costs 20 minutes. Asked at the steps of a job, the human is most of its cost; left out, the job is built wrong. So a pick reaches the human early and once, and checks catch the rest.

- A pick goes to the human, and work does not.
- Main routes, and the human types no command.
- A called session holds its task against the human's last ten messages.
- The cheapest check runs first, with a reviewer where a fault is dear.

Held for the coordination loop: A cut sets history against reading again and mismatches. The loop has two sides.

- What justifies the flow: the cut by task and by ties, one compaction, the model by type.
- The subagent: a clock at 30 and 60 minutes, a split, no replay.

### 3. What a session needs, when it needs it

The human joined two parts here under one line: deliver what a session needs and no more, when it is needed. He holds both halves, the limit on what is delivered and the moment of delivery, and both touch the equation.

Held for hook maintenance: A rule in the prompt is paid on a call and still fades. A hook costs no tokens while the work is clean, and it keeps the other parts in force.

- A live failure becomes a hook.
- A hook holds a rule that a check can decide from the call alone.
- A session does not learn; the author changes the skill.

Held for call prompt inject: A called session starts from zero, once per piece, so its start is paid many times and a gap gets guessed.

- The dispatch of seven lines.
- The two files a hook loads.

## The close of the common framing

What the skill is, and its result: for a job of 5M tokens the author's figures give this skill $68 to $91, a micromanaged swarm $133 and more, and an under-aligned swarm $153 and more. This is what point 4 rests on. With it stands the border of the tool: the skill holds no pipeline, and the definition of done is the user's.

## Side points, outside the three parts

The effort `xhigh`, the author's personal choice and no claim of the design.
