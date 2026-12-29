/**
 * Authentication Routes
 * Handles registration, login, logout, and token refresh
 */

import { Hono } from 'hono';
import type { Env, AppEnv } from '../index';
import { sendEmail } from '../utils/email';
import { getOrCreateDefaultThread, claimThreadInvitesByEmail } from '../services/threadMesh';

export const authRoutes = new Hono<AppEnv>();

// ============================================
// REGISTER
// ============================================

authRoutes.post('/register', async (c) => {
  const body = await c.req.json();
  const { email, password, firstName, lastName, acceptedTerms, marketingConsent } = body;
  // Optional marketing attribution (?ref= carried from the landing URL). Free
  // text from the client, so clamp hard: short token or null.
  const signupSource =
    typeof body.source === 'string' && /^[a-z0-9_-]{1,32}$/i.test(body.source) ? body.source : null;

  // Validate input
  // A last name is welcome but not required: the short signup asks for a first name only.
  if (!email || !password || !firstName) {
    return c.json({ error: 'All fields are required' }, 400);
  }

  if (password.length < 8) {
    return c.json({ error: 'Password must be at least 8 characters' }, 400);
  }

  // GDPR Art. 7 / POPIA §11 — explicit consent to terms is required
  if (!acceptedTerms) {
    return c.json({ error: 'You must accept the Terms of Service and Privacy Policy to register' }, 400);
  }

  // Check if user exists
  const existing = await c.env.DB.prepare(
    'SELECT id FROM users WHERE email = ?'
  ).bind(email.toLowerCase()).first();

  if (existing) {
    return c.json({ error: 'Email already registered' }, 409);
  }

  // Hash password
  const passwordHash = await hashPassword(password);

  // Create user — store consent timestamp for GDPR Art. 7(1) record-keeping
  const userId = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(`
    INSERT INTO users (id, email, password_hash, first_name, last_name, terms_accepted_at, marketing_consent, signup_source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(userId, email.toLowerCase(), passwordHash, firstName, typeof lastName === 'string' ? lastName.trim() : '', now, marketingConsent ? 1 : 0, signupSource, now, now).run();
  
  // Check for a paid Founder pledge made before this account existed. The
  // pledge webhook grants FOREVER when the email already has an account; this
  // covers the reverse order (pledge first, register later). Founder wins over
  // any voucher or trial — it's the strongest grant.
  // Defensive: a failure looking up the (optional) Founder pledge must never
  // break core registration — fall through to voucher/trial on any error.
  const founderPledge = await c.env.DB.prepare(`
    SELECT id FROM founder_pledges
    WHERE LOWER(email) = ?
    AND status IN ('PAID', 'ENGRAVED')
    ORDER BY created_at ASC
    LIMIT 1
  `).bind(email.toLowerCase()).first().catch(() => null);

  // Check for pending vouchers sent to this email address
  const pendingVoucher = await c.env.DB.prepare(`
    SELECT * FROM gift_vouchers
    WHERE LOWER(recipient_email) = ?
    AND status IN ('PAID', 'SENT')
    AND expires_at > datetime('now')
    ORDER BY created_at ASC
    LIMIT 1
  `).bind(email.toLowerCase()).first();

  if (founderPledge) {
    // Lifetime Family-tier access (FOREVER), 100-year period — mirrors the
    // Gold Legacy voucher grant.
    const lifetimeEnd = new Date();
    lifetimeEnd.setFullYear(lifetimeEnd.getFullYear() + 100);
    await c.env.DB.prepare(`
      INSERT INTO subscriptions (id, user_id, tier, status, billing_cycle, current_period_start, current_period_end, created_at, updated_at)
      VALUES (?, ?, 'FOREVER', 'ACTIVE', 'lifetime', ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), userId, now, lifetimeEnd.toISOString(), now, now).run();
  } else if (pendingVoucher) {
    // Auto-redeem the voucher for this new user
    const isGoldLegacy = pendingVoucher.voucher_type === 'GOLD_LEGACY';
    const periodStart = now;
    const periodEnd = new Date();
    
    if (isGoldLegacy) {
      periodEnd.setFullYear(periodEnd.getFullYear() + 100);
      
      // Set Gold Legacy flag on user
      await c.env.DB.prepare(`
        UPDATE users SET gold_legacy_member = 1, gold_member_number = ?, updated_at = datetime('now')
        WHERE id = ?
      `).bind(pendingVoucher.gold_member_number || null, userId).run();
      
      // Create Gold Legacy subscription
      await c.env.DB.prepare(`
        INSERT INTO subscriptions (id, user_id, tier, status, billing_cycle, current_period_start, current_period_end, created_at, updated_at)
        VALUES (?, ?, 'FOREVER', 'ACTIVE', 'lifetime', ?, ?, ?, ?)
      `).bind(crypto.randomUUID(), userId, periodStart, periodEnd.toISOString(), now, now).run();
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + (pendingVoucher.duration_months as number));
      
      // Create subscription from voucher — normalize the tier value so legacy
      // voucher tier strings (e.g. 'PREMIUM', 'ESSENTIAL') map to canonical tiers.
      await c.env.DB.prepare(`
        INSERT INTO subscriptions (id, user_id, tier, status, billing_cycle, current_period_start, current_period_end, created_at, updated_at)
        VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?)
      `).bind(crypto.randomUUID(), userId, normalizeTier(pendingVoucher.tier as string), pendingVoucher.billing_cycle, periodStart, periodEnd.toISOString(), now, now).run();
    }
    
    // Mark voucher as redeemed
    await c.env.DB.prepare(`
      UPDATE gift_vouchers SET status = 'REDEEMED', redeemed_by_user_id = ?, redeemed_at = ?, updated_at = ?
      WHERE id = ?
    `).bind(userId, now, now, pendingVoucher.id).run();
    
    // Send voucher redeemed notification email
    try {
      const { giftVoucherRedeemedEmail } = await import('../email-templates');
      const emailContent = giftVoucherRedeemedEmail(
        firstName,
        pendingVoucher.tier as string,
        pendingVoucher.duration_months as number
      );
      
      await sendEmail(c.env, {
        from: 'Heirloom <noreply@heirloom.blue>',
        to: email.toLowerCase(),
        subject: emailContent.subject,
        html: emailContent.html,
      }, 'GIFT_VOUCHER_REDEEMED');
    } catch (err) {
      console.error('Failed to send voucher redeemed email:', err);
    }
  } else {
    // No pending voucher - create trial subscription
    const trialEnds = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    
    await c.env.DB.prepare(`
      INSERT INTO subscriptions (id, user_id, tier, status, trial_ends_at, created_at, updated_at)
      VALUES (?, ?, 'FREE', 'TRIALING', ?, ?, ?)
    `).bind(crypto.randomUUID(), userId, trialEnds, now, now).run();
  }
  
  // Create session
  const { token, refreshToken } = await createSession(c.env, userId);

  // Get user data
  const user = await c.env.DB.prepare(`
    SELECT id, email, first_name, last_name, avatar_url, email_verified, two_factor_enabled
    FROM users WHERE id = ?
  `).bind(userId).first();
  
  if (!user) {
    return c.json({ error: 'Failed to create user' }, 500);
  }
  
  // Send verification email to new user
  try {
    // Generate verification token
    const verifyToken = crypto.randomUUID() + '-' + crypto.randomUUID();
    const tokenHash = await hashToken(verifyToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours
    
    // Store token
    await c.env.DB.prepare(`
      INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at)
      VALUES (?, ?, ?, ?)
    `).bind(crypto.randomUUID(), userId, tokenHash, expiresAt).run();
    
    // Send verification email
    const { verificationEmail } = await import('../email-templates');
    const emailContent = verificationEmail(firstName, verifyToken);
    
    await sendEmail(c.env, {
      from: 'Heirloom <noreply@heirloom.blue>',
      to: email.toLowerCase(),
      subject: emailContent.subject,
      html: emailContent.html,
    }, 'EMAIL_VERIFICATION');
    
    // Also send welcome email with trial info
    const { welcomeEmail } = await import('../email-templates');
    const welcomeContent = welcomeEmail(firstName);
    
    await sendEmail(c.env, {
      from: 'Heirloom <noreply@heirloom.blue>',
      to: email.toLowerCase(),
      subject: welcomeContent.subject,
      html: welcomeContent.html,
    }, 'WELCOME');
  } catch (err) {
    console.error('Failed to send verification email:', err);
    // Don't fail registration if verification email fails
  }
  
  // Send admin notification for new user signup
  try {
    const adminNotificationEmail = c.env.ADMIN_NOTIFICATION_EMAIL;
    
    if (adminNotificationEmail) {
      const { adminNewUserNotificationEmail } = await import('../email-templates');
      const emailContent = adminNewUserNotificationEmail(
        email.toLowerCase(),
        `${firstName} ${lastName ?? ''}`.trim(),
        new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })
      );
    
      await sendEmail(c.env, {
        from: 'Heirloom <noreply@heirloom.blue>',
        to: adminNotificationEmail,
        subject: emailContent.subject,
        html: emailContent.html,
      }, 'ADMIN_NEW_USER_NOTIFICATION');
    }
  } catch (err) {
    console.error('Failed to send admin notification:', err);
    // Don't fail registration if admin notification fails
  }
  
  return c.json({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      avatarUrl: user.avatar_url,
      emailVerified: !!user.email_verified,
      twoFactorEnabled: !!user.two_factor_enabled,
    },
    token,
    refreshToken,
  }, 201);
});

