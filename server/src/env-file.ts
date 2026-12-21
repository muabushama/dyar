import { readFile, writeFile } from 'node:fs/promises';

export async function upsertEnvFile(filePath: string, updates: Record<string, string>): Promise<void> {
  let text = '';
  try {
    text = await readFile(filePath, 'utf8');
  } catch {
    text = '';
  }
  const lines = text.split(/\r?\n/);
  const seen = new Set<string>();
  const next = lines.map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (!match) return line;
    const key = match[1];
    if (updates[key] === undefined) return line;
    seen.add(key);
    return `${key}=${updates[key]}`;
  });
  for (const [key, value] of Object.entries(updates)) {
    if (!seen.has(key)) next.push(`${key}=${value}`);
  }
  const body = next.filter((line, index, arr) => !(line === '' && arr[index - 1] === '')).join('\n');
  await writeFile(filePath, body.endsWith('\n') ? body : `${body}\n`, 'utf8');
}

export async function removeEnvKeys(filePath: string, keys: string[]): Promise<void> {
  let text = '';
  try {
    text = await readFile(filePath, 'utf8');
  } catch {
    return;
  }
  const drop = new Set(keys);
  const body = text
    .split(/\r?\n/)
    .filter((line) => {
      const match = line.match(/^([A-Z0-9_]+)=/);
      return !match || !drop.has(match[1]);
    })
    .join('\n');
  await writeFile(filePath, body.endsWith('\n') ? body : `${body}\n`, 'utf8');
}
