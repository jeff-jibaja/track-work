import { Injectable, inject, signal } from '@angular/core';
import { WorkspacePreferences } from '../../../domain/ports/workspace-preferences.port';
import { prefersReducedMotion } from './confetti';

/**
 * Grace window after boot: cards mounted already inside Done (restored from
 * the database on app start) must not fire confetti, while a task *created*
 * directly in Done during a live session must. Anything whose first observed
 * status lands within this window after the store is constructed is treated
 * as a restore, not a creation.
 */
const BOOT_GRACE_MS = 1000;

/**
 * Celebration gate (HU-015): holds the two persisted toggles and the small
 * amount of shared logic (reduced motion, boot grace) used by the task card
 * and subtask row. Purely presentational — it never touches domain state.
 */
@Injectable({ providedIn: 'root' })
export class CelebrationsStore {
  private readonly preferences = inject(WorkspacePreferences);
  private readonly bootedAt = Date.now();

  /** Master switch: off = no confetti, no row animation, no sound. */
  readonly enabled = signal(this.preferences.getCelebrations());
  /** Independent sound toggle (applies only to task celebrations). */
  readonly sound = signal(this.preferences.getSound());

  setEnabled(value: boolean): void {
    this.enabled.set(value);
    this.preferences.setCelebrations(value);
  }

  setSound(value: boolean): void {
    this.sound.set(value);
    this.preferences.setSound(value);
  }

  /** True when `prefers-reduced-motion: reduce` is active. */
  reducedMotion(): boolean {
    return prefersReducedMotion();
  }

  /** Whether a card first observed in `done` counts as created (vs restored). */
  shouldCelebrateOnMount(): boolean {
    return Date.now() - this.bootedAt > BOOT_GRACE_MS;
  }

  /** Animations allowed at all right now (sound has its own toggle). */
  animationsAllowed(): boolean {
    return this.enabled() && !this.reducedMotion();
  }
}
