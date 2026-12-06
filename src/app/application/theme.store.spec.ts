import { TestBed } from '@angular/core/testing';
import { ThemeMode, WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { ThemeStore } from './theme.store';

class FakePreferences extends WorkspacePreferences {
  theme: ThemeMode = 'system';

  getActiveProjectId(): string | null {
    return null;
  }

  setActiveProjectId(): void {}

  getTheme(): ThemeMode {
    return this.theme;
  }

  setTheme(mode: ThemeMode): void {
    this.theme = mode;
  }
}

interface FakeMedia {
  matches: boolean;
  listeners: Array<(event: { matches: boolean }) => void>;
}

function installMatchMedia(fake: FakeMedia): void {
  const matches = () => fake.matches;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () =>
      ({
        get matches() {
          return matches();
        },
        addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => {
          fake.listeners.push(listener);
        },
        removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => {
          fake.listeners = fake.listeners.filter((l) => l !== listener);
        },
      }) as unknown as MediaQueryList,
  });
}

describe('ThemeStore', () => {
  let preferences: FakePreferences;
  let media: FakeMedia;

  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    media = { matches: false, listeners: [] };
    installMatchMedia(media);

    TestBed.configureTestingModule({
      providers: [{ provide: WorkspacePreferences, useClass: FakePreferences }],
    });
    preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;
  });

  it('defaults to the light palette when no preference is persisted', () => {
    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    expect(TestBed.inject(ThemeStore).theme()).toBe('system');
    expect(TestBed.inject(ThemeStore).resolved()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('resolves system to dark when the OS prefers dark', () => {
    media.matches = true;

    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    expect(TestBed.inject(ThemeStore).resolved()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('follows live OS changes while in system mode', () => {
    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    media.matches = true;
    media.listeners.forEach((listener) => listener({ matches: true }));
    TestBed.tick();

    expect(TestBed.inject(ThemeStore).resolved()).toBe('dark');
  });

  it('stops following the OS once the user overrides the theme', () => {
    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    TestBed.inject(ThemeStore).select('purple');
    TestBed.tick();

    media.matches = true;
    media.listeners.forEach((listener) => listener({ matches: true }));
    TestBed.tick();

    expect(TestBed.inject(ThemeStore).resolved()).toBe('purple');
    expect(document.documentElement.getAttribute('data-theme')).toBe('purple');
    // The OS listener is disposed when leaving `system`.
    expect(media.listeners.length).toBe(0);
  });

  it('round-trips the preference through the port', () => {
    const store = TestBed.inject(ThemeStore);

    store.init();
    store.select('pink');
    TestBed.tick();

    expect(preferences.getTheme()).toBe('pink');
    expect(store.theme()).toBe('pink');
    expect(document.documentElement.getAttribute('data-theme')).toBe('pink');
  });

  it('restores an explicit persisted theme on init', () => {
    preferences.theme = 'dark';

    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    expect(TestBed.inject(ThemeStore).resolved()).toBe('dark');
  });

  it('applies the attribute to the root element (pre-render hook)', () => {
    // Before init nothing is applied; init + first effect flush paints it.
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();

    TestBed.inject(ThemeStore).init();
    TestBed.tick();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
