/**
 * Influencer System Routes for Heirloom
 * 
 * Manages influencer partnerships, tracking, commissions, and payouts.
 * Modeled after Hume Health's successful affiliate program.
 */

import { Hono } from 'hono';
import type { Env, Variables } from '../index';
import { offSale } from '../lib/offSale';

export const influencerRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// =============================================================================
// CONSTANTS
// =============================================================================

// =============================================================================
// PUBLIC ROUTES (No auth required)
// =============================================================================

// Apply to become an influencer
influencerRoutes.post('/apply', offSale);

// Validate influencer discount code (for checkout)
influencerRoutes.get('/validate-code/:code', offSale);

// Get influencer landing page data
influencerRoutes.get('/landing/:slug', offSale);

// Track conversion (called during checkout with influencer code)
influencerRoutes.post('/track-conversion', offSale);

// =============================================================================
// INFLUENCER DASHBOARD ROUTES (Authenticated influencer)
// =============================================================================

// Influencer auth middleware - stores influencerId in request header for downstream access
const influencerAuth = async (c: any, next: any) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  
  const token = authHeader.substring(7);
  
  // Check for influencer session in KV
  const sessionData = await c.env.KV.get(`influencer:session:${token}`);
  if (!sessionData) {
    return c.json({ error: 'Invalid or expired session' }, 401);
  }
  
  const session = JSON.parse(sessionData);
  // Store influencerId in a custom header for downstream handlers
  (c.req as any).influencerId = session.influencerId;
  
  await next();
};

// Influencer login
influencerRoutes.post('/login', async (c) => {
  const body = await c.req.json();
  const { email, code } = body;
  
  // Simple auth: email + discount code
  const influencer = await c.env.DB.prepare(`
    SELECT id, name, email, status FROM influencers 
    WHERE email = ? AND discount_code = ? AND status IN ('ACTIVE', 'APPROVED')
  `).bind(email, code?.toUpperCase()).first();
  
  if (!influencer) {
    return c.json({ error: 'Invalid credentials or account not active' }, 401);
  }
  
  // Create session
  const token = crypto.randomUUID();
  await c.env.KV.put(
    `influencer:session:${token}`,
    JSON.stringify({ influencerId: influencer.id, email: influencer.email }),
    { expirationTtl: 60 * 60 * 24 * 7 } // 7 days
  );
  
  return c.json({
    success: true,
    token,
    influencer: {
      id: influencer.id,
      name: influencer.name,
      email: influencer.email,
    },
  });
});

// Get influencer dashboard data
influencerRoutes.get('/dashboard', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const influencer = await c.env.DB.prepare(`
    SELECT * FROM influencers WHERE id = ?
  `).bind(influencerId).first();
  
  if (!influencer) {
    return c.json({ error: 'Influencer not found' }, 404);
  }
  
  // Get recent conversions
  const recentConversions = await c.env.DB.prepare(`
    SELECT * FROM influencer_conversions 
    WHERE influencer_id = ?
    ORDER BY created_at DESC
    LIMIT 10
  `).bind(influencerId).all();
  
  // Get monthly stats
  const monthlyStats = await c.env.DB.prepare(`
    SELECT 
      strftime('%Y-%m', created_at) as month,
      COUNT(*) as conversions,
      SUM(subscription_value) as revenue,
      SUM(commission_amount) as commission
    FROM influencer_conversions
    WHERE influencer_id = ?
    GROUP BY strftime('%Y-%m', created_at)
    ORDER BY month DESC
    LIMIT 12
  `).bind(influencerId).all();
  
  // Calculate pending commission
  const pendingCommission = await c.env.DB.prepare(`
    SELECT SUM(commission_amount) as total
    FROM influencer_conversions
    WHERE influencer_id = ? AND commission_status = 'PENDING'
  `).bind(influencerId).first();
  
  return c.json({
    profile: {
      id: influencer.id,
      name: influencer.name,
      email: influencer.email,
      tier: influencer.tier,
      discountCode: influencer.discount_code,
      discountPercent: influencer.discount_percent,
      landingPageUrl: `https://heirloom.blue/ref/${influencer.landing_page_slug}`,
      status: influencer.status,
    },
    stats: {
      totalClicks: influencer.total_clicks,
      totalSignups: influencer.total_signups,
      totalConversions: influencer.total_conversions,
      totalRevenueGenerated: influencer.total_revenue_generated,
      totalCommissionEarned: influencer.total_commission_earned,
      totalCommissionPaid: influencer.total_commission_paid,
      pendingCommission: pendingCommission?.total || 0,
      conversionRate: influencer.total_clicks ? 
        ((influencer.total_conversions as number) / (influencer.total_clicks as number) * 100).toFixed(2) : '0',
    },
    recentConversions: recentConversions.results.map(conv => ({
      id: conv.id,
      userEmail: (conv.user_email as string).replace(/(.{2}).*(@.*)/, '$1***$2'),
      tier: conv.subscription_tier,
      billingCycle: conv.subscription_billing_cycle,
      value: conv.subscription_value,
      commission: conv.commission_amount,
      status: conv.commission_status,
      createdAt: conv.created_at,
    })),
    monthlyStats: monthlyStats.results,
  });
});

