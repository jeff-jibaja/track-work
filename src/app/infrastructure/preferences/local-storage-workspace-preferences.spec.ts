import { TestBed } from '@angular/core/testing';
import { ThemeMode } from '../../domain/ports/workspace-preferences.port';
import { LocalStorageWorkspacePreferences } from './local-storage-workspace-preferences';

describe('LocalStorageWorkspacePreferences', () => {
  let preferences: LocalStorageWorkspacePreferences;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    preferences = TestBed.inject(LocalStorageWorkspacePreferences);
  });

  it('round-trips the theme preference', () => {
    preferences.setTheme('purple');
    expect(preferences.getTheme()).toBe('purple');
    expect(localStorage.getItem('track-work-theme')).toBe('purple');
  });

  it('defaults to system when nothing is persisted or the value is unknown', () => {
    expect(preferences.getTheme()).toBe('system');

    localStorage.setItem('track-work-theme', 'neon');
    expect(preferences.getTheme()).toBe('system');
  });

  it('still round-trips the active project id (HU-001)', () => {
    preferences.setActiveProjectId('p1');
    expect(preferences.getActiveProjectId()).toBe('p1');
  });

  it('round-trips the celebrations preference, defaulting to on (HU-015)', () => {
    expect(preferences.getCelebrations()).toBe(true);

    preferences.setCelebrations(false);
    expect(preferences.getCelebrations()).toBe(false);
    expect(localStorage.getItem('track-work-celebrations')).toBe('0');

    preferences.setCelebrations(true);
    expect(localStorage.getItem('track-work-celebrations')).toBe('1');
  });

  it('round-trips the celebration sound preference, defaulting to on (HU-015)', () => {
    expect(preferences.getSound()).toBe(true);

    preferences.setSound(false);
    expect(preferences.getSound()).toBe(false);
    expect(localStorage.getItem('track-work-celebrations-sound')).toBe('0');
  });

  it('treats unknown persisted celebration values as the defaults', () => {
    localStorage.setItem('track-work-celebrations', 'bogus');
    localStorage.setItem('track-work-celebrations-sound', 'bogus');
    expect(preferences.getCelebrations()).toBe(true);
    expect(preferences.getSound()).toBe(true);
  });
});
