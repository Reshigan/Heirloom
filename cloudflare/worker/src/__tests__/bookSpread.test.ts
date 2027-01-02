import { describe, it, expect } from 'vitest';
import { blankBefore } from '../../../frontend/src/lib/bookSpread';

// Lays the book out page by page, as a printer would, and says where each question fell.
function questionPages(answerPages: number[], frontPages = 1): number[] {
  const blanks = blankBefore(answerPages, frontPages);
  let page = frontPages;
  return answerPages.map((n, i) => {
    if (blanks[i]) page++;
    const q = ++page;
    page += n;
    return q;
  });
}

describe('the book is set in spreads', () => {
  it('puts every question on a left page: short, long and reply-carrying answers', () => {
    // One page each: a short answer, and a short answer with a reply under it.
    expect(questionPages([1, 1, 1])).toEqual([2, 4, 6]);
    expect(blankBefore([1, 1, 1])).toEqual([false, false, false]);
    // A two-page answer ends on a left page, so a blank right page follows it.
    expect(questionPages([1, 2, 1])).toEqual([2, 4, 8]);
    expect(blankBefore([1, 2, 1])).toEqual([false, false, true]);
    // Three pages end on a right page again: no blank.
    expect(blankBefore([3, 1])).toEqual([false, false]);
    // No blank is added after the last answer: the colophon takes the next page.
    expect(blankBefore([2])).toEqual([false]);
    // Front matter of any length: the first question still lands on a left page.
    expect(questionPages([1], 2)).toEqual([4]);
    // Every mix of lengths up to five pages, eight answers long.
    let seed = 7;
    for (let run = 0; run < 500; run++) {
      const pages = Array.from({ length: 8 }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 5) + 1);
      for (const q of questionPages(pages)) expect(q % 2).toBe(0);
    }
  });
});
