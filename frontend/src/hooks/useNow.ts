import { useEffect, useState } from 'react';

/**
 * A `Date.now()` value that ticks on an interval. Drives countdown rendering —
 * the clock itself stays authoritative on the server, this is display only.
 */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (intervalMs <= 0) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}
