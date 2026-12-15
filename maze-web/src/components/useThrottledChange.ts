import { useEffect, useRef, useState } from "react";

/** Minimum gap between two forwarded values while a slider is scrubbed (GitHub issue #1140). */
export const SLIDER_COMMIT_INTERVAL_MS = 150;

/** With a preview, the settings follow once the slider has stopped for this long (or is released). */
export const SLIDER_SETTLE_MS = 250;

/** A forwarded value is followed by a render of the whole preview, which costs about as much again as the callback itself, so the
 *  next one waits for this multiple of the callback time (when that exceeds the interval). */
const COST_WAIT_FACTOR = 3;

/** Throttles a high-rate value source (a dragged range input) in front of an expensive consumer such as a store write that
 *  re-renders the export preview. The first change of a burst is forwarded at once, later ones are coalesced into one trailing
 *  call with the latest value, and `flush` delivers a pending value immediately (drag end, blur, key release) so the settled
 *  value is never dropped. With `onPreview` every change is reported to it at once and `onChange` only settles after the burst. The gap adapts to the cost of the callback so a slow consumer is never fed back to back. `shown` is the value to display: the freshest local one while a change is pending, the prop otherwise. */
export function useThrottledChange(
  value: number,
  onChange: (v: number) => void,
  options: { intervalMs?: number; onPreview?: (v: number) => void } = {},
): { shown: number; change: (v: number) => void; flush: () => void } {
  const intervalMs = options.intervalMs ?? SLIDER_COMMIT_INTERVAL_MS;
  const onPreviewRef = useRef(options.onPreview);
  onPreviewRef.current = options.onPreview;
  const [local, setLocal] = useState<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pending = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextAllowed = useRef(Number.NEGATIVE_INFINITY);

  function emit() {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    const start = performance.now();
    onChangeRef.current(v);
    const hold = () => { nextAllowed.current = performance.now() + Math.max(intervalMs, (performance.now() - start) * COST_WAIT_FACTOR); };
    hold();
    // The consumer's own re-render is flushed in a microtask right after this call: measure it too, it is most of the cost.
    queueMicrotask(hold);
    setLocal((prev) => (prev === v ? null : prev));
  }

  function change(v: number) {
    pending.current = v;
    setLocal(v);
    // A previewed value is shown at once by the caller (cheaply, outside the settings), so only the commit waits for the burst to end.
    if (onPreviewRef.current) {
      onPreviewRef.current(v);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(emit, SLIDER_SETTLE_MS);
      return;
    }
    if (timer.current !== null) return;
    const wait = nextAllowed.current - performance.now();
    if (wait <= 0) emit();
    else timer.current = setTimeout(emit, wait);
  }

  const emitRef = useRef(emit);
  emitRef.current = emit;
  useEffect(() => () => emitRef.current(), []);

  return { shown: local ?? value, change, flush: emit };
}
