import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { billingApi } from '../services/api';
import { ClothShell } from '../loom/components/ClothShell';
import { Breadcrumbs } from '../loom/components/Breadcrumbs';
import { CosmicHeader, SectionLabel, WaxSeal } from '../loom/cosmic/CosmicUI';
import { planLabel, isPaidTier, isFounderTier, isFreeTier, isDeepTier, PLAN_LIMITS, PLAN_PRICE } from '../lib/plans';

const ROW: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: 20,
  padding: '14px 0',
  borderBottom: '1px solid var(--rule)',
  flexWrap: 'wrap',
};

const LABEL: React.CSSProperties = {
  fontFamily: 'var(--serif)',
  fontSize: 16,
  fontWeight: 400,
  color: 'var(--bone)',
  lineHeight: 1.4,
};

const VALUE_STATIC: React.CSSProperties = {
  fontFamily: 'var(--mono)',
  fontSize: 12,
  letterSpacing: '0.14em',
  color: 'var(--bone-dim)',
  whiteSpace: 'nowrap',
  textAlign: 'right',
};

const ACTION: React.CSSProperties = {
  fontFamily: 'var(--serif-display)',
  fontStyle: 'italic',
  fontWeight: 360,
  fontSize: 17,
  color: 'var(--gold-text)',
  background: 'transparent',
  border: 0,
  padding: '12px 0',
  minHeight: 44,
  display: 'inline-flex',
  alignItems: 'center',
  cursor: 'pointer',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};

const ACTION_QUIET: React.CSSProperties = {
  ...ACTION,
  color: 'var(--bone-dim)',
};

const NOTE: React.CSSProperties = {
  fontFamily: 'var(--serif)',
  fontSize: 14,
  lineHeight: 1.7,
  color: 'var(--bone-dim)',
  fontWeight: 400,
  margin: '4px 0 0',
};

