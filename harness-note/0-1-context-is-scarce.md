# Point 1 of the common framing: context is scarce, and it stays the bottleneck

A session has about 250k tokens it can trust, and no model provider will suddenly ship a model that is capable over a window of 1M. So context is important and is not solved by magic, and the rest of the harness, which manages context, is important.

## 1. Why the mark is 250k

A model has two limits. The advertised window, 1M tokens, says how much one request accepts. The usable context is the largest context at which the work still comes out right. It is the lower of the two, and it is the one a user meets.

The author puts the usable context at about 250k: from there a session hallucinates sharply more, and 250k is where he sees the sharp drop in the public product.

Official figures sit higher. A post of Anthropic's staff puts the start of context rot at about 300k to 400k on the 1M model, and the author holds 400k an overclaim. He goes by the public product: a benchmark may run on the raw internal model, while the public product passes a router that cuts thinking tokens and changes under high server load.

Considered: the cause given is a hypothesis. Solved: the 250k mark is the author's observation and needs no cause.

Considered: quality falls gradually. Solved: where a user stops depends on what a wrong answer costs him.

## 2. Why the mark counts

Context is billed. A call sends the history again, so moving the compaction point from 250k to 300k raises the token price of the same task of about 1M tokens by 20%. Redo is not in the 20%.

Context decays. Past the mark a session makes things up more, and the redo this brings is paid on top of the 20%.

So the work is divided. Division moves the load and does not remove it: what leaves one window is handed to another session or carried by the human.

Division has a limit of its own. A job divides where a part has a short form: a session finishes the part and hands the next session an interface, as with code and math. A job with multiple factors has no short form. A choice in one block changes which choice is right in the others, so the blocks sit in one context while the choices are made. In a system design job, the author's example, latency pulls scale, availability and maintenance.

For such a job the mark decides what comes out right. Its largest set of blocks that pull one another has to fit in what one session holds, and a spread over sessions does not bring a larger set back in.

Measures point the same way, on generated tasks that show a direction and give no size for a real job. Three frontier models find one fact in 1M tokens, 18 times of 18. Where an update depends on an earlier state, frontier models fall to chance at 10K to 64K tokens.

Considered: a floor after compaction lowers the 20% a little. Solved: redo, left out of the figure, raises it.

Considered: load two blocks at a time. Solved: a later pair reopens an earlier pair.

Considered: compact the blocks. Solved: which fact decides depends on blocks the summary's writer has not seen.

Considered: one session for one concern. Solved: the concerns pull one another, so a session decides against a guess.

Considered: many sessions try and guess. Solved: where no check names the wrong decision, tries grow by an exponent.

## 3. The claim: context is scarce, and it stays the bottleneck

The author's central claim is about what a model provider will ship. No provider, such as Anthropic or OpenAI, will suddenly give a model that is capable over a window of 1M. The author does not call it impossible. The cost comes down in a line, and so does the provider's cost. Limits such as memory, GPU and computation grow in a line, while the need for context grows by an exponent. So the work sticks at context, and one point that sticks dominates the rest.

The line. The usable context did grow, from 50k to 100k in 2024 to 250k to 300k in 2026, and the author calls that impressive. So the limit is not fixed. He holds the exact start of little weight: a line is what counts. He states a bound and a direction, and no date and no exact curve.

The exponent. It comes from the pulls. A job that needs five blocks at the same time needs thinking of at least 5!, before what is inside a block is counted. Under a deciding factor stand more factors with pulls of their own, so the count multiplies down the levels.

The point that sticks. A job is finished when its necessary parts are finished. A necessary point that does not come out right holds the job there, however fast the other parts go.

Now and later. In the short term a user meets the limit as the API price, and in the long term as the bottleneck itself. The author's figures give a plan at about 1/10 of the API price, and a cost that comes down by about 33%. Under the bound AI still grows a lot; the claim is that it does not grow without limit.

Many file the problem under continual learning. The author holds it a context problem: a session does not have enough context to do what it needs to do. The concept is new: earlier papers look at other parts, since agent swarms are new, and one recent paper from MIT says that context matters. The claim stands when its logic is sound, with a number at a critical point.

Considered: the window is 1M. Solved: 1M is what a request accepts; the work stays right to 250k.

Considered: the limit keeps rising. Solved: it rises in a line, and the need rises by an exponent.

Considered: a smarter model. Solved: the scaling law binds it: a gain costs about 6 times.

Considered: a document that learns. Solved: a loaded document takes room in the same window.

Considered: using context better. Solved: about half of a session's context is needed; that room is taken once.

Considered: a paper shows a model doing job X. Solved: where X compacts, the result agrees with the claim.

Considered: sorting finds one of k! orders fast. Solved: sorted items do not pull; the traced job is owed.

Considered: solvers handle millions of variables. Solved: where a variable meets few others; how many jobs differ is open.

Considered: a simulator holds the pulls. Solved: writing it takes senior people, by the summary of the author's chat.

## 4. Why the skill sticks with the mark

The author keeps the mark at 250k where the window offers 1M and the official figures offer 300k to 400k. Past it the same task costs more and comes out worse: 20% more at 300k, before the redo.

The author divides a task into smaller parts and does not run it in one session that compacts later. After a second compaction a session works from a summary of a summary.

The author does not wait for the limit to rise. Context is hard to increase, a reader does not wait the limit out, and so the skill is no stopgap.

## 5. What of the skill rests on the mark

Context is not solved by magic, so what the rest of the harness does to manage it is important. That is the author's link from this point to the parts. The skill does not raise the mark. It is the gain a user on one plan can still take, the same window used better, by the author's one principle: make use of context better. That way has a ceiling. The skill spends under the mark, in three parts.

Part 1, spec and plan. A session kept to remember a long job has 250k too, and comes near its limit as the end comes. So what must last stands in two files, and main stays under 250k and keeps them current.

Part 2, the coordination loop. The loop cuts a job so that a session meets the mark once at most: a piece that would make its agent compact more than once is cut again. Work whose parts pull one another stays in one session, up to one compaction, since the author holds a forced split of it worse. Stands in the skill, section 2.5.

Part 3, what a session needs. What sits in a window takes room from the job and is paid on a call. So a called session starts with two files, a hook keeps a rule out of the context until the moment it applies, and the skill keeps no store of what a session learned.

## What is open

This point writes these as open. On the mark and its growth: what the author observed that set the mark, and on which kind of job; the speed of the growth, which his messages call a line; how the growth splits between the model telling which block is unrelated and real growth; and the period of the 33%, a candidate he has not confirmed.

On the jobs that do not divide: whether a job with multiple factors really does not compact, which is the author's own question; a traced real job with the count of decisions that pull together; how many real jobs are of that kind; whether his words on the system design job answer the split of one session for one concern; whether a window of blocks that pull one another holds less than 250k, which the measures support in direction; the exact curve of the need, where his word is "at least"; and that a point too large to hold or to guess exists in the job of raising the context.

On the ways around the limit: the 6 times, which two posts about an MIT paper give for a doubling of a model's width, and which a search of the paper's page text did not find; whether the scaling law stops a smarter model or makes a gain cost a multiple; the half, the author's figure, where the measures run from 27% to 53% on coding repairs with a test; the 18 of 18; and how engineers settle such designs with a small working memory.
