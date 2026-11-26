'use client';

/**
 * Back, as the browser's own back arrow does it: the page before this one, whatever it was.
 *
 * A Back used to be a link to one fixed place — "Back to courses" always went to the course list, the review console's
 * Back always to the exercise's questions — so coming in from a report, a list or a notice and pressing Back took the
 * person somewhere they had never been. Here Back goes back. The one thing it guards against is a page opened cold
 * (a bookmark, a mail, a tab of its own): with nothing of ours behind it, `router.back()` would leave the app, so it
 * goes to the fixed place instead.
 *
 * Back is a button, not a link — a link would have the browser show an address in the corner that Back won't go to.
 *
 * `useTrackPages` counts the moves and is mounted once, in app/providers.tsx.
 */
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

/** Pages moved between inside the app since it loaded. 0: this is where we came in — there is nothing of ours behind it. */
let moves = 0;

/** Mounted once (app/providers.tsx). Changing tab or filter keeps the same path (a replace), so it isn't a move. */
export function useTrackPages() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    moves += 1;
  }, [pathname]);
}

/** Whether there is a page of ours behind this one. */
export const canGoBack = () => moves > 0;

/**
 * Goes back a page, or to `fallback` when this page is where the person came in:
 *
 *     const goBack = useGoBack();
 *     <Button icon="arrowLeft" onClick={() => goBack('/lms/courses')}>Back</Button>
 */
export function useGoBack() {
  const router = useRouter();
  return (fallback: string) => (canGoBack() ? router.back() : router.push(fallback));
}

/** The same with its fallback fixed, for a Back that always falls back on the same page. */
export function useBackTo(fallback: string) {
  const go = useGoBack();
  return () => go(fallback);
}
