#!/usr/bin/env node
// calculate.mjs: what a job costs you under four setups (no skill, a light skill,
// a heavy skill, this skill), what an hour of you is worth in tokens, and which
// questions to you pay. Run `node calculate.mjs`; `node calculate.mjs --help` lists the flags.
// One ES module, no dependency, no network. It reads a file only for --check and --update,
// and stdin only to ask the pay. Its numbers are the data below; `--numbers` prints them
// with how each was picked.

import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

// ---------------------------------------------------------------------------
// The data. Tokens are in millions unless a name says otherwise.
// ---------------------------------------------------------------------------

// Measured on one job done with this skill (the day = one main session with its agents).
const DATA = {
  AGENTS: 99, JOB_TOKENS: 940,                  // the job: agent sessions, million tokens
  DAY: 48, DAY_TOKENS: 388.87,                  // the day: agent sessions, million tokens
  SESSIONS: 76, PIECES: 64, REVIEWS_N: 12,      // 76 sessions measured: 64 pieces of work and 12 reviews
  SESSION: 8.13, REVIEW_TOKENS: 8.43,           // million tokens of an agent session, of a review
  SESSION_MIN: 19.9, AT_ONCE: 2.74, AT_ONCE_MAX: 10, AGENT_SHARE: 0.771,
  REPLIES: 63.4, TEXT: 20,                      // replies of a session; thousand tokens carried from its start
  EVENTS: { A: 7, B: 4, C: 4, D: 4 },           // redo events in the day
  LATE_D: 1,                                    // of the 4 D, found late
  REDONE: { A: 2.476, B: 3.99, C: 21.6, D: 66.7 }, // million tokens redone in the day; D is the late one
  INTERACTIONS: 30, SITTINGS: 4, FOCUS: 98.9,   // the human's interactions in the day, sittings, minutes
};

// Guessed.
const GUESS = {
  SWITCH: 5,                                    // minutes lost to a switch of context of the human; --switch replaces it
  WAIT: 0.25,                                   // an hour of the human's waiting, as a share of the pay
  SHARE: { opus: 0.6, fable: 0.2, sonnet: 0.2 }, // share of the tokens per model
};

// USD per million tokens at the job's mix, per model.
const MODEL_PRICE = { opus: 0.684590, fable: 1.180094, sonnet: 0.342295 };

// A question, per level. `bad` of `of`: the readings that proved wrong; `size`: million tokens redone when
// it is found late; `late`: minutes until then; `human`: the human corrects it by an interruption.
const QUESTIONS = [
  { id: 'detail', label: 'A detail that one piece rests on', bad: 0, of: 4, size: 1.35, late: 9.6, human: false },
  { id: 'choice', label: 'A choice that pieces share', bad: 2, of: 12, size: 10.8, late: 37.1, human: false },
  { id: 'direction', label: 'The direction of the job or of a step', bad: 2, of: 13, size: 66.7, late: 255.4, human: true },
];

// The four setups, a value per factor. The skill's are measured; the three others are guesses.
const FACTORS = ['reviews', 'reviewSize', 'text', 'A', 'B', 'C', 'D', 'interactions', 'perSitting'];
const SETUP_IDS = ['noskill', 'light', 'heavy', 'skill'];
const SETUP_NAMES = { noskill: 'No skill', light: 'Light skill', heavy: 'Heavy skill', skill: 'This skill' };
const SETUPS = {
  noskill: { reviews: 0, reviewSize: 1, text: 20, A: 4, B: 4, C: 7, D: 3, interactions: 0.1, perSitting: 1 },
  light: { reviews: 0.1, reviewSize: 1, text: 25, A: 5.5, B: 6, C: 5.5, D: 1.5, interactions: 0.5, perSitting: 2 },
  heavy: {
    reviews: 2, reviewSize: 1, text: 30, A: 10, B: 6, C: 1, D: 1,
    interactions: 0.28, perSitting: DATA.INTERACTIONS / DATA.SITTINGS,
  },
  skill: {
    reviews: DATA.REVIEWS_N / DATA.PIECES, reviewSize: 1, text: DATA.TEXT,
    A: DATA.EVENTS.A, B: DATA.EVENTS.B, C: DATA.EVENTS.C, D: DATA.LATE_D,
    interactions: DATA.INTERACTIONS / DATA.DAY, perSitting: DATA.INTERACTIONS / DATA.SITTINGS,
  },
};

// The words beside the numbers: what `--numbers` prints. A row is its number, its value as printed, its reason.
// A reason says what the number is made of, or why it has its size.
const NUMBERS_INTRO = `A number stands here with its reason: what it is made of, or why it has its size. The values are the author's, from one job done with this skill (the build of this repository: ${DATA.AGENTS} agent sessions, ${DATA.JOB_TOKENS}M tokens; "the day" is one day of it, with ${DATA.DAY} agent sessions). Read a value as an example of the size, not as a proof: a job of yours has its own.`;

