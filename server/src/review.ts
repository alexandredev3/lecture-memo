import type { Answer, Idea, Quiz } from "./quiz/schema.ts";

/**
 * Days until a core idea comes back after each day it was answered right. Every success moves it
 * one step along, a miss brings it back the next day, and after the last step it's learned.
 * Details answered right are learned straight away, so reviews stay on what matters and what slipped.
 */
const INTERVAL_DAYS = [1, 3, 7, 21];

/** A review day runs from 4am to 4am, so studying past midnight counts as the same evening and the next day starts after a night's sleep. */
const DAY_START_HOUR = 4;

/** The local calendar day an instant counts toward, as YYYY-MM-DD. */
function reviewDay(at: Date): string {
  const shifted = new Date(at.getTime() - DAY_START_HOUR * 3_600_000);
  const month = String(shifted.getMonth() + 1).padStart(2, "0");
  const day = String(shifted.getDate()).padStart(2, "0");
  return `${shifted.getFullYear()}-${month}-${day}`;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

type IdeaState = { due: string | null; learned: boolean };

/**
 * Replays the answers to one idea's questions a day at a time. A day only counts as right if every
 * answer that day was, so retaking a quiz after reading the explanations doesn't count twice.
 */
function ideaState(idea: Idea, answers: Answer[]): IdeaState {
  const days = new Map<string, boolean>();
  for (const answer of answers) {
    const day = reviewDay(new Date(answer.at));
    days.set(day, (days.get(day) ?? true) && answer.correct);
  }

  let step = -1;
  let due: string | null = null;
  let learned = false;
  for (const [day, correct] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    if (!correct) {
      step = 0;
      due = addDays(day, INTERVAL_DAYS[0]!);
      learned = false;
      continue;
    }
    // Getting it right before it's due doesn't stretch the gap: the spacing is what makes it stick.
    if (due !== null && day < due) continue;
    step = idea.weight === "detail" ? INTERVAL_DAYS.length : step + 1;
    learned = step >= INTERVAL_DAYS.length;
    due = learned ? null : addDays(day, INTERVAL_DAYS[step]!);
  }
  return { due, learned };
}

export type ReviewSummary = {
  /** The questions to ask today, in quiz order: enough to cover every idea that's due. */
  questionIds: string[];
  dueIdeas: number;
  /** The next day after today when ideas come due, and how many. */
  next: { day: string; inDays: number; ideas: number } | null;
  learned: number;
};

/** One question per due idea, preferring the one asked longest ago so a review isn't a rerun of the last one. */
function pickQuestions(quiz: Quiz, dueIdeas: string[]): string[] {
  const lastAsked = new Map<string, string>();
  for (const answer of quiz.answers) lastAsked.set(answer.question_id, answer.at);

  const covered = new Set<string>();
  const picked = new Set<string>();
  for (const ideaId of dueIdeas) {
    if (covered.has(ideaId)) continue;
    const candidates = quiz.questions.filter((q) => q.idea_ids.includes(ideaId));
    const best = candidates.reduce<(typeof candidates)[number] | null>(
      (best, q) => (best === null || (lastAsked.get(q.id) ?? "") < (lastAsked.get(best.id) ?? "") ? q : best),
      null,
    );
    if (!best) continue;
    picked.add(best.id);
    for (const id of best.idea_ids) covered.add(id);
  }
  return quiz.questions.filter((q) => picked.has(q.id)).map((q) => q.id);
}

export function reviewSummary(quiz: Quiz, now = new Date()): ReviewSummary {
  const today = reviewDay(now);
  const ideasOf = new Map(quiz.questions.map((q) => [q.id, q.idea_ids]));
  const answersByIdea = new Map<string, Answer[]>();
  for (const answer of quiz.answers) {
    for (const ideaId of ideasOf.get(answer.question_id) ?? []) {
      answersByIdea.set(ideaId, [...(answersByIdea.get(ideaId) ?? []), answer]);
    }
  }

  const states = quiz.ideas.map((idea) => ({ id: idea.id, ...ideaState(idea, answersByIdea.get(idea.id) ?? []) }));
  const due = states.filter((s) => s.due !== null && s.due <= today).map((s) => s.id);
  const later = states.flatMap((s) => (s.due !== null && s.due > today ? [s.due] : [])).sort();
  const nextDay = later[0];

  return {
    questionIds: pickQuestions(quiz, due),
    dueIdeas: due.length,
    next: nextDay
      ? { day: nextDay, inDays: daysBetween(today, nextDay), ideas: later.filter((d) => d === nextDay).length }
      : null,
    learned: states.filter((s) => s.learned).length,
  };
}
