import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { ResidentChat } from '../../shared/assistant';
import { api } from './api';
import { AssistantChat } from './AssistantChat';

type Props = { residentId: string; onSaved: () => Promise<void>; onBusyChange: (busy: boolean) => void; disabled: boolean };

export function ChatWorkspace({ residentId, onSaved, onBusyChange, disabled }: Props) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('chat');
  const [fixedHistory, setFixedHistory] = useState(!!selectedId && selectedId !== 'new');
  const [initialChat, setInitialChat] = useState<ResidentChat | null>(null);
  const [loading, setLoading] = useState(!!selectedId && selectedId !== 'new');
  const [error, setError] = useState('');
  const [session, setSession] = useState(0);
  const [reload, setReload] = useState(0);
  const currentId = useRef<string | null>(null);
  const version = useRef(0);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; ++version.current; };
  }, [residentId]);

  useEffect(() => {
    if (selectedId === currentId.current && !location.state?.reopenChat || selectedId === 'new' && currentId.current === null) return;
    const requestVersion = ++version.current;
    if (!selectedId || selectedId === 'new') {
      currentId.current = null;
      setFixedHistory(false);
      setInitialChat(null); setError(''); setLoading(false); setSession(value => value + 1);
      return;
    }
    setFixedHistory(true);
    setLoading(true); setError('');
    api.chat(residentId, selectedId).then(chat => {
      if (!active.current || requestVersion !== version.current) return;
      currentId.current = chat.id;
      setInitialChat(chat);
      setSession(value => value + 1);
    }).catch(e => {
      if (active.current && requestVersion === version.current) setError(e instanceof Error ? e.message : 'Could not open this chat.');
    }).finally(() => {
      if (active.current && requestVersion === version.current) setLoading(false);
    });
    return () => { ++version.current; };
  }, [residentId, selectedId, reload, location.key]);

  function newChat() {
    if (disabled) return;
    const keepLayout = !!currentId.current || selectedId === 'new';
    ++version.current;
    currentId.current = null;
    setFixedHistory(false);
    setInitialChat(null); setError(''); setLoading(false); setSession(value => value + 1);
    setParams(keepLayout ? { chat: 'new' } : {});
  }

  return <div className={`chat-workspace${fixedHistory ? ' chat-history-fixed' : ''}`}>
    <div className="chat-workspace-conversation">
      {loading ? <p role="status">Opening conversation…</p> : error ? <div role="alert" className="notice"><p>{error}</p><button type="button" onClick={() => { currentId.current = null; setReload(value => value + 1); }}>Try again</button><button type="button" className="secondary" onClick={newChat}>New request</button></div>
        : <AssistantChat key={session} residentId={residentId} initialChat={initialChat} fixedHistory={fixedHistory} keepConversationLayout={selectedId === 'new'} disabled={disabled} onBusyChange={onBusyChange} onNewChat={newChat}
          onConversationChange={id => { currentId.current = id; setParams({ chat: id }, { replace: true }); }}
          onSaved={onSaved} />}
    </div>
  </div>;
}
