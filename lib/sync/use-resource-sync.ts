'use client';

import { useEffect, useRef } from 'react';
import { isHeavyFamily, subscribeSyncApply } from './coordinator';

export function decideSyncInvalidate(input: { dirty?: boolean; visible: boolean }): 'conflict' | 'defer' | 'reload' {
  if (input.dirty) return 'conflict';
  if (!input.visible) return 'defer';
  return 'reload';
}

export function useResourceSync(
  families: string[],
  options: {
    visible: boolean;
    dirty?: boolean;
    onInvalidate: (input: { fresh: boolean }) => void;
    onConflict?: () => void;
  }
): void {
  const { visible, dirty, onInvalidate, onConflict } = options;
  const stale = useRef(false);
  const generation = useRef(0);
  const familiesRef = useRef(families);
  const conflictOnce = useRef(false);

  useEffect(() => {
    familiesRef.current = families;
  }, [families]);

  useEffect(() => {
    const matches = (family: string) =>
      family === '*catchup*' ||
      familiesRef.current.some((item) => family === item || family.startsWith(`${item}/`) || item.startsWith(family));

    const run = (fresh: boolean) => {
      const decision = decideSyncInvalidate({ dirty, visible });
      if (decision === 'conflict') {
        stale.current = true;
        if (!conflictOnce.current) {
          conflictOnce.current = true;
          onConflict?.();
        }
        return;
      }
      conflictOnce.current = false;
      if (decision === 'defer') {
        stale.current = true;
        return;
      }
      if (familiesRef.current.every(isHeavyFamily) && !visible) return;
      const token = generation.current + 1;
      generation.current = token;
      stale.current = false;
      queueMicrotask(() => {
        if (generation.current !== token) return;
        onInvalidate({ fresh });
      });
    };

    return subscribeSyncApply((event) => {
      if (event.families.includes('*catchup*') || event.families.some(matches)) run(event.fresh);
    });
  }, [visible, dirty, onInvalidate, onConflict]);

  useEffect(() => {
    if (visible && stale.current && !dirty) {
      stale.current = false;
      queueMicrotask(() => onInvalidate({ fresh: true }));
    }
  }, [visible, dirty, onInvalidate]);
}
