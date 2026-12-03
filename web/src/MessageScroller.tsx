import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

// Follow replies only while the reader is near the end of the active scroll area.
export function MessageScroller({ children, busy }: { children: ReactNode; busy: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const panel = container.current;
    const fixed = !!panel?.closest('.chat-history-fixed');
    const update = () => {
      if (fixed && panel) {
        following.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 160;
      } else if (end.current) following.current = end.current.getBoundingClientRect().bottom <= window.innerHeight + 160;
    };
    const target = fixed && panel ? panel : window;
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, []);

  useLayoutEffect(() => {
    if (!following.current) return;
    const panel = container.current;
    if (panel?.closest('.chat-history-fixed')) panel.scrollTop = panel.scrollHeight;
    else end.current?.scrollIntoView({ block: 'nearest' });
  }, [children, busy]);

  return <div ref={container} className="assistant-messages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions text">
    {children}
    {busy && <p className="conversation-thinking" role="status">Assistant is answering…</p>}
    <div ref={end} className="conversation-end" aria-hidden="true" />
  </div>;
}
