import { TestBed } from '@angular/core/testing';
import type { SyncConflictChoice, SyncStatusPayload } from '../../../../../../electron/bridge-model';
import { SyncStore } from '../../../../application/sync.store';
import { SyncButtonComponent } from './sync-button';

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

/** Observable fake of SyncStore; the component only uses its public API. */
class FakeSyncStore {
  available = true;
  snapshot = status();
  recorded: string[] = [];

  configured = () => this.snapshot.configured;
  connected = () => this.snapshot.connected;
  accountEmail = () => this.snapshot.accountEmail;
  lastSyncTime = () => this.snapshot.lastSyncTime;
  conflictPending = () => this.snapshot.conflictPending;
  conflictFile = () => this.snapshot.conflictFile;
  inFlight = () => this.snapshot.inFlight;
  error = () => this.snapshot.error;

  refresh(): Promise<void> {
    this.recorded.push('refresh');
    return Promise.resolve();
  }

  start(): Promise<void> {
    this.recorded.push('start');
    return Promise.resolve();
  }

  disconnect(): Promise<void> {
    this.recorded.push('disconnect');
    return Promise.resolve();
  }

  resolveConflict(choice: SyncConflictChoice): Promise<void> {
    this.recorded.push(`resolve:${choice}`);
    return Promise.resolve();
  }
}

describe('SyncButtonComponent', () => {
  let fake: FakeSyncStore;

  beforeEach(() => {
    fake = new FakeSyncStore();
    TestBed.configureTestingModule({
      providers: [{ provide: SyncStore, useValue: fake }],
    });
  });

  function setup() {
    const fixture = TestBed.createComponent(SyncButtonComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    return {
      fixture,
      element,
      button: (): HTMLButtonElement => element.querySelector('.sync__button')!,
      menu: (): HTMLElement | null => element.querySelector('.sync__menu'),
      items: (): string[] =>
        Array.from(element.querySelectorAll('[role="menuitem"]')).map(
          (item) => item.textContent?.trim() ?? '',
        ),
    };
  }

  it('renders nothing on the web (no Electron bridge)', () => {
    fake.available = false;
    const { element } = setup();

    expect(fake.recorded).toEqual([]);
    expect(element.querySelector('.sync__button')).toBeNull();
  });

  it('fetches the status lazily when rendered in desktop', () => {
    setup();
    expect(fake.recorded).toEqual(['refresh']);
  });

  it('shows an idle Cloud sync button when disconnected', () => {
    const { button } = setup();

    expect(button().textContent).toContain('Cloud sync');
    expect(button().getAttribute('aria-haspopup')).toBe('menu');
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the menu with Connect when disconnected', () => {
    const { element, fixture, items } = setup();
    element.querySelector<HTMLButtonElement>('.sync__button')!.click();
    fixture.detectChanges();
    TestBed.tick();

    expect(items()).toEqual(['Connect Google account']);
  });

  it('shows account, Sync now and Disconnect when connected', () => {
    fake.snapshot = status({ connected: true, accountEmail: 'me@gmail.com' });
    const { element, fixture, items } = setup();
    element.querySelector<HTMLButtonElement>('.sync__button')!.click();
    fixture.detectChanges();
    TestBed.tick();

    expect(element.textContent).toContain('me@gmail.com');
    expect(items()).toContain('Sync now');
    expect(items()).toContain('Disconnect');
  });

  it('starts a sync from the menu', () => {
    fake.snapshot = status({ connected: true });
    const { element, fixture } = setup();
    element.querySelector<HTMLButtonElement>('.sync__button')!.click();
    fixture.detectChanges();
    TestBed.tick();
    fake.recorded = [];

    const item = Array.from(element.querySelectorAll('[role="menuitem"]')).find(
      (node) => node.textContent?.trim() === 'Sync now',
    ) as HTMLButtonElement;
    item.click();
    fixture.detectChanges();

    expect(fake.recorded).toEqual(['start']);
  });

  it('signals a pending conflict and offers both explicit resolutions', () => {
    fake.snapshot = status({
      connected: true,
      conflictPending: true,
      conflictFile: 'conflict-2026-11-17T10-00-00.sqlite',
    });
    const { element, fixture, items, button } = setup();
    button().click();
    fixture.detectChanges();
    TestBed.tick();

    expect(button().textContent).toContain('Sync conflict');
    expect(element.textContent).toContain('conflict-2026-11-17T10-00-00.sqlite');
    expect(items()).toContain('Use remote version (replaces local)');
    expect(items()).toContain('Keep local version (force push)');
  });

  it('forwards the conflict resolution chosen by the user', () => {
    fake.snapshot = status({ connected: true, conflictPending: true });
    const { element, fixture } = setup();
    element.querySelector<HTMLButtonElement>('.sync__button')!.click();
    fixture.detectChanges();
    TestBed.tick();
    fake.recorded = [];

    const item = Array.from(element.querySelectorAll('[role="menuitem"]')).find(
      (node) => node.textContent?.includes('Keep local'),
    ) as HTMLButtonElement;
    item.click();
    fixture.detectChanges();

    expect(fake.recorded).toEqual(['resolve:keep-local']);
  });

  it('shows the backend error message in the menu', () => {
    fake.snapshot = status({ error: 'You appear to be offline…' });
    const { element, fixture } = setup();
    element.querySelector<HTMLButtonElement>('.sync__button')!.click();
    fixture.detectChanges();
    TestBed.tick();

    expect(element.textContent).toContain('You appear to be offline…');
  });

  it('reflects the in-flight state on the button label', () => {
    fake.snapshot = status({ connected: true, inFlight: true });
    const { button } = setup();

    expect(button().textContent).toContain('Syncing…');
  });
});
