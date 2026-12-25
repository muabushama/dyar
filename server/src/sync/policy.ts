export type RemoteSyncMode = 'off' | 'poll' | 'sse';

export function remoteSyncMode(): RemoteSyncMode {
  const raw = String(process.env.DYAR_REMOTE_SYNC || process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC || 'off')
    .trim()
    .toLowerCase();
  if (raw === 'sse' || raw === 'poll') return raw;
  return 'off';
}
