'use client';

import { useId, useState } from 'react';

export type ChartItem = { id?: string; label: string; value: number; color?: string };

const COLORS = [
  'var(--dyar-chart-1)',
  'var(--dyar-chart-2)',
  'var(--dyar-chart-3)',
  'var(--dyar-chart-4)',
  'var(--dyar-chart-5)',
  'var(--dyar-chart-6)',
];
const GRID = 'var(--dyar-outline-variant)';
const AXIS = 'var(--dyar-on-surface-variant)';
const PLOT_FILL = 'var(--dyar-surface)';

function rowKey(prefix: string, index: number) {
  return `${prefix}-${index}`;
}

function formatTick(value: number) {
  if (Math.abs(value) >= 1000) return `${Math.round(value / 100) / 10}k`;
  return String(value);
}

export function BarChart({
  items,
  empty,
}: {
  items: ChartItem[];
  empty: string;
}) {
  if (!items.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="flex flex-col gap-3">
      {items.map((item, index) => (
        <div key={rowKey('bar', index)} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3rem] items-center gap-2">
          <span className="truncate font-label text-label-sm text-on-surface">{item.label}</span>
          <div className="h-2 overflow-hidden rounded-full bg-surface-container">
            <div
              className="h-2 rounded-full transition-[width] duration-300 ease-out"
              style={{
                width: `${Math.round((item.value / max) * 100)}%`,
                background: item.color || COLORS[index % COLORS.length],
              }}
              title={`${item.label}: ${item.value}`}
            />
          </div>
          <span className="font-label text-label-sm tabular-nums text-on-surface" dir="ltr">
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function LineChart({
  points,
  empty,
  secondary,
}: {
  points: ChartItem[];
  empty: string;
  secondary?: ChartItem[];
}) {
  const gid = useId();
  const [hover, setHover] = useState<number | null>(null);
  if (!points.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const values = [...points.map((item) => item.value), ...(secondary || []).map((item) => item.value)];
  const max = Math.max(...values, 1);
  const width = 560;
  const height = 220;
  const pad = { l: 36, r: 12, t: 16, b: 28 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const step = points.length === 1 ? 0 : innerW / (points.length - 1);
  const coords = points.map((item, index) => ({
    ...item,
    x: pad.l + index * step,
    y: pad.t + innerH - (item.value / max) * innerH,
  }));
  const path = coords.map((item, index) => `${index === 0 ? 'M' : 'L'}${item.x},${item.y}`).join(' ');
  const area = `${path} L${coords[coords.length - 1].x},${pad.t + innerH} L${coords[0].x},${pad.t + innerH} Z`;
  const secondaryCoords = (secondary || []).slice(0, points.length).map((item, index) => ({
    ...item,
    x: pad.l + index * step,
    y: pad.t + innerH - (item.value / max) * innerH,
  }));
  const secondaryPath = secondaryCoords.length
    ? secondaryCoords.map((item, index) => `${index === 0 ? 'M' : 'L'}${item.x},${item.y}`).join(' ')
    : '';
  const ticks = [0, 0.5, 1].map((part) => Math.round(max * part));
  const active = hover == null ? null : coords[hover];
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full" role="img">
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--dyar-chart-1)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--dyar-chart-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((tick, index) => {
          const y = pad.t + innerH - (tick / max) * innerH;
          return (
            <g key={rowKey('tick', index)}>
              <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} stroke={GRID} strokeDasharray="4 4" />
              <text x={pad.l - 8} y={y + 4} textAnchor="end" fill={AXIS} fontSize="11" fontFamily="Inter">
                {formatTick(tick)}
              </text>
            </g>
          );
        })}
        <path d={area} fill={`url(#${gid})`} />
        <path d={path} fill="none" stroke="var(--dyar-chart-1)" strokeWidth="2.5" />
        {secondaryPath ? <path d={secondaryPath} fill="none" stroke="var(--dyar-chart-3)" strokeWidth="2.5" /> : null}
        {coords.map((item, index) => (
          <circle
            key={rowKey('pt', index)}
            cx={item.x}
            cy={item.y}
            r={hover === index ? 5 : 3.5}
            fill={PLOT_FILL}
            stroke="var(--dyar-chart-1)"
            strokeWidth="2"
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${item.label}: ${item.value}`}</title>
          </circle>
        ))}
        {secondaryCoords.map((item, index) => (
          <circle key={rowKey('spt', index)} cx={item.x} cy={item.y} r={3} fill={PLOT_FILL} stroke="var(--dyar-chart-3)" strokeWidth="2">
            <title>{`${item.label}: ${item.value}`}</title>
          </circle>
        ))}
        {points.length === 1 ? (
          <text x={coords[0].x} y={coords[0].y - 10} textAnchor="middle" fill={AXIS} fontSize="11">
            {points[0].value}
          </text>
        ) : null}
        {active ? (
          <g>
            <line x1={active.x} x2={active.x} y1={pad.t} y2={pad.t + innerH} stroke={GRID} />
          </g>
        ) : null}
      </svg>
      <div className="flex justify-between gap-2 overflow-x-auto">
        {points.map((item, index) => (
          <span key={rowKey('xl', index)} className="shrink-0 font-label text-label-sm text-on-surface-variant">
            {item.label}
          </span>
        ))}
      </div>
      {active ? (
        <p className="font-label text-label-sm text-on-surface">
          {active.label}: <span className="tabular-nums" dir="ltr">{active.value}</span>
          {hover != null && secondaryCoords[hover] ? (
            <>
              {' · '}
              <span className="tabular-nums" dir="ltr">{secondaryCoords[hover].value}</span>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export function FunnelChart({
  steps,
  empty,
  denominator,
}: {
  steps: ChartItem[];
  empty: string;
  denominator?: number;
}) {
  if (!steps.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const order = ['new', 'visit', 'drawings', 'negotiation', 'contracted', 'lost'];
  const ordered = [...steps].sort((a, b) => {
    const ai = order.indexOf(String(a.id));
    const bi = order.indexOf(String(b.id));
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const cohort = denominator && denominator > 0 ? denominator : ordered.reduce((sum, step) => sum + (step.value || 0), 0);
  const first = cohort;
  const colors = COLORS;
  return (
    <div className="flex flex-col gap-4">
      {ordered.map((step, index) => {
        const pct = first ? Math.round((step.value / first) * 1000) / 10 : 0;
        const last = index === ordered.length - 1;
        return (
        <div key={rowKey('funnel', index)} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className={`font-label text-label-sm ${last ? 'font-semibold text-on-surface' : 'text-on-surface'}`}>{step.label}</span>
            <span className={`font-label text-label-sm tabular-nums ${last ? 'font-semibold text-success' : 'text-on-surface-variant'}`} dir="ltr">
              {step.value} ({pct}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-surface-container">
            <div
              className="h-2 rounded-full"
              style={{
                width: `${Math.max(6, Math.min(100, pct || 0))}%`,
                background: step.color || colors[index % colors.length],
              }}
            />
          </div>
        </div>
        );
      })}
    </div>
  );
}

export function DonutChart({
  items,
  empty,
  centerLabel,
}: {
  items: ChartItem[];
  empty: string;
  centerLabel?: string;
}) {
  if (!items.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  const radius = 42;
  const circ = 2 * Math.PI * radius;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 120 120" className="h-32 w-32" role="img">
        {items.map((item, index) => {
          const length = (item.value / total) * circ;
          const dash = `${length} ${circ - length}`;
          const current = items.slice(0, index).reduce((sum, row) => sum + (row.value / total) * circ, 0);
          return (
            <circle
              key={rowKey('donut', index)}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={item.color || COLORS[index % COLORS.length]}
              strokeWidth="20"
              strokeDasharray={dash}
              strokeDashoffset={-current}
              transform="rotate(-90 60 60)"
            >
              <title>{`${item.label}: ${item.value}`}</title>
            </circle>
          );
        })}
        {centerLabel ? (
          <text x="60" y="64" textAnchor="middle" fill="var(--dyar-on-surface)" fontSize="18" fontFamily="Inter" fontWeight="600">
            {centerLabel}
          </text>
        ) : null}
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {items.map((item, index) => (
          <div key={rowKey('legend', index)} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-body text-body-sm text-on-surface">
              <span className="h-2 w-2 rounded-full" style={{ background: item.color || COLORS[index % COLORS.length] }} />
              {item.label}
            </span>
            <span className="font-label text-label-sm tabular-nums" dir="ltr">
              {item.value}
              {total ? ` · ${Math.round((item.value / total) * 100)}%` : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GroupedBarChart({
  categories,
  series,
  empty,
}: {
  categories: string[];
  series: Array<{ label: string; color: string; values: number[] }>;
  empty: string;
}) {
  if (!categories.length || !series.length) {
    return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  }
  const max = Math.max(...series.flatMap((item) => item.values), 1);
  const width = 560;
  const height = 220;
  const pad = { l: 36, r: 12, t: 16, b: 28 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const groupW = innerW / categories.length;
  const barW = Math.min(18, (groupW - 16) / series.length);
  const ticks = [0, 0.5, 1].map((part) => Math.round(max * part));
  return (
    <div className="flex flex-col gap-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full" role="img">
        {ticks.map((tick, index) => {
          const y = pad.t + innerH - (tick / max) * innerH;
          return (
            <g key={rowKey('gt', index)}>
              <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} stroke={GRID} strokeDasharray="4 4" />
              <text x={pad.l - 8} y={y + 4} textAnchor="end" fill={AXIS} fontSize="11" fontFamily="Inter">
                {formatTick(tick)}
              </text>
            </g>
          );
        })}
        {categories.map((category, cIndex) =>
          series.map((item, sIndex) => {
            const value = item.values[cIndex] || 0;
            const h = (value / max) * innerH;
            const x = pad.l + cIndex * groupW + 8 + sIndex * (barW + 4);
            const y = pad.t + innerH - h;
            return (
              <rect key={rowKey(`gb-${cIndex}`, sIndex)} x={x} y={y} width={barW} height={h} rx="3" fill={item.color}>
                <title>{`${item.label} · ${category}: ${value}`}</title>
              </rect>
            );
          })
        )}
        {categories.map((category, index) => (
          <text
            key={rowKey('gc', index)}
            x={pad.l + index * groupW + groupW / 2}
            y={height - 8}
            textAnchor="middle"
            fill={AXIS}
            fontSize="11"
          >
            {category}
          </text>
        ))}
      </svg>
      <div className="flex flex-wrap gap-3">
        {series.map((item, index) => (
          <span key={rowKey('gs', index)} className="inline-flex items-center gap-2 font-label text-label-sm">
            <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function StackedCompare({
  items,
  empty,
  leftLabel,
  rightLabel,
}: {
  items: Array<{ id?: string; label: string; left: number; right: number }>;
  empty: string;
  leftLabel: string;
  rightLabel: string;
}) {
  if (!items.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  return (
    <div className="grid gap-6 md:grid-cols-3">
      {items.map((item, index) => {
        const total = item.left + item.right || 1;
        return (
          <div key={rowKey('stack', index)} className="flex flex-col gap-2">
            <p className="font-label text-label-sm text-on-surface">{item.label}</p>
            <div className="flex h-3 overflow-hidden rounded-full bg-surface-container">
              <div className="h-3 bg-success" style={{ width: `${(item.left / total) * 100}%` }} />
              <div className="h-3 bg-info" style={{ width: `${(item.right / total) * 100}%` }} />
            </div>
            <p className="font-caption text-[12px] text-on-surface-variant">
              {leftLabel} <span className="tabular-nums" dir="ltr">{item.left}</span>
              {' · '}
              {rightLabel} <span className="tabular-nums" dir="ltr">{item.right}</span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
