import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

// A bounded conversation viewport following the Siteplane example's composition.
export function MessageScroller({ children, busy }: { children: ReactNode; busy: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);

  function updatePosition() {
    const element = viewport.current;
    if (!element) return;
    const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
    following.current = atEnd;
    setAwayFromEnd(!atEnd);
  }

  function scrollToLatest() {
    const element = viewport.current;
    if (!element) return;
    following.current = true;
    element.scrollTop = element.scrollHeight;
    setAwayFromEnd(false);
  }

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (following.current) scrollToLatest();
      else updatePosition();
    });
    if (content.current) observer.observe(content.current);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (following.current) scrollToLatest();
  }, [children, busy]);

  return <div className="conversation-box">
    <div ref={viewport} className="conversation-viewport" role="region" aria-label="Maintenance conversation" tabIndex={0} onScroll={updatePosition}>
      <div ref={content} className="assistant-messages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions text">
        {children}
        {busy && <p className="conversation-thinking" role="status">Assistant is answering…</p>}
      </div>
    </div>
    {awayFromEnd && <button type="button" className="conversation-latest" onClick={scrollToLatest}>
      <span aria-hidden="true">↓</span> Scroll to latest
    </button>}
  </div>;
}
