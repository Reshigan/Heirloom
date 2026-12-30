import { useMemo, useState } from 'react';
import { RELATIONS, guessRelation, questionsFor, type RelationId } from '../lib/questions';
import { personOf, setPerson } from '../lib/people';

/**
 * Who you are asking, and a question about them. The questions change with the
 * person: a word like "Mom" or "Opa" says enough, and otherwise the asker is
 * asked once. Used on the home page and on /ask/new.
 */
export function WhoAndWhat({ toName, question, onName, onQuestion, known = [], error }: {
  toName: string; question: string; onName: (v: string) => void; onQuestion: (v: string) => void;
  known?: string[]; error?: string | null;
}) {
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
        <input id="ask-to" dir="auto" className="qa-field" placeholder="Their name, or what you call them" autoComplete="off"
          value={toName} maxLength={60} onChange={(e) => onName(e.target.value)} />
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
        {!question && (
          <div role="group" aria-label={name ? `Questions for ${name}` : 'Questions to start with'} style={{ marginTop: 6 }}>
            {starters.slice(0, 4).map((q) => <button key={q} type="button" className="qa-line" onClick={() => onQuestion(q)}>{q}</button>)}
          </div>
        )}
      </div>
    </>
  );
}
