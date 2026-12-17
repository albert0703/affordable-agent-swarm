# affordable-agent-swarm

Context management is all you need: a balance between token price, time, human load and accuracy.

For a Claude Code user on one or two Max plans: enough tokens for a swarm of agents, and still a limit.

A session's window says 1M tokens. By the author's observation its work stays right to about 250k: past that it makes things up more, and a call sends the history again, so a long history is paid many times. So a long job is spread over sessions, and what is built around the model has three contexts to manage: a session's window, what a called agent is given, and the human's attention.

## The equation

A swarm pays four costs. The first is fixed, and the other three trade against one another.

```math
\text{Total Cost} = \underbrace{C_{\text{base}}(W)}_{\text{Base work}} + \underbrace{C_{\text{exec}}(N, k)}_{\text{History + re-reads + reviews}} + \underbrace{C_{\text{redo}}(A + B + C + D)}_{\text{Local + mismatch + downstream + intent redo}} + \underbrace{C_{\text{human}}(K, S, \tau)}_{\text{Switch floor + focus time}}
```

A lever that lowers one of the three raises another. Coupled code cut into small tasks carries less history, and pays in re-reads and in mismatches. A review per small task cuts $C_{\text{redo}}$ and raises $C_{\text{exec}}$: it burns a reviewer's tokens and time per task. A question to the human per stage cuts wrong builds, and takes them out of their own work. A guess in place of the question builds to a wrong target.

| Term | Name | What it is |
|---|---|---|
| $C_{\text{base}}(W)$ | Base work | The work itself, $W$. Splitting does not change it. |
| $C_{\text{exec}}(N, k)$ | Execution overhead | What the split adds in tokens: history carried along, files a fresh agent reads again, and checks. The costly check is a review: a reviewer is one of the $N$ agents, so a review added raises this term. $k$ is the compactions of a session. |
| $A$ | Local redo | A miss inside one piece, which its author fixes. Cheap. |
| $B$ | Mismatch redo | The work of two agents does not fit together. |
| $C$ | Downstream redo | Later work was built on a wrong result, and is redone with it. |
| $D$ | Intent redo | Work built on a wrong reading of the human. |
| $C_{\text{human}}(K, S, \tau)$ | Human load | The human's attention: $K$ blocks of focus, $S$ what a switch costs before they are useful again, $\tau$ their focus time. |

The equation is the bill, and the designs do not come out of it. A stop in the skill was found from a failure in live work, and the equation says what the stop buys and what it pays. Time has no term in it: it shows in the clock a called agent runs on.

The equation in numbers is a script you can run:

```
node calculate.mjs
```

It asks your pay and prints what an hour of you is worth in tokens, what a job costs under four setups, and which questions to you are worth their cost. [`CALCULATION.md`](CALCULATION.md) shows its output and how a number was picked.

## What the skill provides

Common stacks give a session a title in an org chart, or hand the human a set of commands to route. An org chart carries the price list of people, and around a model the prices run the other way: a handover starts a session from zero, a review is a new context that reads the work from its start, and the one in charge is the slowest context to reload. A set of commands leaves the routing to the human, who holds the pipeline in mind. Both treat one cost as free, the tokens or the human's attention, which is right for an author whose tokens are free.

Here the balance is set in the structure, ahead of the work. A session is not asked to weigh cost. It gets a count it can keep: one compaction, two rounds on a finding, 30 and 60 minutes.

**1. A spec and a plan, kept while the work runs** ([the reasoning](harness-note/1-spec-and-plan.md)). The dearest redo is a job built to the wrong target ($D$), and the target wears away in a long chat. So it stands in two files.

- The session keeps the two files current as it works. They are not written once up front and not at the end, so a session that has just compacted reads them and goes on.
- A requirement is not the human's words. The session rewrites what they said into a line that holds their stance, with a pointer to their message, and marks a line that is its own.
- The plan does not run ahead of the work: a step the work has not reached stays an outline, and a finished step leaves the file.

**2. One coordination loop, with the human in it** ([the reasoning](harness-note/2-coordination-loop.md)). A cut, a check and a question are trades on the equation, so one loop in the main session makes them.

