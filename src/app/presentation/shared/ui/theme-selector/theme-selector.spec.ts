import { TestBed } from '@angular/core/testing';
import {
  ThemeMode,
  WorkspacePreferences,
} from '../../../../domain/ports/workspace-preferences.port';
import { ThemeStore } from '../../../../application/theme.store';
import { ThemeSelectorComponent } from './theme-selector';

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

describe('ThemeSelectorComponent', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () =>
        ({
          matches: false,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: WorkspacePreferences, useClass: FakePreferences }],
    });
  });

  function setup() {
    const fixture = TestBed.createComponent(ThemeSelectorComponent);
    fixture.detectChanges();
    const trigger = (): HTMLButtonElement => fixture.nativeElement.querySelector('.theme__trigger');
    const radios = (): NodeListOf<HTMLButtonElement> =>
      fixture.nativeElement.querySelectorAll('[role="radio"]');
    return { fixture, trigger, radios };
  }

  it('renders a collapsed floating trigger and five labeled options (never color-only)', () => {
    const { fixture, trigger, radios } = setup();
    const group = fixture.nativeElement.querySelector('[role="radiogroup"]');

    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(group.getAttribute('aria-hidden')).toBe('true');
    expect(group.getAttribute('aria-label')).toBe('Theme');
    expect(trigger().querySelector('.theme__trigger-icon')).not.toBeNull();
    expect(radios().length).toBe(5);
    const labels = Array.from(radios()).map((radio) => radio.textContent?.trim());
    expect(labels).toEqual(['Auto', 'Light', 'Dark', 'Purple', 'Pink']);
  });

  it('marks the resolved option as checked via aria-checked', () => {
    const { radios } = setup();

    const checked = Array.from(radios())
      .map((radio, index) => (radio.getAttribute('aria-checked') === 'true' ? index : -1))
      .filter((index) => index >= 0);
    expect(checked).toEqual([0]); // Auto, system resolves to light
  });

  it('switches instantly on click and persists the choice', () => {
    const { fixture, trigger, radios } = setup();
    const preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;

    trigger().click();
    radios()[3].click();
    fixture.detectChanges();

    expect(preferences.getTheme()).toBe('purple');
    expect(radios()[3].getAttribute('aria-checked')).toBe('true');
    expect(radios()[0].getAttribute('aria-checked')).toBe('false');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('moves selection and focus with the arrow keys (roving tabindex)', () => {
    const { fixture, trigger, radios } = setup();

    trigger().click();
    radios()[1].click(); // Light is selected; the panel closes after a choice.
    trigger().click();
    fixture.detectChanges();
    radios()[1].focus();

    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    fixture.nativeElement.querySelector('[role="radiogroup"]').dispatchEvent(event);
    fixture.detectChanges();

    const preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;
    expect(preferences.getTheme()).toBe('dark');
    expect(document.activeElement).toBe(radios()[2]);
    expect(radios()[2].getAttribute('tabindex')).toBe('0');
    expect(radios()[0].getAttribute('tabindex')).toBe('-1');
  });

  it('commits the focused option with Space', () => {
    const { fixture, trigger, radios } = setup();

    trigger().click();
    radios()[2].click();
    trigger().click();
    fixture.detectChanges();
    radios()[2].focus();
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true });
    fixture.nativeElement.querySelector('[role="radiogroup"]').dispatchEvent(event);
    fixture.detectChanges();

    const preferences = TestBed.inject(WorkspacePreferences) as FakePreferences;
    expect(preferences.getTheme()).toBe('dark');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the options with Escape and returns focus to the trigger', async () => {
    const { fixture, trigger } = setup();
    trigger().click();
    fixture.detectChanges();

    fixture.nativeElement
      .querySelector('[role="radiogroup"]')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    fixture.detectChanges();

    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });
});
