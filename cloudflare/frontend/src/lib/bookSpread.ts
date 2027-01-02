/**
 * The printed book is set in spreads: a question has the left page to itself,
 * and the answer starts on the right page facing it. Page 1 is the cover, a
 * right page, so a left page is an even one.
 *
 * `answerPages[i]` is how many pages answer i's words take. The result says,
 * for each answer, whether one blank page goes in before its question so that
 * the question falls on a left page. iPhone and Android follow the same rule.
 */
export function blankBefore(answerPages: number[], frontPages = 1): boolean[] {
  let printed = frontPages;
  return answerPages.map((n) => {
    const blank = printed % 2 === 0; // the next page would be a right one
    printed += (blank ? 1 : 0) + 1 + Math.max(1, n);
    return blank;
  });
}
