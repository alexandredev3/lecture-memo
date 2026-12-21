import type { Question } from "./quiz/schema.ts";
import type { Session } from "./sessions.ts";

const lowercaseWithoutAccents = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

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

export function searchSessions(sessions: Session[], query: string): SearchResult[] {
  const words = lowercaseWithoutAccents(query).split(/\s+/).filter(Boolean);
  const hasEveryWord = (text: string) => {
    const searched = lowercaseWithoutAccents(text);
    return words.every((word) => searched.includes(word));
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