// ============================================
// LOGIN
// ============================================

authRoutes.post('/login', async (c) => {
  const body = await c.req.json();
  const { email, password } = body;
  
  if (!email || !password) {
    return c.json({ error: 'Email and password required' }, 400);
  }
  
  // Find user
  const user = await c.env.DB.prepare(`
    SELECT id, email, password_hash, first_name, last_name, avatar_url, 
           email_verified, two_factor_enabled, two_factor_secret
    FROM users WHERE email = ?
  `).bind(email.toLowerCase()).first();
  
  if (!user) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }
  
  // Verify password
  const valid = await verifyPassword(password, user.password_hash as string);
  if (!valid) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }
  
  // Check 2FA
  if (user.two_factor_enabled) {
    // Return partial response requiring 2FA
    const tempToken = await createTempToken(c.env, user.id as string);
    return c.json({
      requiresTwoFactor: true,
      tempToken,
    });
  }
  
  // Create session
  const { token, refreshToken } = await createSession(c.env, user.id as string);

  // Update last login
  await c.env.DB.prepare(
    'UPDATE users SET last_login_at = ? WHERE id = ?'
  ).bind(new Date().toISOString(), user.id).run();

  // Bootstrap default thread so Tapestry canvas works immediately after login.
  let defaultThreadId: string | null = null;
  try {
    const t = await getOrCreateDefaultThread(c.env, user.id as string);
    defaultThreadId = t?.threadId ?? null;
  } catch (err) {
    console.error('[auth/login] default thread bootstrap failed', err);
  }

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      avatarUrl: user.avatar_url,
      emailVerified: !!user.email_verified,
      twoFactorEnabled: !!user.two_factor_enabled,
      defaultThreadId,
    },
    token,
    refreshToken,
  });
});

