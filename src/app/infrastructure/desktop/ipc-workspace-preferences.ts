import { Injectable } from '@angular/core';
import {
  isThemeMode,
  ThemeMode,
  WorkspacePreferences,
} from '../../domain/ports/workspace-preferences.port';
import { desktopBridge } from './desktop-bridge';

const THEME_MIRROR_KEY = 'track-work-theme';
const CELEBRATIONS_MIRROR_KEY = 'track-work-celebrations';
const CELEBRATIONS_SOUND_MIRROR_KEY = 'track-work-celebrations-sound';

/**
 * Desktop implementation of the workspace preferences port. Values are cached
 * in memory so the synchronous port holds; the app initializer warms the
 * cache before hydration.
 *
 * The theme is additionally mirrored to localStorage: the inline pre-render
 * script in index.html reads it to paint the right palette before Angular
 * boots, so the desktop app never flashes the wrong theme either. Celebration
 * flags follow the same mirror pattern so web/desktop reads stay consistent.
 */
@Injectable({ providedIn: 'root' })
export class IpcWorkspacePreferences extends WorkspacePreferences {
  private cache: string | null = null;
  private themeCache: ThemeMode = 'system';
  private celebrationsCache = true;
  private soundCache = true;

  /** Loads the persisted preferences into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    this.cache = await bridge.preferences.getActiveProjectId();
    const theme = await bridge.preferences.getTheme();
    this.themeCache = isThemeMode(theme) ? theme : 'system';
    this.mirrorTheme(this.themeCache);

    const celebrations = await bridge.preferences.getCelebrations();
    this.celebrationsCache = celebrations !== '0';
    this.mirrorFlag(CELEBRATIONS_MIRROR_KEY, this.celebrationsCache);

    const sound = await bridge.preferences.getSound();
    this.soundCache = sound !== '0';
    this.mirrorFlag(CELEBRATIONS_SOUND_MIRROR_KEY, this.soundCache);
  }

  getActiveProjectId(): string | null {
    return this.cache;
  }

  setActiveProjectId(projectId: string): void {
    this.cache = projectId;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.preferences.setActiveProjectId(projectId).catch(() => undefined);
    }
  }

  getTheme(): ThemeMode {
    return this.themeCache;
  }

  setTheme(mode: ThemeMode): void {
    this.themeCache = mode;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.preferences.setTheme(mode).catch(() => undefined);
    }
    this.mirrorTheme(mode);
  }

  override getCelebrations(): boolean {
    return this.celebrationsCache;
  }

  override setCelebrations(enabled: boolean): void {
    this.celebrationsCache = enabled;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.preferences.setCelebrations(enabled).catch(() => undefined);
    }
    this.mirrorFlag(CELEBRATIONS_MIRROR_KEY, enabled);
  }

  override getSound(): boolean {
    return this.soundCache;
  }

  override setSound(enabled: boolean): void {
    this.soundCache = enabled;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.preferences.setSound(enabled).catch(() => undefined);
    }
    this.mirrorFlag(CELEBRATIONS_SOUND_MIRROR_KEY, enabled);
  }

  private mirrorTheme(mode: ThemeMode): void {
    try {
      localStorage.setItem(THEME_MIRROR_KEY, mode);
    } catch {
      // Mirror only: safe to ignore.
    }
  }

  private mirrorFlag(key: string, enabled: boolean): void {
    try {
      localStorage.setItem(key, enabled ? '1' : '0');
    } catch {
      // Mirror only: safe to ignore.
    }
  }
}
