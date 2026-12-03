import { residentMessage } from './residentMessage';
import { LocalTime } from './LocalTime';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReportingConversation } from '../../shared/types';
import { api } from './api';

export function ReportingHistory({ residentId, ticketId, children }: { residentId: string; ticketId: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const historyId = useId();
  const [chats, setChats] = useState<ReportingConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setChats([]);
    api.reportingHistory(residentId, ticketId)
      .then(result => { if (active) setChats(result); })
      .catch(() => { if (active) setError('The reporting conversation could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [residentId, ticketId, attempt]);

  return <>
    <h3 className="report-details-heading">
      <button type="button" className="report-details-toggle" aria-expanded={expanded} aria-controls={historyId} onClick={() => setExpanded(value => !value)}>
        Report details<span className="reporting-disclosure-arrow" aria-hidden="true">›</span>
      </button>
    </h3>
    {children}
    <div id={historyId} className="reporting-history-body" hidden={!expanded}>
      {loading ? <p role="status" className="muted">Loading conversation…</p>
        : error ? <div role="alert"><p>{error}</p><button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
          : chats.length === 0 ? <p className="muted">No saved reporting conversation is available for this request. Its saved report is shown above.</p>
            : <>
              <p className="muted">Read-only history. A conversation may cover more than one request. Current status and actions are shown above.</p>
              {chats.map((chat, index) => <section className="reporting-conversation" key={chat.id} aria-label={`Reporting conversation ${index + 1}`}>
                <h4>Reported <LocalTime at={chat.createdAt} /></h4>
                <ol>{chat.messages.map((message, messageIndex) => <li key={messageIndex} className={`reporting-message ${message.role}`}>
                  <div><strong>{message.role === 'resident' ? 'You' : 'Assistant'}</strong><LocalTime at={message.at} /></div>
                  <p>{message.role === 'assistant' ? residentMessage(message.text) : message.text}</p>
                </li>)}</ol>
              </section>)}
            </>}
    </div>
  </>;
}