// ============================================
// VERIFY 2FA
// ============================================

authRoutes.post('/verify-2fa', async (c) => {
  const body = await c.req.json();
  const { tempToken, code } = body;
  
  // Get user ID from temp token
  const userId = await c.env.KV.get(`temp:${tempToken}`);
  if (!userId) {
    return c.json({ error: 'Invalid or expired token' }, 401);
  }
  
  // Get user
  const user = await c.env.DB.prepare(`
    SELECT id, email, first_name, last_name, avatar_url, 
           email_verified, two_factor_enabled, two_factor_secret
    FROM users WHERE id = ?
  `).bind(userId).first();
  
  if (!user || !user.two_factor_secret) {
    return c.json({ error: 'Invalid request' }, 400);
  }
  
  // Verify TOTP code
  const valid = await verifyTOTP(code, user.two_factor_secret as string);
  if (!valid) {
    return c.json({ error: 'Invalid verification code' }, 401);
  }
  
  // Delete temp token
  await c.env.KV.delete(`temp:${tempToken}`);
  
  // Create session
  const { token, refreshToken } = await createSession(c.env, userId);

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      avatarUrl: user.avatar_url,
      emailVerified: !!user.email_verified,
      twoFactorEnabled: !!user.two_factor_enabled,
    },
    token,
    refreshToken,
  });
});

