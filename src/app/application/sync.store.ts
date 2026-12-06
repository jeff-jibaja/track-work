import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import type {
  SyncConflictChoice,
  SyncStatusPayload,
  TrackworkBridge,
} from '../../../electron/bridge-model';
import { desktopBridge } from '../infrastructure/desktop/desktop-bridge';

/** The typed sync surface of the Electron bridge. */
export type SyncApi = TrackworkBridge['sync'];

/** Injection point so tests can provide a fake bridge. */
export const SYNC_API = new InjectionToken<SyncApi | null>('TrackWork sync IPC', {
  factory: () => desktopBridge()?.sync ?? null,
});

/** Reload hook: a full pull replaces the local dataset, so the app restarts. */
export const RELOAD_FN = new InjectionToken<() => void>('reload after pull', {
  factory: () => () => window.location.reload(),
});

/**
 * Cloud-sync state (HU-013) fed by the typed IPC bridge.
 *
 * Web mode (`ng serve`, no bridge): `available` is false, the sync button
 * renders nothing and every method is a no-op — the store is inert.
 * Lazy by design: nothing calls Drive or OAuth until the user interacts with
 * the sync button, so app startup never waits for the network.
 */
@Injectable({ providedIn: 'root' })
export class SyncStore {
  private readonly api = inject(SYNC_API);
  private readonly reload = inject(RELOAD_FN);

  /** True only inside the Electron shell; static per environment. */
  readonly available = this.api !== null;

  private readonly status = signal<SyncStatusPayload | null>(null);

  /** Latest status snapshot from the main process (null until first load). */
  readonly snapshot = this.status.asReadonly();
  readonly configured = computed(() => this.status()?.configured ?? false);
  readonly connected = computed(() => this.status()?.connected ?? false);
  readonly accountEmail = computed(() => this.status()?.accountEmail ?? null);
  readonly lastSyncTime = computed(() => this.status()?.lastSyncTime ?? null);
  readonly conflictPending = computed(() => this.status()?.conflictPending ?? false);
  readonly conflictFile = computed(() => this.status()?.conflictFile ?? null);
  readonly inFlight = computed(() => this.status()?.inFlight ?? false);
  readonly error = computed(() => this.status()?.error ?? null);

  /** Loads the current status; safe to call repeatedly, no-op on the web. */
  async refresh(): Promise<void> {
    if (!this.api) {
      return;
    }
    this.status.set(await this.api.getStatus());
  }

  /**
   * Connects (system-browser OAuth) when needed and then runs one sync
   * cycle. Optimistically flips `inFlight` so the UI shows progress even
   * while the main process is awaiting Google.
   */
  async start(): Promise<void> {
    if (!this.api || this.inFlight()) {
      return;
    }
    this.setInFlight();
    const status = await this.api.start();
    this.status.set(status);
  }

  /** Disconnects the Google account; the token is revoked and wiped. */
  async disconnect(): Promise<void> {
    if (!this.api) {
      return;
    }
    this.setInFlight();
    this.status.set(await this.api.disconnect());
  }

  /**
   * Resolves a pending conflict with the user's explicit choice. When the
   * remote replaced the local database, the app reloads so every store
   * re-reads the new dataset.
   */
  async resolveConflict(choice: SyncConflictChoice): Promise<void> {
    if (!this.api) {
      return;
    }
    this.setInFlight();
    const status = await this.api.resolveConflict(choice);
    this.status.set(status);
    if (status.dataReplaced) {
      this.reload();
    }
  }

  private setInFlight(): void {
    this.status.set({
      available: true,
      configured: true,
      connected: this.connected(),
      accountEmail: this.accountEmail(),
      lastSyncTime: this.lastSyncTime(),
      conflictPending: this.conflictPending(),
      conflictFile: this.conflictFile(),
      inFlight: true,
      error: null,
      dataReplaced: false,
    });
  }
}
