import { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Field, FormError, PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';

export function Contact() {
  usePageMeta('Contact', 'Get in touch with the Heirloom team.');
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState('');
  const submitInProgress = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInProgress.current) return;
    setError('');

    if (!form.name || !form.email || !form.subject || !form.message) {
      setError('Please fill in every field.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError('Please check the email address.');
      return;
    }

    submitInProgress.current = true;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api'}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setIsSubmitted(true);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Could not send. Please try again.');
      }
    } catch {
      setError('Could not send. Please try again.');
    } finally {
      submitInProgress.current = false;
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <PublicPage title="Your message is sent" sub="Thank you. We answer within two business days.">
        <p role="status"><Link className="fa-link" to="/">Back to the start</Link></p>
      </PublicPage>
    );
  }
  const set = (name: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [name]: e.target.value });
  return (
    <PublicPage title="Write to us" sub="We answer within two business days.">
      <form onSubmit={handleSubmit} aria-label="Contact form" noValidate style={{ display: 'grid', gap: 16 }}>
        <Field id="c-name" label="Your name" type="text" autoComplete="name" value={form.name} onChange={set('name')} />
        <Field id="c-email" label="Your email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={form.email} onChange={set('email')} />
        <Field id="c-subject" label="What is it about?" type="text" value={form.subject} onChange={set('subject')} />
        <div>
          <label className="fa-label" htmlFor="c-message">Your message</label>
          <textarea id="c-message" className="fa-input" rows={6} value={form.message} onChange={set('message')} />
        </div>
        <FormError>{error}</FormError>
        <button type="submit" className="fa-btn" disabled={isSubmitting}>{isSubmitting ? 'Sending…' : 'Send'}</button>
      </form>
      <address className="fa-note" style={{ fontStyle: 'normal' }}>Our office: 131 Continental Dr Suite 305, Newark, DE 19713, US</address>
    </PublicPage>
  );
}

export default Contact;
