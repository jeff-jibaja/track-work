import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ResolvedTheme, ThemeMode } from '../../../../domain/ports/workspace-preferences.port';
import { ThemeStore } from '../../../../application/theme.store';
import { IconComponent } from '../icon/icon';

interface ThemeOption {
  readonly mode: ThemeMode;
  readonly label: string;
  /** `null` for Auto: the swatch mirrors the currently resolved theme. */
  readonly swatch: ResolvedTheme | null;
}

/** Floating theme picker that keeps the workspace controls within reach. */
@Component({
  selector: 'app-theme-selector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <section
      class="theme-switcher"
      [class.theme-switcher--open]="expanded()"
      [class.theme-switcher--instant]="instant()"
    >
      <button
        #trigger
        type="button"
        class="theme__trigger"
        [attr.aria-expanded]="expanded()"
        aria-controls="theme-options"
        [attr.aria-label]="'Change theme. Current setting: ' + currentLabel()"
        [title]="'Theme: ' + currentLabel()"
        (click)="toggle()"
        (keydown.enter)="toggleFromKeyboard($event)"
        (keydown.space)="toggleFromKeyboard($event)"
      >
        <app-icon class="theme__trigger-icon" name="palette" [size]="21" [weight]="1.75" />
      </button>

      <div
        id="theme-options"
        class="theme"
        role="radiogroup"
        aria-label="Theme"
        [attr.aria-hidden]="!expanded()"
        (keydown)="onKeydown($event)"
      >
        @for (option of options; track option.mode) {
          <button
            type="button"
            class="theme__option"
            role="radio"
            [attr.aria-checked]="option.mode === theme()"
            [attr.tabindex]="
              !expanded() ||
              (option.mode !== focused() && (focused() !== null || option.mode !== theme()))
                ? -1
                : 0
            "
            (click)="choose(option.mode)"
          >
            <span
              class="theme__swatch"
              [attr.data-swatch]="option.swatch ?? resolved()"
              aria-hidden="true"
            ></span>
            <span class="theme__label">{{ option.label }}</span>
          </button>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      position: fixed;
      right: max(20px, env(safe-area-inset-right));
      bottom: max(20px, env(safe-area-inset-bottom));
      z-index: 20;
      display: block;
    }

    .theme-switcher {
      position: relative;
    }

    .theme__trigger {
      position: relative;
      display: grid;
      width: 52px;
      height: 52px;
      place-items: center;
      padding: 0;
      border: 1px solid var(--glass-edge);
      border-radius: 17px;
      background: color-mix(in srgb, var(--glass) 82%, transparent);
      box-shadow:
        0 18px 36px -20px color-mix(in srgb, var(--shadow) 78%, transparent),
        inset 0 1px 0 var(--glass-edge);
      cursor: pointer;
      transition:
        background 0.18s var(--ease),
        border-color 0.18s var(--ease),
        box-shadow 0.18s var(--ease),
        transform 0.16s var(--ease);
      -webkit-tap-highlight-color: transparent;
    }

    .theme__trigger[aria-expanded='true'] {
      border-color: color-mix(in srgb, var(--accent) 46%, var(--glass-edge));
      background: color-mix(in srgb, var(--accent) 12%, var(--glass));
      box-shadow:
        0 20px 38px -20px color-mix(in srgb, var(--shadow) 82%, transparent),
        0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
    }

    .theme__trigger:active {
      transform: scale(0.95);
    }

    .theme__trigger:focus-visible,
    .theme__option:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 3px;
    }

    .theme__trigger-swatch,
    .theme__swatch {
      border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent);
      background: linear-gradient(135deg, var(--swatch-surface) 0 50%, var(--swatch-accent) 50%);
      box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow) 14%, transparent);
    }

    .theme__trigger-icon {
      color: var(--ink);
      transition: color 0.18s var(--ease);
    }

    .theme {
      position: absolute;
      right: 0;
      bottom: calc(100% + 10px);
      display: grid;
      width: min(286px, calc(100vw - 32px));
      grid-template-columns: repeat(5, minmax(0, 1fr));
      align-items: stretch;
      gap: 3px;
      padding: 5px;
      border: 1px solid var(--hair);
      border-radius: 18px;
      background: color-mix(in srgb, var(--glass) 92%, transparent);
      box-shadow:
        0 24px 50px -30px color-mix(in srgb, var(--shadow) 82%, transparent),
        inset 0 1px 0 var(--glass-edge);
      opacity: 0;
      pointer-events: none;
      transform: translateY(6px) scale(0.97);
      transform-origin: right bottom;
      visibility: hidden;
      transition:
        opacity 180ms var(--ease),
        transform 180ms var(--ease),
        visibility 0s linear 180ms;
      will-change: opacity, transform;
    }

    .theme-switcher--open .theme {
      opacity: 1;
      pointer-events: auto;
      transform: none;
      visibility: visible;
      transition-delay: 0s;
    }

    .theme-switcher--instant .theme {
      transition: none;
    }

    .theme__option {
      display: flex;
      min-width: 0;
      min-height: 49px;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 5px 1px;
      border: 0;
      border-radius: 11px;
      background: transparent;
      color: var(--ink-2);
      font: inherit;
      font-size: 10px;
      font-weight: 500;
      cursor: pointer;
      transition:
        background 0.18s var(--ease),
        color 0.18s var(--ease),
        transform 0.18s var(--ease);
      -webkit-tap-highlight-color: transparent;
    }

    .theme__option[aria-checked='true'] {
      background: color-mix(in srgb, var(--tint) 10%, transparent);
      color: var(--ink);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 8%, transparent);
    }

    .theme__swatch {
      width: 14px;
      height: 14px;
      flex: none;
      border-radius: 50%;
    }

    .theme__swatch[data-swatch='light'] {
      --swatch-surface: #f4f7f6;
      --swatch-accent: #ccff00;
    }

    .theme__swatch[data-swatch='dark'] {
      --swatch-surface: #202923;
      --swatch-accent: #ccff00;
    }

    .theme__swatch[data-swatch='purple'] {
      --swatch-surface: #f6f3fd;
      --swatch-accent: #7c3aed;
    }

    .theme__swatch[data-swatch='pink'] {
      --swatch-surface: #faf1f4;
      --swatch-accent: #ec4899;
    }

    .theme__label {
      white-space: nowrap;
      line-height: 1.1;
    }

    @media (hover: hover) and (pointer: fine) {
      .theme__trigger:hover {
        background: color-mix(in srgb, var(--glass) 96%, var(--accent));
        box-shadow:
          0 22px 38px -20px color-mix(in srgb, var(--shadow) 84%, transparent),
          inset 0 1px 0 var(--glass-edge);
        transform: translateY(-2px);
      }

      .theme__option:hover {
        background: color-mix(in srgb, var(--tint) 6%, transparent);
        transform: translateY(-1px);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .theme {
        transform: none;
        transition:
          opacity 120ms ease,
          visibility 0s linear 120ms !important;
      }

      .theme-switcher--open .theme {
        transition-delay: 0s !important;
      }
    }

    @media (max-width: 560px) {
      :host {
        right: max(14px, env(safe-area-inset-right));
        bottom: max(14px, env(safe-area-inset-bottom));
      }
    }
  `,
})
export class ThemeSelectorComponent {
  private readonly store = inject(ThemeStore);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  readonly options: readonly ThemeOption[] = [
    { mode: 'system', label: 'Auto', swatch: null },
    { mode: 'light', label: 'Light', swatch: 'light' },
    { mode: 'dark', label: 'Dark', swatch: 'dark' },
    { mode: 'purple', label: 'Purple', swatch: 'purple' },
    { mode: 'pink', label: 'Pink', swatch: 'pink' },
  ];

  readonly theme = this.store.theme;
  readonly resolved = this.store.resolved;
  readonly expanded = signal(false);
  readonly instant = signal(false);
  readonly currentLabel = computed(
    () => this.options.find((option) => option.mode === this.theme())?.label ?? 'Auto',
  );

  /** Roving tabindex anchor; defaults to the selected mode. */
  readonly focused = signal<ThemeMode | null>(null);

  toggle(instant = false): void {
    this.instant.set(instant);
    this.expanded.update((expanded) => !expanded);
    this.focused.set(this.expanded() ? this.theme() : null);
  }

  toggleFromKeyboard(event: Event): void {
    event.preventDefault();
    this.toggle(true);
  }

  choose(mode: ThemeMode): void {
    this.select(mode);
    this.close();
  }

  private select(mode: ThemeMode): void {
    this.store.select(mode);
    this.focused.set(mode);
  }

  private close(): void {
    if (!this.expanded()) {
      return;
    }
    this.expanded.set(false);
    this.focused.set(null);
    queueMicrotask(() => this.trigger().nativeElement.focus());
  }

  /**
   * Radio semantics: arrows move both selection and focus; Space/Enter picks
   * the focused option.
   */
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }

    if (!this.expanded()) {
      return;
    }

    const modes = this.options.map((option) => option.mode);
    const current = this.focused() ?? this.theme();
    const index = Math.max(0, modes.indexOf(current));
    const group = event.currentTarget as HTMLElement;
    const buttons = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': {
        const next = modes[(index + 1) % modes.length];
        event.preventDefault();
        this.select(next);
        buttons[modes.indexOf(next)].focus();
        break;
      }
      case 'ArrowLeft':
      case 'ArrowUp': {
        const previous = modes[(index - 1 + modes.length) % modes.length];
        event.preventDefault();
        this.select(previous);
        buttons[modes.indexOf(previous)].focus();
        break;
      }
      case ' ':
      case 'Enter':
        event.preventDefault();
        this.choose(current);
        break;
      default:
        break;
    }
  }
}
