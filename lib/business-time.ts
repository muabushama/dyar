export const BUSINESS_TZ = 'Africa/Cairo';

export type BusinessWallClock = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
};

export function businessWallClock(date: Date): BusinessWallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const g = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  return {
    year: g('year'),
    month: g('month'),
    day: g('day'),
    hour: g('hour'),
    minute: g('minute'),
  };
}

export function isoToDatetimeLocal(iso: string): string {
  const raw = String(iso || '').trim();
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    return match ? `${match[1]}T${match[2]}` : '';
  }
  const wall = businessWallClock(parsed);
  return `${wall.year}-${wall.month}-${wall.day}T${wall.hour}:${wall.minute}`;
}

export function datetimeLocalToIso(local: string): string {
  const trimmed = String(local || '').trim();
  if (!trimmed) return trimmed;
  if (/Z$/i.test(trimmed) || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    return parsed.toISOString();
  }
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || 0);
  let utc = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 4; i += 1) {
    const shown = isoToDatetimeLocal(new Date(utc).toISOString());
    const [datePart, timePart] = shown.split('T');
    const [sy, sm, sd] = datePart.split('-').map(Number);
    const [sh, smin] = timePart.split(':').map(Number);
    const delta = Date.UTC(year, month - 1, day, hour, minute, 0) - Date.UTC(sy, sm - 1, sd, sh, smin, 0);
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc).toISOString();
}

export function businessDateTimeFormatOptions(): Intl.DateTimeFormatOptions {
  return { timeZone: BUSINESS_TZ };
}

export function cairoBusinessDate(now = new Date()): string {
  const wall = businessWallClock(now);
  return `${wall.year}-${wall.month}-${wall.day}`;
}
