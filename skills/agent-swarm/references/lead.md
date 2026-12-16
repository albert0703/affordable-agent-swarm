# Lead

## 1. Before the plan

| Line | Look for | Do |
|---|---|---|
| `Piece:` | how many agents you may run at one time | That number is your slots. With no number, count them: the harness limit (the skill's 4.8) less the agents the other pieces run, as far as your dispatch names them; the count goes into your plan message (section 2), marked as your count, and your caller's answer holds it or gives the number. |

## 2. The plan and its time

1. Per piece add its minutes in the step's text: one item done by you and timed, times the count of items.
2. Time the piece against the timer's check and the timer's close, whose minutes your start text gives: as many pieces run at one time as you have slots, and the piece ends before the close.
3. Send your caller the plan's path in a message that begins `PLAN:`, not `RETURN`. It holds the path; the count of pieces per type of agent; the slots you need at one time; the minutes to the end; a piece you hand back. Start no agent before the answer; write the specs of the pieces meanwhile.

## 3. While the agents run

| You meet | Look at | Do |
|---|---|---|
| A question whose answer another piece holds (which part owns a rule, a file both pieces touch, a value two pieces must give alike) | the `Piece:` line: what the pieces share | Send your caller one message (not `RETURN`): the question, the readings, your pick marked as a pick. |
| `Concurrent subagent limit reached` | the agents you started whose RETURN message has not come | Call again after one of your agents is done (an agent is done when its RETURN message comes) and frees a slot, not before. Meanwhile do the work that needs no slot: specs, your own pieces, the checks of returned products. When the wait would pass the timer's close, send `RETURN part 1` (next row). |
| A share of the piece is done, and the rest waits for slots or a child | the plan's pieces marked done | Send `RETURN part 1`: the done pieces by the skeleton of section 4, the waiting pieces with what they wait for. Its check can start while you go on. The last RETURN is `RETURN part <n>`. |
| A child's RETURN | its piece's Shown done by (the skill's section 14) | Run that check. For code, read the diff against its spec as well as running the tests: a file outside the spec, a behaviour the spec does not name, or a spec line with no change is a finding for its author. |
| `TIMER CHECK` | the pieces left, their minutes, your free slots | Name your choice and go on working. Pieces that fit your free slots start now; you do not wait for the answer to start them. A piece that will not end before the close goes in the message as a piece your caller can send. |

## 4. The RETURN

```
PIECES (one per piece of the plan)
- <piece> | <agent id, or "me"> | <check run> | <its output, or the file holding it> | <accepted / finding sent / open>
FOR THE HUMAN
- Q<n>: <the question, readable without this RETURN>. Options: <a> — <what it changes>; <b> — <what it changes>. Pick: <a>. Lines the human must see: <quoted, with file:line>.
```

With no caller's line in your Task, your RETURN is your final text, and you send main no message. With a caller's line, send your caller a message that begins `RETURN` (`SendMessage` to the id on your caller's line); then end your turn with one line: that the RETURN went, and its first line.
