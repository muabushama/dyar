export function matchesTechRecord(
  routeId: string | null | undefined,
  ...ids: Array<string | number | null | undefined>
): boolean {
  if (!routeId) return false;
  const needle = String(routeId);
  return ids.some((id) => id != null && String(id) !== '' && String(id) === needle);
}

/** Inclusive start / exclusive end for a `YYYY-MM` calendar month. */
export function monthBounds(month: string): { from: string; to: string } {
  const start = new Date(`${month}-01T00:00:00`);
  if (Number.isNaN(start.getTime())) {
    const fallback = new Date();
    const value = `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}`;
    return monthBounds(value);
  }
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  const pad = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  return { from: pad(start), to: pad(end) };
}

export function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T00:00:00`);
  date.setMonth(date.getMonth() + delta);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
