import { describe, it, expect } from 'vitest';
import { decodeShape, encodeShape, ringRadius, toLevels, STILL } from '../../../frontend/src/lib/voiceShape';
import { guessRelation, freshQuestion, nextQuestion, questionsFor, thisWeek } from '../../../frontend/src/lib/questions';

// The iPhone and Android apps draw from the same numbers: change one, change all three.
describe('voice shape', () => {
  it('survives sealing as text, and draws the pinned geometry', () => {
    const hex = '0123456789abcdef'.repeat(4);
    expect(encodeShape(decodeShape(hex)!)).toBe(hex);
    expect(decodeShape('nonsense')).toBeNull();
    expect(ringRadius(STILL, 0, 0)).toBeCloseTo(0.2, 6);
    expect(ringRadius(STILL, 8, 0.5)).toBeCloseTo(0.56, 6);
    expect(ringRadius(new Array(64).fill(1), 8, 0.3)).toBeCloseTo(1, 6);
  });
  it('draws nothing from silence and something from speech', () => {
    expect(toLevels(new Array(200).fill(0.001))).toBeNull();
    const l = toLevels(Array.from({ length: 900 }, (_, i) => Math.abs(Math.sin(i / 20)) * 0.4))!;
    expect(l).toHaveLength(64);
    expect(Math.max(...l)).toBeCloseTo(1, 6);
  });
});

describe('questions about the person', () => {
  it('knows a relation from the word used, and never guesses from a name', () => {
    expect(guessRelation('Mom')).toBe('mother');
    expect(guessRelation('Rose')).toBeNull();
    const q = questionsFor('grandparent')[0];
    expect(nextQuestion(q)).not.toBe(q);
    expect(nextQuestion('Something I wrote myself?')).toBe(nextQuestion('Another one?'));
  });
  it('suggests one person a week, and leaves the others in peace', () => {
    const p = (name: string, age: number, answered = true, rest?: string) =>
      ({ name, rest, asks: [{ question: name, answeredAt: answered ? 'x' : null, createdAt: String(age) }] });
    const who = (...people: ReturnType<typeof p>[]) => thisWeek(people, Number, (a) => a.question === 'Hard')?.name;
    expect(who(p('Rose', 8), p('Sam', 30), p('Hard', 40), p('Waiting', 50, false), p('Died', 60, true, 'died'))).toBe('Sam');
    expect(who(p('Rose', 8), p('Sam', 5))).toBeUndefined();
    expect(who()).toBeUndefined();
    const [a, b] = questionsFor(null);
    expect(freshQuestion([a], null)).toBe(nextQuestion(a));
    expect(freshQuestion(['My own words'], null)).toBe(a);
    expect(freshQuestion([nextQuestion(a), a], null)).toBe(b);
  });
});