const redoneTotal = DATA.REDONE.A + DATA.REDONE.B + DATA.REDONE.C + DATA.REDONE.D;
// Tokens of work per agent session: the day's tokens less the redone ones, over the day's agent sessions.
const T = (DATA.DAY_TOKENS - DATA.REDONE.A - DATA.REDONE.B - DATA.REDONE.C - DATA.REDONE.D) / DATA.DAY;
const QUESTION_COUNT = QUESTIONS.reduce((n, q) => n + q.of, 0);

const MEASURED_ROWS = [
  { number: 'Tokens of an agent session', value: () => `${DATA.SESSION}M`,
    why: () => `A session sends its history again on a reply. An agent makes about ${Math.round(DATA.REPLIES)} replies, and a reply sends about 130k tokens: what the agent has read and written so far. Its own writing is 0.1M of the ${DATA.SESSION}M.` },
  { number: 'Minutes of an agent session', value: () => `${DATA.SESSION_MIN}`,
    why: () => `About ${Math.round(DATA.REPLIES)} replies at 19 seconds a reply: the model's answer and the run of a tool.` },
  { number: 'Agents running at one time', value: () => `${DATA.AT_ONCE}`,
    why: () => `Agents run together when their pieces wait for no other piece. It is the mean over the time when at least one ran; the most at one time was ${DATA.AT_ONCE_MAX}.` },
  { number: 'Share of the tokens spent by agents', value: () => `${(DATA.AGENT_SHARE * 100).toFixed(1)}%`,
    why: () => `The rest is the main session: it writes the plan and the dispatches, reads what comes back, and sends its own history again on a reply.` },
  { number: 'Tokens of work per agent session', value: () => `${T.toFixed(2)}M`,
    why: () => `It turns the size of a job into a count of agent sessions: an agent session with the main session's tokens beside it, less the work that was done again. (${Math.round(DATA.DAY_TOKENS)}M - ${Math.round(redoneTotal)}M) / ${DATA.DAY}.` },
  { number: 'Reviews per piece of work', value: () => `${(DATA.REVIEWS_N / DATA.PIECES).toFixed(2)}`,
    why: () => `The skill sends a reviewer where a mistake multiplies, such as a plan before agents fan out from it, and gives a single piece a cheaper check. That came to about one piece in five: ${DATA.REVIEWS_N} reviews for ${DATA.PIECES} pieces.` },
  { number: 'Tokens of a review', value: () => '1 agent session',
    why: () => `A reviewer starts with no history, so it reads the work from its start, as its author did: ${DATA.REVIEW_TOKENS}M tokens against ${DATA.SESSION}M.` },
  { number: 'Text a session carries from its start', value: () => `${DATA.TEXT}k tokens`,
    why: () => `The harness's own prompt, the skill's text and the task. It is in the history from the first reply, so it is sent about ${Math.round(DATA.REPLIES)} times: ${DATA.TEXT}k costs ${(DATA.TEXT * DATA.REPLIES / 1000).toFixed(1)}M of a session's tokens.` },
  { number: () => `Redo events in the day's ${DATA.DAY} agent sessions`,
    value: () => `A ${DATA.EVENTS.A}, B ${DATA.EVENTS.B}, C ${DATA.EVENTS.C}, D ${DATA.EVENTS.D}`,
    why: () => `A: an agent does its own piece again. B: the work of two agents does not fit together. C: later work was built on a wrong result. D: the work was built on a wrong reading of the human. These are counts, and small ones: no rule gives a rate, and a job of yours has its own. The bill turns less on the count than on the size of a redo, two rows down.` },
  { number: () => `Of the ${DATA.EVENTS.D} D, found late`, value: () => `${DATA.LATE_D}`,
    why: () => `A wrong reading costs little when the human sees it before the work starts: ${DATA.EVENTS.D - DATA.LATE_D} were caught within 4 minutes, 2 of them from the plan or the reply shown before the work. The fourth was found after more than 4 hours, with 17 agents sent in that time.` },
  { number: 'Tokens redone per event',
    value: () => `A ${(DATA.REDONE.A / DATA.EVENTS.A).toFixed(2)}M, B ${(DATA.REDONE.B / DATA.EVENTS.B).toFixed(1)}M, C ${(DATA.REDONE.C / DATA.EVENTS.C).toFixed(1)}M, a late D ${DATA.REDONE.D.toFixed(1)}M`,
    why: () => `A redo costs what was built on the fault, so it grows with the time until the fault is found. A is a small part of one session, B an eighth of a session, C two thirds of one, and the late D is what 5 agents did again: as much as 8 sessions.` },
  { number: `The human's interactions in the day`, value: () => `${DATA.INTERACTIONS}, in ${DATA.SITTINGS} sittings`,
    why: () => `A sitting is a run of the human's messages with less than 20 minutes between two. The ${DATA.SITTINGS} sittings took ${Math.round(DATA.FOCUS)} minutes, so a message costs the human ${(DATA.FOCUS / DATA.INTERACTIONS).toFixed(1)} minutes: reading what the session wrote, and answering.` },
  { number: 'A reading of the human that proved wrong',
    value: () => `a detail ${QUESTIONS[0].bad} of ${QUESTIONS[0].of}, a shared choice ${QUESTIONS[1].bad} of ${QUESTIONS[1].of}, the direction ${QUESTIONS[2].bad} of ${QUESTIONS[2].of}`,
    why: () => `A session can read an answer wrong. The questions are sorted by what rests on the answer, since that is what a wrong reading costs. Here about one answer in six on a choice or on the direction was read wrong; the counts are small.` },
  { number: 'Minutes until a fault was found',
    value: () => `a detail ${Math.round(QUESTIONS[0].late)}, a shared choice ${Math.round(QUESTIONS[1].late)}, the direction ${Math.round(QUESTIONS[2].late)}`,
    why: () => `A fault in one piece shows at that piece's own check. A fault that pieces share shows when a later piece or a reviewer meets it. A wrong direction shows when the human next looks, and here the human was away.` },
  { number: 'Price of a million tokens, per model',
    value: () => `Opus ${MODEL_PRICE.opus.toFixed(3)}, Fable ${MODEL_PRICE.fable.toFixed(3)}, Sonnet ${MODEL_PRICE.sonnet.toFixed(3)} USD`,
    why: () => `Anthropic's list price (https://platform.claude.com/docs/en/about-claude/pricing), read 2026-12-15, for the tokens a session sends: 94.5% are history read from the cache at the lowest price, 4.0% are written to the cache, 1.5% are output. So a million tokens of a session cost a small part of what a million output tokens cost.` },
];

