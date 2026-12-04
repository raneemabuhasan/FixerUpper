import { VisitPreferenceCard } from './VisitPreference';
import { LocalTime } from './LocalTime';
import { submissionTime } from './timeFormatting';
import { residentMessage } from './residentMessage';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ResidentChat, AssistantDecision, AssistantInput, AssistantPartial, AssistantTurn, SelfHelpSuggestion } from '../../shared/assistant';
import { api, ApiError } from './api';
import { SelfHelpTips } from './SelfHelpTips';
import { MessageScroller } from './MessageScroller';

interface ChatMessage { role: 'resident' | 'assistant'; text: string; visitTicketIds?: string[] }

// Render the assistant's small plain-text format without accepting HTML.
function ReplyContent({ text }: { text: string }) {
  const blocks = residentMessage(text).split(/\n\s*\n/);
  return <div className="chat-reply-content">{blocks.map((block, index) => {
    const lines = block.split('\n');
    if (lines.every(line => /^[-•]\s+/.test(line))) {
      return <ul key={index}>{lines.map((line, item) => <li key={item}>{line.replace(/^[-•]\s+/, '')}</li>)}</ul>;
    }
    if (lines.length > 1 && lines.slice(1).every(line => /^[-•]\s+/.test(line))) {
      return <div key={index}><p className="chat-reply-heading">{lines[0]}</p><ul>{lines.slice(1).map((line, item) => <li key={item}>{line.replace(/^[-•]\s+/, '')}</li>)}</ul></div>;
    }
    return <p key={index}>{block}</p>;
  })}</div>;
}

type Props = {
  residentId: string;
  initialChat?: ResidentChat | null;
  keepConversationLayout?: boolean;
  fixedHistory?: boolean;
  onNewChat: () => void;
  onConversationChange: (id: string) => void;
  onSaved: () => Promise<void>;
  onBusyChange: (busy: boolean) => void;
  disabled: boolean;
};

