import { useEffect, useState } from 'react';

/** Default time reserved for the exit animation, in milliseconds. */
const DEFAULT_EXIT_MS = 140;

/**
 * Keeps a popover (menu / dropdown) mounted while it plays its exit animation.
 *
 * Conditional rendering (`{open && …}`) unmounts the element in the same frame
 * it closes, so an exit transition never gets a single frame to run — the
 * popover just vanishes. This hook keeps the node mounted for `exitMs` after
 * `open` goes false, then removes it.
 *
 * Returns:
 * - `mounted` — render the element while true (stays true through the exit)
 * - `visible` — which animation class to apply (`in` while open, `out` while
 *   closing). The class follows `open`, so flipping it mid-exit simply
 *   reverses the animation — the node is still mounted.
 *
 * All state changes happen in an effect, never during render. A render-phase
 * setState (the "derived state" pattern) re-runs the render loop, which on the
 * very first open after a refresh can race with the focus trap and the
 * outside-click listener, producing an open-then-instantly-close flash.
 */
export function useDropdownPresence(open: boolean, exitMs: number = DEFAULT_EXIT_MS) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      // The menu must be in the DOM in the SAME frame it opens. Deferring this
      // (or deriving it during render) races with the focus trap and the
      // outside-click listener on the first open after a refresh, which closes
      // the menu instantly. A synchronous mount here is intentional.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs]);

  return { mounted, visible: open };
}
