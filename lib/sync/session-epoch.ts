let epoch = 0;

export function bumpSyncEpoch(): number {
  epoch += 1;
  return epoch;
}

export function getSyncEpoch(): number {
  return epoch;
}
