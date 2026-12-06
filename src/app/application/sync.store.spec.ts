import { TestBed } from '@angular/core/testing';
import type { SyncConflictChoice, SyncStatusPayload } from '../../../electron/bridge-model';
import { RELOAD_FN, SYNC_API, SyncStore } from './sync.store';

function status(overrides: Partial<SyncStatusPayload> = {}): SyncStatusPayload {
  return {
    available: true,
    configured: true,
    connected: false,
    accountEmail: null,
    lastSyncTime: null,
    conflictPending: false,
    conflictFile: null,
    inFlight: false,
    error: null,
    dataReplaced: false,
    ...overrides,
  };
}

/** Fake of the typed `sync` bridge surface, recording every call. */
class FakeSyncApi {
  calls: string[] = [];
  next = status();

  async getStatus(): Promise<SyncStatusPayload> {
    this.calls.push('getStatus');
    return this.next;
  }

  async start(): Promise<SyncStatusPayload> {
    this.calls.push('start');
    return this.next;
  }

  async disconnect(): Promise<SyncStatusPayload> {
    this.calls.push('disconnect');
    return this.next;
  }

  async resolveConflict(choice: SyncConflictChoice): Promise<SyncStatusPayload> {
    this.calls.push(`resolveConflict:${choice}`);
    return this.next;
  }
}

describe('SyncStore', () => {
  let api: FakeSyncApi;
  let reloads: number;

  beforeEach(() => {
    api = new FakeSyncApi();
    reloads = 0;

    TestBed.configureTestingModule({
      providers: [
        { provide: SYNC_API, useValue: api },
        { provide: RELOAD_FN, useValue: () => void reloads++ },
      ],
    });
  });

  function store(): SyncStore {
    return TestBed.inject(SyncStore);
  }

  it('is available when the desktop bridge exposes the sync surface', () => {
    expect(store().available).toBe(true);
  });

  it('starts with a blank snapshot before the first refresh', () => {
    expect(store().snapshot()).toBeNull();
    expect(store().connected()).toBe(false);
    expect(store().conflictPending()).toBe(false);
  });

  it('refresh() pulls the status through the typed IPC bridge', async () => {
    api.next = status({ connected: true, accountEmail: 'me@gmail.com' });

    await store().refresh();

    expect(api.calls).toEqual(['getStatus']);
    expect(store().connected()).toBe(true);
    expect(store().accountEmail()).toBe('me@gmail.com');
  });

  it('start() calls the bridge start and publishes the resulting status', async () => {
    api.next = status({ connected: true, accountEmail: 'me@gmail.com' });

    await store().start();

    expect(api.calls).toEqual(['start']);
    expect(store().connected()).toBe(true);
    expect(store().inFlight()).toBe(false);
  });

  it('optimistically flips inFlight while start() is pending', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.start = async () => {
      await gate;
      return status({ connected: true });
    };

    const pending = store().start();
    expect(store().inFlight()).toBe(true);
    expect(store().error()).toBeNull();

    release();
    await pending;
    expect(store().inFlight()).toBe(false);
    expect(store().connected()).toBe(true);
  });

  it('ignores start() while another operation is in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.start = async () => {
      api.calls.push('start');
      await gate;
      return status({ connected: true });
    };

    const first = store().start();
    await store().start(); // second call must not reach the bridge twice

    release();
    await first;
    expect(api.calls.filter((call) => call === 'start').length).toBe(1);
  });

  it('disconnect() resets the connected state', async () => {
    api.next = status({ connected: true });
    await store().refresh();

    api.next = status({ connected: false });
    await store().disconnect();

    expect(api.calls).toEqual(['getStatus', 'disconnect']);
    expect(store().connected()).toBe(false);
  });

  it('resolveConflict() forwards the user choice verbatim', async () => {
    await store().resolveConflict('keep-local');

    expect(api.calls).toEqual(['resolveConflict:keep-local']);
  });

  it('reload happens when resolving a conflict replaced local data', async () => {
    api.next = status({ connected: true, dataReplaced: true, conflictPending: false });
    await store().resolveConflict('use-remote');

    expect(reloads).toBe(1);
  });

  it('does not reload when the resolution did not touch local data', async () => {
    await store().resolveConflict('keep-local');

    expect(reloads).toBe(0);
  });

  it('surfaces conflict state and the saved conflict file name', async () => {
    api.next = status({
      conflictPending: true,
      conflictFile: 'conflict-2026-11-17T10-00-00.sqlite',
    });
    await store().refresh();

    expect(store().conflictPending()).toBe(true);
    expect(store().conflictFile()).toBe('conflict-2026-11-17T10-00-00.sqlite');
  });

  it('surfaces connection errors instead of throwing', async () => {
    api.next = status({ connected: false, error: 'You appear to be offline…' });
    await store().start();

    expect(store().error()).toBe('You appear to be offline…');
  });

  it('clears a previous error when the next operation succeeds', async () => {
    api.next = status({ error: 'offline' });
    await store().refresh();
    expect(store().error()).toBe('offline');

    api.next = status({ connected: true, error: null });
    await store().start();

    expect(store().error()).toBeNull();
  });

  it('is inert on the web: no bridge means unavailable and no bridge calls', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: SYNC_API, useValue: null }] });
    const web = TestBed.inject(SyncStore);

    expect(web.available).toBe(false);
    await web.refresh();
    await web.start();
    await web.disconnect();
    await web.resolveConflict('use-remote');

    expect(api.calls).toEqual([]);
    expect(web.snapshot()).toBeNull();
  });

  it('exposes lastSyncTime once the backend reports one', async () => {
    api.next = status({ connected: true, lastSyncTime: '2026-11-17T09:00:00.000Z' });
    await store().refresh();

    expect(store().lastSyncTime()).toBe('2026-11-17T09:00:00.000Z');
    expect(store().configured()).toBe(true);
  });
});
