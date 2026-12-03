import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Ticket } from '../../shared/types';
import { api } from './api';
import { LocalTime } from './LocalTime';
import './RepairRating.css';

const LABELS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
const FEEDBACK_MAX = 1000;

export function Stars({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' }) {
  return <span className={`rating-stars rating-stars-${size}`} role="img" aria-label={`${value} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map(n => <span key={n} aria-hidden="true" className={n <= value ? 'on' : ''}>★</span>)}
  </span>;
}

// Dev 3: once a resident confirms a repair worked, they can rate it 1 to 5 stars and leave written feedback.
// The rating goes to the maintenance team; the resident can change it later.
export function RepairRating({ ticket, residentId, disabled, onSaved }: {
  ticket: Ticket;
  residentId: string;
  disabled: boolean;
  onSaved: () => Promise<void> | void;
}) {
  const rating = ticket.rating ?? null;
  const [editing, setEditing] = useState(false);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState(false);

  function startEditing() {
    setStars(rating?.stars ?? 0);
    setFeedback(rating?.feedback ?? '');
    setError('');
    setThanks(false);
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stars || saving) return;
    setSaving(true);
    setError('');
    try {
      const text = feedback.trim();
      await api.rate(ticket.id, residentId, text ? { stars, feedback: text } : { stars });
      await onSaved();
      setEditing(false);
      setThanks(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your rating. Please retry.');
    } finally {
      setSaving(false);
    }
  }

  if (rating && !editing) return <section className="request-detail-section repair-rating" aria-labelledby="repair-rating-title">
    <div className="repair-rating-heading">
      <h3 id="repair-rating-title">Your rating</h3>
      <button type="button" className="secondary" disabled={disabled} onClick={startEditing}>Edit rating</button>
    </div>
    {thanks && <p className="repair-rating-thanks" role="status">Thanks! Your feedback was sent to the maintenance team.</p>}
    <div className="repair-rating-summary">
      <Stars value={rating.stars} />
      <strong>{LABELS[rating.stars]}</strong>
      <span className="muted">Rated <LocalTime at={rating.ratedAt} /></span>
    </div>
    {rating.feedback && <blockquote className="repair-rating-feedback">{rating.feedback}</blockquote>}
  </section>;

  const shown = hover || stars;
  return <section className="request-detail-section repair-rating" aria-labelledby="repair-rating-title">
    <h3 id="repair-rating-title">{rating ? 'Edit your rating' : 'Rate this repair'}</h3>
    <p className="muted">How did maintenance do? Your rating and feedback go to the maintenance team.</p>
    <form onSubmit={submit}>
      <fieldset className="repair-rating-stars" onMouseLeave={() => setHover(0)}>
        <legend className="visually-hidden">Star rating</legend>
        {[1, 2, 3, 4, 5].map(n => <label key={n} className={n <= shown ? 'on' : ''} onMouseEnter={() => setHover(n)}>
          <input type="radio" name={`rating-${ticket.id}`} value={n} checked={stars === n} disabled={disabled || saving}
            onChange={() => setStars(n)} />
          <span aria-hidden="true">★</span>
          <span className="visually-hidden">{n} star{n === 1 ? '' : 's'}, {LABELS[n]}</span>
        </label>)}
        <span className="repair-rating-label" aria-hidden="true">{shown ? LABELS[shown] : 'Choose a rating'}</span>
      </fieldset>
      <label className="repair-rating-text"><span>Feedback <span className="muted">(optional)</span></span>
        <textarea value={feedback} maxLength={FEEDBACK_MAX} disabled={disabled || saving} onChange={e => setFeedback(e.target.value)}
          placeholder="What went well, or what could be better?" />
      </label>
      <p className="repair-rating-count muted" aria-live="polite">{feedback.length}/{FEEDBACK_MAX}</p>
      {error && <p role="alert" className="repair-rating-error">{error}</p>}
      <div className="repair-rating-buttons">
        {rating && <button type="button" className="secondary" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>}
        <button type="submit" disabled={disabled || saving || !stars}>{saving ? 'Saving…' : rating ? 'Save changes' : 'Submit rating'}</button>
      </div>
    </form>
  </section>;
}