export function AssistantChat({ residentId, initialChat, keepConversationLayout = false, fixedHistory = false, onNewChat, onConversationChange, onSaved, onBusyChange, disabled }: Props) {
  const [demo, setDemo] = useState(initialChat?.demo ?? false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(initialChat?.messages ?? []);
  const [visitTickets, setVisitTickets] = useState<AssistantPartial['tickets']>(initialChat?.tickets ?? []);
  const [savedTickets, setSavedTickets] = useState<AssistantPartial['tickets']>([]);
  const [text, setText] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(initialChat?.id);
  const [pending, setPending] = useState<AssistantTurn['proposedDuplicate']>(initialChat?.proposedDuplicate ?? null);
  // A request maintenance reported as fixed that the resident says is not; they can send it back from the chat.
  const [repairCheck, setRepairCheck] = useState<AssistantTurn['repairCheck']>(initialChat?.repairCheck ?? null);
  const [safety, setSafety] = useState<string | null>(initialChat?.safetyNotice ?? null);
  const [outcomes, setOutcomes] = useState<AssistantPartial['toolCalls']>([]);
  const [guides, setGuides] = useState<SelfHelpSuggestion[]>(initialChat?.selfHelp ?? []);
  const [tipsEnabled, setTipsEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState(initialChat?.interrupted ? 'A previous reply was interrupted. Check My requests before sending another message.' : '');
  const [retry, setRetry] = useState<AssistantInput | null>(null);
  const [busy, setBusy] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const conversationLayout = messages.length > 0 || keepConversationLayout;
  useLayoutEffect(() => {
    const field = composer.current;
    if (!field) return;
    field.style.height = 'auto';
    if (conversationLayout) field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  }, [text, conversationLayout]);
  const active = useRef(false);
  const locked = useRef(false);
  const statusVersion = useRef(0);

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

  // A new chat starts without tips.
  useEffect(() => { if (!conversationId) setGuides([]); }, [conversationId]);

  function absorb(partial: Partial<AssistantPartial>) {
    if (partial.conversationId) {
      if (conversationId && partial.conversationId !== conversationId) {
        setMessages([]);
        setVisitTickets([]);
        setSavedTickets([]);
        setSafety(null);
        setPending(null);
        setRepairCheck(null);
        setGuides([]);
      }
      setConversationId(partial.conversationId);
      onConversationChange(partial.conversationId);
    }
    if (partial.tickets?.length) setVisitTickets(previous => {
      const updated = new Map(previous.map(ticket => [ticket.id, ticket]));
      for (const ticket of partial.tickets!) updated.set(ticket.id, ticket);
      return [...updated.values()];
    });
    if (partial.tickets?.length) setSavedTickets(previous => {
      const updated = new Map(previous.map(ticket => [ticket.id, ticket]));
      for (const ticket of partial.tickets!) updated.set(ticket.id, ticket);
      return [...updated.values()];
    });
    if (partial.safetyNotice !== undefined) setSafety(partial.safetyNotice);
    setOutcomes(partial.toolCalls ?? []);
  }

  async function send(input: AssistantInput, isRetry = false) {
    if (locked.current || disabled) return;
    input = { ...input, requestId: input.requestId ?? crypto.randomUUID() };
    locked.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    setRetry(null);
    if (!isRetry) {
      const label = input.text ?? (input.decision?.type === 'confirm_duplicate' ? 'Yes, same issue'
        : input.decision?.type === 'repair_not_fixed' ? 'No, still an issue' : 'No, different issue');
      setMessages(previous => [...previous, { role: 'resident', text: label }]);
      setText('');
    }
    try {
      const result = await api.assistantMessage(residentId, { ...input, conversationId, demo });
      if (!active.current) return;
      // A reset/restart replaces the conversation; do not present the old chat as its context.
      const restarted = conversationId && result.conversationId !== conversationId;
      absorb(result);
      setPending(result.proposedDuplicate);
      setRepairCheck(result.repairCheck ?? null);
      // The server sends the full set of tips for the issue being discussed, so they replace what was shown:
      // tips for an earlier issue in this chat go away once the conversation moves on.
      setGuides(result.selfHelpSuppressed ? [] : result.selfHelp ?? []);
      setMessages(previous => [...(restarted ? [] : previous), { role: 'assistant', text: result.reply.message, visitTicketIds: result.tickets.map(ticket => ticket.id) }]);
      await onSaved();
    } catch (e) {
      if (!active.current) return;
      const partial = e instanceof ApiError ? e.partial : {};
      absorb(partial);
      setError(e instanceof ApiError ? e.message : 'The connection failed before we could confirm the result. Check your requests before submitting again.');
      const saved = (partial.tickets?.length ?? 0) > 0 || (partial.toolCalls ?? []).some(call => call.success && call.name !== 'get_resident_tickets');
      const decisionInvalid = e instanceof ApiError && e.code === 'INVALID_DECISION';
      if (decisionInvalid) { setPending(null); setRepairCheck(null); }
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
    setVisitTickets([]); setSavedTickets([]); setMessages([]); setConversationId(undefined); setPending(null); setRepairCheck(null);
    setSafety(null); setOutcomes([]); setError(''); setRetry(null); setText('');
    checkAvailability();
  }

  const selfHelp = <>
    {!safety && tipsEnabled !== false && guides.length > 0 && <SelfHelpTips key={conversationId ?? 'new'} residentId={residentId}
      guides={guides} disabled={disabled || busy} onSaved={onSaved} onTurnOff={turnTipsOff} />}
    {tipsEnabled === false && <p className="muted self-help-off">
      While-you-wait tips are off. <button type="button" className="link-button" disabled={busy} onClick={turnTipsOn}>Turn them back on</button>
    </p>}
  </>;

  return <section className={`assistant-chat ${conversationLayout ? 'has-messages' : 'is-empty'}`} aria-labelledby="assistant-heading">
    <div className="card-heading">
      <h1 id="assistant-heading">{conversationLayout ? 'Maintenance assistant' : 'What needs attention?'}</h1>
      {conversationLayout && <button type="button" className="chat-new-request" disabled={busy || disabled} onClick={onNewChat}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>New request</button>}
    </div>
    {!demo && available === null && <p role="status">Checking assistant availability…</p>}
    {demo && <div className="notice" role="status"><strong>Demo mode — scripted replies, no AI</strong><p>This demo asks for an issue, then its location. Tickets are really saved for maintenance review. Start a new request for each issue.</p><button disabled={busy} onClick={onNewChat}>Exit demo</button></div>}
    {!demo && available === false && <div className="notice">
      <p>The assistant is unavailable right now. Please try again later. Your request has not been submitted.</p>
      <button type="button" className="secondary" onClick={checkAvailability}>Check again</button>
      <button onClick={() => { startOver(); setDemo(true); }}>Try scripted demo</button>
    </div>}
    <div className={conversationLayout ? 'chat-panel' : undefined}>
    {conversationLayout && !messages.length && <p className="chat-welcome">What needs attention? Describe the issue and where it’s happening.</p>}
    {messages.length > 0 && <MessageScroller key={`${demo}-${conversationId ?? 'new'}`} busy={busy}>
      {messages.map((message, index) => <article key={index} className={`assistant-message ${message.role} ${messages[index - 1]?.role === message.role ? 'grouped' : ''} ${messages[index + 1]?.role === message.role ? 'continues' : ''}`}>
        <strong>{message.role === 'resident' ? 'You' : 'Assistant'}</strong>
        {message.role === 'assistant' ? <ReplyContent text={message.text} /> : <p>{message.text}</p>}
        {message.role === 'assistant' && !safety && visitTickets.filter(ticket => {
          const anchored = messages.findIndex(item => item.role === 'assistant' && item.visitTicketIds?.includes(ticket.id));
          return index === (anchored >= 0 ? anchored : messages.length - 1 - [...messages].reverse().findIndex(item => item.role === 'assistant'));
        }).map(ticket => <VisitPreferenceCard key={ticket.id} inline ticket={ticket} residentId={residentId} disabled={disabled || busy} onSaved={onSaved} />)}
      </article>)}
    {pending && <div className="notice">
      <p>Is this the same issue as <strong>{pending.title}</strong> ({pending.location})?</p>
      <button type="button" disabled={disabled || busy || (!demo && available !== true)} onClick={() => decide('confirm_duplicate')}>Yes, same issue</button>
      <button type="button" className="secondary" disabled={disabled || busy || (!demo && available !== true)} onClick={() => decide('reject_duplicate')}>No, different issue</button>
    </div>}
    {repairCheck && !pending && <div className="notice chat-repair-check">
      <p>Still not fixed? This sends <strong>{repairCheck.title}</strong> ({repairCheck.location}) back to maintenance, the same as on the request page.</p>
      <button type="button" disabled={disabled || busy || (!demo && available !== true)}
        onClick={() => send({ decision: { type: 'repair_not_fixed', ticketId: repairCheck.ticketId } })}>No, still an issue</button>
    </div>}
    {savedTickets.length > 0 && <nav className="chat-saved-requests" aria-label="Saved requests">{savedTickets.map(ticket => <Link className="chat-request-receipt" key={ticket.id} to={`/app/requests/${ticket.id}`}>
      <span className="chat-receipt-label"><span aria-hidden="true">✓</span> Request saved</span>
      <strong>{ticket.title}</strong>
      {submissionTime(ticket) && <span className="chat-receipt-time">Submitted <LocalTime at={submissionTime(ticket)!} relative /></span>}
      <span>View request <span aria-hidden="true">→</span></span>
    </Link>)}</nav>}
    {safety && <div role="alert" className="notice assistant-safety">{safety}</div>}
    {outcomes.some(outcome => !outcome.success) && <details className="assistant-outcomes">
      <summary>Request updates</summary>
      <ul>{outcomes.filter(outcome => !outcome.success).map((outcome, index) => <li key={index}>{outcome.success ? 'Completed: ' : 'Failed: '}{outcome.explanation}</li>)}</ul>
    </details>}
    {error && <div role="alert" className="notice">
      <p>{error}</p>
      {retry && <button type="button" disabled={busy} onClick={() => send({ ...retry, requestId: crypto.randomUUID() }, true)}>Retry message</button>}
      <Link to="/app/requests">View your requests</Link>
    </div>}
    {fixedHistory && selfHelp}
    </MessageScroller>}
    <form className="chat-composer" onSubmit={event => {
      event.preventDefault();
      if ((demo || available === true) && !busy && text.trim() && !pending) send({ text: text.trim() });
    }}>
      <label htmlFor="assistant-message">Message the assistant</label>
      <textarea ref={composer} rows={conversationLayout ? 1 : 2} id="assistant-message" maxLength={2000} value={text} disabled={(!demo && available !== true) || disabled || busy || !!pending} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} onChange={event => setText(event.target.value)} placeholder={messages.length ? 'Add more details…' : 'The bathroom sink is draining slowly…'} />
      <button type="submit" className="chat-send" aria-label={busy ? 'Assistant is answering' : 'Send message'} disabled={(!demo && available !== true) || disabled || busy || !!pending || !text.trim()}><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M4.3977 8.98L19.2337 4.03C19.6883 3.88 20.1207 4.31 19.9691 4.77L15.0229 19.6C14.859 20.09 14.1828 20.14 13.951 19.68L10.8281 13.43C10.7718 13.32 10.6806 13.23 10.5681 13.17L4.3214 10.05C3.8581 9.82 3.9062 9.14 4.3977 8.98Z" /></svg></button>
    </form>
    </div>
    {!fixedHistory && selfHelp}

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
