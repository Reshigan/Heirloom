// Canonical mapping between API tier names and frontend display.
// API values (UPPERCASE) come from the Cloudflare worker.
// Never hardcode tier strings elsewhere — import from here.

export type ApiTier = 'STARTER' | 'FAMILY' | 'DEEP' | 'LEGACY' | 'FOREVER' | 'FREE' | 'ESSENTIAL';

export const PLAN_DISPLAY: Record<string, string> = {
  STARTER: 'free',
  FREE:    'free',
  ESSENTIAL: 'family',
  FAMILY:  'family',
  DEEP:    'deep',
  LEGACY:  'founder',
  FOREVER: 'founder',
};

/** Per-tier storage labels — the single frontend source. Must match the
 *  worker TIER_LIMITS.maxStorageLabel. Referenced everywhere a plan's storage
 *  is shown so the strings can't drift file-to-file. */
export const PLAN_STORAGE = {
  STARTER: '50 MB',
  FAMILY:  '50 GB',
  DEEP:    '250 GB',
  FOUNDER: '500 GB',
} as const;

export const PLAN_LIMITS: Record<string, Array<[string, string]>> = {
  STARTER: [
    ['entries', 'unlimited'],
    ['members', 'unlimited'],
    ['family archives', '1'],
    ['storage', PLAN_STORAGE.STARTER],
  ],
  FAMILY: [
    ['entries', 'unlimited'],
    ['members', 'unlimited'],
    ['family archives', 'unlimited'],
    ['storage', PLAN_STORAGE.FAMILY],
  ],
  DEEP: [
    ['entries', 'unlimited'],
    ['members', 'unlimited'],
    ['family archives', 'unlimited'],
    ['storage', PLAN_STORAGE.DEEP],
  ],
  LEGACY: [
    ['entries', 'unlimited'],
    ['members', 'unlimited'],
    ['family archives', 'unlimited'],
    ['storage', PLAN_STORAGE.FOUNDER],
  ],
};

/**
 * What the old plans cost (USD). None of them is sold any more (January 2027):
 * these stay only so a member who already pays sees what they have on Billing.
 * What Heirloom sells now is the book: lib/bookOffer.ts.
 */
export const PLAN_PRICE = {
  FREE:    { amount: 'free',  cycle: 'forever' },
  FAMILY:  { monthly: '$2.99', annual: '$29', perMonth: '/ month', perYear: '/ year' },
  DEEP:    { monthly: '$7.99', annual: '$79', perMonth: '/ month', perYear: '/ year' },
  FOUNDER: { amount: '$249', cycle: 'once · lifetime' },
} as const;

/**
 * Numeric companions to PLAN_PRICE (USD), for the founders' wall only.
 */
export const PLAN_PRICE_NUM = {
  FAMILY:  { monthly: 2.99, annual: 29 },
  DEEP:    { monthly: 7.99, annual: 79 },
  FOUNDER: { lifetime: 249 },
} as const;


/** Convert any API tier string to the display label shown in UI. */
export function planLabel(apiTier: string): string {
  return PLAN_DISPLAY[apiTier?.toUpperCase()] ?? apiTier?.toLowerCase() ?? 'free';
}

/** Returns true if the API tier has access to paid features. */
export function isPaidTier(apiTier: string): boolean {
  const t = apiTier?.toUpperCase();
  return t === 'FAMILY' || t === 'DEEP' || t === 'LEGACY' || t === 'FOREVER' || t === 'ESSENTIAL' || t === 'FOUNDER';
}

/** Returns true if this is the Deep (unlimited-bloodline) tier. */
export function isDeepTier(apiTier: string): boolean {
  const t = apiTier?.toUpperCase();
  return t === 'DEEP';
}

/** Returns true if this is the founder/lifetime tier. The worker stores this
 *  as FOREVER (LEGACY normalizes to FOREVER); 'FOUNDER' is accepted defensively
 *  for any legacy record so role detection never misses a lifetime member. */
export function isFounderTier(apiTier: string): boolean {
  const t = apiTier?.toUpperCase();
  return t === 'LEGACY' || t === 'FOREVER' || t === 'FOUNDER';
}

/** Returns true if this is the free/starter tier. */
export function isFreeTier(apiTier: string): boolean {
  const t = apiTier?.toUpperCase();
  return t === 'STARTER' || t === 'FREE' || !t;
}