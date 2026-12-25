const registrations = new Map<symbol, string[]>();

export function registerVisibleFamilies(families: string[]): () => void {
  const key = Symbol('visible-families');
  registrations.set(key, families.filter(Boolean));
  return () => {
    registrations.delete(key);
  };
}

export function visibleFamiliesSnapshot(): string[] {
  const out = new Set<string>();
  for (const list of registrations.values()) {
    for (const family of list) out.add(family);
  }
  return [...out];
}
