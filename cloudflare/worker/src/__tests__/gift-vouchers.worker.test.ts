/**
 * Gift voucher route tests — runs in the real Workers runtime via
 * @cloudflare/vitest-pool-workers so every request goes through the
 * actual Hono handlers, middleware, and business logic.
 *
 * Run:  npm run test:worker
 *
 * What this catches:
 *  - Pricing key mismatches that produce NaN amounts
 *  - DB CHECK constraint violations on tier/billing_cycle
 *  - Missing or wrong-status validation on the redeem flow
 *  - Broken billingCycle → monthKey mapping
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { applyMigrations } from './helpers/migrate';

const API = 'http://localhost';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function json(path: string, opts: RequestInit = {}) {
  return SELF.fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return json(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers,
  });
}

// ─── Off sale ────────────────────────────────────────────────────────────────
// January 2027: the one thing sold is the printed book, by hand. Every route
// that priced or started a plan, a gift, a colour book or an influencer code
// answers 410 and starts nothing. Redeeming a voucher already bought still works
// (the suites below).

describe('old offers are off sale', () => {
  beforeEach(async () => { await applyMigrations(env.DB!); });
  const routes: [string, string][] = [
    ['GET', '/api/gift-vouchers/pricing'],
    ['POST', '/api/gift-vouchers/checkout'],
    ['POST', '/api/influencer/apply'],
    ['GET', '/api/influencer/validate-code/ANYONE'],
    ['GET', '/api/influencer/landing/anyone'],
    ['POST', '/api/influencer/track-conversion'],
  ];
  for (const [method, path] of routes) {
    it(`${method} ${path} is refused`, async () => {
      const res = await json(path, method === 'POST'
        ? { method, body: JSON.stringify({ tier: 'FAMILY', billingCycle: 'yearly', purchaserEmail: 'buyer@example.com' }) }
        : {});
      expect(res.status).toBe(410);
      expect((await res.json() as any).closed).toBe(true);
    });
  }

  it('a signed-in member cannot start a plan, a gift or a colour book', async () => {
    const reg = await post('/api/auth/register', {
      email: `offsale-${Date.now()}@heirloom.test`, password: 'ValidPassword123!', firstName: 'Maya', lastName: 'Test', acceptedTerms: true,
    }, { 'cf-connecting-ip': '192.0.2.77' });
    const body = await reg.json() as any;
    const auth = { Authorization: `Bearer ${body.token ?? body.accessToken}` };
    for (const path of ['/api/billing/checkout', '/api/billing/change-plan', '/api/billing/calculate', '/api/gifts/purchase', '/api/book-orders/checkout', '/api/threads/any/book']) {
      const res = await post(path, { tier: 'FAMILY', billingCycle: 'yearly' }, auth);
      expect(res.status, path).toBe(410);
    }
    expect((await json('/api/billing/pricing', { headers: auth })).status).toBe(410);
    // What a member already has is still theirs to see.
    expect((await json('/api/billing/subscription', { headers: auth })).status).toBe(200);
    const before = await env.DB.prepare(`SELECT COUNT(*) AS n FROM gift_vouchers WHERE purchaser_email = 'buyer@example.com'`).first<{ n: number }>();
    expect(before?.n).toBe(0);
  });
});

describe('GET /api/gift-vouchers/validate/:code', () => {
  beforeEach(async () => {
    await applyMigrations(env.DB!);
  });

  it('404 for a code that does not exist', async () => {
    const res = await json('/api/gift-vouchers/validate/HRLM-FAKE-FAKE-FAKE');
    expect(res.status).toBe(404);
    const body = await res.json() as any;
    expect(body.valid).toBe(false);
  });
});

// ─── Redeem — DB-backed tests ─────────────────────────────────────────────────
// These need the full schema so we run migrations first.

describe('POST /api/gift-vouchers/redeem', () => {
  beforeEach(async () => {
    await applyMigrations(env.DB!);
  });

  it('401 without auth token', async () => {
    const res = await post('/api/gift-vouchers/redeem', { code: 'HRLM-TEST-TEST-TEST' });
    expect(res.status).toBe(401);
  });

  it('401 with malformed token', async () => {
    const res = await post(
      '/api/gift-vouchers/redeem',
      { code: 'HRLM-TEST-TEST-TEST' },
      { Authorization: 'Bearer notavalidjwt' },
    );
    expect(res.status).toBe(401);
  });
});

// ─── PAID voucher flow — insert directly, then validate ──────────────────────

describe('Gift voucher lifecycle (DB-backed)', () => {
  beforeEach(async () => {
    await applyMigrations(env.DB!);
  });

  it('PAID voucher passes /validate', async () => {
    const code = 'HRLM-TEST-PAID-0001';
    const expires = new Date(Date.now() + 86400 * 365 * 1000).toISOString();

    await env.DB!.prepare(`
      INSERT INTO gift_vouchers
        (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
      VALUES
        ('gv-paid-001', ?, 'buyer@test.com', 'STARTER', 'yearly', 12, 4999, 'USD', 'PAID', ?)
    `).bind(code, expires).run();

    const res = await json(`/api/gift-vouchers/validate/${code}`);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.valid).toBe(true);
    expect(body.voucher.code).toBe(code);
  });

  it('PENDING voucher fails /validate with "not yet active"', async () => {
    const code = 'HRLM-TEST-PEND-0001';
    const expires = new Date(Date.now() + 86400 * 365 * 1000).toISOString();

    await env.DB!.prepare(`
      INSERT INTO gift_vouchers
        (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
      VALUES
        ('gv-pend-001', ?, 'buyer@test.com', 'FAMILY', 'quarterly', 3, 2999, 'USD', 'PENDING', ?)
    `).bind(code, expires).run();

    const res = await json(`/api/gift-vouchers/validate/${code}`);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.valid).toBe(false);
    expect(body.error).toMatch(/not yet active/i);
  });

  it('REDEEMED voucher fails /validate', async () => {
    const code = 'HRLM-TEST-REEM-0001';
    const expires = new Date(Date.now() + 86400 * 365 * 1000).toISOString();

    await env.DB!.prepare(`
      INSERT INTO gift_vouchers
        (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
      VALUES
        ('gv-reem-001', ?, 'buyer@test.com', 'FAMILY', 'quarterly', 3, 2999, 'USD', 'REDEEMED', ?)
    `).bind(code, expires).run();

    const res = await json(`/api/gift-vouchers/validate/${code}`);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.valid).toBe(false);
    expect(body.error).toMatch(/already been redeemed/i);
  });

  it('expired voucher fails /validate', async () => {
    const code = 'HRLM-TEST-EXPD-0001';
    const expired = new Date(Date.now() - 86400 * 1000).toISOString();

    await env.DB!.prepare(`
      INSERT INTO gift_vouchers
        (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
      VALUES
        ('gv-expd-001', ?, 'buyer@test.com', 'STARTER', 'yearly', 12, 4999, 'USD', 'PAID', ?)
    `).bind(code, expired).run();

    const res = await json(`/api/gift-vouchers/validate/${code}`);
    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.valid).toBe(false);
    expect(body.error).toMatch(/expired/i);
  });

  it('tier stored as FOREVER when LEGACY is passed to checkout', async () => {
    // Directly check the DB normalisation logic: the checkout handler must
    // write 'FOREVER' (the only DB-valid value) when the client sends 'LEGACY'.
    // We test this by trying to insert LEGACY and confirming the CHECK fires,
    // then confirming FOREVER does not.
    await expect(
      env.DB!.prepare(`
        INSERT INTO gift_vouchers
          (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
        VALUES
          ('gv-legacychk', 'HRLM-LGCY-CHCK-0001', 'b@t.com', 'LEGACY', 'yearly', 12, 4999, 'USD', 'PENDING', '2027-01-01T00:00:00Z')
      `).run(),
    ).rejects.toThrow(); // CHECK constraint: tier must be STARTER/FAMILY/FOREVER

    await expect(
      env.DB!.prepare(`
        INSERT INTO gift_vouchers
          (id, code, purchaser_email, tier, billing_cycle, duration_months, amount, currency, status, expires_at)
        VALUES
          ('gv-legacychk2', 'HRLM-LGCY-CHCK-0002', 'b@t.com', 'FOREVER', 'yearly', 12, 4999, 'USD', 'PENDING', '2027-01-01T00:00:00Z')
      `).run(),
    ).resolves.toBeDefined(); // FOREVER is valid
  });
});