const GUESS_ROWS = [
  { number: 'Share of the tokens per model',
    value: () => `Opus ${Math.round(GUESS.SHARE.opus * 100)}%, Fable ${Math.round(GUESS.SHARE.fable * 100)}%, Sonnet ${Math.round(GUESS.SHARE.sonnet * 100)}%`,
    why: () => `The skill names a model per role: Opus where a session judges (lead, investigator, reviewer), Sonnet for mechanical work (implementer, test writer, helper), and here Fable for the main session. Judging takes most of the tokens. Round numbers for ease; they give ${modelPrice().toFixed(3)} USD per million tokens.` },
  { number: 'A switch of context of the human', value: (o) => `${plain(o.switch)} minute${o.switch === 1 ? '' : 's'}`,
    why: () => 'A switch has two parts: getting into the job, which is reading what the session wrote while you were away and recalling where the job stands, and getting back into the work you left. The author puts his own at 5 to 10 minutes; the script takes the lower end, and `--switch` sets yours.' },
  { number: `An hour of the human's waiting`, value: () => 'a quarter of the pay',
    why: () => `A guess: while a build runs the human does other work, at a loss.` },
  { number: 'Tokens redone when a wrong reading is found late',
    value: () => `a detail ${QUESTIONS[0].size}M, a shared choice ${QUESTIONS[1].size}M, the direction ${QUESTIONS[2].size}M`,
    why: () => `What rests on the answer. A detail: one redo of A and one of B. A shared choice: two redos of C, for two pieces that rest on it. The direction: the late D above.` },
];

const SETUP_NOTE = `The four differ in the checks they have. A fault is found by a check or it is built on, so a setup without the check that found a fault finds it later, as a costlier kind. This skill's column is the author's job; the three others move its faults by that rule, and their values are guesses.`;

// A row of the setups' table: its number, how a setup's value is printed, the reason the guesses differ.
const SETUP_ROWS = [
  { number: 'What it is', cell: null,
    words: ['Claude Code with its own agents and a one-sentence request', 'Roles or commands in a prompt, a plan written once, no hook',
      'A pipeline of roles with two reviewers on a piece, a small piece too; its plan is put to the human as here', 'This repository'],
    why: '' },
  { number: 'Reviews per piece of work', cell: (s) => num2(s.reviews),
    why: 'No review; a review role used on one piece in ten; two reviewers on a piece; here a review where a mistake multiplies.' },
  { number: 'Text a session carries from its start', cell: (s) => `${num2(s.text)}k`,
    why: `A skill's own text sits in a session and is sent again on a reply; 5k and 10k more are guesses. No skill is given this skill's value, since the skill's share of the ${DATA.TEXT}k is not known.` },
  { number: `A, in ${DATA.DAY} agent sessions`, cell: (s) => num2(s.A),
    why: `Of this skill's ${DATA.EVENTS.A}, a reviewer found 3. With no reviewer those 3 are built on and count under C; with a review on some pieces, half of them. A review per piece also finds 3 of the ${DATA.EVENTS.C} C at their piece, and they count here.` },
  { number: `B, in ${DATA.DAY} agent sessions`, cell: (s) => num2(s.B),
    why: 'A review does not find a B: work that does not fit shows when the two parts meet. Roles and stages hand work over more often, and a handover is where work stops fitting: 1.5 times, a guess.' },
  { number: `C, in ${DATA.DAY} agent sessions`, cell: (s) => num2(s.C),
    why: `This skill's ${DATA.EVENTS.C}, and the A that no reviewer found. A review per piece finds 3 of the ${DATA.EVENTS.C} at their piece.` },
  { number: `D found late, in ${DATA.DAY} agent sessions`, cell: (s) => num2(s.D),
    why: `With no plan put to the human before the work, the 2 that the plan caught are found late too. A plan shown once catches a wrong reading made before the work starts and misses one made at a later message: ${SETUPS.light.D}, a guess between the two. A reviewer checks the work against its task, and the wrong reading is in the task: reviews leave D as it is.` },
  { number: `The human's interactions per agent session`, cell: (s) => num2(s.interactions),
    why: `The request and the read at the end; a command per stage; the heavy skill keeps the questions on the direction, ${QUESTIONS[2].of} of this skill's ${QUESTION_COUNT}, and its reviewers settle the rest; this skill asks where the human's intention decides.` },
  { number: 'Interactions per sitting', cell: (s) => num2(s.perSitting),
    why: 'A question that comes when a stage ends is a switch of its own. This skill gathers its questions, and the heavy skill is given the same.' },
];