// ============================================
// REFRESH TOKEN
// ============================================

authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json();
  const { refreshToken } = body;
  
  if (!refreshToken) {
    return c.json({ error: 'Refresh token required' }, 400);
  }
  
  // Get refresh token data from KV
  const data = await c.env.KV.get(`refresh:${refreshToken}`, 'json');
  if (!data) {
    return c.json({ error: 'Invalid refresh token' }, 401);
  }
  
  const { userId, sessionId, issuedAt } = data as { userId: string; sessionId: string; issuedAt?: number };

  // Reject refresh tokens minted before a password-reset revocation. The reset
  // stamps revoked_before:<userId> with its epoch; any token issued earlier —
  // or pre-dating this field (issuedAt undefined → treated as 0) — is dead.
  const revokedBeforeRaw = await c.env.KV.get(`revoked_before:${userId}`);
  if (revokedBeforeRaw && (issuedAt ?? 0) < parseInt(revokedBeforeRaw, 10)) {
    await c.env.KV.delete(`refresh:${refreshToken}`);
    return c.json({ error: 'Session expired. Please log in again.' }, 401);
  }

  // Delete old refresh token
  await c.env.KV.delete(`refresh:${refreshToken}`);

  // Create new tokens
  const tokens = await createSession(c.env, userId, sessionId);
  
  return c.json({
    token: tokens.token,
    refreshToken: tokens.refreshToken,
  });
});

// ============================================
// LOGOUT
// ============================================

authRoutes.post('/logout', async (c) => {
  const authHeader = c.req.header('Authorization');
  
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.replace('Bearer ', '');
    
    try {
      const payload = await verifyJWT(token, c.env.JWT_SECRET);
      
      // Delete session from KV
      await c.env.KV.delete(`session:${payload.sessionId}`);
      
      // Delete from database
      await c.env.DB.prepare(
        'DELETE FROM sessions WHERE id = ?'
      ).bind(payload.sessionId).run();
    } catch {
      // Token invalid, but logout anyway
    }
  }
  
  return c.json({ message: 'Logged out' });
});

// ============================================
// GET CURRENT USER
// ============================================