- Main keeps what a few calls finish and hands the rest to a role named by its work: lead, designer, investigator, implementer, test writer, reviewer, helper. The role sets the model: the strong model where a session judges, the cheap one for mechanical work. Coupled work stays with one agent ($B$).
- The human talks to one session, which routes the job. They type no command per stage.
- A session first finds out what it can, then asks the human where their intention decides, early and once ($D$ against $K$ and $S$). A pick goes to the human, and work does not.
- Checks go where a mistake multiplies ($C$, $D$): a plan is reviewed before it fans out, and a called agent holds its task against the human's own last messages. A single piece gets the cheapest check that can show it wrong, and some local redo ($A$) is accepted.
- A called agent runs on a clock: at 30 minutes it tells its caller whether what is left ends in time or how to split it, at 60 it hands back what it has, and the rest goes out as smaller pieces.

**3. What a session needs, when it needs it** ([the reasoning](harness-note/3-what-a-session-needs.md)). What sits in a session's window is paid again on a call, so a session gets what its next act needs.

- A session loads the prompt for its own job when the job starts, not the full skill.
- A caller sends an agent out from a fixed template of seven lines: a brief job, what judges it, the evidence to bring back. The caller's reasoning and its guess of the answer stay out.
- The prompt holds the general direction. A failure seen in live work becomes a hook: it fires when a session makes that mistake, says how to do the thing right, and stays silent when the act is right.
- A lesson enters the skill through its author's edit after a failure, not through a memory that a session writes for itself.

A part's link leads to its reasoning: the other ways, with a stack that takes one, and why this skill does not. The framing the three parts share is in [`harness-note/0-common-framing.md`](harness-note/0-common-framing.md). The note is unfinished.

## Install

```
claude plugin marketplace add albert0703/affordable-agent-swarm
claude plugin install agent-swarm@affordable-agent-swarm
```

It needs Claude Code and Node.js on the PATH. Tried on Windows with Claude Code 2.1.325 and Node 24; macOS and Linux are not tried yet.

Claude Code then offers 16 options: a model and an effort per agent type, and the timer's minutes. An empty option keeps the skill's default. `TUNING.md`, which the option texts name, is not in the repository yet.

To check an install, run the doctor of the installed copy, which lies in `~/.claude/plugins/cache/affordable-agent-swarm/agent-swarm/0.0.2/`:

```
node skills/agent-swarm/scripts/doctor.mjs
```

It prints one line per check: `ok`, or `fault` with its fix.

## Uninstall

```
claude plugin marketplace remove affordable-agent-swarm
```

This removes the plugin with its marketplace. Claude Code leaves these behind: the plugin's cache copy, two empty keys in `settings.json` (`enabledPlugins`, `extraKnownMarketplaces`) and a third, `pluginConfigs`, when an option was set, two record files with no entry (`installed_plugins.json`, `known_marketplaces.json`) and an empty `marketplaces` folder. The plugin's own folder `~/.agent-swarm/` stays too: it holds the plan state of a session.

## In the repository

`skills/agent-swarm/` is the skill: its text, a reference file per agent type, the hook scripts and their tests. `agents/` and `hooks/` are what Claude Code loads beside it. `claude-code/CLAUDE.md` is the author's text for a user's own `~/.claude/CLAUDE.md`; its first part says when a session loads the skill, which the plugin does not send at a session's start. `skills/agent-swarm/cordis/` and `skills/agent-swarm/dsh/` serve DSH, the harness the skill ran on first; Claude Code does not read them. The hook scripts serve both harnesses, and a line of them that names `.dsh` belongs to the DSH side. The fixtures under `scripts/tests/fixtures/` are specs and plans written in DSH sessions, with names and ids replaced. Comments in the scripts name design documents, such as "the hooks design", that are not published. `harness-note/` is the author's note on the designs, for a reader who takes the method without the files. `calculate.mjs` is the equation in numbers, `calculate.test.mjs` its tests, and `CALCULATION.md` its output with how a number was picked.

## Licence

MIT, in `LICENSE`.