// Get influencer's conversions
influencerRoutes.get('/conversions', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  const page = parseInt(c.req.query('page') || '1');
  const limit = 20;
  const offset = (page - 1) * limit;
  
  const conversions = await c.env.DB.prepare(`
    SELECT * FROM influencer_conversions 
    WHERE influencer_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(influencerId, limit, offset).all();
  
  const countResult = await c.env.DB.prepare(`
    SELECT COUNT(*) as total FROM influencer_conversions WHERE influencer_id = ?
  `).bind(influencerId).first();
  
  return c.json({
    conversions: conversions.results.map(conv => ({
      id: conv.id,
      userEmail: (conv.user_email as string).replace(/(.{2}).*(@.*)/, '$1***$2'),
      tier: conv.subscription_tier,
      billingCycle: conv.subscription_billing_cycle,
      value: conv.subscription_value,
      commission: conv.commission_amount,
      status: conv.commission_status,
      createdAt: conv.created_at,
    })),
    pagination: {
      page,
      limit,
      total: countResult?.total || 0,
      totalPages: Math.ceil((countResult?.total as number || 0) / limit),
    },
  });
});

// Get influencer's payouts
influencerRoutes.get('/payouts', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const payouts = await c.env.DB.prepare(`
    SELECT * FROM influencer_payouts 
    WHERE influencer_id = ?
    ORDER BY created_at DESC
    LIMIT 20
  `).bind(influencerId).all();
  
  return c.json({
    payouts: payouts.results,
  });
});

// Update payment info
influencerRoutes.patch('/payment-info', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  const body = await c.req.json();
  const { paymentEmail, paymentMethod } = body;
  
  await c.env.DB.prepare(`
    UPDATE influencers SET 
      payment_email = COALESCE(?, payment_email),
      payment_method = COALESCE(?, payment_method),
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(paymentEmail, paymentMethod, influencerId).run();
  
  return c.json({ success: true });
});

// =============================================================================
// STRIPE CONNECT ONBOARDING
// =============================================================================

// Create Stripe Connect account for influencer
influencerRoutes.post('/connect-stripe', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const influencer = await c.env.DB.prepare(`
    SELECT id, name, email, stripe_account_id, stripe_account_status
    FROM influencers WHERE id = ?
  `).bind(influencerId).first();
  
  if (!influencer) {
    return c.json({ error: 'Influencer not found' }, 404);
  }
  
  // If already has an active Stripe account, return it
  if (influencer.stripe_account_id && influencer.stripe_account_status === 'ACTIVE') {
    return c.json({ 
      success: true, 
      message: 'Stripe account already connected',
      stripeAccountId: influencer.stripe_account_id,
    });
  }
  
  try {
    // Create Stripe Connect Express account
    const accountResponse = await fetch('https://api.stripe.com/v1/accounts', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${c.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        type: 'express',
        country: 'US',
        email: influencer.email as string,
        'capabilities[transfers][requested]': 'true',
        'business_type': 'individual',
        'metadata[influencer_id]': influencerId,
        'metadata[influencer_name]': influencer.name as string,
      }).toString(),
    });
    
    if (!accountResponse.ok) {
      const errorData = await accountResponse.json() as { error?: { message?: string } };
      throw new Error(errorData.error?.message || 'Failed to create Stripe account');
    }
    
    const account = await accountResponse.json() as { id: string };
    
    // Update influencer with Stripe account ID
    await c.env.DB.prepare(`
      UPDATE influencers SET 
        stripe_account_id = ?,
        stripe_account_status = 'PENDING',
        payment_method = 'STRIPE_CONNECT',
        updated_at = datetime('now')
      WHERE id = ?
    `).bind(account.id, influencerId).run();
    
    // Create account link for onboarding
    const linkResponse = await fetch('https://api.stripe.com/v1/account_links', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${c.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        account: account.id,
        refresh_url: `${c.env.APP_URL}/influencer?stripe_refresh=true`,
        return_url: `${c.env.APP_URL}/influencer?stripe_connected=true`,
        type: 'account_onboarding',
      }).toString(),
    });
    
    if (!linkResponse.ok) {
      const errorData = await linkResponse.json() as { error?: { message?: string } };
      throw new Error(errorData.error?.message || 'Failed to create onboarding link');
    }
    
    const link = await linkResponse.json() as { url: string };
    
    return c.json({
      success: true,
      stripeAccountId: account.id,
      onboardingUrl: link.url,
    });
    
  } catch (error) {
    console.error('Stripe Connect error:', error);
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to connect Stripe account' 
    }, 500);
  }
});

