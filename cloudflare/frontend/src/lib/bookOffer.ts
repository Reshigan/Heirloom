/**
 * The one thing Heirloom sells: a printed book of a relative's answers.
 * Prices and promises live here and nowhere else, so the book page and the
 * Terms cannot say two things.
 */

/**
 * The decided price levels, postage included (business decision, January 2027).
 * `book` is the book posted inside that country; `copy` is a second copy of the
 * same book.
 *
 * PRICES_PUBLISHED stays false until the owner turns it on. Reason: every print
 * and postage cost behind these numbers is still unverified (no printer quote
 * exists), and only rand can be charged today. While it is false no number is
 * shown anywhere: the page says the price is one payment, postage included, and
 * that it is being confirmed with the printer. No checkout reads this; the
 * first books are sold by hand.
 */
export const PRICES_PUBLISHED = false;
export const BOOK_PRICES = [
  { country: 'South Africa', book: 'R999', copy: 'R549' },
  { country: 'United Kingdom', book: '£59', copy: '£29' },
  { country: 'United States', book: '$79', copy: '$39' },
  { country: 'Australia', book: 'A$119', copy: 'A$59' },
] as const;

/** An answer that may go in a bound book: agreed to by the person who gave it. When they have died, the family
 *  chooses, except for what was kept back. The server holds the same rule (POST /api/asks/book-request). */
export const mayBind = (a: { answeredAt: string | null; justUs: boolean; printOk?: boolean | null; closed?: number }): boolean =>
  Boolean(a.answeredAt) && !a.justUs && (a.printOk === true || (a.closed === 2 && a.printOk == null));

/** Answers a first book needs. Subject to the printer's confirmed minimum page count. */
export const ANSWERS_FOR_A_BOOK = 10;

/*
 * The promises. NOT YET REVIEWED BY A LAWYER: these are the owner's plain-word
 * commitments from the business decision, with nothing legal invented on top.
 * Have a consumer lawyer read them before the first sale.
 */
export const FREE_FOR_EVER =
  'Asking, answering, listening, replying, keeping and downloading every recording, and printing the pages at home are free, for ever. A recording is never locked or deleted because somebody did not pay.';

export const MONEY_RULES = [
  `The first book needs ${ANSWERS_FOR_A_BOOK === 10 ? 'ten' : ANSWERS_FOR_A_BOOK} answers. You see every page before you pay.`,
  'The person who answered sees each answer as it would be printed, and chooses which may go in the book. Nothing else is bound.',
  'You can have a full refund, on request, at any time before the print file is sent to the printer.',
  'If you have paid and twelve months pass with no printed book, we write to you. Unless you choose to keep waiting, or to print what is there, your money is returned.',
  'If the person answering dies, or can no longer answer, you choose: we print what exists, or we refund you.',
  'If a printed book is wrong through our fault or the printer’s, we print it again at no charge.',
];

export const IF_WE_CLOSE =
  'If Heirloom ever closes, you get at least 90 days’ notice and a full download of everything you keep here.';
