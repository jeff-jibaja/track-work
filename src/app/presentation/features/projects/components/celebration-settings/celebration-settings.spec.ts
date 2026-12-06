import { TestBed } from '@angular/core/testing';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import { CelebrationSettingsComponent } from './celebration-settings';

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

describe('CelebrationSettingsComponent', () => {
  let preferences: FakePreferences;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CelebrationSettingsComponent],
      providers: [{ provide: WorkspacePreferences, useClass: FakePreferences }],
    });
    preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;
  });

  function render() {
    const fixture = TestBed.createComponent(CelebrationSettingsComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const checkboxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    return { fixture, master: checkboxes[0], sound: checkboxes[1] };
  }

  it('renders both toggles with the persisted state checked', () => {
    preferences.celebrations = false;
    const { master, sound } = render();

    expect(master?.checked).toBe(false);
    expect(sound?.checked).toBe(false);
    expect(sound?.disabled).toBe(true); // nothing to sound when off
  });

  it('toggling celebrations off persists and disables the sound toggle', () => {
    const { fixture, master } = render();

    master!.checked = false;
    master!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(preferences.celebrations).toBe(false);
    expect(preferences.sound).toBe(true); // untouched, just inert
    expect(
      fixture.nativeElement.querySelectorAll('input[type="checkbox"]')[1]?.disabled,
    ).toBe(true);
  });

  it('toggling sound persists independently while celebrations stay on', () => {
    const { fixture, sound } = render();

    sound!.checked = false;
    sound!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(preferences.sound).toBe(false);
    expect(preferences.celebrations).toBe(true);
  });
});
