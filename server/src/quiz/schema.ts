import { z } from "zod";

export const IdeaSchema = z.object({
  id: z.string().describe('A short id the questions refer to: "i1", "i2", … in lecture order.'),
  idea: z.string().describe("What the lecture teaches, in one sentence a student could read as a summary."),
  weight: z
    .enum(["core", "detail"])
    .describe(
      "core: the lecture builds on it, or a student should still know it in a month. detail: a supporting fact, an example or an aside.",
    ),
  timestamp_seconds: z
    .number()
    .describe("Seconds into the lecture where it is taught, taken from the nearest [mm:ss] marker."),
});

export const WrongChoiceSchema = z.object({
  text: z.string(),
  why_wrong: z
    .string()
    .describe(
      "One sentence naming the mistake behind this choice and what the lecture says instead. Shown when the student picks it.",
    ),
});

export const QuestionSchema = z.object({
  idea_ids: z.array(z.string()).describe("The ids of the ideas this question tests."),
  kind: z.enum(["multiple_choice", "short_answer"]),
  question: z.string(),
  answer: z.string().describe("multiple_choice: the correct choice. short_answer: a model answer of 1-3 sentences."),
  wrong_choices: z
    .array(WrongChoiceSchema)
    .describe("multiple_choice: 2 or 3 plausible wrong choices. Empty for short_answer."),
  key_elements: z
    .array(z.string())
    .describe(
      "short_answer: the 2-4 points a complete answer must contain, as short phrases the student checks their own answer against. Empty for multiple_choice.",
    ),
  explanation: z.string().describe("1-3 sentences on why this is the answer, grounded in what the lecturer said."),
  timestamp_seconds: z
    .number()
    .describe("Seconds into the lecture where this is taught, taken from the nearest [mm:ss] marker."),
});

export const QuizSchema = z.object({
  title: z.string().describe("A short title for the lecture."),
  language: z.string().describe("The language the questions are written in, e.g. English."),
  ideas: z
    .array(IdeaSchema)
    .describe("Every distinct idea the lecture teaches, in the order they come up. Written before the questions."),
  questions: z.array(QuestionSchema),
});

export type Idea = z.infer<typeof IdeaSchema>;
export type QuizContent = z.infer<typeof QuizSchema>;
type QuestionContent = z.infer<typeof QuestionSchema>;

/** A question as saved. `id` is its place in the quiz ("q1", "q2", …), which answers refer to. */
export type Question = QuestionContent & { id: string };

/** One graded answer, from the first quiz or a later review. */
export type Answer = { question_id: string; correct: boolean; at: string };

export type Quiz = Omit<QuizContent, "questions"> & {
  questions: Question[];
  /** Every answer given to these questions, oldest first. The review schedule is worked out from them. */
  answers: Answer[];
  /** Takeaways listed separately from the ideas, in quizzes written before ideas existed. */
  key_points?: string[];
  generatedAt: string;
  provider: string;
  model: string;
  /** Transcript size when the questions were written, to spot a quiz that only covers part of it. */
  transcriptWords: number;
};

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

function cleanIdeas(ideas: Idea[]): Idea[] {
  const seen = new Set<string>();
  const result: Idea[] = [];
  for (const idea of ideas) {
    const id = idea.id.trim();
    const text = idea.idea.trim();
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);
    result.push({ ...idea, id, idea: text, timestamp_seconds: Math.max(0, idea.timestamp_seconds) });
  }
  return result;
}

function cleanQuestion(q: QuestionContent, index: number, ideas: Idea[]): Question {
  const known = new Set(ideas.map((idea) => idea.id));
  let ideaIds = [...new Set(q.idea_ids.map((id) => id.trim()))].filter((id) => known.has(id));
  if (ideaIds.length === 0) {
    // Tie the question to the idea taught just before it, so it still takes part in reviews.
    const nearest = ideas.findLast((idea) => idea.timestamp_seconds <= q.timestamp_seconds) ?? ideas[0];
    if (nearest) ideaIds = [nearest.id];
  }
  const base = {
    ...q,
    id: `q${index + 1}`,
    idea_ids: ideaIds,
    question: q.question.trim(),
    answer: q.answer.trim(),
    timestamp_seconds: Math.max(0, q.timestamp_seconds),
  };

  if (q.kind === "short_answer") {
    return { ...base, wrong_choices: [], key_elements: q.key_elements.map((e) => e.trim()).filter(Boolean) };
  }

  const seen = new Set([normalize(base.answer)]);
  const wrongChoices: Question["wrong_choices"] = [];
  for (const choice of q.wrong_choices) {
    const text = choice.text.trim();
    if (!text || seen.has(normalize(text))) continue;
    seen.add(normalize(text));
    wrongChoices.push({ text, why_wrong: choice.why_wrong.trim() });
  }
  if (base.answer && wrongChoices.length > 0) {
    return { ...base, wrong_choices: wrongChoices.slice(0, 3), key_elements: [] };
  }
  // No usable wrong choices: keep the question, but as short answer.
  return { ...base, kind: "short_answer", wrong_choices: [], key_elements: [] };
}

/** Repairs the small inconsistencies a schema can't express, so the UI can trust the quiz. */
export function cleanQuiz(
  content: QuizContent,
): Pick<Quiz, "title" | "language" | "ideas" | "questions" | "key_points"> {
  const ideas = cleanIdeas(content.ideas);
  const questions = content.questions
    .filter((q) => q.question.trim())
    .map((q, index) => cleanQuestion(q, index, ideas));
  if (ideas.length > 0) return { title: content.title, language: content.language, ideas, questions };

  // Without an idea list, each question is reviewed on its own and there are no key ideas to show.
  return {
    title: content.title,
    language: content.language,
    ideas: questions.map((q) => ({
      id: q.id,
      idea: q.question,
      weight: "core",
      timestamp_seconds: q.timestamp_seconds,
    })),
    questions: questions.map((q) => ({ ...q, idea_ids: [q.id] })),
    key_points: [],
  };
}

type LegacyQuestion = {
  kind: Question["kind"];
  question: string;
  choices: string[];
  answer: string;
  explanation: string;
  timestamp_seconds: number;
};

type LegacyQuiz = Omit<Quiz, "ideas" | "questions" | "answers"> & { key_points: string[]; questions: LegacyQuestion[] };

/** Brings a quiz saved before ideas and reviews up to date. Each question becomes its own idea. */
export function upgradeQuiz(quiz: Quiz | LegacyQuiz): Quiz {
  if ("ideas" in quiz) return quiz;
  const questions: Question[] = quiz.questions.map((q, index) => {
    const id = `q${index + 1}`;
    return {
      id,
      idea_ids: [id],
      kind: q.kind,
      question: q.question,
      answer: q.answer,
      wrong_choices: q.choices.filter((c) => c !== q.answer).map((text) => ({ text, why_wrong: "" })),
      key_elements: [],
      explanation: q.explanation,
      timestamp_seconds: q.timestamp_seconds,
    };
  });
  return {
    ...quiz,
    ideas: questions.map((q) => ({
      id: q.id,
      idea: q.question,
      weight: "core",
      timestamp_seconds: q.timestamp_seconds,
    })),
    questions,
    answers: [],
  };
}
