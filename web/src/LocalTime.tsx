import { useEffect, useState } from 'react';

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return now;
}

export function formatLocalTime(at: string) {
  return new Date(at).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
}

export function LocalTime({ at, relative = false }: { at: string; relative?: boolean }) {
  const now = useNow();
  const exact = formatLocalTime(at);
  const elapsed = now.getTime() - Date.parse(at);
  let label = exact;
  if (relative && elapsed >= 0 && elapsed < 86_400_000) {
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    label = elapsed < 60_000 ? formatter.format(0, 'second')
      : elapsed < 3_600_000 ? formatter.format(-Math.floor(elapsed / 60_000), 'minute')
        : formatter.format(-Math.floor(elapsed / 3_600_000), 'hour');
  }
  return <time dateTime={at} title={exact} aria-label={exact}>{label}</time>;
}

export function LocalClock() {
  const now = useNow();
  return <time dateTime={now.toISOString()}>{now.toLocaleString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })}</time>;
}
