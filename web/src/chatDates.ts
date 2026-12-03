// Calendar comparisons use the browser timezone, including daylight-saving transitions.
export function chatDay(at: string, now: Date): 'Today' | 'Yesterday' | 'Earlier' {
  const date = new Date(at);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return 'Earlier';
}
