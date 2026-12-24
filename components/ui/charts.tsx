'use client';

export function BarChart({
  items,
  empty,
}: {
  items: Array<{ label: string; value: number }>;
  empty: string;
}) {
  if (!items.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="flex flex-col gap-2">
      {items.map((item) => (
        <div key={item.label} className="grid grid-cols-[8rem_minmax(0,1fr)_3rem] items-center gap-2">
          <span className="truncate font-body text-body-sm text-on-surface-variant">{item.label}</span>
          <div className="h-2 rounded-full bg-surface-container-high">
            <div className="h-2 rounded-full bg-accent" style={{ width: `${Math.round((item.value / max) * 100)}%` }} />
          </div>
          <span className="font-label text-label-sm tabular-nums text-primary">{item.value}</span>
        </div>
      ))}
    </div>
  );
}

export function LineChart({
  points,
  empty,
}: {
  points: Array<{ label: string; value: number }>;
  empty: string;
}) {
  if (!points.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const max = Math.max(...points.map((item) => item.value), 1);
  const width = 320;
  const height = 120;
  const step = points.length === 1 ? width : width / (points.length - 1);
  const path = points
    .map((item, index) => {
      const x = index * step;
      const y = height - (item.value / max) * (height - 8) - 4;
      return `${index === 0 ? 'M' : 'L'}${x},${y}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-32 w-full text-accent" role="img">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function FunnelChart({
  steps,
  empty,
}: {
  steps: Array<{ label: string; value: number }>;
  empty: string;
}) {
  if (!steps.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const max = Math.max(...steps.map((item) => item.value), 1);
  return (
    <div className="flex flex-col gap-2">
      {steps.map((step) => (
        <div key={step.label} className="flex flex-col items-center gap-1">
          <div
            className="rounded bg-primary px-3 py-2 text-center font-label text-label-sm text-on-primary"
            style={{ width: `${Math.max(28, Math.round((step.value / max) * 100))}%` }}
          >
            {step.label}: {step.value}
          </div>
        </div>
      ))}
    </div>
  );
}
