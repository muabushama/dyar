'use client';

import { useEffect, useRef } from 'react';
import { subscribeQueryCache } from '@/lib/query-cache';
import { isHeavyFamily } from './coordinator';
import { subscribeSyncApply } from './coordinator';

export function useResourceSync(
  families: string[],
  options: {
    visible: boolean;
    dirty?: boolean;
    onInvalidate: () => void;
    onConflict?: () => void;
  }
): void {
  const { visible, dirty, onInvalidate, onConflict } = options;
  const stale = useRef(false);
  const generation = useRef(0);
  const familiesRef = useRef(families);
  familiesRef.current = families;

  useEffect(() => {
    const matches = (family: string) =>
      family === '*catchup*' || familiesRef.current.some((item) => family === item || family.startsWith(`${item}/`) || item.startsWith(family));

    const run = (source: string) => {
      if (dirty) {
        stale.current = true;
        onConflict?.();
        return;
      }
      if (!visible) {
        stale.current = true;
        return;
      }
      if (source === 'catchup' && familiesRef.current.every(isHeavyFamily) && !visible) return;
      const token = generation.current + 1;
      generation.current = token;
      stale.current = false;
      const requested = token;
      queueMicrotask(() => {
        if (generation.current !== requested) return;
        onInvalidate();
      });
    };

    const stopApply = subscribeSyncApply((event) => {
      if (event.families.includes('*catchup*') || event.families.some(matches)) run(event.source);
    });
    const stopCache = subscribeQueryCache((event) => {
      if (event.type === 'identity') {
        stale.current = false;
        if (visible && !dirty) onInvalidate();
        return;
      }
      if (matches(event.family)) run('local');
    });
    return () => {
      stopApply();
      stopCache();
    };
  }, [visible, dirty, onInvalidate, onConflict]);

  useEffect(() => {
    if (visible && stale.current && !dirty) {
      stale.current = false;
      onInvalidate();
    }
  }, [visible, dirty, onInvalidate]);
}
