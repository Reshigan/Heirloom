import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { emailVerificationApi } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { FormError, PublicPage } from '../components/PublicPage';
import { ProgressHair } from '../loom/components/ProgressHair';
import { usePageMeta } from '../lib/usePageMeta';

export function VerifyEmail() {
  usePageMeta('Confirm your email', 'Confirm your email address for Heirloom.');
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const { isAuthenticated } = useAuthStore();

  const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'no-token'>('loading');
  const [message, setMessage] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<'idle' | 'success' | 'error'>('idle');

  useEffect(() => {
    if (!token) {
      setStatus('no-token');
      setMessage('No verification token provided.');
      return;
    }

    const controller = new AbortController();

    const verifyEmail = async () => {
      try {
        const response = await emailVerificationApi.verifyEmail(token);
        if (controller.signal.aborted) return;
        if (response.data.success) {
          setStatus('success');
          setMessage('Your email address is confirmed.');
        } else {
          setStatus('error');
          setMessage(response.data.error || 'Verification failed.');
        }
      } catch (error: any) {
        if (controller.signal.aborted) return;
        setStatus('error');
        setMessage(error.response?.data?.error || 'Verification failed. The link may have expired.');
      }
    };

    verifyEmail();
    return () => controller.abort();
  }, [token]);

  const handleResendVerification = async () => {
    if (!isAuthenticated) {
      setResendStatus('error');
      return;
    }
    setIsResending(true);
    setResendStatus('idle');
    try {
      await emailVerificationApi.resendVerification();
      setResendStatus('success');
    } catch (error) {
      console.error('Failed to resend verification email:', error);
      setResendStatus('error');
    } finally {
      setIsResending(false);
    }
  };

  if (status === 'loading') {
    return (
      <PublicPage title="Confirming your email" sub="One moment.">
        <div role="status"><ProgressHair label="Confirming your email" /></div>
      </PublicPage>
    );
  }
  if (status === 'success') {
    return (
      <PublicPage title="Thank you" sub={message}>
        <Link className="fa-btn" to={isAuthenticated ? '/ask' : '/login'}>{isAuthenticated ? 'Go to your people' : 'Sign in'}</Link>
      </PublicPage>
    );
  }
  return (
    <PublicPage
      title={status === 'no-token' ? 'Confirm your email' : 'This link does not work'}
      sub={status === 'no-token' ? 'Please tap the link in the email we sent you.' : message}
    >
      {resendStatus === 'success' ? <p role="status" className="fa-note">Sent. Please check your email.</p> : isAuthenticated ? (
        <>
          <FormError>{resendStatus === 'error' ? 'That did not go through. Please try again.' : null}</FormError>
          <button type="button" className="fa-btn" disabled={isResending} onClick={handleResendVerification}>{isResending ? 'Sending…' : 'Send a new link'}</button>
        </>
      ) : (
        <>
          <p className="fa-note">To get a new link, sign in first.</p>
          <Link className="fa-btn" to="/login?redirect=%2Fverify-email">Sign in</Link>
        </>
      )}
    </PublicPage>
  );
}
