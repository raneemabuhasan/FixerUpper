import { useEffect, useState } from 'react';
import { formatLocalDate, formatLocalTime, formatRelativeTime } from './timeFormatting';

function useNow(refreshing = true) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!refreshing) return;
    const refresh = () => setNow(new Date());
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshing]);
  return now;
}

export function LocalTime({ at, relative = false }: { at: string; relative?: boolean }) {
  const now = useNow(relative);
  const exact = formatLocalTime(at);
  const label = relative ? formatRelativeTime(at, now) : formatLocalDate(at);
  return <time dateTime={at} title={exact} aria-label={exact}>{label}</time>;
}

export function LocalDate() {
  const now = useNow();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return <time dateTime={day}>{now.toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric',
  })}</time>;
}