// Get Stripe Connect onboarding link (for returning users who didn't complete)
influencerRoutes.get('/stripe-onboarding-link', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const influencer = await c.env.DB.prepare(`
    SELECT stripe_account_id, stripe_account_status FROM influencers WHERE id = ?
  `).bind(influencerId).first();
  
  if (!influencer?.stripe_account_id) {
    return c.json({ error: 'No Stripe account found. Please connect first.' }, 400);
  }
  
  if (influencer.stripe_account_status === 'ACTIVE') {
    return c.json({ message: 'Stripe account already fully connected' });
  }
  
  try {
    const linkResponse = await fetch('https://api.stripe.com/v1/account_links', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${c.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        account: influencer.stripe_account_id as string,
        refresh_url: `${c.env.APP_URL}/influencer?stripe_refresh=true`,
        return_url: `${c.env.APP_URL}/influencer?stripe_connected=true`,
        type: 'account_onboarding',
      }).toString(),
    });
    
    if (!linkResponse.ok) {
      const errorData = await linkResponse.json() as { error?: { message?: string } };
      throw new Error(errorData.error?.message || 'Failed to create onboarding link');
    }
    
    const link = await linkResponse.json() as { url: string };
    
    return c.json({ onboardingUrl: link.url });
    
  } catch (error) {
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to get onboarding link' 
    }, 500);
  }
});

