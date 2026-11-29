import { config } from "../config.ts";
import { generateJson, llm } from "../llm/index.ts";
import { transcriptLines, wordCount, type Session } from "../sessions.ts";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt.ts";
import { QuizSchema, cleanQuiz, type Quiz } from "./schema.ts";

export const MIN_WORDS = 80;

export const quizModel = config.quiz.model ?? llm.defaultModel;

export class NotEnoughTranscriptError extends Error {}

/** Without `requestedCount`, Claude picks the number of questions from how much the lecture teaches. */
export async function generateQuiz(session: Session, requestedCount?: number): Promise<Quiz> {
  const lines = transcriptLines(session);
  const words = wordCount(session);
  if (words < MIN_WORDS) {
    throw new NotEnoughTranscriptError(
      `Only ${words} words transcribed so far. Listen a bit longer before generating questions.`,
    );
  }

  const content = await generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildUserPrompt({ title: session.title, url: session.url, lines, count: requestedCount }),
    schema: QuizSchema,
    model: quizModel,
    effort: config.quiz.effort,
  });

  return {
    ...cleanQuiz(content),
    answers: [],
    generatedAt: new Date().toISOString(),
    provider: config.llm.provider,
    model: quizModel,
    transcriptWords: words,
  };
}