// ---------------------------------------------------------------------------
// The formula
// ---------------------------------------------------------------------------

const A_MIN = DATA.FOCUS / DATA.INTERACTIONS;        // minutes an answer takes the human
const Q = DATA.SESSIONS / DATA.PIECES;               // sessions per piece of work
const REDO_SIZE = {                                  // million tokens of one redo
  A: DATA.REDONE.A / DATA.EVENTS.A, B: DATA.REDONE.B / DATA.EVENTS.B,
  C: DATA.REDONE.C / DATA.EVENTS.C, D: DATA.REDONE.D,
};

function modelPrice() {
  return GUESS.SHARE.opus * MODEL_PRICE.opus + GUESS.SHARE.fable * MODEL_PRICE.fable + GUESS.SHARE.sonnet * MODEL_PRICE.sonnet;
}

// W: million tokens of work. setups: the four setups after --set. Returns million tokens and minutes.
function evaluate(W, pay, price, setups, SWITCH) {
  const { SESSION, SESSION_MIN, AT_ONCE, AGENT_SHARE, REPLIES, TEXT, DAY } = DATA;
  const n = W / T;
  const setupsOut = {};
  for (const id of SETUP_IDS) {
    const s = setups[id];
    const lx = 1 + (s.text - TEXT) * REPLIES / (SESSION * 1000);
    const work = W / Q * lx;
    const reviews = W * s.reviews * s.reviewSize / Q * lx;
    const redo = n * s.A / DAY * Math.min(REDO_SIZE.A, W) + n * s.B / DAY * Math.min(REDO_SIZE.B, W)
      + n * s.C / DAY * Math.min(REDO_SIZE.C, W) + n * s.D / DAY * Math.min(REDO_SIZE.D, W);
    const tokens = work + reviews + redo;
    const run = tokens * AGENT_SHARE / (SESSION / SESSION_MIN) / AT_ONCE;
    const inter = Math.max(1, n * s.interactions);
    const sittings = Math.max(1, inter / s.perSitting);
    const extra = Math.max(0, n * (s.D - setups.skill.D) / DAY);
    // A switch of 0 costs nothing, also over the endless sittings of a perSitting of 0 (0 x Infinity is no number).
    const raw = (SWITCH === 0 ? 0 : sittings * SWITCH) + inter * A_MIN + extra * (SWITCH + A_MIN);
    const human = Math.max(SWITCH + A_MIN, Math.min(raw, run + SWITCH));
    const tokensUsd = price * tokens;
    const humanUsd = pay * human / 60;
    setupsOut[id] = {
      work, reviews, redo, tokens, tokensUsd, humanMinutes: human, humanUsd,
      bill: tokensUsd + humanUsd, ratio: 0, runMinutes: run,
    };
  }
  for (const id of SETUP_IDS) setupsOut[id].ratio = setupsOut[id].bill / setupsOut.skill.bill;
  return setupsOut;
}

function hourOf(pay, price) {
  const tokens = pay / price;
  return { tokens, sessions: tokens / DATA.SESSION };
}

function questionsOf(pay, price, SWITCH) {
  const { WAIT } = GUESS;
  const present = A_MIN * pay / 60;
  const interrupt = (SWITCH + A_MIN) * pay / 60;
  const questions = QUESTIONS.map((q) => {
    const p = q.bad / q.of;
    const redoMin = q.size / DATA.SESSION * DATA.SESSION_MIN / DATA.AT_ONCE;
    const risk = p * (q.size * price + (q.late + redoMin) * WAIT * pay / 60 + (q.human ? interrupt : 0));
    const answer = risk >= interrupt ? 'ask-interrupt' : risk >= present ? 'ask-present' : 'guess';
    return { id: q.id, risk, riskTokens: risk / price, answer };
  });
  return { answer: { present, interrupt, presentTokens: present / price, interruptTokens: interrupt / price }, questions };
}

