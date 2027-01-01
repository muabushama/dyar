'use client';

import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Award, Check, HeartHandshake, Lightbulb, ShieldCheck, Target } from 'lucide-react';
import Image from 'next/image';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { Button } from '@/components/ui';
import { DYAR_LOGO_URL } from '@/lib/dyar-data';
import type { CoreValueItem, CoreValuesPayload } from '@/lib/core-values';
import type { Lang } from '@/lib/dyar-types';
import './core-values-screen.css';

const ICONS = {
  passion: Award,
  creativity: Lightbulb,
  customer: HeartHandshake,
  ownership: Target,
  integrity: ShieldCheck,
} as const;

function iconFor(key: string) {
  return ICONS[key as keyof typeof ICONS] || Award;
}

export function CoreValuesScreen({
  lang,
  payload,
  busy,
  error,
  onToggleLang,
  onLogout,
  onAcknowledge,
}: {
  lang: Lang;
  payload: CoreValuesPayload;
  busy: boolean;
  error: string | null;
  onToggleLang: () => void;
  onLogout: () => Promise<void>;
  onAcknowledge: (keys: string[]) => Promise<void>;
}) {
  const reduceMotion = useReducedMotion();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [donePulse, setDonePulse] = useState(false);
  const items = payload.items;
  const doneCount = items.filter((item) => checked[item.key]).length;
  const complete = doneCount === items.length && items.length === 5;

  const progressLabel = useMemo(
    () => (lang === 'ar' ? `${doneCount} من ${items.length}` : `${doneCount}/${items.length}`),
    [doneCount, items.length, lang]
  );

  const toggle = (item: CoreValueItem) => {
    setChecked((current) => {
      const next = { ...current, [item.key]: !current[item.key] };
      const nextCount = items.filter((row) => next[row.key]).length;
      if (nextCount === items.length) setDonePulse(true);
      return next;
    });
  };

  return (
    <div className="core-values-screen" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <header className="core-values-toolbar">
        <ThemeSwitcher lang={lang} compact />
        <Button variant="ghost" size="sm" onClick={onToggleLang}>
          {lang === 'ar' ? 'EN' : 'عربي'}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void onLogout()}>
          {lang === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
        </Button>
      </header>

      <main className="core-values-main">
        <div className="core-values-brand">
          <Image
            src={DYAR_LOGO_URL}
            alt="DYAR — Designed for Luxury"
            width={220}
            height={88}
            priority
            unoptimized
            className="core-values-logo"
          />
          <p className="core-values-tagline">{lang === 'ar' ? 'صُمم للفخامة' : 'Designed for Luxury'}</p>
        </div>

        <h1 className="core-values-title">{lang === 'ar' ? 'قيمنا الأساسية' : 'Our Core Values'}</h1>
        <p className="core-values-lead">
          {lang === 'ar'
            ? 'أكّد كل قيمة للمتابعة. هذا الإقرار مطلوب يومياً لكل الموظفين.'
            : 'Acknowledge each value to continue. This confirmation is required daily for every employee.'}
        </p>

        <div className="core-values-progress" role="status" aria-live="polite">
          <div className="core-values-progress-track" aria-hidden="true">
            <motion.div
              className="core-values-progress-fill"
              initial={false}
              animate={{ width: `${(doneCount / Math.max(items.length, 1)) * 100}%` }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 28 }}
            />
          </div>
          <span className="core-values-progress-label" dir="ltr">
            {progressLabel}
          </span>
        </div>

        <ol className="core-values-list">
          {items.map((item, index) => {
            const Icon = iconFor(item.key);
            const on = Boolean(checked[item.key]);
            const number = String(item.index).padStart(2, '0');
            return (
              <motion.li
                key={item.key}
                className={`core-values-card${on ? ' is-checked' : ''}`}
                initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reduceMotion ? { duration: 0 } : { delay: 0.08 * index, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              >
                <button
                  type="button"
                  className="core-values-card-btn"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(item)}
                >
                  <span className="core-values-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="core-values-copy">
                    <span className="core-values-card-title">{lang === 'ar' ? item.arTitle : item.enTitle}</span>
                    <span className="core-values-card-sub">{lang === 'ar' ? item.arSubtitle : item.enSubtitle}</span>
                  </span>
                  <span className="core-values-index" aria-hidden="true">
                    {number}
                  </span>
                  <span className={`core-values-check${on ? ' is-on' : ''}`} aria-hidden="true">
                    <AnimatePresence>
                      {on ? (
                        <motion.span
                          key="check"
                          className="core-values-check-mark"
                          initial={reduceMotion ? false : { scale: 0.4, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={reduceMotion ? undefined : { scale: 0.6, opacity: 0 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                        >
                          <Check strokeWidth={3} />
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                  </span>
                </button>
              </motion.li>
            );
          })}
        </ol>

        <AnimatePresence>
          {complete && donePulse ? (
            <motion.p
              className="core-values-complete"
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {lang === 'ar' ? 'تم تأكيد القيم الخمس.' : 'All five values confirmed.'}
            </motion.p>
          ) : null}
        </AnimatePresence>

        {error ? <p className="core-values-error">{error}</p> : null}

        <Button
          className="core-values-continue"
          disabled={!complete || busy}
          onClick={() => void onAcknowledge(items.map((item) => item.key))}
        >
          {busy
            ? lang === 'ar'
              ? 'جارٍ الحفظ…'
              : 'Saving…'
            : lang === 'ar'
              ? 'متابعة'
              : 'Continue'}
        </Button>
      </main>
    </div>
  );
}
