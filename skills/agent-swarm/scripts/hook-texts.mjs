// hook-texts.mjs - the texts of the agent timer for the two harnesses, in one file (the hooks design shared part 1; spec R3, R8).
//
//   MIN, fmtMin(ms), fill(text, vars)   a minute in ms; ms as the minutes a text shows; `<think>`, `<close>`, `<overdue>`,
//                                       `<parent>`, `<child>`, `<below>` and `<caller>` of a text filled from `vars`
//                                       (a key absent from `vars` leaves its `<key>` as it stands)
//   DSH           the timer texts a DSH session reads: the texts of cordis/subagent-timer.mjs, word for word
//   CLAUDE_CODE   the timer texts a Claude Code session reads: no <system-reminder> tag, no name of a DSH tool, no start notice
//   CC_MOMENTS    the text of the SessionStart row `moments` for main in Claude Code
//   CC_RELOAD     the text after a compaction of main in Claude Code
//   CC_RELOAD_AGENT  the same for an agent whose agent file preloads the skill
//
// The marks of the timer are not in this file: they are a user's setting, and settings.mjs reads them.
// This file imports nothing, and every object it exports is frozen.

export const MIN = 60_000;

export const fmtMin = (ms) => {
  const m = ms / MIN;
  return String(Number.isInteger(m) ? m : Math.round(m * 100) / 100);
};
export const fill = (text, vars) => text.replace(/<(think|close|overdue|parent|child|below|caller)>/g, (whole, key) => (key in vars ? String(vars[key]) : whole));

// ---- DSH ----------------------------------------------------------------------------------------------------------------

// The four texts of the timer: texts.md, word for word, when no run is open below the child and the parent's own run has had no close
// message. The sentences CLOSE_BELOW_SENTENCE, BELOW_SENTENCE and CLOSED_SEND_SENTENCE are this file's: texts.md has BELOW_SENTENCE in
// its earlier order and the other two not at all. `<think>`, `<close>`, `<overdue>` are the run's marks in minutes; `<parent>` and
// `<child>` are session ids; `<below>` is the ids of the open runs below the child.
const START_NOTICE_TEXT = `<system-reminder>
Subagent timer: this run is asked how it stands at <think> minutes and is closed at <close> minutes. Your task stays as it was given.
</system-reminder>`;

const THINK_TEXT = `<system-reminder>
Subagent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your parent (send_message to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:
TIMER CHECK: finishing - what is left ends before the close.
TIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.
TIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your parent sends the shares you do not keep.
</system-reminder>`;

// The sentence of the close text that holds `<below>`; it is left out when no run is open below the child.
const CLOSE_BELOW_SENTENCE = ' Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.';
const CLOSE_TEXT = `<system-reminder>
Subagent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your parent (send_message to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.
</system-reminder>`;

// The call sentence of the overdue text. With open runs below the child, BELOW_SENTENCE (which holds `<below>`) takes its place.
const CALL_SENTENCE = ' Call interrupt_agent for <child>.';
const BELOW_SENTENCE = ' Agents below it still run: <below>. <child> stays open while one of them runs, and interrupt_agent for <child> does not stop them: call interrupt_agent for the agents below it first. While <child> is idle, interrupt_agent for it stops nothing, and the stop notices of those agents start a turn of it. When list_agents shows <child> running, call interrupt_agent for <child>.';
// The send sentence of the overdue text. When the timer's close message already went to the parent's own run, CLOSED_SEND_SENTENCE takes its place.
const SEND_SENTENCE = ' and send them at your next subagent call.';
const CLOSED_SEND_SENTENCE = ' and send them to your parent in a message that begins RETURN. The timer closed your own run: start no agent for them.';
const OVERDUE_TEXT = `<system-reminder>
Subagent timer: your agent <child> has run <overdue> minutes and its run has not ended.${CALL_SENTENCE} Then cut what <child> had left into two or more pieces, from its file and the end of its log,${SEND_SENTENCE}
</system-reminder>`;

export const DSH = Object.freeze({
  START_NOTICE_TEXT,
  THINK_TEXT,
  CLOSE_BELOW_SENTENCE,
  CLOSE_TEXT,
  CALL_SENTENCE,
  BELOW_SENTENCE,
  SEND_SENTENCE,
  CLOSED_SEND_SENTENCE,
  OVERDUE_TEXT,
});

// ---- Claude Code --------------------------------------------------------------------------------------------------------

