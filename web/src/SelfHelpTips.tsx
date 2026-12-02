import { useState } from 'react';
import type { SelfHelpRating, SelfHelpSuggestion } from '../../shared/assistant';
import { api } from './api';
import { selfHelpKey } from '../../shared/selfHelp';
import './SelfHelpTips.css';

type GuideState = {
  rated?: Exclude<SelfHelpRating, 'fixed_it'>;
  // idle → confirm (asking before closing a request) → fixed
  fix: 'idle' | 'confirm' | 'fixed';
  closedTicketId?: string;
  error?: string;
};

type Props = {
  residentId: string;
  guides: SelfHelpSuggestion[];
  disabled: boolean;
  onSaved: () => Promise<void>;
  onTurnOff: () => Promise<void>;
};

// "While you wait" tips with feedback buttons. "This fixed it" closes the request the assistant filed for the issue,
// after asking. The request is cancelled as fixed by the resident, so it stays in their history.
export function SelfHelpTips({ residentId, guides, disabled, onSaved, onTurnOff }: Props) {
  const [states, setStates] = useState<Record<string, GuideState>>({});
  const [working, setWorking] = useState(false);
  const [turnOffError, setTurnOffError] = useState('');

  const stateOf = (id: string): GuideState => states[id] ?? { fix: 'idle' };
  const update = (id: string, patch: Partial<GuideState>) =>
    setStates(previous => ({ ...previous, [id]: { ...(previous[id] ?? { fix: 'idle' }), ...patch } }));

  async function rate(guide: SelfHelpSuggestion, rating: Exclude<SelfHelpRating, 'fixed_it'>) {
    setWorking(true);
    try {
      await api.selfHelpFeedback(residentId, { guideId: guide.id, rating });
      update(selfHelpKey(guide), { rated: rating, error: undefined });
    } catch (e) {
      update(selfHelpKey(guide), { error: e instanceof Error ? e.message : 'Could not save your feedback. Please try again.' });
    } finally {
      setWorking(false);
    }
  }

  async function fixed(guide: SelfHelpSuggestion) {
    setWorking(true);
    try {
      const result = await api.selfHelpFeedback(residentId, {
        guideId: guide.id, rating: 'fixed_it', ...(guide.ticketId ? { ticketId: guide.ticketId } : {}),
      });
      update(selfHelpKey(guide), { fix: 'fixed', closedTicketId: result.ticket?.id, error: undefined });
      if (result.ticket) await onSaved();
    } catch (e) {
      update(selfHelpKey(guide), { fix: 'idle', error: e instanceof Error ? e.message : 'Could not update your request. Please try again.' });
    } finally {
      setWorking(false);
    }
  }

  async function turnOff() {
    setWorking(true);
    setTurnOffError('');
    try {
      await onTurnOff();
    } catch (e) {
      setTurnOffError(e instanceof Error ? e.message : 'Could not turn tips off. Please try again.');
      setWorking(false);
    }
  }

  const busy = disabled || working;

  return <section className="assistant-self-help" aria-labelledby="self-help-heading">
    <div className="self-help-heading">
      <h2 id="self-help-heading">While you wait</h2>
      <span className="muted">Optional tips</span>
    </div>
    {guides.map(guide => {
      const key = selfHelpKey(guide);
      const state = stateOf(key);
      return <details key={key} className="self-help-guide">
        <summary>
          <span className="self-help-guide-heading">
            <span className="self-help-guide-title">{guide.title}</span>
            {guide.ticketId && <span className="muted self-help-request">Request {guide.ticketId}</span>}
            <span className="self-help-description">Safe steps you can try while maintenance reviews your request.</span>
          </span>
          <span className="self-help-toggle"><span className="show-tips">Show tips</span><span className="hide-tips">Hide tips</span><span className="self-help-chevron" aria-hidden="true">⌄</span></span>
        </summary>
        <div className="self-help-body">
        <p className="muted self-help-intro">These steps are optional. Maintenance still handles your request.</p>
        <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <div className="self-help-safety"><strong>Stop and tell us if</strong><p>{guide.stopIf}</p></div>

        {state.fix === 'fixed' ? <p role="status" className="self-help-done">
          {state.closedTicketId
            ? `Glad it's fixed! ${state.closedTicketId} is closed and stays in your history as fixed by you.`
            : "Glad the tips helped! Your feedback was saved. No request was closed; if you have an open request, review it under My requests."}
        </p> : <div className="self-help-actions">
          {state.rated
            ? <p role="status" className="muted">Thanks for the feedback.</p>
            : <div className="self-help-rate" role="group" aria-label={`Was "${guide.title}" helpful?`}>
              <span className="muted">Was this helpful?</span>
              <button type="button" className="secondary" disabled={busy} onClick={() => rate(guide, 'helpful')}>Helpful</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => rate(guide, 'not_helpful')}>Not helpful</button>
            </div>}
          <div className="self-help-resolution">
          {state.fix === 'confirm' && guide.ticketId ? <div className="notice">
            <p>Close request <strong>{guide.ticketId}</strong>? It stays in your history as fixed by you, and maintenance won't come out for it.</p>
            <button type="button" disabled={busy} onClick={() => fixed(guide)}>Yes, close it</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => update(key, { fix: 'idle' })}>Keep it open</button>
          </div> : <button type="button" disabled={busy} onClick={() => (guide.ticketId ? update(key, { fix: 'confirm' }) : fixed(guide))}>
            This fixed it
          </button>}
          </div>
        </div>}
        {guide.checkInAt && state.fix !== 'fixed' && <p className="muted self-help-check-in">
          We'll check in on {formatWhen(guide.checkInAt)} to see if this helped.
        </p>}
        {state.error && <p role="alert" className="notice">{state.error}</p>}
        </div>
      </details>;
    })}
    <div className="self-help-footer">
      <ul className="muted self-help-guidance">{[...new Set(guides.flatMap(guide => guide.getHelp))].filter(line => !line.startsWith('Track this request')).map(line => <li key={line}>{line}</li>)}</ul>
      <button type="button" className="link-button" disabled={busy} onClick={turnOff}>Turn off tips</button>
      {turnOffError && <p role="alert" className="notice">{turnOffError}</p>}
    </div>
  </section>;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
