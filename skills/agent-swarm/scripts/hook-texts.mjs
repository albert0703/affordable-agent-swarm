// hook-texts.mjs - the texts of the agent timer for Claude Code, in one file (the hooks design shared part 1; spec R3, R8).
//
//   MIN, fmtMin(ms), fill(text, vars)   a minute in ms; ms as the minutes a text shows; `<think>`, `<close>`,
//                                       `<parent>`, `<child>`, `<below>`, `<caller>`, `<plan>`, `<specs>` and `<log>` of a text filled from `vars`
//                                       (a key absent from `vars` leaves its `<key>` as it stands)
//   CLAUDE_CODE   the timer texts a Claude Code session reads: no <system-reminder> tag, no start notice
//   CC_MOMENTS   the text of the SessionStart row `moments` for main in Claude Code
//   CC_RELOAD     the text after a compaction of main in Claude Code: it asks main to read its plan (`<plan>`) and the spec files
//                 beside it (`<specs>`), filled by `fill`
//   CC_RELOAD_NO_SPEC  the same for a plan with no spec file beside it (`<plan>` alone)
//   CC_RELOAD_AGENT  the text after a compaction of an agent whose agent file preloads the skill
//   CC_PROMPT_BACK  the line in front of a called agent's prompt, put back after a compaction
//   CC_PROMPT_LOST  the text in its place when the prompt could not be put back; `<log>` is the agent's log
//   CC_SUMMARY, CC_SUMMARY_AGENT  the instructions for the summary of a compaction, of main and of a called agent: what comes back
//                 after the compaction stays out of the summary, so that no second, shorter version of it stands beside it
//
// The marks of the timer are not in this file: they are a user's setting, and settings.mjs reads them.
// This file imports nothing, and every object it exports is frozen.

export const MIN = 60_000;

export const fmtMin = (ms) => {
  const m = ms / MIN;
  return String(Number.isInteger(m) ? m : Math.round(m * 100) / 100);
};
export const fill = (text, vars) => text.replace(/<(think|close|parent|child|below|caller|plan|specs|log)>/g, (whole, key) => (key in vars ? String(vars[key]) : whole));

// ---- Claude Code --------------------------------------------------------------------------------------------------------

// A sentence that two texts of this object hold, written out here.
const CC_CLOSE_BELOW_SENTENCE = ' Agents of yours still run: <below>. An item one of them still works on is not an item left: put its piece under "the agents of yours that still run", and leave it out of "the items left" and of the shares. Start no agent for what they send you after this message.';

