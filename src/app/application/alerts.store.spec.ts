import { TestBed } from '@angular/core/testing';
import { ActivityStore } from './activity.store';
import { AlertsStore } from './alerts.store';
import { ActivityEntry } from '../domain/entities/activity.model';
import { ProjectAlert } from '../domain/entities/project-alert.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AlertRepository } from '../domain/ports/alert.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';

class MutableClock extends Clock {
  todayValue = '2026-12-15';

  nowIso(): string {
    return `${this.todayValue}T10:00:00.000Z`;
  }

  today(): string {
    return this.todayValue;
  }
}

class FakeAlertRepository extends AlertRepository {
  saved: readonly ProjectAlert[] = [];
  saveCalls = 0;

  constructor(private readonly initial: readonly ProjectAlert[] = []) {
    super();
  }

  load(): readonly ProjectAlert[] {
    return this.initial;
  }

  save(alerts: readonly ProjectAlert[]): void {
    this.saved = alerts;
    this.saveCalls += 1;
  }
}

class FakeActivityRepository extends ActivityRepository {
  saved: readonly ActivityEntry[] = [];
  load(): readonly ActivityEntry[] {
    return [];
  }
  save(entries: readonly ActivityEntry[]): void {
    this.saved = entries;
  }
}

let sequence = 0;
class FixedIdGenerator extends IdGenerator {
  next(): string {
    sequence += 1;
    return `alert-${sequence}`;
  }
}

function alert(overrides: Partial<ProjectAlert> = {}): ProjectAlert {
  return {
    id: 'a1',
    projectId: 'p1',
    title: 'Ship it',
    note: '',
    startDate: '2026-12-01',
    endDate: '2026-12-20',
    remindDaysBefore: 1,
    muted: false,
    snoozedUntil: null,
    lastNotifiedSlot: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('AlertsStore', () => {
  let repository: FakeAlertRepository;
  let clock: MutableClock;
  let store: AlertsStore;

  function setup(alerts: readonly ProjectAlert[] = []): void {
    TestBed.resetTestingModule();
    repository = new FakeAlertRepository(alerts);
    clock = new MutableClock();
    TestBed.configureTestingModule({
      providers: [
        { provide: AlertRepository, useValue: repository },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: Clock, useValue: clock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });
    TestBed.inject(ActivityStore).hydrate();
    store = TestBed.inject(AlertsStore);
    store.hydrate();
  }

  beforeEach(() => setup());

  it('hydrates from the repository', () => {
    setup([alert()]);

    expect(store.alerts()).toHaveLength(1);
    expect(store.today()).toBe('2026-12-15');
  });

  it('derives states from today and exposes them as today changes', () => {
    setup([alert({ startDate: '2026-12-20', endDate: '2026-12-20', remindDaysBefore: 0 })]);

    expect(store.stateOf(store.alerts()[0])).toBe('pending');

    // Midnight rollover: no data change, only the clock moved.
    clock.todayValue = '2026-12-20';
    store.refreshToday();
    expect(store.stateOf(store.alerts()[0])).toBe('due-soon');

    clock.todayValue = '2026-12-21';
    store.refreshToday();
    expect(store.stateOf(store.alerts()[0])).toBe('overdue');
  });

  it('orders alerts of a project by urgency and keeps other projects out', () => {
    setup([
      alert({ id: 'on-track', endDate: '2026-12-22' }),
      alert({ id: 'overdue', endDate: '2026-12-10' }),
      alert({ id: 'due-soon', endDate: '2026-12-16' }),
      alert({ id: 'other', projectId: 'p2', endDate: '2026-12-01' }),
    ]);

    expect(store.alertsOf('p1').map((item) => item.id)).toEqual([
      'overdue',
      'due-soon',
      'on-track',
    ]);
  });

  it('counts the alerts that need attention', () => {
    setup([
      alert({ id: 'overdue', endDate: '2026-12-10' }),
      alert({ id: 'due-soon', endDate: '2026-12-16' }),
      alert({ id: 'on-track', endDate: '2026-12-24' }),
    ]);

    expect(store.countsOf('p1')).toEqual({ total: 3, actionable: 2 });
  });

  it('creates an alert, persists it and logs it in the timeline', () => {
    const created = store.create('p1', {
      title: '  Review contract ',
      note: '',
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      remindDaysBefore: 2,
    });

    expect(created?.title).toBe('Review contract');
    expect(repository.saveCalls).toBe(1);
    expect(TestBed.inject(ActivityStore).entries()[0].type).toBe('alert.created');
  });

  it('rejects an invalid draft without persisting', () => {
    const created = store.create('p1', {
      title: '   ',
      note: '',
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      remindDaysBefore: 1,
    });

    expect(created).toBeNull();
    expect(repository.saveCalls).toBe(0);
  });

  it('updates an alert and logs the change', () => {
    setup([alert()]);

    expect(
      store.update('a1', {
        title: 'Ship it later',
        note: '',
        startDate: '2026-12-01',
        endDate: '2026-12-20',
        remindDaysBefore: 1,
      }),
    ).toBe(true);

    expect(store.alerts()[0].title).toBe('Ship it later');
    expect(TestBed.inject(ActivityStore).entries()[0].type).toBe('alert.updated');
  });

  it('removes an alert and logs it', () => {
    setup([alert()]);

    expect(store.remove('a1')).toBe(true);
    expect(store.alerts()).toHaveLength(0);
    expect(TestBed.inject(ActivityStore).entries()[0].type).toBe('alert.deleted');
  });

  it('snoozes until tomorrow without logging noise', () => {
    setup([alert()]);
    const entriesBefore = TestBed.inject(ActivityStore).entries().length;

    expect(store.snooze('a1')).toBe(true);

    expect(store.alerts()[0].snoozedUntil).toBe('2026-12-16');
    expect(store.alerts()[0].lastNotifiedSlot).toBeNull();
    expect(TestBed.inject(ActivityStore).entries()).toHaveLength(entriesBefore);
  });

  it('mutes and unmutes', () => {
    setup([alert()]);

    store.setMuted('a1', true);
    expect(store.alerts()[0].muted).toBe(true);

    store.setMuted('a1', false);
    expect(store.alerts()[0].muted).toBe(false);
  });

  it('marks a batch of alerts as notified in a single write', () => {
    setup([alert({ id: 'a1' }), alert({ id: 'a2' })]);

    store.markNotified(['a1', 'a2'], '09:03');

    expect(store.alerts().map((item) => item.lastNotifiedSlot)).toEqual([
      '2026-12-15T09:00',
      '2026-12-15T09:00',
    ]);
    expect(repository.saveCalls).toBe(1);
  });

  it('drops every alert of a deleted project', () => {
    setup([alert({ id: 'a1' }), alert({ id: 'a2', projectId: 'p2' })]);

    store.removeForProject('p1');

    expect(store.alerts().map((item) => item.id)).toEqual(['a2']);
  });
});
