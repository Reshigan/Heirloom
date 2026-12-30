import data from '../../../shared/questions.json';

/**
 * Questions about the person being asked (shared/questions.json).
 *
 * Who someone is to you is guessed from what you call them, in many
 * languages, and only when the word means one thing. Otherwise the asker says.
 */
export type RelationId = (typeof data.relations)[number]['id'];
export const RELATIONS = data.relations;

export function guessRelation(name: string): RelationId | null {
  const whole = name.trim().toLocaleLowerCase();
  if (!whole) return null;
  const first = whole.split(/\s+/)[0];
  return data.relations.find((r) => r.words.includes(whole) || r.words.includes(first))?.id ?? null;
}

export const questionsFor = (id: RelationId | null): string[] =>
  (data.relations.find((r) => r.id === (id ?? 'someone')) ?? data.relations[0]).questions.map((x) => x.q);

/**
 * What to ask next. The device knows the question and never the answer, so a
 * follow-up on the subject is offered only for a question of ours sent as it
 * was. Anything the asker wrote gets the one neutral line.
 */
export function nextQuestion(asked: string): string {
  for (const r of data.relations) for (const x of r.questions) if (x.q === asked) return x.next;
  return data.neutralNext;
}
