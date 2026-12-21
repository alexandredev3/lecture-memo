import { config } from "../config.ts";
import { generateJson, llm } from "../llm/index.ts";
import { cleanSubject, transcriptLines, wordCount, type Session } from "../sessions.ts";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt.ts";
import { QuizResponseSchema, cleanQuiz, type Quiz } from "./schema.ts";

export const MIN_WORDS = 80;

export const quizModel = config.quiz.model ?? llm.defaultModel;

export class NotEnoughTranscriptError extends Error {}

export async function generateQuiz(
  session: Session,
  { requestedCount, subjects = [] }: { requestedCount?: number; subjects?: string[] } = {},
): Promise<{ quiz: Quiz; subject: string | null }> {
  const lines = transcriptLines(session);
  const words = wordCount(session);
  if (words < MIN_WORDS) {
    throw new NotEnoughTranscriptError(
      `Only ${words} words transcribed so far. Listen a bit longer before generating questions.`,
    );
  }

  const { subject, ...content } = await generateJson({
    system: SYSTEM_PROMPT,
    prompt: buildUserPrompt({ title: session.title, url: session.url, lines, count: requestedCount, subjects }),
    schema: QuizResponseSchema,
    model: quizModel,
    effort: config.quiz.effort,
  });

  const quiz: Quiz = {
    ...cleanQuiz(content),
    answers: [],
    generatedAt: new Date().toISOString(),
    provider: config.llm.provider,
    model: quizModel,
    transcriptWords: words,
  };
  return { quiz, subject: cleanSubject(subject, subjects) };
}
