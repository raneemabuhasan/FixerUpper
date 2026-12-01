import type { SelfHelpSuggestion } from './assistant.ts';

export function selfHelpKey(guide: SelfHelpSuggestion): string {
  return `${guide.id}:${guide.ticketId ?? 'unlinked'}`;
}

// A request gets its own guide and feedback state, even when another request uses the same tips.
export function mergeSelfHelp(previous: SelfHelpSuggestion[], fresh: SelfHelpSuggestion[]): SelfHelpSuggestion[] {
  const linkedIds = new Set(fresh.filter(g => g.ticketId).map(g => g.id));
  const kept = previous.filter(g => g.ticketId || !linkedIds.has(g.id));
  const merged = new Map(kept.map(g => [selfHelpKey(g), g]));
  for (const guide of fresh) {
    if (!guide.ticketId && [...merged.values()].some(g => g.id === guide.id && g.ticketId)) continue;
    merged.set(selfHelpKey(guide), guide);
  }
  return [...merged.values()];
}
