/**
 * Confetti burst utility (HU-015). Pure DOM + Web Animations API, no
 * dependencies. Only `transform`/`opacity` are animated (GPU friendly), the
 * overlay is `pointer-events: none` and everything self-cleans when the last
 * piece finishes.
 */

/** Pieces requested per burst; may be reduced by the global particle cap. */
export const CONFETTI_BURST_PIECES = 26;

/** Global cap of simultaneously animating particles across all bursts. */
export const CONFETTI_MAX_PARTICLES = 140;

/** Accent-driven palette: resolves through the active theme tokens. */
export const CONFETTI_COLORS: readonly string[] = [
  'var(--accent)',
  'var(--tint)',
  'color-mix(in srgb, var(--accent) 55%, var(--ink))',
  'color-mix(in srgb, var(--tint) 70%, var(--ink))',
];

/** Module-level counter, exposed for tests and the burst budget. */
export const confettiStats = { active: 0 };

export interface ConfettiPiece {
  /** Horizontal start offset from the card centre, in % of card width. */
  readonly startX: number;
  /** Final horizontal drift in px (negative = left). */
  readonly dx: number;
  /** Final vertical fall in px (gravity dominates, always downward). */
  readonly dy: number;
  /** Total rotation in degrees. */
  readonly spin: number;
  readonly duration: number;
  readonly delay: number;
  readonly size: number;
  readonly color: string;
}

export interface ConfettiAnimationControls {
  finished: Promise<unknown>;
}

export type ConfettiAnimateFn = (
  element: HTMLElement,
  keyframes: Keyframe[],
  options: { duration: number; delay: number; fill: FillMode; easing: string },
) => ConfettiAnimationControls | null;

export interface ConfettiOptions {
  random?: () => number;
  animate?: ConfettiAnimateFn;
  /** Test hook: force the reduced-motion branch. */
  reducedMotion?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Pure particle math: simple ballistic spread around the card centre. */
export function createConfettiPiece(random: () => number = Math.random): ConfettiPiece {
  return {
    startX: 50 + (random() - 0.5) * 60,
    dx: (random() - 0.5) * 140,
    dy: 90 + random() * 90,
    spin: (random() < 0.5 ? -1 : 1) * (180 + random() * 360),
    duration: 700 + random() * 350,
    delay: random() * 90,
    size: 5 + random() * 4,
    color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)],
  };
}

/**
 * Keyframes approximating gravity: y follows t², x is linear, rotation
 * linear, fade only in the last stretch. Transform/opacity only.
 */
export function buildConfettiKeyframes(piece: ConfettiPiece): Keyframe[] {
  return [
    {
      transform: `translate(0, 0) rotate(0deg)`,
      opacity: 1,
    },
    {
      transform: `translate(${(piece.dx * 0.55).toFixed(1)}px, ${(piece.dy * 0.3).toFixed(1)}px) rotate(${(piece.spin * 0.4).toFixed(0)}deg)`,
      opacity: 1,
      offset: 0.45,
    },
    {
      transform: `translate(${piece.dx.toFixed(1)}px, ${piece.dy.toFixed(1)}px) rotate(${piece.spin.toFixed(0)}deg)`,
      opacity: 0,
    },
  ];
}

/**
 * Burst budget: never exceed the global particle cap, so bursts fired in
 * quick succession shrink instead of stacking unbounded confetti.
 */
export function piecesForBurst(
  requested: number = CONFETTI_BURST_PIECES,
  active: number = confettiStats.active,
): number {
  return clamp(CONFETTI_MAX_PARTICLES - active, 0, requested);
}

/** `prefers-reduced-motion: reduce` disables every celebration animation. */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Fires a ~1 s confetti burst over `host` (which must be positioned).
 * Returns the number of pieces actually launched (0 when disabled, reduced
 * motion, unsupported or already at the particle cap).
 */
export function launchConfetti(host: HTMLElement, options: ConfettiOptions = {}): number {
  const random = options.random ?? Math.random;
  const animate = options.animate ?? defaultAnimate;
  const reduced = options.reducedMotion ?? prefersReducedMotion();

  if (reduced || !animate || !host?.ownerDocument) {
    return 0;
  }

  const budget = piecesForBurst();
  if (budget <= 0) {
    return 0;
  }

  const overlay = host.ownerDocument.createElement('span');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.cssText =
    'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:5;display:block;';

  let pending = 0;
  const settle = (): void => {
    pending -= 1;
    if (pending <= 0) {
      overlay.remove();
    }
  };

  for (let i = 0; i < budget; i += 1) {
    const piece = createConfettiPiece(random);
    const element = host.ownerDocument.createElement('span');
    element.style.cssText = [
      'position:absolute',
      `left:calc(${piece.startX.toFixed(1)}% - ${Math.ceil(piece.size / 2)}px)`,
      'top:14%',
      `width:${piece.size.toFixed(1)}px`,
      `height:${(piece.size * 0.6).toFixed(1)}px`,
      'border-radius:1px',
      `background:${piece.color}`,
      'will-change:transform,opacity',
      'display:block',
    ].join(';');
    overlay.appendChild(element);

    const controls = animate(element, buildConfettiKeyframes(piece), {
      duration: piece.duration,
      delay: piece.delay,
      fill: 'forwards',
      easing: 'linear',
    });
    if (!controls) {
      continue;
    }

    confettiStats.active += 1;
    pending += 1;
    void controls.finished.then(
      () => {
        element.remove();
        confettiStats.active -= 1;
        settle();
      },
      () => {
        element.remove();
        confettiStats.active -= 1;
        settle();
      },
    );
  }

  if (pending > 0) {
    host.appendChild(overlay);
  } else {
    overlay.remove();
  }

  return pending;
}

function defaultAnimate(
  element: HTMLElement,
  keyframes: Keyframe[],
  options: { duration: number; delay: number; fill: FillMode; easing: string },
): ConfettiAnimationControls | null {
  const animation = (element as HTMLElement & {
    animate?: (
      keyframes: Keyframe[],
      options: { duration: number; delay: number; fill: FillMode; easing: string },
    ) => { finished: Promise<unknown> } | null;
  }).animate;

  if (typeof animation !== 'function') {
    return null; // Environments without WAAPI (tests, old webviews).
  }
  return animation.call(element, keyframes, options);
}
