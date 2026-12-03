export type ChartColor = "pink" | "blue" | "olive" | "yellow" | "ink";
export type ChartSeries = { key: string; label: string; color?: ChartColor };
export type ChartPoint = {
  label: string;
  [key: string]: string | number | null | undefined;
};
export type PlotPoint = { x: number; y: number };
export type Curve = "linear" | "smooth" | "step";
export const chartColors: ChartColor[] = [
  "pink",
  "blue",
  "olive",
  "yellow",
  "ink",
];
export const chartColor = (color: ChartColor | undefined, index = 0) =>
  `var(--v-${color ?? chartColors[index % chartColors.length]})`;
export const finiteValue = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const n = (value: number) =>
  Number((Number.isFinite(value) ? value : 0).toFixed(3));

/** Missing/non-finite observations stay missing; they never become zero in the table. */
export function cleanChartData(data: ChartPoint[], series: ChartSeries[]) {
  return data.map((point) => ({
    label: String(point.label),
    values: series.map((item) => finiteValue(point[item.key])),
  }));
}
export function chartDomain(
  data: ChartPoint[],
  series: ChartSeries[],
  stacked = false,
): [number, number] {
  let low = 0,
    high = 0;
  for (const point of cleanChartData(data, series)) {
    if (stacked) {
      low = Math.min(
        low,
        point.values.reduce<number>(
          (sum, value) => sum + Math.min(0, value ?? 0),
          0,
        ),
      );
      high = Math.max(
        high,
        point.values.reduce<number>(
          (sum, value) => sum + Math.max(0, value ?? 0),
          0,
        ),
      );
    } else
      for (const value of point.values) {
        low = Math.min(low, value ?? 0);
        high = Math.max(high, value ?? 0);
      }
  }
  // A zero-only set still has a stable, finite axis and inspectable observations.
  if (low === high) return [0, 1];
  const padding = (high - low) * 0.08;
  return [low < 0 ? low - padding : 0, high > 0 ? high + padding : 0];
}
export function scaleValue(
  value: number,
  domain: [number, number],
  start: number,
  end: number,
) {
  const span = domain[1] - domain[0];
  return span > 0 && Number.isFinite(span)
    ? start + ((value - domain[0]) / span) * (end - start)
    : start;
}
export function stackChartData(data: ChartPoint[], series: ChartSeries[]) {
  return cleanChartData(data, series).map((point) => {
    let positive = 0,
      negative = 0;
    return point.values.map((value) => {
      if (value === null) return null;
      const start = value >= 0 ? positive : negative;
      const end = start + value;
      if (value >= 0) positive = end;
      else negative = end;
      return { start, end, value };
    });
  });
}
export function linePath(
  points: (PlotPoint | null)[],
  curve: Curve = "linear",
) {
  let previous: PlotPoint | null = null,
    path = "";
  for (const point of points) {
    if (!point) {
      previous = null;
      continue;
    }
    if (!previous) path += `M${n(point.x)},${n(point.y)}`;
    else if (curve === "step") path += `H${n(point.x)}V${n(point.y)}`;
    else if (curve === "smooth") {
      const mid = (previous.x + point.x) / 2;
      path += `C${n(mid)},${n(previous.y)} ${n(mid)},${n(point.y)} ${n(point.x)},${n(point.y)}`;
    } else path += `L${n(point.x)},${n(point.y)}`;
    previous = point;
  }
  return path;
}
export function areaPath(
  top: (PlotPoint | null)[],
  bottom: (PlotPoint | null)[],
  curve: Curve = "linear",
) {
  let path = "",
    start = 0;
  while (start < top.length) {
    while (start < top.length && (!top[start] || !bottom[start])) start++;
    let end = start;
    while (end < top.length && top[end] && bottom[end]) end++;
    if (end > start)
      path +=
        linePath(top.slice(start, end), curve) +
        linePath(bottom.slice(start, end).reverse(), curve).replace(/^M/, "L") +
        "Z";
    start = end + 1;
  }
  return path;
}
