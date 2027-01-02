import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { legacyContactsApi } from '../services/api';
import { ProgressHair } from '../loom/components/ProgressHair';

/**
 * LegacyRecipientPicker — pick which legacy contacts inherit this entry.
 *
 * A legacy contact only ever sees an entry that is explicitly left to them
 * (the inheritance read paths are scoped through the *_legacy_recipients
 * junction tables). This is the one surface that lets an author make that
 * bequest while composing — letters, memories, and voice all reuse it.
 *
 * Selection is a controlled string[] of legacy_contact ids. Serif labels,
 * hairline rules, no icons.
 */

const LABEL = 'var(--serif)';

export interface LegacyContact {
  id: string;
  name: string;
  email?: string;
  relationship?: string;
  verified?: boolean;
}

function normalizeContacts(data: any): LegacyContact[] {
  if (Array.isArray(data)) return data as LegacyContact[];
  if (Array.isArray(data?.contacts)) return data.contacts as LegacyContact[];
  if (Array.isArray(data?.legacyContacts)) return data.legacyContacts as LegacyContact[];
  return [];
}

export default function LegacyRecipientPicker({
  selectedIds,
  onChange,
  label = 'Also leave to',
}: {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  label?: string;
}) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['legacy-contacts'],
    queryFn: () => legacyContactsApi.getAll().then((r) => normalizeContacts(r.data)),
    staleTime: 5 * 60 * 1000,
  });

  const contacts = useMemo(() => data ?? [], [data]);

  const labelEl = (
    <span
      aria-hidden
      style={{
        display: 'block',
        fontFamily: LABEL,
        fontSize: 15,
        color: 'var(--bone-dim)',
        marginBottom: 12,
      }}
    >
      {label}
    </span>
  );

  // Keep the affordance present while contacts load — a hairline, not a void.
  if (isLoading) {
    return (
      <div style={{ marginBottom: 28 }}>
        {labelEl}
        <ProgressHair width={180} />
      </div>
    );
  }

  // On error keep the control present with a reason and a way to retry.
  if (isError) {
    return (
      <div style={{ marginBottom: 28 }}>
        {labelEl}
        <p
          style={{
            fontFamily: LABEL,
            fontSize: 15,
            color: 'var(--bone-dim)',
            margin: 0,
            lineHeight: 1.7,
          }}
        >
          couldn't load contacts —{' '}
          <button
            type="button"
            onClick={() => refetch()}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              fontFamily: LABEL,
              fontSize: 15,
              color: 'var(--bone)',
              textDecoration: 'underline',
            }}
          >
            Retry
          </button>
        </p>
      </div>
    );
  }

  // No contacts yet — a quiet pointer to where they're created, nothing more.
  if (contacts.length === 0) {
    return (
      <div style={{ marginBottom: 28 }}>
        {labelEl}
        <p
          style={{
            fontFamily: LABEL,
            fontSize: 15,
            color: 'var(--bone-dim)',
            margin: 0,
            lineHeight: 1.7,
          }}
        >
          No legacy contacts yet.{' '}
          <Link to="/settings" style={{ color: 'var(--bone)', textDecoration: 'underline' }}>
            Name one in Settings
          </Link>{' '}
          to leave entries for when you're gone.
        </p>
      </div>
    );
  }

  const toggle = (id: string) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  return (
    <div style={{ marginBottom: 28 }}>
      {labelEl}
      <div role="group" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {contacts.map((c) => {
          const on = selectedIds.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              aria-pressed={on}
              style={{
                display: 'inline-flex',
                alignItems: 'baseline',
                gap: 8,
                padding: '7px 14px',
                background: 'transparent',
                border: `1px solid ${on ? 'var(--warm)' : 'var(--rule)'}`,
                borderLeftWidth: on ? 3 : 1,
                color: on ? 'var(--bone)' : 'var(--bone-dim)',
                fontWeight: on ? 600 : 400,
                cursor: 'pointer',
                fontFamily: LABEL,
                fontSize: 16,
                transition: 'color 180ms var(--ease), border-color 180ms var(--ease)',
              }}
            >
              <span>{c.name}</span>
              {c.relationship && (
                <span style={{ fontSize: 15, color: 'var(--bone-dim)' }}>
                  {c.relationship}
                </span>
              )}
              {c.verified === false && (
                <span style={{ fontSize: 15, color: 'var(--bone)' }}>
                  unverified
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