export const CLAUDE_CODE = Object.freeze({
  THINK_TEXT: `Agent timer: this run has gone <think> minutes and is closed at <close> minutes. Your task stays as it was given. Send your caller (SendMessage to <parent>) one message that begins with one of these three, then go on working without waiting for an answer:\nTIMER CHECK: finishing - what is left ends before the close.\nTIMER CHECK: splitting - you start agents of your own for what is left, and it then ends before the close.\nTIMER CHECK: propose split - what is done, what is left, and the shares to cut it into; your caller sends the shares you do not keep.`,
  CLOSE_BELOW_SENTENCE: CC_CLOSE_BELOW_SENTENCE,
  // For an agent whose `.parent` is an agent id: the RETURN goes to the caller by SendMessage.
  CLOSE_TEXT: `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then send your caller (SendMessage to <parent>) the message whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CC_CLOSE_BELOW_SENTENCE} Then end your turn. What is left comes back as smaller pieces.`,
  // For an agent whose `.parent` is `main`: the RETURN is the final text of the turn.
  CLOSE_TEXT_MAIN: `Agent timer: this run has gone <close> minutes and closes now. Start no new item. Leave the file you are in so that it can be read. Then end your turn with the final text whose first line begins RETURN timeout: the items done, with their files; the items left; the shares the rest is cut into; the agents of yours that still run, with their pieces.${CC_CLOSE_BELOW_SENTENCE} What is left comes back as smaller pieces.`,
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
  '- Work you kept needs a call you did not list.',
  '- A search or a listing returns items that each need reading, a judgment or an edit.',
  '- Code is to be written beyond a few edits in files you already have open.',
  '- An approach must trade off two or more of: API contract, storage, failure handling, concurrency, security.',
  '- A result your checks cannot prove, where a wrong one is costly or hard to undo.',
  '',
  '"I can do it" and "it fits my context" do not skip a moment.',
].join('\n');

export const CC_RELOAD = 'agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan> and, beside it, <specs>. Where the summary above differs from them, they hold.';

export const CC_RELOAD_NO_SPEC = 'agent-swarm: this compaction did not put your plan and its specs back. Before your next act, read <plan>; no spec stands beside it. Where the summary above differs from them, they hold.';

export const CC_RELOAD_AGENT = 'agent-swarm: this compaction dropped the text of the skill agent-swarm that your agent file loaded at your start. Load it again with the Skill tool (agent-swarm:agent-swarm) before your next act.';

export const CC_PROMPT_BACK = 'agent-swarm: the prompt the calling session sent you, put back word for word after this compaction. Your summary says what of it is done and holds the later messages that are still open.';

export const CC_PROMPT_LOST = 'agent-swarm: this compaction dropped the prompt the calling session sent you, and it could not be put back. Before your next act, read it: it is the first user message in <log>. When that log holds no such message, ask the calling session for the prompt.';

export const CC_SUMMARY = [
  'Do not carry rules into this summary. CLAUDE.md, the memory index, the skill text and the hook texts are loaded again in full after this compaction, and the plan and the specs stay on disk. A copy of a rule here would be a second, shorter version of it. So, in all sections of the summary:',
  '- Write no list of rules, constraints, standing constraints or preferences, and no line that restates, shortens or explains a rule of CLAUDE.md, the memory index, a skill, a hook text, the plan or a spec.',
  "- Do not copy the plan or the specs. When the session has a filled-in plan, the session reads the plan and its specs again after this compaction, and they win over the summary. So sections 1 to 5 and 7 to 9 leave out what those files hold: the request, a requirement, a method, a bar, an open item, a piece and its state, a list item of a RETURN, the result of a check. Section 1 gives the paths of the plan and the specs, once, and says that they hold the rest. These sections then hold what the files do not: a result, a decision or a state that came after the last write of its file, with the name of the file it has to go into; a proposal or a question made in chat and not answered; an act in progress. A report, a diff, a table of numbers or a run's output that stands in a file is given by its path and what it answers, without its content. A fact is written in one section, not in two.",
  `- Section 6 (All user messages) is not a full list. The plan and the specs hold the user's requests, as words or as a [seq]. List there a message that the plan and the specs do not hold and that open work still depends on: an answer, a rejection, or a limit that is not written into them yet. Give it as the user's own words, uncut; that is also how a constraint typed in chat is preserved, and it is not turned into a rule. Leave out go-aheads and questions that were answered. When no message is left, write "none". When the session has no filled-in plan, list all user messages, word for word.`,
  '- What the session chose itself (a flag, a workaround, an order of work) is written as what was done and why, not as something to keep doing.',
  '- When an earlier summary in this conversation holds such a list, leave the list out.',
].join('\n');

export const CC_SUMMARY_AGENT = [
  'You are an agent that another session called. After this compaction, CLAUDE.md, the memory index and the prompt the calling session sent you are put back word for word, and your agent file was not part of what is compacted. A copy here would be a second, shorter version of them. So, in all sections of the summary:',
  '- Write no list of rules, constraints, standing constraints or preferences, and no line that restates, shortens or explains a rule of CLAUDE.md, the memory index, a skill, a hook text or your agent file.',
  '- Do not copy, restate or shorten the prompt: its task, context, acceptance, return form and limits come back with it. Section 1 says that the prompt is put back after this compaction, and no more about it.',
  '- A plan or a spec that the prompt names belongs to the calling session. Do not write that it has to be read again, or that it holds the rest of your work. A plan is yours when your start text gives it on a line that begins "Your plan:". Then section 1 gives its path as the plan to read again, and the summary leaves out what that plan and its specs hold.',
  '- Section 6 (All user messages): the messages the calling session sent after the prompt are not put back. Copy word for word, uncut, each one that is still open: an answer, a changed task, a finding, a limit. When it stands in an earlier summary, copy it from there. Leave out the ones that are dealt with. When no message is left, write "none".',
  "- The other sections hold your work: which items are done and which are not, what you found with its source, the files you wrote with their paths, the act in progress, the next step. A report, a diff, a table of numbers or a run's output that stands in a file is given by its path and what it answers, without its content. A fact is written in one section, not in two.",
  '- What you chose yourself (a flag, a workaround, an order of work) is written as what was done and why, not as something to keep doing.',
  '- When an earlier summary in this conversation holds a list of rules or a copy of the prompt, leave it out.',
].join('\n');
