// Heirloom is one thing now: ask, hear, keep. The older archive (memories,
// letters, threads, plans) is still here for the members who made things in
// it, behind /archive, but nobody is sent into it by accident. The old plan,
// gift and book addresses are kept only because they redirect to the book page.
const KEPT = /^\/(?:$|(?:privacy|terms|security|contact|delete-account|unsubscribe|verify-email|login|signup|forgot-password|reset-password|settings|billing|export|help|book-of-answers|pricing|join|archive|gift|gift\/year|gift\/redeem|gift\/success|gift-subscriptions|founder|gold\/redeem|book|book-builder|book-builder\/success)\/?$|(?:ask|admin)(?:\/|$)|(?:q|p|memory-room|story|inherit|inheritance|m|note|gift-memory|card)\/)/;
export const isKept = (path: string) => KEPT.test(path);
