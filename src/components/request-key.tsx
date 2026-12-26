'use client';

import { useEffect, useState } from 'react';

/**
 * Marks one payment. Retrying the same form keeps the key, so it pays once.
 * Coming back with the browser's Back button makes a new key, so a second payment is really a second payment.
 */
export function RequestKey({ initial }: { initial: string }) {
  const [key, setKey] = useState(initial);
  useEffect(() => {
    const renew = () => setKey(crypto.randomUUID());
    renew();
    window.addEventListener('pageshow', renew);
    return () => window.removeEventListener('pageshow', renew);
  }, []);
  return <input type="hidden" name="idempotencyKey" value={key} />;
}
