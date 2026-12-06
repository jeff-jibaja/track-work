import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';

/**
 * Sidebar footer toggles for completion celebrations (HU-015): a master
 * "Celebrations" switch and an independent "Celebration sound" switch.
 * Native checkbox semantics and keyboard behaviour are retained while the
 * controls are styled as compact switches for the sidebar.
 */
@Component({
  selector: 'app-celebration-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="celebrations">
      <label class="celebrations__row">
        <span class="celebrations__label">Celebrations</span>
        <input
          type="checkbox"
          role="switch"
          [checked]="store.enabled()"
          (change)="setCelebrations($event)"
        />
      </label>

      <label class="celebrations__row">
        <span class="celebrations__label">Celebration sound</span>
        <input
          type="checkbox"
          role="switch"
          [disabled]="!store.enabled()"
          [checked]="store.enabled() && store.sound()"
          (change)="setSound($event)"
        />
      </label>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .celebrations {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .celebrations__row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 27px;
      padding: 2px 3px;
      border-radius: 8px;
      font-size: 11px;
      color: var(--ink-2);
      cursor: pointer;
      user-select: none;
      transition: background 0.18s var(--ease);
    }

    .celebrations__row input {
      margin: 0;
      appearance: none;
      position: relative;
      width: 32px;
      height: 18px;
      flex: none;
      border: 1px solid color-mix(in srgb, var(--ink) 15%, transparent);
      border-radius: 999px;
      background: color-mix(in srgb, var(--tint) 12%, var(--glass));
      cursor: pointer;
      transition:
        background 0.18s var(--ease),
        border-color 0.18s var(--ease),
        opacity 0.18s var(--ease);
    }

    .celebrations__row input::before {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--muted);
      box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow) 24%, transparent);
      transition:
        transform 0.18s var(--ease),
        background 0.18s var(--ease);
    }

    .celebrations__row input:checked {
      border-color: color-mix(in srgb, var(--accent) 74%, transparent);
      background: var(--accent);
    }

    .celebrations__row input:checked::before {
      transform: translateX(14px);
      background: var(--accent-ink);
    }

    .celebrations__row input:focus-visible {
      outline: 2px solid var(--ink);
      outline-offset: 2px;
    }

    .celebrations__row:focus-within {
      background: color-mix(in srgb, var(--tint) 5%, transparent);
    }

    .celebrations__row:has(input:disabled),
    .celebrations__row:has(input:disabled) .celebrations__label {
      cursor: default;
    }

    .celebrations__row:has(input:disabled) .celebrations__label {
      opacity: 0.45;
    }

    .celebrations__row input:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
  `,
})
export class CelebrationSettingsComponent {
  protected readonly store = inject(CelebrationsStore);

  protected setCelebrations(event: Event): void {
    this.store.setEnabled((event.target as HTMLInputElement).checked);
  }

  protected setSound(event: Event): void {
    this.store.setSound((event.target as HTMLInputElement).checked);
  }
}