// Check and update Stripe account status
influencerRoutes.post('/verify-stripe-status', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const influencer = await c.env.DB.prepare(`
    SELECT stripe_account_id FROM influencers WHERE id = ?
  `).bind(influencerId).first();
  
  if (!influencer?.stripe_account_id) {
    return c.json({ error: 'No Stripe account found' }, 400);
  }
  
  try {
    const accountResponse = await fetch(
      `https://api.stripe.com/v1/accounts/${influencer.stripe_account_id}`,
      {
        headers: {
          'Authorization': `Bearer ${c.env.STRIPE_SECRET_KEY}`,
        },
      }
    );
    
    if (!accountResponse.ok) {
      throw new Error('Failed to fetch Stripe account');
    }
    
    const account = await accountResponse.json() as { 
      charges_enabled: boolean;
      payouts_enabled: boolean;
      details_submitted: boolean;
      requirements?: { currently_due?: string[] };
    };
    
    // Determine status based on account state
    let status = 'PENDING';
    if (account.charges_enabled && account.payouts_enabled) {
      status = 'ACTIVE';
    } else if (account.requirements?.currently_due?.length) {
      status = 'RESTRICTED';
    }
    
    // Update influencer status
    await c.env.DB.prepare(`
      UPDATE influencers SET 
        stripe_account_status = ?,
        stripe_onboarding_completed = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).bind(status, account.details_submitted ? 1 : 0, influencerId).run();
    
    return c.json({
      status,
      chargesEnabled: account.charges_enabled,
      payoutsEnabled: account.payouts_enabled,
      detailsSubmitted: account.details_submitted,
      requirementsCurrentlyDue: account.requirements?.currently_due || [],
    });
    
  } catch (error) {
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to verify Stripe status' 
    }, 500);
  }
});

// Get commission earnings summary
influencerRoutes.get('/earnings', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  
  const influencer = await c.env.DB.prepare(`
    SELECT 
      total_commission_earned,
      total_commission_paid,
      (total_commission_earned - total_commission_paid) as pending_balance,
      payout_threshold,
      auto_payout_enabled,
      stripe_account_status
    FROM influencers WHERE id = ?
  `).bind(influencerId).first();
  
  if (!influencer) {
    return c.json({ error: 'Influencer not found' }, 404);
  }
  
  // Get pending conversions breakdown
  const pendingConversions = await c.env.DB.prepare(`
    SELECT 
      subscription_tier,
      subscription_billing_cycle,
      COUNT(*) as count,
      SUM(commission_amount) as total_commission
    FROM influencer_conversions
    WHERE influencer_id = ? AND commission_status = 'PENDING'
    GROUP BY subscription_tier, subscription_billing_cycle
  `).bind(influencerId).all();
  
  // Get recent payouts
  const recentPayouts = await c.env.DB.prepare(`
    SELECT id, amount, status, stripe_transfer_id, completed_at, created_at
    FROM influencer_payouts
    WHERE influencer_id = ?
    ORDER BY created_at DESC
    LIMIT 5
  `).bind(influencerId).all();
  
  // Get monthly earnings for the last 6 months
  const monthlyEarnings = await c.env.DB.prepare(`
    SELECT 
      strftime('%Y-%m', created_at) as month,
      SUM(commission_amount) as earnings,
      COUNT(*) as conversions
    FROM influencer_conversions
    WHERE influencer_id = ? AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at)
    ORDER BY month DESC
  `).bind(influencerId).all();
  
  return c.json({
    totalEarned: influencer.total_commission_earned,
    totalPaid: influencer.total_commission_paid,
    pendingBalance: influencer.pending_balance,
    payoutThreshold: influencer.payout_threshold,
    autoPayoutEnabled: influencer.auto_payout_enabled,
    stripeStatus: influencer.stripe_account_status,
    eligibleForPayout: (influencer.pending_balance as number) >= (influencer.payout_threshold as number) && influencer.stripe_account_status === 'ACTIVE',
    pendingConversions: pendingConversions.results,
    recentPayouts: recentPayouts.results,
    monthlyEarnings: monthlyEarnings.results,
  });
});

// Update payout settings
influencerRoutes.patch('/payout-settings', influencerAuth, async (c) => {
  const influencerId = (c.req as any).influencerId;
  const body = await c.req.json();
  const { payoutThreshold, autoPayoutEnabled } = body;
  
  // Validate threshold (minimum $50)
  if (payoutThreshold !== undefined && payoutThreshold < 5000) {
    return c.json({ error: 'Minimum payout threshold is $50' }, 400);
  }
  
  await c.env.DB.prepare(`
    UPDATE influencers SET 
      payout_threshold = COALESCE(?, payout_threshold),
      auto_payout_enabled = COALESCE(?, auto_payout_enabled),
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(payoutThreshold, autoPayoutEnabled, influencerId).run();
  
  return c.json({ success: true });
});

// =============================================================================
// ADMIN ROUTES
// =============================================================================

const adminAuth = async (c: any, next: any) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Admin authentication required' }, 401);
  }
  
  const token = authHeader.substring(7);
  const adminSession = await c.env.KV.get(`admin:session:${token}`);
  if (!adminSession) {
    return c.json({ error: 'Invalid or expired admin session' }, 401);
  }
  
  const session = JSON.parse(adminSession);
  c.set('adminId', session.adminId);
  c.set('adminRole', session.role);
  
  await next();
};

// Get all influencers (admin)
influencerRoutes.get('/admin/list', adminAuth, async (c) => {
  const status = c.req.query('status');
  const page = parseInt(c.req.query('page') || '1');
  const limit = 50;
  const offset = (page - 1) * limit;
  
  let query = `SELECT * FROM influencers`;
  const params: any[] = [];
  
  if (status) {
    query += ` WHERE status = ?`;
    params.push(status);
  }
  
  query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);
  
  const influencers = await c.env.DB.prepare(query).bind(...params).all();
  
  let countQuery = `SELECT COUNT(*) as total FROM influencers`;
  if (status) {
    countQuery += ` WHERE status = ?`;
  }
  const countResult = await c.env.DB.prepare(countQuery).bind(...(status ? [status] : [])).first();
  
  return c.json({
    influencers: influencers.results,
    pagination: {
      page,
      limit,
      total: countResult?.total || 0,
      totalPages: Math.ceil((countResult?.total as number || 0) / limit),
    },
  });
});

// Get influencer stats (admin)
influencerRoutes.get('/admin/stats', adminAuth, async (c) => {
  const stats = await c.env.DB.prepare(`
    SELECT 
      COUNT(*) as total_influencers,
      SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) as active_influencers,
      SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending_applications,
      SUM(total_conversions) as total_conversions,
      SUM(total_revenue_generated) as total_revenue,
      SUM(total_commission_earned) as total_commission_earned,
      SUM(total_commission_paid) as total_commission_paid
    FROM influencers
  `).first();
  
  const topInfluencers = await c.env.DB.prepare(`
    SELECT id, name, email, tier, total_conversions, total_revenue_generated, total_commission_earned
    FROM influencers
    WHERE status = 'ACTIVE'
    ORDER BY total_revenue_generated DESC
    LIMIT 10
  `).all();
  
  return c.json({
    stats,
    topInfluencers: topInfluencers.results,
  });
});

