import { z } from "zod";

const AxisSchema = z.object({
  label: z.string().describe('What the axis measures, in a word or two of plain text: "x", "y", "t (s)".'),
  min: z.number(),
  max: z.number(),
});

export const GraphSchema = z.object({
  variable: z.string().describe('The letter the curves are functions of: "x", or "t" for time.'),
  x_axis: AxisSchema,
  y_axis: AxisSchema,
  curves: z
    .array(
      z.object({
        label: z.string().describe("The function's name in LaTeX, without delimiters: f(x), g(x), s(t)."),
        latex: z
          .string()
          .describe(
            "The right-hand side of the function in LaTeX, without delimiters or a left-hand side: x^2 - 2x - 3. Only the LaTeX the system prompt lists for curves.",
          ),
      }),
    )
    .describe("1 to 3 curves."),
  points: z
    .array(
      z.object({
        curve: z.number().describe("The curve the point is on: 1 for the first in curves, 2 for the second."),
        x: z.number().describe("Where the point is along the horizontal axis. The page works out the rest."),
        label: z
          .string()
          .describe('What the point is, in a few words: "vertex", "root". The page adds its coordinates.'),
      }),
    )
    .describe("The points the lecture talks about, at most 6."),
  lines: z
    .array(
      z.object({
        direction: z.enum(["vertical", "horizontal"]),
        at: z
          .number()
          .describe("Where the line crosses its axis: the x of a vertical line, the y of a horizontal one."),
        label: z.string().describe('What the line is: "axis of symmetry", "asymptote". The page adds its equation.'),
      }),
    )
    .describe("Asymptotes, axes of symmetry and other reference lines, at most 3."),
  caption: z.string().describe("One sentence on what to notice in the graph."),
});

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
  graph: GraphSchema.nullable().describe(
    "A graph of the function or relationship the idea is about, or null when it isn't about one.",
  ),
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
  subject: z
    .string()
    .describe(
      "The broad subject the lecture belongs to, as a school or university department names it: Biology, Mathematics, Chemistry.",
    ),
  ideas: z
    .array(IdeaSchema)
    .describe("Every distinct idea the lecture teaches, in the order they come up. Written before the questions."),
  questions: z.array(QuestionSchema),
});

export type Graph = z.infer<typeof GraphSchema>;
export type Idea = z.infer<typeof IdeaSchema>;
export type QuizContent = z.infer<typeof QuizSchema>;
type QuestionContent = z.infer<typeof QuestionSchema>;

/** A question as saved. `id` is its place in the quiz ("q1", "q2", …), which answers refer to. */
export type Question = QuestionContent & { id: string };

/** One graded answer. */
export type Answer = {
  question_id: string;
  correct: boolean;
  at: string;
  response?: string;
  covered_key_elements?: string[];
};

/** The subject isn't kept with the quiz: it belongs to the lecture, where the student can change it. */
export type Quiz = Omit<QuizContent, "questions" | "subject"> & {
  questions: Question[];
  /** Every answer given to these questions, oldest first. */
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

const CURVE_COLOR_COUNT = 3;
const MAX_POINTS = 6;
const MAX_LINES = 3;

function rightHandSideWithoutDelimiters(latex: string): string {
  const bare = latex
    .trim()
    .replace(/^(\$+|\\[([])/, "")
    .replace(/(\$+|\\[)\]])$/, "");
  return bare.slice(bare.lastIndexOf("=") + 1).trim();
}

const isGraphVariable = (variable: string) => /^[a-zA-Z]$/.test(variable) && variable !== "e";

function cleanAxis(axis: Graph["x_axis"]): Graph["x_axis"] | null {
  const min = Math.min(axis.min, axis.max);
  const max = Math.max(axis.min, axis.max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max - min < 1e-9) return null;
  return { label: axis.label.trim(), min, max };
}

function cleanGraph(graph: Graph | null): Graph | null {
  if (!graph) return null;
  const x = cleanAxis(graph.x_axis);
  const y = cleanAxis(graph.y_axis);
  const curves = graph.curves
    .map((curve) => ({ label: curve.label.trim(), latex: rightHandSideWithoutDelimiters(curve.latex) }))
    .filter((curve) => curve.latex)
    .slice(0, CURVE_COLOR_COUNT);
  if (!x || !y || curves.length === 0) return null;

  const variable = graph.variable.trim();
  const within = (value: number, axis: Graph["x_axis"]) =>
    Number.isFinite(value) && value >= axis.min && value <= axis.max;
  return {
    variable: isGraphVariable(variable) ? variable : "x",
    x_axis: x,
    y_axis: y,
    curves,
    points: graph.points
      .map((point) => ({ ...point, curve: Math.round(point.curve), label: point.label.trim() }))
      .filter((point) => point.curve >= 1 && point.curve <= curves.length && within(point.x, x))
      .slice(0, MAX_POINTS),
    lines: graph.lines
      .map((line) => ({ ...line, label: line.label.trim() }))
      .filter((line) => within(line.at, line.direction === "vertical" ? x : y))
      .slice(0, MAX_LINES),
    caption: graph.caption.trim(),
  };
}

function cleanIdeas(ideas: Idea[]): Idea[] {
  const seen = new Set<string>();
  const result: Idea[] = [];
  for (const idea of ideas) {
    const id = idea.id.trim();
    const text = idea.idea.trim();
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);
    result.push({
      ...idea,
      id,
      idea: text,
      timestamp_seconds: Math.max(0, idea.timestamp_seconds),
      graph: cleanGraph(idea.graph),
    });
  }
  return result;
}

function cleanQuestion(q: QuestionContent, index: number, ideas: Idea[]): Question {
  const known = new Set(ideas.map((idea) => idea.id));
  let ideaIds = [...new Set(q.idea_ids.map((id) => id.trim()))].filter((id) => known.has(id));
  if (ideaIds.length === 0) {
    // Tie the question to the idea taught just before it, so it still shows that idea's graph.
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

  // Without an idea list, each question stands for its own idea and there are no key ideas to show.
  return {
    title: content.title,
    language: content.language,
    ideas: questions.map((q) => ({
      id: q.id,
      idea: q.question,
      weight: "core",
      timestamp_seconds: q.timestamp_seconds,
      graph: null,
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

type SavedIdea = Omit<Idea, "graph"> & { graph?: Graph | null };

type SavedQuiz = Omit<Quiz, "ideas"> & { ideas: SavedIdea[] };

export function upgradeQuiz(quiz: SavedQuiz | LegacyQuiz): Quiz {
  if ("ideas" in quiz) return { ...quiz, ideas: quiz.ideas.map((idea) => ({ ...idea, graph: idea.graph ?? null })) };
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
      graph: null,
    })),
    questions,
    answers: [],
  };
}
