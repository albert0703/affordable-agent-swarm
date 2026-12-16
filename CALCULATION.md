# The calculation

The [README](README.md#the-equation)'s equation, with numbers in it. One script holds the numbers. It runs with Node.js (tried with Node 18 and Node 24) and installs nothing.

```
node calculate.mjs
```

It asks your pay and prints three things: what an hour of you is worth in tokens, what a job costs under four setups, and which questions to you are worth their cost. At 40 USD an hour:

<!-- calculate: --pay 40 -->
```
The equation in USD: your pay 40 USD an hour, a token 0.715 USD per million.

1. Your time in tokens
   An hour of you costs what 56M tokens cost: 6.9 agent sessions.

2. A job of 1.0B tokens of work, under four setups
                                    No skill   Light skill   Heavy skill   This skill
   Work, tokens                         842M          875M          908M         842M
   Reviews, tokens                         0           87M          1.8B         158M
   Redo (work done again), tokens       827M          468M          278M         322M
   Tokens, USD                         1,194         1,023         2,146          946
   Your time                             3 h           8 h           3 h          7 h
   Your time, USD                        128           325           121          270
   The bill, USD                       1,322         1,348         2,267        1,215
   Against this skill                  x1.09         x1.11         x1.87        x1.00
   The agents run for                   19 h          16 h          34 h         15 h

3. When a question to you pays
   Your answer costs 2.20 USD when you are there (3.1M tokens),
   and 5.53 USD when it interrupts you (7.7M tokens).
                                           A guess risks            So
   A detail that one piece rests on        0.00 USD (0 tokens)      guess
   A choice that pieces share              2.59 USD (3.6M tokens)   ask when you are there
   The direction of the job or of a step   16.27 USD (23M tokens)   ask, also by an interruption

How a number was picked: CALCULATION.md, or node calculate.mjs --numbers
```
<!-- /calculate -->

The column "This skill" holds the author's values from one job. The three others are guesses: they move that job's faults by the checks each setup has. So the ratios show how the terms trade and are no benchmark.

## How a number was picked

<!-- calculate: --numbers -->
A number stands here with its reason: what it is made of, or why it has its size. The values are the author's, from one job done with this skill (the build of this repository: 99 agent sessions, 940M tokens; "the day" is one day of it, with 48 agent sessions). Read a value as an example of the size, not as a proof: a job of yours has its own.

**What the work is made of**

| Number | Value | Why it has this size |
|---|---|---|
| Tokens of an agent session | 8.13M | A session sends its history again on a reply. An agent makes about 63 replies, and a reply sends about 130k tokens: what the agent has read and written so far. Its own writing is 0.1M of the 8.13M. |
| Minutes of an agent session | 19.9 | About 63 replies at 19 seconds a reply: the model's answer and the run of a tool. |
| Agents running at one time | 2.74 | Agents run together when their pieces wait for no other piece. It is the mean over the time when at least one ran; the most at one time was 10. |
| Share of the tokens spent by agents | 77.1% | The rest is the main session: it writes the plan and the dispatches, reads what comes back, and sends its own history again on a reply. |
| Tokens of work per agent session | 6.13M | It turns the size of a job into a count of agent sessions: an agent session with the main session's tokens beside it, less the work that was done again. (389M - 95M) / 48. |
| Reviews per piece of work | 0.19 | The skill sends a reviewer where a mistake multiplies, such as a plan before agents fan out from it, and gives a single piece a cheaper check. That came to about one piece in five: 12 reviews for 64 pieces. |
| Tokens of a review | 1 agent session | A reviewer starts with no history, so it reads the work from its start, as its author did: 8.43M tokens against 8.13M. |
| Text a session carries from its start | 20k tokens | The harness's own prompt, the skill's text and the task. It is in the history from the first reply, so it is sent about 63 times: 20k costs 1.3M of a session's tokens. |
| Redo events in the day's 48 agent sessions | A 7, B 4, C 4, D 4 | A: an agent does its own piece again. B: the work of two agents does not fit together. C: later work was built on a wrong result. D: the work was built on a wrong reading of the human. These are counts, and small ones: no rule gives a rate, and a job of yours has its own. The bill turns less on the count than on the size of a redo, two rows down. |
| Of the 4 D, found late | 1 | A wrong reading costs little when the human sees it before the work starts: 3 were caught within 4 minutes, 2 of them from the plan or the reply shown before the work. The fourth was found after more than 4 hours, with 17 agents sent in that time. |
| Tokens redone per event | A 0.35M, B 1.0M, C 5.4M, a late D 66.7M | A redo costs what was built on the fault, so it grows with the time until the fault is found. A is a small part of one session, B an eighth of a session, C two thirds of one, and the late D is what 5 agents did again: as much as 8 sessions. |
| The human's interactions in the day | 30, in 4 sittings | A sitting is a run of the human's messages with less than 20 minutes between two. The 4 sittings took 99 minutes, so a message costs the human 3.3 minutes: reading what the session wrote, and answering. |
| A reading of the human that proved wrong | a detail 0 of 4, a shared choice 2 of 12, the direction 2 of 13 | A session can read an answer wrong. The questions are sorted by what rests on the answer, since that is what a wrong reading costs. Here about one answer in six on a choice or on the direction was read wrong; the counts are small. |
| Minutes until a fault was found | a detail 10, a shared choice 37, the direction 255 | A fault in one piece shows at that piece's own check. A fault that pieces share shows when a later piece or a reviewer meets it. A wrong direction shows when the human next looks, and here the human was away. |
| Price of a million tokens, per model | Opus 0.685, Fable 1.180, Sonnet 0.342 USD | Anthropic's list price (https://platform.claude.com/docs/en/about-claude/pricing), read 2026-12-15, for the tokens a session sends: 94.5% are history read from the cache at the lowest price, 4.0% are written to the cache, 1.5% are output. So a million tokens of a session cost a small part of what a million output tokens cost. |

**Guesses**

| Number | Value | Why this value |
|---|---|---|
| Share of the tokens per model | Opus 60%, Fable 20%, Sonnet 20% | The skill names a model per role: Opus where a session judges (lead, investigator, reviewer), Sonnet for mechanical work (implementer, test writer, helper), and here Fable for the main session. Judging takes most of the tokens. Round numbers for ease; they give 0.715 USD per million tokens. |
| A switch of context of the human | 5 minutes | A switch has two parts: getting into the job, which is reading what the session wrote while you were away and recalling where the job stands, and getting back into the work you left. The author puts his own at 5 to 10 minutes; the script takes the lower end, and `--switch` sets yours. |
| An hour of the human's waiting | a quarter of the pay | A guess: while a build runs the human does other work, at a loss. |
| Tokens redone when a wrong reading is found late | a detail 1.35M, a shared choice 10.8M, the direction 66.7M | What rests on the answer. A detail: one redo of A and one of B. A shared choice: two redos of C, for two pieces that rest on it. The direction: the late D above. |

**The four setups**

The four differ in the checks they have. A fault is found by a check or it is built on, so a setup without the check that found a fault finds it later, as a costlier kind. This skill's column is the author's job; the three others move its faults by that rule, and their values are guesses.

| Number | No skill | Light skill | Heavy skill | This skill |
|---|---|---|---|---|
| What it is | Claude Code with its own agents and a one-sentence request | Roles or commands in a prompt, a plan written once, no hook | A pipeline of roles with two reviewers on a piece, a small piece too; its plan is put to the human as here | This repository |
| Reviews per piece of work | 0 | 0.1 | 2 | 0.19 |
| Text a session carries from its start | 20k | 25k | 30k | 20k |
| A, in 48 agent sessions | 4 | 5.5 | 10 | 7 |
| B, in 48 agent sessions | 4 | 6 | 6 | 4 |
| C, in 48 agent sessions | 7 | 5.5 | 1 | 4 |
| D found late, in 48 agent sessions | 3 | 1.5 | 1 | 1 |
| The human's interactions per agent session | 0.1 | 0.5 | 0.28 | 0.63 |
| Interactions per sitting | 1 | 2 | 7.5 | 7.5 |

Why the guesses differ:

- **Reviews per piece of work:** No review; a review role used on one piece in ten; two reviewers on a piece; here a review where a mistake multiplies.
- **Text a session carries from its start:** A skill's own text sits in a session and is sent again on a reply; 5k and 10k more are guesses. No skill is given this skill's value, since the skill's share of the 20k is not known.
- **A, in 48 agent sessions:** Of this skill's 7, a reviewer found 3. With no reviewer those 3 are built on and count under C; with a review on some pieces, half of them. A review per piece also finds 3 of the 4 C at their piece, and they count here.
- **B, in 48 agent sessions:** A review does not find a B: work that does not fit shows when the two parts meet. Roles and stages hand work over more often, and a handover is where work stops fitting: 1.5 times, a guess.
- **C, in 48 agent sessions:** This skill's 4, and the A that no reviewer found. A review per piece finds 3 of the 4 at their piece.
- **D found late, in 48 agent sessions:** With no plan put to the human before the work, the 2 that the plan caught are found late too. A plan shown once catches a wrong reading made before the work starts and misses one made at a later message: 1.5, a guess between the two. A reviewer checks the work against its task, and the wrong reading is in the task: reviews leave D as it is.
- **The human's interactions per agent session:** The request and the read at the end; a command per stage; the heavy skill keeps the questions on the direction, 13 of this skill's 29, and its reviewers settle the rest; this skill asks where the human's intention decides.
- **Interactions per sitting:** A question that comes when a stage ends is a switch of its own. This skill gathers its questions, and the heavy skill is given the same.
<!-- /calculate -->

## What the order of the four rests on

Change a guess and run it again: `--set` changes one value of one setup, and `node calculate.mjs --help` lists the names.

- **Against no skill:** the guess that, with no plan put to you before the work, 3 of 4 wrong readings of you are found late. With 2.4 in place of 3, the two bills are level; with 2, no skill is the lower one (1,141 against 1,215 USD):

  ```
  node calculate.mjs --pay 40 --set noskill.D=2.4
  ```

- **Against a heavy skill:** what a review costs. A review is costed as a full agent session: a reviewer starts with no history and reads the work from its start. With a review at a fifth of a session, the two bills are level:

  ```
  node calculate.mjs --pay 40 --set heavy.reviewSize=0.19
  ```

- **Your pay and the job's size:** `node calculate.mjs --by pay` prints the bill from 30 to 100 USD an hour, and `node calculate.mjs --by size` from 1M to 1000B tokens of work. With these guesses the bill with no skill is level with this skill's at 70 USD an hour and lower above it: this skill asks 7 hours of you for this job against 3, and at that pay your hours cost more than the redo they save. For a job of 10M tokens of work or less, the bills with no skill, a light skill and this skill are level (14 USD at 10M).

## What is not in it

- A fault that no check finds, and that ships, has no cost here. A review on every piece buys against that, and the bill does not show it.
- The values come from one job on one harness. A job of another size, or one run in Claude Code, may have other rates.
- The price of a token is the list price. On a subscription plan what runs out is the plan's limit.
- The hours the agents run are printed and are not priced.
