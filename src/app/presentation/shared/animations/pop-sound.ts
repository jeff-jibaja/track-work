/**
 * Synthesized "pop" sound (HU-015). Pure Web Audio API — oscillator plus a
 * gain envelope, zero audio files. The AudioContext is created lazily on the
 * first call, which always happens inside a user gesture (status change), so
 * the autoplay policy is satisfied. Subtasks never call this.
 */

let context: AudioContext | null = null;

/** Test hook: forget the cached context between specs. */
export function resetPopSound(): void {
  context = null;
}

function defaultContextFactory(): AudioContext | null {
  try {
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctor = window.AudioContext ?? w.webkitAudioContext;
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

/**
 * Plays a short "pop": sine sweep 520→170 Hz over ~120 ms with a fast
 * attack / exponential decay envelope. Safe to call anywhere: it no-ops when
 * Web Audio is unavailable or throws.
 */
export function playPop(contextFactory: () => AudioContext | null = defaultContextFactory): void {
  try {
    if (!context) {
      context = contextFactory();
    }
    if (!context) {
      return;
    }
    if (context.state === 'suspended') {
      void context.resume();
    }

    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(520, now);
    oscillator.frequency.exponentialRampToValueAtTime(170, now + 0.12);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.2, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.18);
    oscillator.addEventListener('ended', () => {
      oscillator.disconnect();
      gain.disconnect();
    });
  } catch {
    // Sound is a nicety: never let it break the interaction.
  }
}
