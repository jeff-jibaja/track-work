import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONFETTI_BURST_PIECES,
  CONFETTI_MAX_PARTICLES,
  buildConfettiKeyframes,
  confettiStats,
  createConfettiPiece,
  launchConfetti,
  piecesForBurst,
} from './confetti';

import type { ConfettiAnimateFn } from './confetti';

function fakeAnimateRecorder() {
  const calls: Array<{
    element: HTMLElement;
    keyframes: Keyframe[];
    options: { duration: number; delay: number; fill: string };
  }> = [];
  const animate: ConfettiAnimateFn = (element, keyframes, options) => {
    calls.push({ element, keyframes, options });
    return { finished: Promise.resolve() };
  };
  return { calls, animate };
}

describe('confetti', () => {
  beforeEach(() => {
    confettiStats.active = 0;
  });

  describe('particle math', () => {
    it('creates deterministic pieces within sane bounds', () => {
      let step = 0;
      const sequence = [0, 0.25, 0.5, 0.75, 1, 0.1, 0.9, 0.4];
      const random = () => sequence[step++ % sequence.length];
      const piece = createConfettiPiece(random);

      expect(piece.dx).toBeLessThanOrEqual(70);
      expect(piece.dx).toBeGreaterThanOrEqual(-70);
      expect(piece.dy).toBeGreaterThan(0); // gravity always pulls down
      expect(piece.duration).toBeGreaterThanOrEqual(700);
      expect(piece.duration).toBeLessThanOrEqual(1050);
      expect(Math.abs(piece.spin)).toBeGreaterThanOrEqual(180);
    });

    it('builds transform/opacity-only keyframes approximating gravity', () => {
      const keyframes = buildConfettiKeyframes({
        startX: 50,
        dx: 100,
        dy: 120,
        spin: 360,
        duration: 900,
        delay: 0,
        size: 6,
        color: 'var(--accent)',
      });

      expect(keyframes).toHaveLength(3);
      expect(keyframes[0]).toEqual({ transform: 'translate(0, 0) rotate(0deg)', opacity: 1 });
      // Mid keyframe: x is ~55% travelled, y only ~30% (gravity accelerates).
      expect(keyframes[1]?.offset).toBe(0.45);
      expect(String(keyframes[1]?.['transform'])).toContain('translate(55.0px, 36.0px)');
      // Final keyframe fades out.
      expect(keyframes[2]?.['opacity']).toBe(0);
      expect(String(keyframes[2]?.['transform'])).toContain('rotate(360deg)');
    });
  });

  describe('particle cap', () => {
    it('returns the requested burst size when idle', () => {
      expect(piecesForBurst()).toBe(CONFETTI_BURST_PIECES);
    });

    it('shrinks bursts so simultaneous particles never exceed the cap', () => {
      confettiStats.active = CONFETTI_MAX_PARTICLES - 10;
      expect(piecesForBurst()).toBe(10);

      confettiStats.active = CONFETTI_MAX_PARTICLES;
      expect(piecesForBurst()).toBe(0);
    });
  });

  describe('launchConfetti', () => {
    function host(): HTMLElement {
      const element = document.createElement('div');
      element.style.position = 'relative';
      document.body.appendChild(element);
      return element;
    }

    it('fires a burst of pieces inside a self-cleaning overlay', async () => {
      const element = host();
      const { calls, animate } = fakeAnimateRecorder();

      const launched = launchConfetti(element, { animate });
      expect(launched).toBe(CONFETTI_BURST_PIECES);
      expect(calls).toHaveLength(CONFETTI_BURST_PIECES);

      const overlay = element.querySelector('span');
      expect(overlay).not.toBeNull();
      expect(overlay?.getAttribute('aria-hidden')).toBe('true');
      expect(overlay?.style.pointerEvents).toBe('none');

      await Promise.resolve();
      // Every piece finished → overlay removed, counter back to zero.
      expect(element.querySelector('span')).toBeNull();
      expect(confettiStats.active).toBe(0);
      expect(calls[0]?.options.fill).toBe('forwards');
      expect(String(calls[0]?.keyframes[0]?.['transform'])).toContain('translate');
    });

    it('no-ops under prefers-reduced-motion', () => {
      const element = host();
      const { calls, animate } = fakeAnimateRecorder();

      const launched = launchConfetti(element, { animate, reducedMotion: true });
      expect(launched).toBe(0);
      expect(calls).toHaveLength(0);
      expect(element.querySelector('span')).toBeNull();
    });

    it('no-ops when the environment lacks the Web Animations API', () => {
      const element = host();

      // No `animate` injected and the fake elements have no `.animate`.
      const launched = launchConfetti(element, { animate: null as unknown as never });
      expect(launched).toBe(0);
      expect(element.querySelector('span')).toBeNull();
      expect(confettiStats.active).toBe(0);
    });

    it('caps total particles across stacked bursts', () => {
      const element = host();
      const { animate } = fakeAnimateRecorder();

      const first = launchConfetti(element, { animate });
      const second = launchConfetti(element, { animate });
      const third = launchConfetti(element, { animate });

      expect(first + second + third).toBeLessThanOrEqual(CONFETTI_MAX_PARTICLES);
      expect(third).toBeLessThanOrEqual(
        CONFETTI_MAX_PARTICLES - CONFETTI_BURST_PIECES * 2,
      );
    });
  });
});
