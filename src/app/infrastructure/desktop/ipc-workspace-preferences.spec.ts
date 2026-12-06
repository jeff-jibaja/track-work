import { TestBed } from '@angular/core/testing';
import { IpcWorkspacePreferences } from './ipc-workspace-preferences';

/** Structural mirror of the bridge's preferences surface (keeps tsconfig out of electron/). */
interface PreferencesBridge {
  readonly preferences: {
    getActiveProjectId(): Promise<string | null>;
    setActiveProjectId(projectId: string): Promise<void>;
    getTheme(): Promise<string>;
    setTheme(mode: string): Promise<void>;
    getCelebrations(): Promise<string>;
    setCelebrations(enabled: boolean): Promise<void>;
    getSound(): Promise<string>;
    setSound(enabled: boolean): Promise<void>;
  };
}

/**
 * Minimal bridge fake covering the preferences surface. The real class talks
 * to `window.trackwork` (the preload bridge), so the fake is installed there.
 */
function installFakeBridge(): FakeBridge {
  const bridge = new FakeBridge();
  Object.defineProperty(window, 'trackwork', { value: bridge, configurable: true });
  return bridge;
}

class FakeBridge implements PreferencesBridge {
  storedTheme = 'system';
  savedThemes: string[] = [];
  storedCelebrations = '1';
  storedSound = '1';
  savedCelebrations: string[] = [];
  savedSound: string[] = [];

  readonly preferences = {
    getActiveProjectId: () => Promise.resolve('root-project'),
    setActiveProjectId: (id: string) => Promise.resolve(void (this.lastProjectId = id)),
    getTheme: () => Promise.resolve(this.storedTheme),
    setTheme: (mode: string) => {
      this.savedThemes.push(mode);
      this.storedTheme = mode;
      return Promise.resolve();
    },
    getCelebrations: () => Promise.resolve(this.storedCelebrations),
    setCelebrations: (enabled: boolean) => {
      this.savedCelebrations.push(enabled ? '1' : '0');
      this.storedCelebrations = enabled ? '1' : '0';
      return Promise.resolve();
    },
    getSound: () => Promise.resolve(this.storedSound),
    setSound: (enabled: boolean) => {
      this.savedSound.push(enabled ? '1' : '0');
      this.storedSound = enabled ? '1' : '0';
      return Promise.resolve();
    },
  };

  lastProjectId: string | null = null;
}

describe('IpcWorkspacePreferences', () => {
  let bridge: FakeBridge;
  let preferences: IpcWorkspacePreferences;

  beforeEach(() => {
    localStorage.clear();
    bridge = installFakeBridge();
    TestBed.configureTestingModule({});
    preferences = TestBed.inject(IpcWorkspacePreferences);
  });

  afterEach(() => {
    delete (window as { trackwork?: unknown }).trackwork;
  });

  it('round-trips the project id through the bridge', async () => {
    await preferences.warmup();

    expect(preferences.getActiveProjectId()).toBe('root-project');

    preferences.setActiveProjectId('child-1');
    expect(bridge.lastProjectId).toBe('child-1');
    expect(preferences.getActiveProjectId()).toBe('child-1');
  });

  it('round-trips the theme through the bridge (persisted in meta)', async () => {
    await preferences.warmup();
    expect(preferences.getTheme()).toBe('system');

    preferences.setTheme('dark');
    expect(bridge.savedThemes).toEqual(['dark']);
    expect(preferences.getTheme()).toBe('dark');

    // A restart re-reads the persisted value from SQLite.
    await preferences.warmup();
    expect(preferences.getTheme()).toBe('dark');
  });

  it('mirrors the theme to localStorage for the pre-render script', async () => {
    await preferences.warmup();

    preferences.setTheme('pink');

    expect(localStorage.getItem('track-work-theme')).toBe('pink');
  });

  it('falls back to system when the persisted value is unknown', async () => {
    bridge.storedTheme = 'neon';

    await preferences.warmup();

    expect(preferences.getTheme()).toBe('system');
  });

  it('round-trips the celebrations preference through the bridge (HU-015)', async () => {
    await preferences.warmup();
    expect(preferences.getCelebrations()).toBe(true);

    preferences.setCelebrations(false);
    expect(bridge.savedCelebrations).toEqual(['0']);
    expect(preferences.getCelebrations()).toBe(false);
    // Same localStorage mirror pattern as the theme.
    expect(localStorage.getItem('track-work-celebrations')).toBe('0');

    await preferences.warmup();
    expect(preferences.getCelebrations()).toBe(false);
  });

  it('round-trips the celebration sound preference through the bridge (HU-015)', async () => {
    await preferences.warmup();
    expect(preferences.getSound()).toBe(true);

    preferences.setSound(false);
    expect(bridge.savedSound).toEqual(['0']);
    expect(preferences.getSound()).toBe(false);
    expect(localStorage.getItem('track-work-celebrations-sound')).toBe('0');

    await preferences.warmup();
    expect(preferences.getSound()).toBe(false);
  });

  it('defaults celebrations to on when nothing (or garbage) is persisted', async () => {
    bridge.storedCelebrations = 'garbage';
    bridge.storedSound = 'garbage';

    await preferences.warmup();

    expect(preferences.getCelebrations()).toBe(true);
    expect(preferences.getSound()).toBe(true);
  });
});
