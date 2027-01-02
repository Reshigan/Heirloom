import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../stores/authStore';
import { Field, FormError, PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';
import api from '../services/api';

// ── Types ─────────────────────────────────────────────────────────────────────
interface VoucherInfo {
  code: string;
  tier: string;
  billingCycle: string;
  durationMonths: number;
  recipientName?: string;
  recipientMessage?: string;
  fromName?: string;
  expiresAt: string;
}

// ── GiftRedeem ────────────────────────────────────────────────────────────────
export function GiftRedeem() {
  usePageMeta('Open your gift', 'Open a Heirloom gift with its code.');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthStore();

  const [code, setCode] = useState(searchParams.get('code') || '');
  const [voucherInfo, setVoucherInfo] = useState<VoucherInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState(false);

  useEffect(() => {
    const codeFromUrl = searchParams.get('code');
    if (!codeFromUrl) return;
    const controller = new AbortController();
    setCode(codeFromUrl);
    validateCode(codeFromUrl, controller.signal);
    return () => controller.abort();
  }, [searchParams]);

  const validateCode = async (voucherCode: string, signal?: AbortSignal) => {
    if (!voucherCode || voucherCode.length < 10) return;
    setIsValidating(true);
    setError(null);
    setVoucherInfo(null);
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api'}/gift-vouchers/validate/${voucherCode.toUpperCase()}`,
        { signal },
      );
      const data = await res.json();
      if (!signal?.aborted) {
        if (data.valid) {
          setVoucherInfo(data.voucher);
        } else {
          setError(data.error || 'We do not know that code. Please check it.');
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError('The code could not be checked. Please try again.');
      }
    } finally {
      if (!signal?.aborted) setIsValidating(false);
    }
  };

  const handleRedeem = async () => {
    if (!isAuthenticated) {
      const redirectPath = encodeURIComponent(`/gift/redeem?code=${code}`);
      navigate(`/login?redirect=${redirectPath}`);
      return;
    }
    setIsRedeeming(true);
    setError(null);
    try {
      // Use the axios api instance so the auth interceptor handles token
      // refresh automatically — raw fetch bypasses the 401→refresh→retry logic.
      const res = await api.post('/gift-vouchers/redeem', { code: code.toUpperCase() });
      const data = res.data;
      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ['subscription'] });
        queryClient.invalidateQueries({ queryKey: ['limits'] });
        setRedeemSuccess(true);
      } else {
        setError(data.error || 'The gift could not be opened. Please try again.');
      }
    } catch {
      setError('The gift could not be opened. Please try again.');
    } finally {
      setIsRedeeming(false);
    }
  };

  const formatTier = (tier: string) =>
    tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase();

  const months = (n: number) => `${n} month${n > 1 ? 's' : ''}`;
  const here = encodeURIComponent(`/gift/redeem?code=${code}`);

  if (redeemSuccess) {
    return (
      <PublicPage title="Your gift is open" sub={`Your ${formatTier(voucherInfo?.tier || '')} plan is active${voucherInfo?.durationMonths ? ` for ${months(voucherInfo.durationMonths)}` : ''}.`}>
        <button type="button" className="fa-btn" onClick={() => navigate('/ask')}>Go to your people</button>
      </PublicPage>
    );
  }
  return (
    <PublicPage title={voucherInfo?.recipientName ? `A gift for ${voucherInfo.recipientName}` : 'Open your gift'}>
      <form onSubmit={(e) => { e.preventDefault(); void validateCode(code); }} noValidate style={{ display: 'grid', gap: 16 }}>
        <Field
          id="g-code" label="The code on your gift" type="text" autoComplete="off" spellCheck={false} autoCapitalize="characters" placeholder="HRLM-XXXX-XXXX-XXXX"
          value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(null); setVoucherInfo(null); }} onBlur={() => validateCode(code)}
        />
        <FormError>{error}</FormError>
        {!voucherInfo ? <button type="submit" className="fa-btn" disabled={isValidating || code.length < 10}>{isValidating ? 'Checking…' : 'Check the code'}</button> : null}
      </form>
      {voucherInfo ? (
        <>
          {voucherInfo.fromName ? <p style={{ margin: 0 }}>From <bdi>{voucherInfo.fromName}</bdi></p> : null}
          {voucherInfo.recipientMessage ? <p dir="auto" style={{ margin: 0 }}>“{voucherInfo.recipientMessage}”</p> : null}
          <p className="fa-note">The {formatTier(voucherInfo.tier)} plan for {months(voucherInfo.durationMonths)}. Open it before {new Date(voucherInfo.expiresAt).toLocaleDateString()}.</p>
          {isAuthenticated ? (
            <button type="button" className="fa-btn" onClick={handleRedeem} disabled={isRedeeming}>{isRedeeming ? 'Opening…' : 'Open the gift'}</button>
          ) : (
            <>
              <Link className="fa-btn" to={`/signup?redirect=${here}`}>Create an account to open it</Link>
              <Link className="fa-link" to={`/login?redirect=${here}`}>I have an account already</Link>
            </>
          )}
        </>
      ) : null}
    </PublicPage>
  );
}

export default GiftRedeem;
