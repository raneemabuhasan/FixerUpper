// Request identifiers remain in links and API payloads, but are not conversation copy.
export function residentMessage(text: string): string {
  return text
    .replace(/\(\s*RES-\d+\s*\)/gi, '')
    .replace(/\bRES-\d+\b\s*[:,—–-]?\s*/gi, '')
    .replace(/[ \t]+([,.!?;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .split('\n').map(line => line.trimEnd()).join('\n').trim();
}
