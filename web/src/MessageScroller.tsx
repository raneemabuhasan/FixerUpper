import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

// The conversation grows with the page, following replies only while near the end.
export function MessageScroller({ children, busy }: { children: ReactNode; busy: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const update = () => {
      if (end.current) following.current = end.current.getBoundingClientRect().bottom <= window.innerHeight + 160;
    };
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  useLayoutEffect(() => {
    if (following.current) end.current?.scrollIntoView({ block: 'nearest' });
  }, [children, busy]);

  return <div className="assistant-messages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions text">
    {children}
    {busy && <p className="conversation-thinking" role="status">Assistant is answering…</p>}
    <div ref={end} className="conversation-end" aria-hidden="true" />
  </div>;
}
