import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playPop, resetPopSound } from './pop-sound';

class FakeGainNode {
  readonly gain = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeOscillatorNode {
  type = '';
  readonly frequency = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
  addEventListener = vi.fn();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];

  currentTime = 0;
  state = 'running';
  destination = {};
  readonly oscillator = new FakeOscillatorNode();
  readonly gain = new FakeGainNode();
  resume = vi.fn().mockResolvedValue(undefined);

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createOscillator(): FakeOscillatorNode {
    return this.oscillator;
  }

  createGain(): FakeGainNode {
    return this.gain;
  }
}

function factory(): AudioContext | null {
  return new FakeAudioContext() as unknown as AudioContext;
}

describe('playPop', () => {
  beforeEach(() => {
    resetPopSound();
    FakeAudioContext.instances = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('synthesizes one pop: sine sweep + gain envelope, no audio files', () => {
    playPop(factory);
    const ctx = FakeAudioContext.instances[0];
    const osc = ctx.oscillator;
    const gain = ctx.gain;

    expect(osc.type).toBe('sine');
    expect(osc.frequency.setValueAtTime).toHaveBeenCalledWith(520, 0);
    expect(osc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(170, 0.12);

    expect(gain.gain.setValueAtTime).toHaveBeenCalledWith(0.0001, 0);
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.2, 0.012);
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.0001, 0.16);

    expect(osc.start).toHaveBeenCalledWith(0);
    expect(osc.stop).toHaveBeenCalledWith(0.18);
    expect(gain.connect).toHaveBeenCalled();
  });

  it('creates the AudioContext lazily once and reuses it afterwards', () => {
    playPop(factory);
    playPop(factory);
    playPop(factory);

    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('resumes a suspended context (autoplay policy)', () => {
    playPop(factory);
    FakeAudioContext.instances[0].state = 'suspended';

    playPop(factory);
    expect(FakeAudioContext.instances[0].resume).toHaveBeenCalled();
  });

  it('no-ops when Web Audio is unavailable', () => {
    expect(() => playPop(() => null)).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('swallows construction failures', () => {
    expect(() =>
      playPop(() => {
        throw new Error('no audio');
      }),
    ).not.toThrow();
  });
});
