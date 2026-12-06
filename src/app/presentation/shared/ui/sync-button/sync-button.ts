import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { SyncStore } from '../../../../application/sync.store';

/**
 * Standalone cloud-sync control (HU-013). Self-contained on purpose: the
 * sidebar (owned elsewhere) can place `<app-sync-button>` wherever it fits.
 *
 * Renders nothing on the web (`ng serve`): cloud sync needs the Electron
 * bridge. In desktop it shows connection state and a menu with
 * Connect / Sync now / Disconnect / conflict resolution.
 */
@Component({
  selector: 'app-sync-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.available) {
      <div class="sync">
        <button
          type="button"
          class="sync__button"
          [attr.aria-expanded]="menuOpen()"
          aria-haspopup="menu"
          (click)="toggleMenu()"
        >
          <span class="sync__dot" aria-hidden="true" [attr.data-state]="state()"></span>
          <span class="sync__label">{{ label() }}</span>
          @if (store.inFlight()) {
            <span class="sync__spinner" aria-hidden="true"></span>
          }
        </button>

        @if (menuOpen()) {
          <div class="sync__menu" role="menu">
            @if (store.error()) {
              <p class="sync__error" role="alert">{{ store.error() }}</p>
            }

            @if (!store.connected()) {
              <button type="button" role="menuitem" [disabled]="store.inFlight()"
                      (click)="run(start())">
                {{ store.configured() ? 'Connect Google account' : 'Connect Google account' }}
              </button>
            } @else {
              <p class="sync__account">{{ store.accountEmail() ?? 'Google account' }}</p>
              @if (store.lastSyncTime()) {
                <p class="sync__meta">Last sync {{ formatTime(store.lastSyncTime()) }}</p>
              } @else {
                <p class="sync__meta">Never synced</p>
              }
              <button type="button" role="menuitem" [disabled]="store.inFlight()"
                      (click)="run(start())">
                Sync now
              </button>
              <button type="button" role="menuitem" [disabled]="store.inFlight()"
                      (click)="run(disconnect())">
                Disconnect
              </button>
            }

            @if (store.conflictPending()) {
              <div class="sync__conflict" role="group" aria-label="Sync conflict">
                <p class="sync__conflict-title">
                  Conflict detected — the remote copy was saved as
                  <strong>{{ store.conflictFile() }}</strong>. Choose which
                  version to keep:
                </p>
                <button type="button" role="menuitem" [disabled]="store.inFlight()"
                        (click)="run(resolve('use-remote'))">
                  Use remote version (replaces local)
                </button>
                <button type="button" role="menuitem" [disabled]="store.inFlight()"
                        (click)="run(resolve('keep-local'))">
                  Keep local version (force push)
                </button>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .sync {
      position: relative;
    }

    .sync__button {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      width: 100%;
      padding: 7px 12px;
      border: 1px solid var(--hair);
      border-radius: var(--radius-pill, 999px);
      background: color-mix(in srgb, var(--glass) 46%, transparent);
      color: var(--ink-2);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition:
        background 0.18s var(--ease, ease),
        color 0.18s var(--ease, ease);
    }

    .sync__button:hover {
      background: color-mix(in srgb, var(--tint) 8%, transparent);
      color: var(--ink);
    }

    .sync__button:focus-visible {
      outline: 2px solid var(--ink);
      outline-offset: -2px;
    }

    .sync__dot {
      width: 9px;
      height: 9px;
      flex: none;
      border-radius: 50%;
      background: var(--muted);
    }

    .sync__dot[data-state='connected'] {
      background: var(--accent);
    }

    .sync__dot[data-state='conflict'] {
      background: #e0a020;
    }

    .sync__dot[data-state='error'] {
      background: #cc4444;
    }

    .sync__spinner {
      width: 11px;
      height: 11px;
      flex: none;
      border-radius: 50%;
      border: 2px solid var(--hair);
      border-top-color: var(--ink);
      animation: sync-spin 0.8s linear infinite;
    }

    @keyframes sync-spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .sync__spinner {
        animation-duration: 3s;
      }
    }

    .sync__menu {
      position: absolute;
      z-index: 40;
      left: 0;
      right: 0;
      margin-top: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px;
      border: 1px solid var(--hair);
      border-radius: 12px;
      background: var(--panel, var(--card));
      box-shadow: 0 12px 32px rgb(0 0 0 / 18%);
    }

    .sync__menu button {
      padding: 6px 8px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }

    .sync__menu button:hover:not(:disabled) {
      background: color-mix(in srgb, var(--tint) 10%, transparent);
    }

    .sync__menu button:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .sync__menu button:focus-visible {
      outline: 2px solid var(--ink);
      outline-offset: -2px;
    }

    .sync__account {
      margin: 2px 0;
      color: var(--ink);
      font-size: 12px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .sync__meta {
      margin: 0 0 4px;
      color: var(--muted);
      font-size: 11px;
    }

    .sync__error {
      margin: 0 0 4px;
      color: #cc4444;
      font-size: 11px;
      overflow-wrap: anywhere;
    }

    .sync__conflict {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px solid var(--hair);
    }

    .sync__conflict-title {
      margin: 0 0 4px;
      color: var(--ink-2);
      font-size: 11px;
      line-height: 1.4;
    }
  `,
})
export class SyncButtonComponent {
  protected readonly store = inject(SyncStore);

  protected readonly menuOpen = signal(false);

  constructor() {
    // Lazy status fetch: only happens when the button is actually rendered
    // in the desktop shell, never during web usage or app startup.
    if (this.store.available) {
      void this.store.refresh();
    }
  }

  /** Drives the dot colour; state is never communicated by colour alone. */
  protected state(): 'connected' | 'conflict' | 'error' | 'idle' {
    if (this.store.conflictPending()) {
      return 'conflict';
    }
    if (this.store.error()) {
      return 'error';
    }
    return this.store.connected() ? 'connected' : 'idle';
  }

  protected label(): string {
    if (this.store.conflictPending()) {
      return 'Sync conflict';
    }
    if (this.store.inFlight()) {
      return 'Syncing…';
    }
    return this.store.connected() ? 'Synced' : 'Cloud sync';
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected async run(action: Promise<void>): Promise<void> {
    try {
      await action;
    } catch {
      // Bridge failures surface as status.error; never crash the UI.
    }
  }

  protected start(): Promise<void> {
    return this.store.start();
  }

  protected disconnect(): Promise<void> {
    return this.store.disconnect();
  }

  protected resolve(choice: 'use-remote' | 'keep-local'): Promise<void> {
    return this.store.resolveConflict(choice);
  }

  protected formatTime(iso: string | null): string {
    if (!iso) {
      return '';
    }
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
  }
}
