import { Injectable } from '@angular/core';
import { isThemeMode, ThemeMode, WorkspacePreferences } from '../../domain/ports/workspace-preferences.port';

const STORAGE_KEY = 'track-work-active-project';
const THEME_KEY = 'track-work-theme';
const CELEBRATIONS_KEY = 'track-work-celebrations';
const CELEBRATIONS_SOUND_KEY = 'track-work-celebrations-sound';

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) {
      return fallback;
    }
    return raw !== '0';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    // Preference only: safe to ignore.
  }
}

@Injectable({ providedIn: 'root' })
export class LocalStorageWorkspacePreferences extends WorkspacePreferences {
  getActiveProjectId(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  setActiveProjectId(projectId: string): void {
    try {
      localStorage.setItem(STORAGE_KEY, projectId);
    } catch {
      // Preference only: safe to ignore.
    }
  }

  getTheme(): ThemeMode {
    try {
      const raw = localStorage.getItem(THEME_KEY);
      return isThemeMode(raw) ? raw : 'system';
    } catch {
      return 'system';
    }
  }

  setTheme(mode: ThemeMode): void {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // Preference only: safe to ignore.
    }
  }

  override getCelebrations(): boolean {
    return readFlag(CELEBRATIONS_KEY, true);
  }

  override setCelebrations(enabled: boolean): void {
    writeFlag(CELEBRATIONS_KEY, enabled);
  }

  override getSound(): boolean {
    return readFlag(CELEBRATIONS_SOUND_KEY, true);
  }

  override setSound(enabled: boolean): void {
    writeFlag(CELEBRATIONS_SOUND_KEY, enabled);
  }
}
