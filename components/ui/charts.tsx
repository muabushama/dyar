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
    <div className="flex flex-col gap-3">
      {items.map((item, index) => (
        <div key={`${item.label}-${index}`} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3rem] items-center gap-2">
          <span className="truncate font-body text-body-sm text-on-surface-variant">{item.label}</span>
          <div className="h-2.5 overflow-hidden rounded-full bg-surface-container-high">
            <div
              className="h-2.5 rounded-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${Math.round((item.value / max) * 100)}%` }}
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
}: {
  points: Array<{ label: string; value: number }>;
  empty: string;
}) {
  if (!points.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const max = Math.max(...points.map((item) => item.value), 1);
  const width = 360;
  const height = 160;
  const pad = 16;
  const step = points.length === 1 ? 0 : (width - pad * 2) / (points.length - 1);
  const coords = points.map((item, index) => {
    const x = pad + index * step;
    const y = height - pad - (item.value / max) * (height - pad * 2);
    return { ...item, x, y };
  });
  const path = coords.map((item, index) => `${index === 0 ? 'M' : 'L'}${item.x},${item.y}`).join(' ');
  const area = `${path} L${coords[coords.length - 1].x},${height - pad} L${coords[0].x},${height - pad} Z`;
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full text-primary" role="img">
        <path d={area} fill="currentColor" opacity="0.12" />
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" />
        {coords.map((item) => (
          <circle key={`${item.label}-${item.x}`} cx={item.x} cy={item.y} r="3" fill="currentColor" />
        ))}
      </svg>
      <div className="flex justify-between gap-2 overflow-x-auto">
        {points.map((item, index) => (
          <span key={`${item.label}-${index}`} className="shrink-0 font-label text-label-sm text-on-surface-variant">
            {item.label}
          </span>
        ))}
      </div>
    </div>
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
      {steps.map((step, index) => (
        <div key={`${step.label}-${index}`} className="flex flex-col items-center gap-1">
          <div
            className="rounded-md px-3 py-2 text-center font-label text-label-sm text-on-primary"
            style={{
              width: `${Math.max(36, Math.round((step.value / max) * 100))}%`,
              background: index === steps.length - 1 ? 'var(--color-success)' : 'var(--color-primary)',
            }}
          >
            {step.label}: <span className="tabular-nums" dir="ltr">{step.value}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function DonutChart({
  items,
  empty,
}: {
  items: Array<{ label: string; value: number }>;
  empty: string;
}) {
  if (!items.length) return <p className="font-body text-body-sm text-on-surface-variant">{empty}</p>;
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  const colors = ['#C8102E', '#175CD3', '#067647', '#B54708', '#667085', '#7A5AF8'];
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
              key={`${item.label}-${index}`}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={colors[index % colors.length]}
              strokeWidth="16"
              strokeDasharray={dash}
              strokeDashoffset={-current}
              transform="rotate(-90 60 60)"
            />
          );
        })}
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {items.map((item, index) => (
          <div key={`${item.label}-${index}`} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-body text-body-sm text-on-surface">
              <span className="h-2 w-2 rounded-full" style={{ background: colors[index % colors.length] }} />
              {item.label}
            </span>
            <span className="font-label text-label-sm tabular-nums" dir="ltr">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