authRoutes.get('/me', async (c) => {
  const authHeader = c.req.header('Authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  try {
    const payload = await verifyJWT(token, c.env.JWT_SECRET);
    
    // Prioritize ACTIVE subscriptions over TRIALING, and get the most recent one
    const user = await c.env.DB.prepare(`
      SELECT u.id, u.email, u.first_name, u.last_name, u.avatar_url, 
             u.email_verified, u.two_factor_enabled, u.preferred_currency,
             s.tier, s.status, s.trial_ends_at
      FROM users u
      LEFT JOIN subscriptions s ON u.id = s.user_id
      WHERE u.id = ?
      ORDER BY CASE s.status WHEN 'ACTIVE' THEN 0 WHEN 'TRIALING' THEN 1 ELSE 2 END, s.created_at DESC
    `).bind(payload.sub).first();
    
    if (!user) {
      return c.json({ error: 'User not found' }, 404);
    }
    
    // Calculate trial days remaining
    let trialDaysRemaining = 0;
    if (user.status === 'TRIALING' && user.trial_ends_at) {
      const trialEnd = new Date(user.trial_ends_at as string);
      trialDaysRemaining = Math.max(0, Math.ceil((trialEnd.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
    }

    // Surface the user's default thread (lazy-create on first /me hit).
    // Best-effort — never block the auth response if the thread layer fails.
    let defaultThreadId: string | null = null;
    try {
      const t = await getOrCreateDefaultThread(c.env, user.id as string);
      defaultThreadId = t?.threadId ?? null;
    } catch (err) {
      console.error('[auth/me] default thread bootstrap failed', err);
    }

    return c.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      avatarUrl: user.avatar_url,
      emailVerified: !!user.email_verified,
      twoFactorEnabled: !!user.two_factor_enabled,
      preferredCurrency: user.preferred_currency,
      defaultThreadId,
      subscription: {
        tier: user.tier,
        status: user.status,
        trialDaysRemaining,
      },
    });
  } catch {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

// ============================================
// FORGOT PASSWORD
// ============================================

authRoutes.post('/forgot-password', async (c) => {
  const body = await c.req.json();
  const { email } = body;
  
  if (!email) {
    return c.json({ error: 'Email is required' }, 400);
  }
  
  // Find user (but don't reveal if they exist)
  const user = await c.env.DB.prepare(
    'SELECT id, first_name FROM users WHERE email = ?'
  ).bind(email.toLowerCase()).first();
  
  // Always return success to prevent email enumeration
  if (!user) {
    return c.json({ message: 'If an account exists with this email, you will receive a password reset link.' });
  }
  
  // Generate secure token
  const token = crypto.randomUUID() + '-' + crypto.randomUUID();
  const tokenHash = await hashToken(token);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour
  
  // Delete any existing reset tokens for this user
  await c.env.DB.prepare(
    'DELETE FROM password_resets WHERE user_id = ?'
  ).bind(user.id).run();
  
  // Store token hash in database
  await c.env.DB.prepare(`
    INSERT INTO password_resets (id, user_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).bind(crypto.randomUUID(), user.id, tokenHash, expiresAt).run();
  
  // Send password reset email
  try {
    const { passwordResetEmail } = await import('../email-templates');
    const emailContent = passwordResetEmail(user.first_name as string, token);
    
    await sendEmail(c.env, {
      from: 'Heirloom <noreply@heirloom.blue>',
      to: email.toLowerCase(),
      subject: emailContent.subject,
      html: emailContent.html,
    }, 'PASSWORD_RESET');
  } catch (err) {
    console.error('Failed to send password reset email:', err);
  }
  
  return c.json({ message: 'If an account exists with this email, you will receive a password reset link.' });
});

// ============================================
// RESET PASSWORD
// ============================================

authRoutes.post('/reset-password', async (c) => {
  const body = await c.req.json();
  const { token, password } = body;
  
  if (!token || !password) {
    return c.json({ error: 'Token and password are required' }, 400);
  }
  
  if (password.length < 8) {
    return c.json({ error: 'Password must be at least 8 characters' }, 400);
  }
  
  // Hash the token to compare with stored hash
  const tokenHash = await hashToken(token);
  
  // Find the reset token
  const resetRecord = await c.env.DB.prepare(`
    SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?
  `).bind(tokenHash).first();
  
  if (!resetRecord) {
    return c.json({ error: 'Invalid or expired reset link' }, 400);
  }
  
  // Check if already used
  if (resetRecord.used_at) {
    return c.json({ error: 'This reset link has already been used' }, 400);
  }
  
  // Check expiry
  const expiresAt = new Date(resetRecord.expires_at as string);
  if (Date.now() > expiresAt.getTime()) {
    return c.json({ error: 'This reset link has expired' }, 400);
  }
  
  // Hash new password
  const passwordHash = await hashPassword(password);
  
  // Update user's password
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?'
  ).bind(passwordHash, new Date().toISOString(), resetRecord.user_id).run();
  
  // Mark token as used
  await c.env.DB.prepare(
    'UPDATE password_resets SET used_at = ? WHERE id = ?'
  ).bind(new Date().toISOString(), resetRecord.id).run();
  
  // Invalidate all existing sessions for this user. KV is the authoritative
  // session store (authz only checks session:<id>), so deleting the D1 rows
  // alone would leave live access tokens working — we must evict the KV keys.
  const sessionRows = await c.env.DB.prepare(
    'SELECT id FROM sessions WHERE user_id = ?'
  ).bind(resetRecord.user_id).all<{ id: string }>();
  await Promise.all(
    sessionRows.results.map((s) => c.env.KV.delete(`session:${s.id}`))
  );
  await c.env.DB.prepare(
    'DELETE FROM sessions WHERE user_id = ?'
  ).bind(resetRecord.user_id).run();

  // Stamp a revocation epoch so any 30-day refresh token minted before this
  // reset can no longer re-mint a session (enforced in /refresh). Covers the
  // stolen-refresh-token case where the D1 session row was already evicted.
  await c.env.KV.put(
    `revoked_before:${resetRecord.user_id}`,
    String(Math.floor(Date.now() / 1000)),
    { expirationTtl: 30 * 24 * 3600 }
  );

  return c.json({ message: 'Password has been reset successfully. Please log in with your new password.' });
});

// ============================================
// EMAIL VERIFICATION
// ============================================

authRoutes.get('/verify-email', async (c) => {
  const token = c.req.query('token');
  
  if (!token) {
    return c.json({ error: 'Verification token is required' }, 400);
  }
  
  // Hash the token to compare with stored hash
  const tokenHash = await hashToken(token);
  
  // Find the verification token
  const verifyRecord = await c.env.DB.prepare(`
    SELECT id, user_id, expires_at, used_at FROM email_verification_tokens WHERE token_hash = ?
  `).bind(tokenHash).first();
  
  if (!verifyRecord) {
    return c.json({ error: 'Invalid verification link' }, 400);
  }
  
  // Check if already used
  if (verifyRecord.used_at) {
    return c.json({ error: 'This verification link has already been used' }, 400);
  }
  
  // Check expiry
  const expiresAt = new Date(verifyRecord.expires_at as string);
  if (Date.now() > expiresAt.getTime()) {
    return c.json({ error: 'This verification link has expired' }, 400);
  }
  
  // Mark email as verified
  await c.env.DB.prepare(
    'UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?'
  ).bind(new Date().toISOString(), verifyRecord.user_id).run();
  
  // Mark token as used
  await c.env.DB.prepare(
    'UPDATE email_verification_tokens SET used_at = ? WHERE id = ?'
  ).bind(new Date().toISOString(), verifyRecord.id).run();

  // The address is only now trustworthy, so this is the first moment any
  // thread invited to it may be claimed. Without this the invitee would have
  // to log out and back in before the family's thread appeared.
  await claimThreadInvitesByEmail(c.env, verifyRecord.user_id as string);

  return c.json({ success: true, message: 'Email verified successfully!' });
});

authRoutes.post('/resend-verification', async (c) => {
  const authHeader = c.req.header('Authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  try {
    const payload = await verifyJWT(token, c.env.JWT_SECRET);
    
    // Get user
    const user = await c.env.DB.prepare(
      'SELECT id, email, first_name, email_verified FROM users WHERE id = ?'
    ).bind(payload.sub).first();
    
    if (!user) {
      return c.json({ error: 'User not found' }, 404);
    }
    
    if (user.email_verified) {
      return c.json({ error: 'Email is already verified' }, 400);
    }
    
    // Invalidate old tokens
    await c.env.DB.prepare(
      'DELETE FROM email_verification_tokens WHERE user_id = ?'
    ).bind(user.id).run();
    
    // Generate new token
    const verifyToken = crypto.randomUUID() + '-' + crypto.randomUUID();
    const tokenHash = await hashToken(verifyToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours
    
    // Store token
    await c.env.DB.prepare(`
      INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at)
      VALUES (?, ?, ?, ?)
    `).bind(crypto.randomUUID(), user.id, tokenHash, expiresAt).run();
    
    // Send verification email using proper template
    try {
      const { verificationEmail } = await import('../email-templates');
      const emailContent = verificationEmail(user.first_name as string, verifyToken);
      
      const result = await sendEmail(c.env, {
        from: 'Heirloom <noreply@heirloom.blue>',
        to: user.email as string,
        subject: emailContent.subject,
        html: emailContent.html,
      }, 'EMAIL_VERIFICATION_RESEND');
      
      if (!result.success) {
        return c.json({ error: 'Failed to send verification email. Please try again.' }, 500);
      }
      
      return c.json({ message: 'Verification email sent' });
    } catch (err) {
      console.error('Failed to send verification email:', err);
      return c.json({ error: 'Failed to send verification email. Please try again.' }, 500);
    }
  } catch {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Normalize legacy or variant tier strings to the canonical set used in the DB.
 * Mirrors the LEGACY_MAP in billing.ts so voucher redemption is consistent.
 */
function normalizeTier(t: string): string {
  const upper = (t ?? '').toUpperCase();
  if (upper === 'PREMIUM' || upper === 'FAMILY' || upper === 'PLUS') return 'FAMILY';
  if (upper === 'FOREVER' || upper === 'LEGACY') return 'LEGACY';
  if (upper === 'ESSENTIAL') return 'STARTER';
  return 'STARTER';
}

async function hashToken(token: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(token);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(hashBuffer)));
}

async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordData = encoder.encode(password);
  
  const key = await crypto.subtle.importKey(
    'raw',
    passwordData,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  
  const hash = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    key,
    256
  );
  
  const saltB64 = btoa(String.fromCharCode(...salt));
  const hashB64 = btoa(String.fromCharCode(...new Uint8Array(hash)));
  
  return `${saltB64}:${hashB64}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltB64, hashB64] = stored.split(':');
  const salt = Uint8Array.from(atob(saltB64), c => c.charCodeAt(0));
  const storedHash = Uint8Array.from(atob(hashB64), c => c.charCodeAt(0));
  
  const encoder = new TextEncoder();
  const passwordData = encoder.encode(password);
  
  const key = await crypto.subtle.importKey(
    'raw',
    passwordData,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  
  const hash = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    key,
    256
  );
  
  const computedHash = new Uint8Array(hash);
  
  if (computedHash.length !== storedHash.length) return false;
  
  let result = 0;
  for (let i = 0; i < computedHash.length; i++) {
    result |= computedHash[i] ^ storedHash[i];
  }
  
  return result === 0;
}

async function createSession(env: Env, userId: string, existingSessionId?: string): Promise<{
  token: string;
  refreshToken: string;
  sessionId: string;
}> {
  const sessionId = existingSessionId || crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 3600; // 1 hour
  
  // Create JWT
  const token = await signJWT(
    { sub: userId, sessionId, iat: now, exp },
    env.JWT_SECRET
  );
  
  // Create refresh token
  const refreshToken = crypto.randomUUID();
  
  // Store session in KV (1 hour TTL)
  await env.KV.put(`session:${sessionId}`, JSON.stringify({ userId }), {
    expirationTtl: 3600,
  });
  
  // Store refresh token in KV (30 days TTL). issuedAt (epoch seconds) lets
  // /refresh reject tokens minted before a password-reset revocation
  // (revoked_before:<userId>).
  await env.KV.put(`refresh:${refreshToken}`, JSON.stringify({ userId, sessionId, issuedAt: now }), {
    expirationTtl: 30 * 24 * 3600,
  });

  // Every entry into an authenticated context passes through here (register,
  // login, 2FA, hourly refresh), which makes it the one place a pending
  // email invitation reliably becomes a real membership. Verification is
  // enforced inside the claim itself, not here.
  await claimThreadInvitesByEmail(env, userId);

  // Store session in DB for tracking with cleanup of old sessions
  if (!existingSessionId) {
    try {
      // Clean up expired sessions for this user (limit to 10 active sessions)
      await env.DB.prepare(`
        DELETE FROM sessions 
        WHERE user_id = ? AND (
          expires_at < datetime('now') OR
          id IN (
            SELECT id FROM sessions 
            WHERE user_id = ? 
            ORDER BY created_at DESC 
            LIMIT -1 OFFSET 10
          )
        )
      `).bind(userId, userId).run();
      
      // Insert new session
      await env.DB.prepare(`
        INSERT INTO sessions (id, user_id, token, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(
        sessionId,
        userId,
        sessionId, // Use sessionId instead of truncated token to avoid uniqueness issues
        new Date(exp * 1000).toISOString(),
        new Date().toISOString()
      ).run();
    } catch (error) {
      // Log error but don't fail session creation - KV is the primary session store
      console.error('Failed to store session in DB:', error);
    }
  }
  
  return { token, refreshToken, sessionId };
}

async function createTempToken(env: Env, userId: string): Promise<string> {
  const tempToken = crypto.randomUUID();
  
  // Store in KV with 5 minute TTL
  await env.KV.put(`temp:${tempToken}`, userId, {
    expirationTtl: 300,
  });
  
  return tempToken;
}

async function signJWT(payload: any, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  
  const header = { alg: 'HS256', typ: 'JWT' };
  const headerB64 = btoa(JSON.stringify(header)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const payloadB64 = btoa(JSON.stringify(payload)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${headerB64}.${payloadB64}`)
  );
  
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  
  return `${headerB64}.${payloadB64}.${signatureB64}`;
}

async function verifyJWT(token: string, secret: string): Promise<any> {
  const encoder = new TextEncoder();
  const [headerB64, payloadB64, signatureB64] = token.split('.');

  // Reject algorithm-confusion / tampered headers before verifying.
  const header = JSON.parse(atob(headerB64.replace(/-/g, '+').replace(/_/g, '/')));
  if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('Invalid token header');

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  
  const signature = Uint8Array.from(
    atob(signatureB64.replace(/-/g, '+').replace(/_/g, '/')),
    c => c.charCodeAt(0)
  );
  
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signature,
    encoder.encode(`${headerB64}.${payloadB64}`)
  );
  
  if (!valid) throw new Error('Invalid signature');
  
  const payload = JSON.parse(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')));
  
  if (payload.exp && Date.now() >= payload.exp * 1000) {
    throw new Error('Token expired');
  }
  
  return payload;
}

/**
 * RFC 6238 TOTP Implementation using Web Crypto API
 * Uses HMAC-SHA1 for compatibility with standard authenticator apps
 */

// Base32 decode helper for TOTP secrets
function base32Decode(encoded: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleanedInput = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  
  let bits = '';
  for (const char of cleanedInput) {
    const val = alphabet.indexOf(char);
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, (i + 1) * 8), 2);
  }
  
  return bytes;
}

async function generateTOTP(secret: string, counter: number): Promise<string> {
  // Decode base32 secret
  const keyBytes = base32Decode(secret);
  
  // Convert counter to 8-byte big-endian buffer
  const counterBuffer = new ArrayBuffer(8);
  const counterView = new DataView(counterBuffer);
  counterView.setBigUint64(0, BigInt(counter), false); // big-endian
  
  // Import key for HMAC-SHA1
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  
  // Generate HMAC-SHA1
  const signature = await crypto.subtle.sign('HMAC', key, counterBuffer);
  const hmac = new Uint8Array(signature);
  
  // Dynamic truncation per RFC 4226
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = 
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  
  // Generate 6-digit code
  const otp = binary % 1000000;
  return otp.toString().padStart(6, '0');
}

async function verifyTOTP(code: string, secret: string): Promise<boolean> {
  // Get current time step (30 second window per RFC 6238)
  const timeStep = Math.floor(Date.now() / 30000);
  
  // Check current time step and adjacent windows for clock drift tolerance
  for (let i = -1; i <= 1; i++) {
    const expectedCode = await generateTOTP(secret, timeStep + i);
    // Use timing-safe comparison to prevent timing attacks
    if (timingSafeEqual(code, expectedCode)) {
      return true;
    }
  }
  
  return false;
}

// Timing-safe string comparison to prevent timing attacks
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}
