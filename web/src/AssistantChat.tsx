import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AssistantDecision, AssistantInput, AssistantPartial, AssistantTurn, SelfHelpSuggestion } from '../../shared/assistant';
import { api, ApiError } from './api';
import { SelfHelpTips } from './SelfHelpTips';

interface ChatMessage { role: 'resident' | 'assistant'; text: string }

type Props = { residentId: string; onSaved: () => Promise<void>; onBusyChange: (busy: boolean) => void; disabled: boolean };

export function AssistantChat({ residentId, onSaved, onBusyChange, disabled }: Props) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [conversationId, setConversationId] = useState<string>();
  const [pending, setPending] = useState<AssistantTurn['proposedDuplicate']>(null);
  const [safety, setSafety] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<AssistantPartial['toolCalls']>([]);
  const [guides, setGuides] = useState<SelfHelpSuggestion[]>([]);
  const [tipsEnabled, setTipsEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<AssistantInput | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const locked = useRef(false);
  const statusVersion = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  async function checkAvailability() {
    const version = ++statusVersion.current;
    try {
      const status = await api.assistantStatus();
      if (active.current && version === statusVersion.current) setAvailable(status.available);
    } catch {
      if (active.current && version === statusVersion.current) setAvailable(false);
    }
  }

  useEffect(() => {
    active.current = true;
    checkAvailability();
    setTipsEnabled(null);
    api.selfHelpPreference(residentId)
      .then(preference => { if (active.current) setTipsEnabled(preference.enabled); })
      .catch(() => { if (active.current) setTipsEnabled(true); });
    return () => { active.current = false; ++statusVersion.current; onBusyChange(false); };
  }, [residentId]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, error, safety]);

  // A new chat starts without tips.
  useEffect(() => { if (!conversationId) setGuides([]); }, [conversationId]);

  function absorb(partial: Partial<AssistantPartial>) {
    if (partial.conversationId) {
      if (conversationId && partial.conversationId !== conversationId) {
        setMessages([]);
        setPending(null);
        setGuides([]);
      }
      setConversationId(partial.conversationId);
    }
    if (partial.safetyNotice !== undefined) setSafety(partial.safetyNotice);
    setOutcomes(partial.toolCalls ?? []);
  }

  async function send(input: AssistantInput, isRetry = false) {
    if (locked.current || disabled) return;
    locked.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setRetry(null);
    if (!isRetry) {
      const label = input.text ?? (input.decision?.type === 'confirm_duplicate' ? 'Yes, same issue' : 'No, different issue');
      setMessages(previous => [...previous, { role: 'resident', text: label }]);
      setText('');
    }
    try {
      const result = await api.assistantMessage(residentId, { ...input, conversationId });
      if (!active.current) return;
      // A reset/restart replaces the conversation; do not present the old chat as its context.
      const restarted = conversationId && result.conversationId !== conversationId;
      absorb(result);
      setPending(result.proposedDuplicate);
      // Each guide shows once per chat; a replaced conversation starts with none. A guide first shown while the
      // assistant was still asking picks up the request filed for it later, so "This fixed it" can close it.
      const fresh = result.selfHelp ?? [];
      setGuides(previous => {
        const kept = (restarted ? [] : previous).map(guide => {
          const update = fresh.find(f => f.id === guide.id);
          return update?.ticketId && !guide.ticketId ? { ...guide, ticketId: update.ticketId, checkInAt: update.checkInAt } : guide;
        });
        return [...kept, ...fresh.filter(guide => !kept.some(g => g.id === guide.id))];
      });
      setMessages(previous => [...(restarted ? [] : previous), { role: 'assistant', text: result.reply.message }]);
      await onSaved();
    } catch (e) {
      if (!active.current) return;
      const partial = e instanceof ApiError ? e.partial : {};
      absorb(partial);
      setError(e instanceof ApiError ? e.message : 'The connection failed before we could confirm the result. Check your requests before submitting again.');
      const saved = (partial.tickets?.length ?? 0) > 0;
      const decisionInvalid = e instanceof ApiError && e.code === 'INVALID_DECISION';
      if (decisionInvalid) setPending(null);
      // The server needs a known conversation to deduplicate retries after a lost response.
      // Saved partial work is never automatically replayed.
      if (!saved && !decisionInvalid && partial.conversationId) setRetry(input);
      if (saved) setError('Your request changes were saved, but the assistant could not finish its reply. Check your requests before submitting again.');
      await onSaved();
    } finally {
      locked.current = false;
      if (active.current) {
        setBusy(false);
        onBusyChange(false);
      }
    }
  }

  function startOver() {
    if (busy) return;
    setMessages([]); setConversationId(undefined); setPending(null);
    setSafety(null); setOutcomes([]); setError(''); setRetry(null); setText('');
    checkAvailability();
  }

  return <section className="card assistant-chat" aria-labelledby="assistant-heading">
    <div className="card-heading">
      <h2 id="assistant-heading">Maintenance assistant</h2>
      {messages.length > 0 && <button type="button" className="secondary" disabled={busy} onClick={startOver}>New chat</button>}
    </div>
    <p className="muted">Describe the issue in your own words. Repair confirmation stays on your request.</p>
    {available === null && <p role="status">Checking assistant availability…</p>}
    {available === false && <div className="notice">
      <p>The assistant is unavailable. You can still report an issue with the form below.</p>
      <button type="button" className="secondary" onClick={checkAvailability}>Check again</button>
    </div>}
    <div className="assistant-messages" role="log" aria-label="Maintenance conversation" aria-live="polite" aria-relevant="additions text">
      {messages.map((message, index) => <article key={index} className={`assistant-message ${message.role}`}>
        <strong>{message.role === 'resident' ? 'You' : 'Assistant'}</strong>
        <p>{message.text}</p>
      </article>)}
      <div ref={end} />
    </div>
    {safety && <div role="alert" className="notice assistant-safety">{safety}</div>}
    {!safety && tipsEnabled !== false && guides.length > 0 && <SelfHelpTips key={conversationId ?? 'new'} residentId={residentId}
      guides={guides} disabled={disabled || busy} onSaved={onSaved} onTurnOff={turnTipsOff} />}
    {tipsEnabled === false && <p className="muted self-help-off">
      While-you-wait tips are off. <button type="button" className="link-button" disabled={busy} onClick={turnTipsOn}>Turn them back on</button>
    </p>}
    {outcomes.length > 0 && <details className="assistant-outcomes">
      <summary>Request updates</summary>
      <ul>{outcomes.map((outcome, index) => <li key={index}>{outcome.success ? 'Completed: ' : 'Failed: '}{outcome.explanation}</li>)}</ul>
    </details>}
    {error && <div role="alert" className="notice">
      <p>{error}</p>
      {retry && <button type="button" disabled={busy} onClick={() => send(retry, true)}>Retry message</button>}
      <Link to="/app/requests">View your requests</Link>
    </div>}
    {pending && <div className="notice">
      <p>Is this the same issue as <strong>{pending.ticketId}: {pending.title}</strong> ({pending.location})?</p>
      <button type="button" disabled={disabled || busy || available !== true} onClick={() => decide('confirm_duplicate')}>Yes, same issue</button>
      <button type="button" className="secondary" disabled={disabled || busy || available !== true} onClick={() => decide('reject_duplicate')}>No, different issue</button>
    </div>}
    {available === true && <form onSubmit={event => {
      event.preventDefault();
      if (text.trim() && !pending) send({ text: text.trim() });
    }}>
      <label htmlFor="assistant-message">Message the assistant</label>
      <textarea id="assistant-message" maxLength={2000} value={text} disabled={disabled || busy || !!pending} onChange={event => setText(event.target.value)} placeholder="The bathroom sink is draining slowly…" />
      <button type="submit" disabled={disabled || busy || !!pending || !text.trim()}>{busy ? 'Assistant is answering…' : 'Send message'}</button>
    </form>}
  </section>;

  async function turnTipsOff() {
    await api.setSelfHelpPreference(residentId, false);
    if (active.current) setTipsEnabled(false);
  }

  async function turnTipsOn() {
    try {
      await api.setSelfHelpPreference(residentId, true);
      if (active.current) setTipsEnabled(true);
    } catch {
      if (active.current) setError('Could not turn tips back on. Please try again.');
    }
  }

  function decide(type: AssistantDecision['type']) {
    if (pending) send({ decision: { type, ticketId: pending.ticketId } });
  }
}
