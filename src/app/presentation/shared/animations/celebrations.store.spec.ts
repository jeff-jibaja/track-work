import { TestBed } from '@angular/core/testing';
import { WorkspacePreferences } from '../../../domain/ports/workspace-preferences.port';
import { CelebrationsStore } from './celebrations.store';

class FakePreferences extends WorkspacePreferences {
  celebrations = true;
  sound = true;

  getActiveProjectId(): string | null {
    return null;
  }

  setActiveProjectId(): void {}

  getTheme(): 'system' {
    return 'system';
  }

  setTheme(): void {}

  override getCelebrations(): boolean {
    return this.celebrations;
  }

  override setCelebrations(enabled: boolean): void {
    this.celebrations = enabled;
  }

  override getSound(): boolean {
    return this.sound;
  }

  override setSound(enabled: boolean): void {
    this.sound = enabled;
  }
}

describe('CelebrationsStore', () => {
  let preferences: FakePreferences;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: WorkspacePreferences, useClass: FakePreferences }],
    });
    preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;
  });

  it('starts from the persisted preferences', () => {
    preferences.celebrations = false;
    preferences.sound = false;

    const store = TestBed.inject(CelebrationsStore);
    expect(store.enabled()).toBe(false);
    expect(store.sound()).toBe(false);
  });

  it('persists toggles through the preferences port', () => {
    const store = TestBed.inject(CelebrationsStore);

    store.setEnabled(false);
    expect(store.enabled()).toBe(false);
    expect(preferences.celebrations).toBe(false);

    store.setSound(false);
    expect(store.sound()).toBe(false);
    expect(preferences.sound).toBe(false);
  });

  it('blocks animations when disabled or reduced motion is on', () => {
    const store = TestBed.inject(CelebrationsStore);

    store.setEnabled(false);
    expect(store.animationsAllowed()).toBe(false);

    store.setEnabled(true);
    // jsdom has no matchMedia: treated as "no reduced motion".
    expect(store.animationsAllowed()).toBe(true);
  });

  it('suppresses mount-time celebrations only during the boot grace window', () => {
    const store = TestBed.inject(CelebrationsStore);
    expect(store.shouldCelebrateOnMount()).toBe(false); // just booted
  });
});
