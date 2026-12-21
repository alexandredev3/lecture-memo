import type { Question } from "./quiz/schema.ts";
import type { Session } from "./sessions.ts";

/** Lowercase without accents, so "celula" finds "Célula" in a lecture given in Portuguese. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function questionText(question: Question): string {
  return [
    question.question,
    question.answer,
    question.explanation,
    ...question.key_elements,
    ...question.wrong_choices.map((choice) => choice.text),
  ].join("\n");
}

export type SearchResult = { session: Session; matchingQuestions: number };

/**
 * Lectures whose title, subject, ideas or questions contain every word of the query, in the
 * order given, with how many of their questions contain every word on their own.
 */
export function searchSessions(sessions: Session[], query: string): SearchResult[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hasEveryWord = (text: string) => {
    const folded = fold(text);
    return words.every((word) => folded.includes(word));
  };

  const results: SearchResult[] = [];
  for (const session of sessions) {
    const quiz = session.quiz;
    const questions = quiz?.questions.map(questionText) ?? [];
    const text = [
      session.title,
      session.subject ?? "",
      quiz?.title ?? "",
      ...(quiz?.ideas.map((idea) => idea.idea) ?? []),
      ...questions,
    ].join("\n");
    if (!hasEveryWord(text)) continue;
    results.push({ session, matchingQuestions: questions.filter(hasEveryWord).length });
  }
  return results;
}
