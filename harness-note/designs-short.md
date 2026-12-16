# The design points, in short

A design point stands here as a reader takes it in one look. Its long description stays in the part file, where a session needs it. A point is worded by what its own decision is, so the points share no form.

## 3. What a session needs, when it needs it

These four start from the human's own lines.

1. A session loads the prompt for the job it is doing, when it starts that job, and not the full skill up front.
2. A caller spawns a subagent from a fixed template: a brief job, what judges it, and the evidence to bring back. It does not micro-control the subagent, and its own reasoning and its guess of the answer stay out.
3. The prompt holds the general direction. The failures and their warnings stay out of the prompt, in hooks: a hook fires when a session makes that mistake, and tells it how to do the thing right.
4. A lesson gets into the skill through the human's edit after a failure, and not through a memory that a session writes for itself.

## 2. The coordination loop, with the human in it

1. Main keeps the small things and hands the rest to a role, and a role is named by its work and has its reason:
   - a lead, for a piece that needs reading before it can be cut: the lead reads, plans its piece and sends its own agents, so the reading is spent in its context and not in main's;
   - a designer, for a decision that trades things off against one another;
   - an investigator, for a missing fact that takes reading and a judgment;
   - an implementer, for code whose complete spec can be written now, with a test writer from the same spec;
   - a helper, for the same mechanical step over a list of items;
   - a reviewer, fresh, where a check cannot prove the result and a wrong result is dear.

   The role sets the model: the strong model for the roles that judge, the cheap model for mechanical work. Work whose parts depend on one another stays with one of them.
2. The human talks to one session, and that session routes the job. He types no command per stage, and he does not have to know which step comes next.
3. A wrong intention is the dearest redo: 5M tokens become 10M. So a session first finds out what it can, and the load does not fall on the human in full. It asks him when it is needed, so a wrong intention is still caught before work builds on it.
4. Checks go where a mistake multiplies. Main's plan is reviewed before it fans out, and a subagent holds its task against the human's own messages. A single piece gets the cheapest check that can show it wrong, and no review per task.
5. A subagent runs on a timer. At 30 minutes it says how to split what is left, and at 60 it hands back what it has. The rest goes out as smaller pieces, and not as the same piece again.

## 1. Spec and plan, kept during the session

1. The session actively maintains the spec and the plan while it works. They are not written once at the beginning, by the session or by the human, and not at the end, when the session breaks. So a session that has just compacted reads the two files and goes on, instead of starting from scratch.
2. A requirement is not the human's words. The session rewrites what he said into a requirement that holds his stance. That keeps the important part, a session does not have to carry the chat, and a session does not have to guess his stance again.
3. The plan does not run ahead of the work. A step the work has not reached stays an outline, and a finished step leaves: planning ahead spends tokens on what means little yet.