// Approve/reject influencer application (admin)
influencerRoutes.patch('/admin/:id/status', adminAuth, async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const { status, notes } = body;
  
  if (!['APPROVED', 'ACTIVE', 'PAUSED', 'TERMINATED'].includes(status)) {
    return c.json({ error: 'Invalid status' }, 400);
  }
  
  await c.env.DB.prepare(`
    UPDATE influencers SET 
      status = ?,
      notes = COALESCE(?, notes),
      approved_at = CASE WHEN ? IN ('APPROVED', 'ACTIVE') THEN datetime('now') ELSE approved_at END,
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(status, notes, status, id).run();
  
  // If approved, also create the discount code in discount_codes table
  if (status === 'APPROVED' || status === 'ACTIVE') {
    const influencer = await c.env.DB.prepare(`
      SELECT discount_code, discount_percent FROM influencers WHERE id = ?
    `).bind(id).first();
    
    if (influencer) {
      const discountId = crypto.randomUUID();
      await c.env.DB.prepare(`
        INSERT OR IGNORE INTO discount_codes (
          id, code, owner_type, owner_id, discount_type, discount_value, is_active
        ) VALUES (?, ?, 'INFLUENCER', ?, 'PERCENT', ?, 1)
      `).bind(discountId, influencer.discount_code, id, influencer.discount_percent).run();
    }
  }
  
  return c.json({ success: true });
});

// Update influencer commission (admin)
influencerRoutes.patch('/admin/:id/commission', adminAuth, async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const { commissionType, commissionRate, discountPercent } = body;
  
  await c.env.DB.prepare(`
    UPDATE influencers SET 
      commission_type = COALESCE(?, commission_type),
      commission_rate = COALESCE(?, commission_rate),
      discount_percent = COALESCE(?, discount_percent),
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(commissionType, commissionRate, discountPercent, id).run();
  
  // Update discount code if discount percent changed
  if (discountPercent) {
    const influencer = await c.env.DB.prepare(`
      SELECT discount_code FROM influencers WHERE id = ?
    `).bind(id).first();
    
    if (influencer) {
      await c.env.DB.prepare(`
        UPDATE discount_codes SET discount_value = ? WHERE code = ?
      `).bind(discountPercent, influencer.discount_code).run();
    }
  }
  
  return c.json({ success: true });
});

// Process payout (admin)
influencerRoutes.post('/admin/:id/payout', adminAuth, async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const { amount, paymentReference, periodStart, periodEnd, notes } = body;
  
  const influencer = await c.env.DB.prepare(`
    SELECT payment_method, payment_email FROM influencers WHERE id = ?
  `).bind(id).first();
  
  if (!influencer) {
    return c.json({ error: 'Influencer not found' }, 404);
  }
  
  // Count conversions in period
  const conversionsCount = await c.env.DB.prepare(`
    SELECT COUNT(*) as count FROM influencer_conversions
    WHERE influencer_id = ? AND created_at >= ? AND created_at <= ? AND commission_status = 'PENDING'
  `).bind(id, periodStart, periodEnd).first();
  
  // Create payout record
  const payoutId = crypto.randomUUID();
  await c.env.DB.prepare(`
    INSERT INTO influencer_payouts (
      id, influencer_id, amount, payment_method, payment_reference,
      period_start, period_end, conversions_count, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?)
  `).bind(
    payoutId, id, amount, influencer.payment_method, paymentReference,
    periodStart, periodEnd, conversionsCount?.count || 0, notes
  ).run();
  
  // Update conversions to paid
  await c.env.DB.prepare(`
    UPDATE influencer_conversions 
    SET commission_status = 'PAID', commission_paid_at = datetime('now')
    WHERE influencer_id = ? AND created_at >= ? AND created_at <= ? AND commission_status = 'PENDING'
  `).bind(id, periodStart, periodEnd).run();
  
  // Update influencer total paid
  await c.env.DB.prepare(`
    UPDATE influencers SET 
      total_commission_paid = total_commission_paid + ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).bind(amount, id).run();
  
  return c.json({ success: true, payoutId });
});