function resultOf(W, pay, price, setups, sw) {
  const hour = hourOf(pay, price);
  const asked = questionsOf(pay, price, sw);
  return {
    pay, price, size: W, switch: sw, hour, setups: evaluate(W, pay, price, setups, sw),
    answer: asked.answer, questions: asked.questions,
  };
}

const PAYS = [30, 40, 50, 60, 70, 80, 90, 100];
const SIZES = [1, 10, 100, 1000, 10000, 100000, 1000000];

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------

function withCommas(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

function tok(x) {
  if (x === 0) return '0';
  if (x < 10) return `${x.toFixed(1)}M`;
  if (x < 1000) return `${Math.round(x)}M`;
  if (x < 10000) return `${(x / 1000).toFixed(1)}B`;
  return `${Math.round(x / 1000)}B`;
}

function usd(x) {
  if (x < 10) return x.toFixed(1);
  if (x < 100) return String(Math.round(x));
  if (x < 10000) return withCommas(Math.round(x));
  if (x < 1000000) return `${Math.round(x / 1000)}k`;
  return `${(x / 1000000).toFixed(2)}M`;
}

function minutes(m) { return m >= 120 ? `${Math.round(m / 60)} h` : `${Math.round(m)} min`; }
function ratio(r) { return `x${r.toFixed(2)}`; }

// Up to two decimals, no trailing zero: 0.1, 7.5, 0.19, 4.
function num2(x) { return String(+x.toFixed(2)); }
// A number the user typed, as it came: 40, 45.5.
function plain(x) { return Number.isInteger(x) ? String(x) : String(+x.toPrecision(6)); }

// GitHub shows a code block of a page 97 characters wide: no line of a text result is longer than this.
const MAX_LINE = 96;

// Lines of cells, indented by three and joined with three spaces, or with fewer when a line would pass MAX_LINE;
// `align` is 'l' or 'r' per column.
function grid(rows, align) {
  const widths = [];
  for (const row of rows) row.forEach((c, i) => { widths[i] = Math.max(widths[i] || 0, c.length); });
  let gap = 3;
  const total = (g) => 3 + widths.reduce((a, b) => a + b, 0) + g * (widths.length - 1);
  while (gap > 1 && total(gap) > MAX_LINE) gap--;
  return rows.map((row) => '   ' + row.map((c, i) => (align[i] === 'r' ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join(' '.repeat(gap)).trimEnd());
}

const ANSWER_WORDS = { guess: 'guess', 'ask-present': 'ask when you are there', 'ask-interrupt': 'ask, also by an interruption' };

function resultText(r) {
  const L = [];
  L.push(`The equation in USD: your pay ${plain(r.pay)} USD an hour, a token ${r.price.toFixed(3)} USD per million.`);
  L.push('');
  L.push('1. Your time in tokens');
  L.push(`   An hour of you costs what ${tok(r.hour.tokens)} tokens cost: ${r.hour.sessions.toFixed(1)} agent sessions.`);
  L.push('');
  L.push(`2. A job of ${tok(r.size)} tokens of work, under four setups`);
  const cols = (f) => SETUP_IDS.map((id) => f(r.setups[id]));
  L.push(...grid([
    ['', ...SETUP_IDS.map((id) => SETUP_NAMES[id])],
    ['Work, tokens', ...cols((s) => tok(s.work))],
    ['Reviews, tokens', ...cols((s) => tok(s.reviews))],
    ['Redo (work done again), tokens', ...cols((s) => tok(s.redo))],
    ['Tokens, USD', ...cols((s) => usd(s.tokensUsd))],
    ['Your time', ...cols((s) => minutes(s.humanMinutes))],
    ['Your time, USD', ...cols((s) => usd(s.humanUsd))],
    ['The bill, USD', ...cols((s) => usd(s.bill))],
    ['Against this skill', ...cols((s) => ratio(s.ratio))],
    ['The agents run for', ...cols((s) => minutes(s.runMinutes))],
  ], ['l', 'r', 'r', 'r', 'r']));
  L.push('');
  L.push('3. When a question to you pays');
  L.push(`   Your answer costs ${r.answer.present.toFixed(2)} USD when you are there (${tok(r.answer.presentTokens)} tokens),`);
  L.push(`   and ${r.answer.interrupt.toFixed(2)} USD when it interrupts you (${tok(r.answer.interruptTokens)} tokens).`);
  L.push(...grid([
    ['', 'A guess risks', 'So'],
    ...r.questions.map((q, i) => [QUESTIONS[i].label, `${q.risk.toFixed(2)} USD (${tok(q.riskTokens)} tokens)`, ANSWER_WORDS[q.answer]]),
  ], ['l', 'l', 'l']));
  L.push('');
  L.push('How a number was picked: CALCULATION.md, or node calculate.mjs --numbers');
  return L.join('\n') + '\n';
}

function byPayText(rows, size, price) {
  const L = [`The bill in USD for a job of ${tok(size)} tokens of work, by your pay, and against this skill's`];
  L.push(...grid([
    ['Pay, USD an hour', ...SETUP_IDS.map((id) => SETUP_NAMES[id]), 'An hour of you'],
    ...rows.map((row) => [plain(row.pay), ...SETUP_IDS.map((id) => `${usd(row.bills[id])} ${ratio(row.bills[id] / row.bills.skill)}`), `${tok(row.hourTokens)} tokens`]),
  ], ['r', 'r', 'r', 'r', 'r', 'r']));
  return L.join('\n') + '\n';
}

function bySizeText(rows, pay, price) {
  const L = [`The bill in USD at your pay ${plain(pay)} USD an hour, by the size of the job`];
  L.push(...grid([
    ['Tokens of work', ...SETUP_IDS.map((id) => SETUP_NAMES[id])],
    ...rows.map((row) => [tok(row.size), ...SETUP_IDS.map((id) => usd(row.bills[id]))]),
  ], ['r', 'r', 'r', 'r', 'r']));
  return L.join('\n') + '\n';
}

function byRows(by, opts) {
  if (by === 'pay') {
    return PAYS.map((pay) => {
      const s = evaluate(opts.size, pay, opts.price, opts.setups, opts.switch);
      return { pay, hourTokens: hourOf(pay, opts.price).tokens, bills: billsOf(s) };
    });
  }
  return SIZES.map((size) => ({ size, bills: billsOf(evaluate(size, opts.pay, opts.price, opts.setups, opts.switch)) }));
}

function billsOf(s) {
  return { noskill: s.noskill.bill, light: s.light.bill, heavy: s.heavy.bill, skill: s.skill.bill };
}

// `--numbers`: the three tables, from the data, with the values the script computes with.
function numbersText(opts) {
  const cell = (x) => (typeof x === 'function' ? x() : x);
  const L = [NUMBERS_INTRO, ''];
  if (opts.priceGiven) {
    L.push(`The price in use is ${opts.price.toFixed(3)} USD per million tokens (--price), in place of the ${modelPrice().toFixed(3)} of the model mix below.`, '');
  }
  L.push('**What the work is made of**', '', '| Number | Value | Why it has this size |', '|---|---|---|');
  for (const row of MEASURED_ROWS) L.push(`| ${cell(row.number)} | ${row.value()} | ${row.why()} |`);
  L.push('', '**Guesses**', '', '| Number | Value | Why this value |', '|---|---|---|');
  for (const row of GUESS_ROWS) L.push(`| ${cell(row.number)} | ${row.value(opts)} | ${row.why()} |`);
  L.push('', '**The four setups**', '', SETUP_NOTE, '');
  L.push(`| Number | ${SETUP_IDS.map((id) => SETUP_NAMES[id]).join(' | ')} |`, '|---|---|---|---|---|');
  for (const row of SETUP_ROWS) {
    const cells = row.cell ? SETUP_IDS.map((id) => row.cell(opts.setups[id])) : row.words;
    L.push(`| ${row.number} | ${cells.join(' | ')} |`);
  }
  L.push('', 'Why the guesses differ:', '');
  for (const row of SETUP_ROWS) if (row.why) L.push(`- **${row.number}:** ${row.why}`);
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------

class Usage extends Error {}

const USAGE = `Usage: node calculate.mjs [options]

What a job costs you under four setups, what an hour of you is worth in tokens,
and which questions to you pay. With no option it asks your pay.

  --pay <n>                  your pay, USD an hour, above 0 (no prompt)
  --size <n>                 the job in tokens of work: 250M, 2.5B; 1M to 1000B [1B]
  --price <n>                USD per million tokens, above 0, in place of the model mix
  --switch <n>               minutes lost to one switch of context of yours, 0 to 120 [5]
  --set <setup>.<factor>=<n> change one value of a setup (0 or more); may repeat
                             setups: ${SETUP_IDS.join(', ')}
                             factors: ${FACTORS.join(', ')}
  --by pay|size              the bill for pays 30 to 100, or for sizes 1M to 1000B
  --json                     the result as JSON (pay 40 when --pay is not given)
  --numbers                  how a number was picked, as Markdown tables
  --check <file>             exit 0 when the regions of the file are what this prints
  --update <file>            rewrite those regions from this output
  --help                     this text

A region of a file: <!-- calculate: ARGS --> ... <!-- /calculate -->
`;

const NUMBER_RE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
function parseNumber(text) {
  const t = String(text).trim();
  if (!NUMBER_RE.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const WITH_VALUE = new Set(['--pay', '--size', '--price', '--switch', '--set', '--by', '--check', '--update']);
const WITHOUT_VALUE = new Set(['--json', '--numbers', '--help']);

function parseArgs(argv) {
  const opts = {
    pay: undefined, size: 1000, price: modelPrice(), priceGiven: false, switch: GUESS.SWITCH, by: null, json: false, numbers: false,
    check: null, update: null, help: false, setups: Object.fromEntries(SETUP_IDS.map((id) => [id, { ...SETUPS[id] }])),
    given: new Set(),
  };
  for (let i = 0; i < argv.length; i++) {
    let flag = argv[i];
    let value;
    const eq = flag.startsWith('--') ? flag.indexOf('=') : -1;
    if (eq > 0 && WITH_VALUE.has(flag.slice(0, eq))) { value = flag.slice(eq + 1); flag = flag.slice(0, eq); }
    if (WITHOUT_VALUE.has(flag) && value === undefined) {
      opts.given.add(flag);
      if (flag === '--json') opts.json = true;
      else if (flag === '--numbers') opts.numbers = true;
      else opts.help = true;
      continue;
    }
    if (!WITH_VALUE.has(flag)) {
      throw new Usage(flag.startsWith('-') ? `unknown flag ${flag}` : `unexpected argument ${flag}`);
    }
    if (value === undefined) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Usage(`${flag} needs a value`);
      value = argv[++i];
    }
    opts.given.add(flag);
    if (flag === '--pay') {
      const n = parseNumber(value);
      if (n === null || n <= 0) throw new Usage(`--pay needs a number above 0, not "${value}"`);
      opts.pay = n;
    } else if (flag === '--size') {
      const m = /^(\d+\.?\d*|\.\d+)([mb])$/i.exec(value.trim());
      const n = m ? Number(m[1]) * (m[2].toLowerCase() === 'b' ? 1000 : 1) : NaN;
      if (!m || !Number.isFinite(n)) throw new Usage(`--size needs a number with M or B, such as 250M or 2.5B, not "${value}"`);
      if (n < 1 || n > 1000000) throw new Usage(`--size is from 1M to 1000B, not "${value}"`);
      opts.size = n;
    } else if (flag === '--price') {
      const n = parseNumber(value);
      if (n === null || n <= 0) throw new Usage(`--price needs a number above 0, not "${value}"`);
      opts.price = n;
      opts.priceGiven = true;
    } else if (flag === '--switch') {
      const n = parseNumber(value);
      if (n === null || n < 0 || n > 120) throw new Usage(`--switch needs a number from 0 to 120, not "${value}"`);
      opts.switch = n;
    } else if (flag === '--set') {
      const m = /^([^.=]*)\.([^.=]*)=(.*)$/.exec(value);
      if (!m) throw new Usage(`--set needs <setup>.<factor>=<n>, not "${value}"`);
      const [, setup, factor, raw] = m;
      if (!SETUP_IDS.includes(setup)) throw new Usage(`--set: no setup "${setup}" (${SETUP_IDS.join(', ')})`);
      if (!FACTORS.includes(factor)) throw new Usage(`--set: no factor "${factor}" (${FACTORS.join(', ')})`);
      const n = parseNumber(raw);
      if (n === null || n < 0) throw new Usage(`--set ${setup}.${factor} needs a number of 0 or more, not "${raw}"`);
      opts.setups[setup][factor] = n;
    } else if (flag === '--by') {
      if (value !== 'pay' && value !== 'size') throw new Usage(`--by is pay or size, not "${value}"`);
      opts.by = value;
    } else if (flag === '--check') {
      opts.check = value;
    } else if (flag === '--update') {
      opts.update = value;
    }
  }
  const g = opts.given;
  const others = (allowed) => [...g].filter((f) => !allowed.includes(f));
  if (g.has('--check') && g.has('--update')) throw new Usage('--check and --update do not go together');
  if (g.has('--check') || g.has('--update')) {
    const flag = g.has('--check') ? '--check' : '--update';
    const extra = others([flag, '--help']);
    if (extra.length) throw new Usage(`${flag} goes with no other flag, not ${extra[0]}`);
  }
  if (g.has('--by')) {
    const extra = others(['--by', '--pay', '--size', '--price', '--switch', '--set', '--json', '--help']);
    if (extra.length) throw new Usage(`--by goes with --pay, --size, --price, --switch, --set and --json, not ${extra[0]}`);
  }
  if (g.has('--numbers')) {
    const extra = others(['--numbers', '--pay', '--size', '--price', '--switch', '--set', '--help']);
    if (extra.length) throw new Usage(`--numbers goes with --pay, --size, --price, --switch and --set, not ${extra[0]}`);
  }
  return opts;
}

// What `node calculate.mjs <args>` prints, with no prompt; `pay` is the pay the prompt got, if it ran.
function render(opts, pay) {
  if (opts.help) return USAGE;
  if (opts.numbers) return numbersText(opts);
  const p = pay ?? opts.pay ?? 40;
  if (opts.by) {
    const rows = byRows(opts.by, { ...opts, pay: p });
    if (opts.json) {
      const head = opts.by === 'pay'
        ? { by: 'pay', size: opts.size, price: opts.price, switch: opts.switch }
        : { by: 'size', pay: p, price: opts.price, switch: opts.switch };
      return JSON.stringify({ ...head, rows }, null, 2) + '\n';
    }
    return opts.by === 'pay' ? byPayText(rows, opts.size, opts.price) : bySizeText(rows, p, opts.price);
  }
  const r = resultOf(opts.size, p, opts.price, opts.setups, opts.switch);
  return opts.json ? JSON.stringify(r, null, 2) + '\n' : resultText(r);
}

// Whether the call asks for the pay: no flag gives it or makes 40 the pay.
function needsPrompt(opts) {
  return !opts.help && !opts.numbers && !opts.by && !opts.json && opts.pay === undefined;
}

async function askPay() {
  const rl = createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  try {
    for (let wrong = 0; ;) {
      process.stdout.write('Your pay, USD an hour [40]: ');
      const { value, done } = await lines.next();
      const text = done ? '' : String(value).trim();
      if (text === '') return 40;
      const n = parseNumber(text);
      if (n !== null && n > 0) return n;
      process.stdout.write('A number above 0, please.\n');
      if (++wrong === 3) throw new Usage('no pay above 0 in three tries');
    }
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------------------
// --check and --update: the regions of a file
// ---------------------------------------------------------------------------

const OPEN_RE = /^\s*<!--\s*calculate:(.*?)-->\s*$/;
const CLOSE_RE = /^\s*<!--\s*\/calculate\s*-->\s*$/;

function regionsOf(lines) {
  const regions = [];
  for (let i = 0; i < lines.length; i++) {
    const m = OPEN_RE.exec(lines[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !CLOSE_RE.test(lines[j])) {
      if (OPEN_RE.test(lines[j])) throw new Usage(`line ${j + 1}: a region opens inside the region of line ${i + 1}`);
      j++;
    }
    if (j >= lines.length) throw new Usage(`line ${i + 1}: the region has no <!-- /calculate --> line`);
    regions.push({ open: i, close: j, args: m[1].trim() });
    i = j;
  }
  return regions;
}

// The lines a region holds for its args: the output, in a ``` fence unless it is `--numbers`.
function regionBody(region) {
  let opts;
  try { opts = parseArgs(region.args.split(/\s+/).filter(Boolean)); } catch (e) {
    throw e instanceof Usage ? new Usage(`line ${region.open + 1}: ${e.message}`) : e;
  }
  if (opts.check || opts.update) throw new Usage(`line ${region.open + 1}: the args of a region hold no --check and no --update`);
  if (needsPrompt(opts)) throw new Usage(`line ${region.open + 1}: the args of a region need --pay, --by, --numbers or --json`);
  const out = render(opts).replace(/\n$/, '').split('\n');
  return opts.numbers ? out : ['```', ...out, '```'];
}

function readRegions(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { throw new Usage(`cannot read ${file}: ${e.code || e.message}`); }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let regions;
  try { regions = regionsOf(lines); } catch (e) { if (e instanceof Usage) throw new Usage(`${file}: ${e.message}`); throw e; }
  return { file, text, eol, lines, regions };
}

function withFile(file, fn) {
  try { return fn(); } catch (e) { if (e instanceof Usage) throw new Usage(`${file}: ${e.message}`); throw e; }
}

function checkFile(file) {
  const f = readRegions(file);
  if (!f.regions.length) { process.stderr.write(`calculate.mjs: ${file} has no <!-- calculate: ... --> region\n`); return 1; }
  for (const region of f.regions) {
    const want = withFile(file, () => regionBody(region));
    const have = f.lines.slice(region.open + 1, region.close);
    if (want.length !== have.length || want.some((l, i) => l !== have[i])) {
      process.stderr.write(`calculate.mjs: ${file}:${region.open + 1}: the region "${region.args}" is not what node calculate.mjs ${region.args} prints; node calculate.mjs --update ${file} rewrites it\n`);
      return 1;
    }
  }
  return 0;
}

function updateFile(file) {
  const f = readRegions(file);
  if (!f.regions.length) { process.stderr.write(`calculate.mjs: ${file} has no <!-- calculate: ... --> region\n`); return 1; }
  const bodies = f.regions.map((region) => withFile(file, () => regionBody(region)));
  const out = [];
  let at = 0;
  f.regions.forEach((region, i) => {
    out.push(...f.lines.slice(at, region.open + 1), ...bodies[i]);
    at = region.close;
  });
  out.push(...f.lines.slice(at));
  const next = out.join(f.eol);
  if (next !== f.text) {
    try { writeFileSync(file, next); } catch (e) { throw new Usage(`cannot write ${file}: ${e.code || e.message}`); }
  }
  return 0;
}

// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { process.stdout.write(USAGE); return 0; }
  if (opts.check !== null) return checkFile(opts.check);
  if (opts.update !== null) return updateFile(opts.update);
  const pay = needsPrompt(opts) ? await askPay() : undefined;
  if (pay !== undefined && !process.stdin.isTTY) process.stdout.write('\n'); // a terminal's Enter ends the prompt's line
  process.stdout.write(render(opts, pay));
  return 0;
}

process.stdout.on('error', (e) => { if (e.code !== 'EPIPE') throw e; });

main().then((code) => { process.exitCode = code; }, (e) => {
  if (e instanceof Usage) {
    process.stderr.write(`calculate.mjs: ${e.message}\n`);
    process.exitCode = 2;
  } else {
    throw e;
  }
});