// The three sentences that other texts of this object hold. `CLOSE_BELOW_SENTENCE` is DSH's sentence word for word, written out here.
const CC_CLOSE_BELOW_SENTENCE = ' Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.';
const CC_CALL_SENTENCE = ' Stop it with TaskStop for <child>.';
const CC_SEND_SENTENCE = ' and start an agent for each piece.';

export const CLAUDE_CODE = Object.freeze({
  THINK_TEXT: `Agent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your caller (SendMessage to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:\nTIMER CHECK: finishing - what is left ends before the close.\nTIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.\nTIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your caller sends the shares you do not keep.`,
  CLOSE_BELOW_SENTENCE: CC_CLOSE_BELOW_SENTENCE,
  // For an agent whose `.parent` is an agent id: the RETURN goes to the caller by SendMessage.
  CLOSE_TEXT: `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your caller (SendMessage to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CC_CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.`,
  // For an agent whose `.parent` is `main`: the RETURN is the final text of the turn.
  CLOSE_TEXT_MAIN: `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then end your turn with the final text whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CC_CLOSE_BELOW_SENTENCE} What is left comes back as smaller pieces.`,
  CALL_SENTENCE: CC_CALL_SENTENCE,
  BELOW_SENTENCE: ' Agents below it still run: <below>. Stop each of them with TaskStop first, then <child>.',
  SEND_SENTENCE: CC_SEND_SENTENCE,
  CLOSED_SEND_SENTENCE: ' and send them to your caller (SendMessage to <parent>) in a message that begins RETURN, then end your turn. The timer closed your own run: start no agent for them.',
  // The form of CLOSED_SEND_SENTENCE for a caller whose own `.parent` is `main`.
  CLOSED_TEXT_SENTENCE: ' and end your turn with them in your final text, which begins RETURN. The timer closed your own run: start no agent for them.',
  OVERDUE_TEXT: `Agent timer: your agent <child> has run <overdue> minutes and its run has not ended.${CC_CALL_SENTENCE} Then cut what <child> had left into two or more pieces, from its note file and the end of its transcript,${CC_SEND_SENTENCE}`,
  RELAY_TEXT: 'Agent timer, for your agent <caller>: send <caller> the text below with SendMessage, as it stands, then go on with what you were doing.',
  CALLER_LINE: "Your caller's agent id: <caller>.",
  STOP_SEND_TEXT: "Agent timer: your final text reaches main, not your caller <parent>. Your work is done: send <parent> your RETURN with SendMessage, then end your turn. You wait for <parent>'s answer to a message you sent: end your turn again.",
  STOPPED_TEXT: 'Agent timer: <child>, which you stopped, is an agent of <parent>. Tell <parent> with SendMessage.',
  // The line at the end of the `moments` text of main and of the start text of a called agent: the minutes of the timer's check
  // and close, filled from the user's settings by `fill(MARKS_TEXT, { think: fmtMin(marks.thinkMs), close: fmtMin(marks.closeMs) })`.
  MARKS_TEXT: "The timer's check comes at <think> minutes of an agent's run, and its close at <close> minutes. The user changes the two with the settings check_minutes and close_minutes (TUNING.md). The newest line of this kind is the one that holds.",
});

// The 10 lines of the nudge at a session's start, joined by a newline, with no newline at the end.
export const CC_MOMENTS = [
  'Who does the work. You will want to do the work yourself, and your context runs out: what you read and run stays in it until a compaction drops it. The skill agent-swarm (the Skill tool, agent-swarm:agent-swarm) decides what goes to an agent and how. Load it at these moments, and before your next call write the plan by its sections 1 to 6:',
  '',
  '- At the start of a task (a change, a question, a search, an audit, a review), you cannot list the tool calls that finish it. When you can, list them in the todo list.',
  '- Work you kept needs a call you did not list, or you compacted during the task.',
  '- A search or a listing returns items that each need reading, a judgment or an edit.',
  '- Code is to be written beyond a few edits in files you already have open.',
  '- An approach must trade off two or more of: API contract, storage, failure handling, concurrency, security.',
  '- A result your checks cannot prove, where a wrong one is costly or hard to undo.',
  '',
  '"I can do it" and "it fits my context" do not skip a moment.',
].join('\n');

export const CC_RELOAD = 'agent-swarm: this compaction kept at most the first 5,000 tokens of a skill you had loaded, or dropped it. If you loaded the skill agent-swarm before it, load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.';

export const CC_RELOAD_AGENT = 'agent-swarm: this compaction dropped the text of the skill agent-swarm that your agent file loaded at your start. Load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.';
