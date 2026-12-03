import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { chartColor } from '../../lib/cojeev/chart-geometry';
import type { ChartPoint, ChartSeries } from '../../lib/cojeev/chart-geometry';

export type { ChartPoint, ChartSeries } from '../../lib/cojeev/chart-geometry';

type ChartPlot = {
  data: ChartPoint[];
  series: ChartSeries[];
  left: number;
  right: number;
  top: number;
  bottom: number;
  active: number | null;
  id: string;
  inspect: (index: number) => void;
};

// A focused frame for Cojeev's Cartesian renderer, using Resolve's typography
// and native figure semantics instead of the registry's full UI framework.
export type ChartFrameProps = {
  data: ChartPoint[];
  series: ChartSeries[];
  caption?: string;
  description?: string;
  yAxisLabel?: string;
  legendLabel?: string;
  domain?: [number, number];
  className?: string;
  interaction?: string;
  children: (plot: ChartPlot) => ReactNode;
};

export function ChartFrame({ data, series, caption, description, yAxisLabel, legendLabel, className, interaction, children }: ChartFrameProps) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const reducedMotion = useReducedMotion();
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(520);

  useEffect(() => {
    if (!plotRef.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(320, entry.contentRect.width)));
    observer.observe(plotRef.current);
    return () => observer.disconnect();
  }, []);

  return <figure ref={ref} className={`resident-chart ${className ?? ''}`} aria-labelledby={`${id}-title`}>
    <figcaption>
      <h3 id={`${id}-title`}>{caption}</h3>
      {description && <p>{description}</p>}
    </figcaption>
    {yAxisLabel && <div className="resident-chart-axis-label">{yAxisLabel}</div>}
    <div ref={plotRef} className="resident-chart-plot">
      <svg width={width} height="350" viewBox={`0 0 ${width} 350`} aria-hidden="true" focusable="false" onPointerLeave={() => setActive(null)}>
        {(inView || reducedMotion) && children({ data, series, left: interaction === 'y' ? 8 : 48, right: width - 16, top: 28, bottom: 280, active, id, inspect: setActive })}
      </svg>
    </div>
    {legendLabel && <div className="resident-chart-legend">
      <span className="resident-chart-key" style={{ background: chartColor(series[0]?.color) }} aria-hidden="true" />
      <span>{legendLabel}</span>
    </div>}
    <table className="chart-accessible-data">
      <caption>{caption} — percentage of renters</caption>
      <thead><tr><th scope="col">Portal priority</th>{series.map(item => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
      <tbody>{data.map(point => <tr key={point.label}>
        <th scope="row">{point.fullLabel ?? point.label}</th>
        {series.map(item => <td key={item.key}>{typeof point[item.key] === 'number' ? `${point[item.key]}%` : 'Not reported'}</td>)}
      </tr>)}</tbody>
    </table>
  </figure>;
}
