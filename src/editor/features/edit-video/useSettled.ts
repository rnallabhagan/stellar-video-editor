import { useEffect, useState } from 'react';

/**
 * [value] once it has stopped changing for [ms] (the first value at once).
 * The player reloads and the edit saves from settled values, not on every
 * click of a drag.
 */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
