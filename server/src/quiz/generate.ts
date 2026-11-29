import { config } from "../config.ts";
import { transcriptLines, wordCount, type Session } from "../sessions.ts";
import { generateWithApi } from "./claude-api.ts";
import { generateWithClaudeCode } from "./claude-code.ts";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt.ts";
import { cleanQuiz, type Quiz } from "./schema.ts";

export const MIN_WORDS = 80;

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

  const user = buildUserPrompt({ title: session.title, url: session.url, lines, count: requestedCount });

  const content =
    config.quiz.provider === "api"
      ? await generateWithApi(SYSTEM_PROMPT, user)
      : await generateWithClaudeCode(SYSTEM_PROMPT, user);

  return {
    ...cleanQuiz(content),
    answers: [],
    generatedAt: new Date().toISOString(),
    provider: config.quiz.provider,
    model: config.quiz.model,
    transcriptWords: words,
  };
}
