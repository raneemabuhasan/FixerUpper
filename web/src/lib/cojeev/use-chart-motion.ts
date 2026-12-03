import { useReducedMotion } from 'motion/react';
import type { Transition } from 'motion/react';

export function useChartMotion() {
  const quiet = Boolean(useReducedMotion());
  const transition: Transition = { type: 'tween', duration: quiet ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] };
  return { quiet, transition, geometryTransition: transition };
}