export function Billing() {
  const [billingError, setBillingError] = useState<string | null>(null);

  const { data: subscription, isError: subscriptionError } = useQuery({
    queryKey: ['subscription'],
    queryFn: () => billingApi.getSubscription().then((r) => r.data),
  });

  const portal = useMutation({
    mutationFn: () => billingApi.portal().then((r) => r.data),
    onSuccess: (data: any) => { if (data?.url) window.location.href = data.url; },
    onError: (err: any) => setBillingError(err?.response?.data?.error ?? 'could not open billing portal'),
  });

  // A new account still starts with a 30-day trial row on the server. Nothing can follow it now
  // that plans are not sold, so it is shown as what it is to the member: free.
  const currentTier = (subscription?.status === 'TRIALING' ? 'STARTER' : subscription?.tier ?? 'STARTER') as string;
  const renews = subscription?.currentPeriodEnd ?? null;
  const priceLabel = isFounderTier(currentTier)
    ? 'lifetime'
    : isDeepTier(currentTier)
    ? PLAN_PRICE.DEEP.monthly
    : isFreeTier(currentTier)
    ? 'free'
    : PLAN_PRICE.FAMILY.monthly;
  const isFounder = isFounderTier(currentTier);
  const counterText = isFounder
    ? 'founder · once · lifetime'
    : isDeepTier(currentTier)
    ? `deep · ${PLAN_PRICE.DEEP.monthly}/mo`
    : currentTier === 'FAMILY'
    ? `family · ${PLAN_PRICE.FAMILY.monthly}/mo`
    : 'free';

  const dateLabel = renews ? 'next charge' : 'status';
  const dateValue = renews
    ? new Date(renews).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : 'active';

  const limits = PLAN_LIMITS[currentTier?.toUpperCase()] ?? PLAN_LIMITS['STARTER'];

  return (
    <ClothShell
      topbarLeft={<Breadcrumbs trail={[{ label: 'heirloom', to: '/loom' }, { label: 'billing' }]} />}
    >
      <style>{`
        .billing-action:focus-visible { outline: 2px solid var(--warm); outline-offset: 2px; }
      `}</style>
      <div style={{ maxWidth: '46rem', margin: '0 auto', padding: 'var(--page-pad-top) var(--page-pad-x) var(--page-clear)' }}>

        {subscriptionError && (
          <p style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--copper-label)', letterSpacing: '0.16em', textTransform: 'uppercase', margin: '0 0 16px' }}>
            could not load subscription — try refreshing
          </p>
        )}
        {billingError && (
          <p style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--copper-label)', letterSpacing: '0.16em', textTransform: 'uppercase', margin: '0 0 16px' }}>
            {billingError}
          </p>
        )}

        <CosmicHeader
          eyebrow={counterText}
          title="Billing"
        />

        {/* ── Your plan ─────────────────────────────── */}
        <SectionLabel>your plan</SectionLabel>
        <div>
          <div style={ROW}>
            <span style={LABEL}>
              {planLabel(currentTier)}
            </span>
            <span style={VALUE_STATIC}>
              {priceLabel}{(currentTier === 'FAMILY' || currentTier === 'DEEP') ? ' / mo' : ''}
            </span>
          </div>
          <div style={ROW}>
            <span style={LABEL}>{dateLabel}</span>
            <span style={VALUE_STATIC}>{dateValue}</span>
          </div>

          {/* Plans are no longer sold: a member can see what they have, change it down, or cancel. */}
          {isPaidTier(currentTier) && (
            <div style={ROW}>
              <span style={LABEL}>change plan</span>
              <button type="button" className="billing-action" onClick={() => portal.mutate()} disabled={portal.isPending} style={{ ...ACTION_QUIET, ...(portal.isPending ? { opacity: 0.5, cursor: 'default' } : null) }}>
                {portal.isPending ? 'opening…' : 'downgrade'}
              </button>
            </div>
          )}
        </div>

        {/* ── What's included ───────────────────────── */}
        {isFreeTier(currentTier) && (
          <p style={NOTE}>
            Nothing here renews, and there is nothing to pay for asking or answering. The one thing Heirloom sells is{' '}
            <Link to="/book-of-answers" style={{ color: 'var(--bone)', textDecoration: 'underline' }}>the printed book</Link>.
          </p>
        )}

        <SectionLabel>what's included</SectionLabel>
        <div>
          {limits.map(([n, u]) => (
            <div key={n} style={ROW}>
              <span style={LABEL}>{n}</span>
              <span style={VALUE_STATIC}>{u}</span>
            </div>
          ))}
        </div>

        {/* ── Payment method ────────────────────────── */}
        <SectionLabel>payment method</SectionLabel>
        <div>
          <div style={ROW}>
            <span style={{ ...LABEL, fontFamily: 'var(--mono)', fontSize: 14, letterSpacing: '0.14em', color: 'var(--bone-dim)' }}>
              card stored with Stripe
            </span>
            <span style={VALUE_STATIC}>managed via stripe</span>
          </div>
          <div style={ROW}>
            <span style={LABEL}>card on file</span>
            <button type="button" className="billing-action" onClick={() => portal.mutate()} disabled={portal.isPending} style={{ ...ACTION, ...(portal.isPending ? { opacity: 0.5, cursor: 'default' } : null) }}>
              {portal.isPending ? 'opening…' : 'replace card'}
            </button>
          </div>
        </div>

        {/* ── Invoices ──────────────────────────────── */}
        <SectionLabel>invoices</SectionLabel>
        <div>
          <div style={ROW}>
            <span style={LABEL}>Receipts and full invoice history live in the Stripe portal.</span>
            <button type="button" className="billing-action" onClick={() => portal.mutate()} disabled={portal.isPending} style={{ ...ACTION, ...(portal.isPending ? { opacity: 0.5, cursor: 'default' } : null) }}>
              {portal.isPending ? 'opening…' : 'open portal'}
            </button>
          </div>
        </div>

        {/* ── Continuity pledge ─────────────────────── */}
        <SectionLabel>continuity pledge</SectionLabel>
        <p style={{ ...NOTE, fontStyle: 'italic' }}>
          If Heirloom ends, our bylaws commit the archive to a named successor non-profit and the export tooling is open-sourced on day one. The family export is always free.
        </p>
        <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--copper-label)', letterSpacing: '0.16em', textTransform: 'uppercase', marginTop: 12 }}>
          pledge no. 0001
        </div>

        {/* ── Ending the subscription ───────────────── */}
        <SectionLabel>ending the subscription</SectionLabel>
        <p style={NOTE}>
          Your Deep is never deleted. It freezes in place and is downloadable for life.
        </p>
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--rule)', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="billing-action" onClick={() => portal.mutate()} disabled={portal.isPending} style={{ ...ACTION_QUIET, ...(portal.isPending ? { opacity: 0.5, cursor: 'default' } : null) }}>
            {portal.isPending ? 'opening…' : 'cancel · gentle exit →'}
          </button>
        </div>

        <div style={{ marginTop: 64 }}>
          <WaxSeal />
        </div>
      </div>
    </ClothShell>
  );
}
