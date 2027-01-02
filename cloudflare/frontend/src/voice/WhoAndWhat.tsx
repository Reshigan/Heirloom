import { useMemo, useState } from 'react';
import { RELATIONS, guessRelation, questionsFor, type RelationId } from '../lib/questions';
import { personOf, setPerson } from '../lib/people';

/**
 * Who you are asking, and a question about them. The questions change with the
 * person: a word like "Mom" or "Opa" says enough, and otherwise the asker is
 * asked once. Used on the home page and on /ask/new, so the first screen is
 * written once: two fields, the page's main button (`children`), then two
 * questions to start from and the way to more.
 */
/** The first screen's headline, the same string on the web and both phones: it breaks after "someone" or after "love", never inside "you love" or "one question." */
export const HEADLINE = 'Ask someone you\u00a0love one\u00a0question.';

export interface Missing { field: 'name' | 'question'; say: string }
/**
 * The main button is never greyed out. Tapped too soon, it puts the cursor in
 * the first empty field and says in words what is missing. Null when nothing is.
 */
export function missing(toName: string, question: string): Missing | null {
  const m: Missing | null = !toName.trim() ? { field: 'name', say: 'Write who you would like to\u00a0ask.' }
    : !question.trim() ? { field: 'question', say: 'Write your question, or tap one of the questions below.' } : null;
  if (m) {
    const id = m.field === 'name' ? 'ask-to' : 'ask-q';
    document.getElementById(id)?.focus();
    // Once the line that says what is missing is on the page, bring it clear of the pinned button (voice.css, scroll-margin-bottom).
    requestAnimationFrame(() => (document.getElementById(id + '-err') ?? document.getElementById(id))?.scrollIntoView({ block: 'nearest' }));
  }
  return m;
}

export function WhoAndWhat({ toName, question, onName, onQuestion, known = [], missing: miss, children }: {
  toName: string; question: string; onName: (v: string) => void; onQuestion: (v: string) => void;
  known?: string[]; missing?: Missing | null;
  /** What sits between the fields and the questions to start from: the main button. */
  children?: React.ReactNode;
}) {
  const [more, setMore] = useState(false);
  const nameError = miss?.field === 'name' && !toName.trim() ? miss.say : null;
  const error = miss?.field === 'question' && !question.trim() ? miss.say : null;
  const [picked, setPicked] = useState<{ name: string; id: RelationId } | null>(null);
  const [changing, setChanging] = useState(false);
  const name = toName.trim();
  const relation = (picked && picked.name === name ? picked.id : null) ?? personOf(name).relation ?? guessRelation(name);
  const starters = useMemo(() => questionsFor(relation), [relation]);
  const asking = name.length > 1 && (!relation || changing);

  return (
    <>
      <div>
        <label htmlFor="ask-to" className="qa-label">Who would you like to ask?</label>
        <input id="ask-to" dir="auto" className="qa-field" placeholder="Their name" autoComplete="off"
          value={toName} maxLength={60} onChange={(e) => onName(e.target.value)}
          aria-invalid={nameError ? 'true' : undefined} aria-describedby={nameError ? 'ask-to-err' : undefined} />
        {nameError && <p id="ask-to-err" role="alert" className="qa-warn" style={{ marginTop: 8 }}>{nameError}</p>}
        {!name && known.length > 0 && (
          <div className="qa-choices" style={{ marginTop: 10 }}>
            {known.map((n) => <button key={n} type="button" dir="auto" className="qa-choice" aria-pressed="false" onClick={() => onName(n)}>{n}</button>)}
          </div>
        )}
      </div>

      {asking ? (
        <fieldset className="qa-choices" style={{ display: 'block' }}>
          <legend className="qa-label" style={{ padding: 0 }}>Who are they to you?</legend>
          <div className="qa-choices">
            {RELATIONS.map((r) => (
              <button key={r.id} type="button" className="qa-choice" aria-pressed={relation === r.id}
                onClick={() => { setPicked({ name, id: r.id }); setPerson(name, { relation: r.id }); setChanging(false); }}>{r.label}</button>
            ))}
          </div>
        </fieldset>
      ) : name.length > 1 && relation ? (
        <p className="qa-quiet" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 14px' }}>
          <span>{RELATIONS.find((r) => r.id === relation)!.label}.</span>
          <button type="button" className="qa-btn plain" style={{ minHeight: 44 }} onClick={() => setChanging(true)}>Change</button>
        </p>
      ) : null}

      <div>
        <label htmlFor="ask-q" className="qa-label">Your question</label>
        <textarea id="ask-q" dir="auto" className="qa-field" style={{ resize: 'vertical' }} rows={2} placeholder="Write it as you would say it"
          value={question} maxLength={300} onChange={(e) => onQuestion(e.target.value)}
          aria-invalid={error ? 'true' : undefined} aria-describedby={error ? 'ask-q-err' : undefined} />
        {error && <p id="ask-q-err" role="alert" className="qa-warn" style={{ marginTop: 8 }}>{error}</p>}
      </div>

      {children}

      {!question && (
        <div role="group" aria-label={name ? `Questions for ${name}` : 'Questions to start with'}>
          {starters.slice(0, more ? 6 : 2).map((q) => <button key={q} type="button" className="qa-line" onClick={() => onQuestion(q)}>{q}</button>)}
          {!more && starters.length > 2 && <button type="button" className="qa-btn plain" onClick={() => setMore(true)}>More questions</button>}
        </div>
      )}
    </>
  );
}
