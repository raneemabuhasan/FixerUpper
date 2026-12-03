export const bounded = (value: number, min: number, max: number, fallback: number) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
export const graphemes = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), item => item.segment);
export function caretFrame(from: string, to: string, progress: number) {
  const p = bounded(progress, 0, 1, 1), chars = graphemes(to);
  if (p < .25) return { text: from, phase: "holding", cover: 0 };
  if (p < .42) return { text: from, phase: "covering", cover: (p - .25) / .17 };
  if (p < .55) return { text: "", phase: "collapsing", cover: 1 - (p - .42) / .13 };
  return { text: chars.slice(0, Math.ceil(chars.length * Math.pow((p - .55) / .45, .7))).join(""), phase: p === 1 ? "complete" : "typing", cover: 0 };
}
