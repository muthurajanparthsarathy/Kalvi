/**
 * How things move: calm and quick, never bouncy. One curve for everything (a long ease-out, like a page settling),
 * content that rises into place a beat after the one above it, rails that slide in from the right, and photos that
 * drift slowly. Built on Reanimated's own entering animations (timed, not springs) — custom keyframes take elements
 * out of the layout on web.
 */
import { Easing, FadeIn, FadeInDown, FadeInRight, FadeInUp } from 'react-native-reanimated';

/** The house curve — starts fast, settles softly. */
export const EASE = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);

const stagger = (i: number, base: number, step = 55) => base + Math.min(i, 10) * step;

/** Rises into place while it fades in (`dy` < 0 drops in from above instead). `i` staggers siblings. */
export const rise = (i = 0, base = 40, dy = 14) => (dy < 0 ? FadeInDown : FadeInUp).duration(560).easing(EASE).delay(stagger(i, base));

/** Slides in from the right (horizontal rails). */
export const slideIn = (i = 0, base = 60) => FadeInRight.duration(560).easing(EASE).delay(stagger(i, base, 60));

/** A plain fade — for things that shouldn't move (backgrounds, overlays). */
export const fade = (delay = 0, duration = 500) => FadeIn.duration(duration).easing(EASE).delay(delay);

/** Dialogs and success cards: a short rise. */
export const pop = (delay = 0) => FadeInUp.duration(460).easing(EASE).delay(delay);
