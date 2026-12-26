'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Counts down to a moment, then reloads the page data so the new state appears. */
export function Countdown({ until }: { until: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const target = new Date(until).getTime();
    let refreshed = false;
    const tick = () => {
      const ms = target - Date.now();
      setLeft(Math.max(0, ms));
      if (ms <= -500 && !refreshed) { refreshed = true; router.refresh(); }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until, router]);
  if (left === null) return <span>soon</span>;
  const total = Math.ceil(left / 1000);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  return <span className="tabular-nums">{h > 0 ? `${h}h ${m}m` : `${m}:${String(s).padStart(2, '0')}`}</span>;
}

/** Keeps the page fresh while it is visible. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
