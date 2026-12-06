/**
 * Small preference store: which project the user is currently looking at and
 * which theme the app should use (HU-014).
 */
export type ThemeMode = 'system' | 'light' | 'dark' | 'purple' | 'pink';

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark', 'purple', 'pink'];

/** Resolved theme applied to the DOM: `system` is never a real palette. */
export type ResolvedTheme = Exclude<ThemeMode, 'system'>;

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

export abstract class WorkspacePreferences {
  abstract getActiveProjectId(): string | null;
  abstract setActiveProjectId(projectId: string): void;
  abstract getTheme(): ThemeMode;
  abstract setTheme(mode: ThemeMode): void;

  /**
   * Celebration preferences (HU-015). They are concrete with safe defaults
   * instead of abstract so existing partial fakes keep working.
   */
  getCelebrations(): boolean {
    return true;
  }

  setCelebrations(_enabled: boolean): void {}

  getSound(): boolean {
    return true;
  }

  setSound(_enabled: boolean): void {}
}
