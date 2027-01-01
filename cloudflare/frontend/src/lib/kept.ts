// Heirloom is one thing now: ask, hear, keep. The older archive (memories,
// letters, threads, plans) is still here for the members who made things in
// it, behind /archive, but nobody is sent into it by accident.
const KEPT = /^\/(?:$|(?:privacy|terms|security|contact|delete-account|unsubscribe|verify-email|login|signup|forgot-password|reset-password|settings|billing|export|help|pricing|join|archive|gift\/year|gift\/redeem|gift\/success|gold\/redeem|book-builder\/success)\/?$|(?:ask|admin)(?:\/|$)|(?:q|memory-room|story|inherit|inheritance|m|note|gift-memory|card)\/)/;
export const isKept = (path: string) => KEPT.test(path);
