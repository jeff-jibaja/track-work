import { computed, effect, inject, Injectable, signal } from '@angular/core';
import {
  ResolvedTheme,
  ThemeMode,
  WorkspacePreferences,
} from '../domain/ports/workspace-preferences.port';

const THEME_ATTRIBUTE = 'data-theme';

export interface MediaQueryListLike {
  matches: boolean;
  addEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void;
  removeEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void;
}

/** Resolves the effective palette and applies it to the root element. */
@Injectable({ providedIn: 'root' })
export class ThemeStore {
  private readonly preferences = inject(WorkspacePreferences);

  /** Selected mode: `system` follows the OS until the user overrides it. */
  private readonly mode = signal<ThemeMode>('system');

  /** OS-level dark preference, tracked live while in `system` mode. */
  private readonly systemDark = signal<boolean>(ThemeStore.prefersDark());

  readonly theme = this.mode.asReadonly();
  readonly resolved = computed<ResolvedTheme>(() => {
    const mode = this.mode();
    if (mode !== 'system') {
      return mode;
    }
    return this.systemDark() ? 'dark' : 'light';
  });

  constructor() {
    // Keep the DOM attribute in sync with the resolved palette, including the
    // live `system` follow, and dispose the OS listener when leaving `system`.
    effect(() => {
      const theme = this.resolved();
      document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
      if (this.mode() !== 'system') {
        this.disposeListener();
      }
    });
  }

  /** Reads the persisted preference and applies it before the first render. */
  init(): void {
    this.mode.set(this.preferences.getTheme());
    this.systemDark.set(ThemeStore.prefersDark());
    // Subscribes to OS changes eagerly so `system` tracks them live; the
    // effect below disposes the listener whenever the mode leaves `system`.
    this.updateSystemListener();
  }

  select(mode: ThemeMode): void {
    this.mode.set(mode);
    this.preferences.setTheme(mode);
  }

  private updateSystemListener(): void {
    if (this.mode() === 'system') {
      this.ensureListener((dark) => this.systemDark.set(dark));
    } else {
      this.disposeListener();
    }
  }

  private media: MediaQueryListLike | null = null;
  private listener: ((event: { matches: boolean }) => void) | null = null;

  private static prefersDark(): boolean {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  }

  private ensureListener(notify: (dark: boolean) => void): void {
    if (this.listener) {
      return;
    }
    try {
      this.media = window.matchMedia('(prefers-color-scheme: dark)');
      this.listener = (event) => notify(event.matches);
      this.media.addEventListener('change', this.listener);
    } catch {
      // No matchMedia (old webview): stay on the initial resolution.
    }
  }

  private disposeListener(): void {
    if (this.media && this.listener) {
      this.media.removeEventListener('change', this.listener);
    }
    this.media = null;
    this.listener = null;
  }
}
