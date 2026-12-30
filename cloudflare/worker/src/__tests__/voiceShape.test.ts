import { describe, it, expect } from 'vitest';
import { decodeShape, encodeShape, ringRadius, toLevels, STILL } from '../../../frontend/src/lib/voiceShape';
import { breath, hash32, memoryWater, STILL_WATER } from '../../../frontend/src/lib/memoryWater';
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

// The apps make the same water from the same answers: change one, change all three.
describe('the water made of answers', () => {
  const a = (token: string, toName: string, answeredAt: string | null = 'x') => ({ token, toName, answeredAt, levels: Array.from({ length: 64 }, (_, i) => (i % 16) / 15) });
  it('is one member\u2019s own, and keeps its pattern as answers arrive', () => {
    expect(memoryWater([])).toBe(STILL_WATER);
    expect(memoryWater([a('t', 'Rose', null)])).toBe(STILL_WATER);
    expect(hash32('week-Rose')).toBe(1800345815);
    const one = memoryWater([a('b', 'Rose')]);
    const two = memoryWater([a('c', 'rose '), a('b', 'Rose')]);
    expect(two.seed).toEqual(one.seed);
    expect(two.currents[1]).toEqual(one.currents[0]);
    expect(two.currents[0].colour).toEqual(one.currents[0].colour); // one person, one colour
    expect(two.currents[0].x).not.toBeCloseTo(one.currents[0].x, 3);
    expect(memoryWater([a('z', 'Rose')]).seed).not.toEqual(one.seed);
    expect([one.currents[0].x, one.currents[0].y, one.currents[0].swirl, breath(one.currents[0], 10)].map((v) => v.toFixed(4))).toEqual(['0.8184', '0.2541', '-0.9612', '0.6651']);
  });
});
