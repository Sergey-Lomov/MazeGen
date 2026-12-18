import { useEffect, useState } from "react";

/** Follows `value` only once it has stayed unchanged for `delayMs`: a consumer that is a whole render pass measures the value a
 *  slider rests on, not every value on the way (GitHub issue #1140). */
export function useSettledValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return;
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, settled, delayMs]);
  return settled;
}
