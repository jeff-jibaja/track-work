import { TestBed } from '@angular/core/testing';
import type { AlertNotificationPayload, AlertPayload } from '../../../electron/bridge-model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AlertRepository } from '../domain/ports/alert.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { ProjectRepository } from '../domain/ports/project.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { ProjectAlert } from '../domain/entities/project-alert.model';
import { Project } from '../domain/entities/project.model';
import { ActivityStore } from './activity.store';
import { AlertReminderService } from './alert-reminder.service';
import { AlertsStore } from './alerts.store';

const PROJECT: Project = {
  id: 'p1',
  title: 'Sprint 25',
  description: '',
  startDate: '2026-12-01',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-12-01T00:00:00.000Z',
};

function alert(overrides: Partial<ProjectAlert> = {}): ProjectAlert {
  return {
    id: 'a1',
    projectId: 'p1',
    title: 'Ship it',
    note: '',
    startDate: '2026-12-15',
    endDate: '2026-12-20',
    remindDaysBefore: 1,
    muted: false,
    snoozedUntil: null,
    lastNotifiedSlot: null,
    createdAt: '2026-12-15T09:00:00.000Z',
    ...overrides,
  };
}

class MutableClock extends Clock {
  now = '2026-12-19T10:30:00';

  nowIso(): string {
    return this.now;
  }

  today(): string {
    return this.now.slice(0, 10);
  }
}

class FakeAlertRepository extends AlertRepository {
  saved: readonly ProjectAlert[] = [];

  constructor(private readonly initial: readonly ProjectAlert[]) {
    super();
  }

  load(): readonly ProjectAlert[] {
    return this.initial;
  }

  save(alerts: readonly ProjectAlert[]): void {
    this.saved = alerts;
  }
}

class FakeProjectRepository extends ProjectRepository {
  load(): readonly Project[] {
    return [PROJECT];
  }

  save(): void {}
}

class FakeActivityRepository extends ActivityRepository {
  load(): readonly ActivityEntry[] {
    return [];
  }

  save(): void {}
}

class FixedIdGenerator extends IdGenerator {
  next(): string {
    return 'generated-id';
  }
}

interface AlertsBridgeStub {
  alerts: {
    load(): Promise<readonly AlertPayload[]>;
    save(): Promise<void>;
    notify(notification: AlertNotificationPayload): Promise<void>;
    onTick(handler: () => void): () => void;
    onOpen(): () => void;
  };
}

class FakeAlertsBridge implements AlertsBridgeStub {
  readonly notifications: AlertNotificationPayload[] = [];
  private tick: (() => void) | null = null;

  readonly alerts = {
    load: () => Promise.resolve([]),
    save: () => Promise.resolve(),
    notify: (notification: AlertNotificationPayload) => {
      this.notifications.push(notification);
      return Promise.resolve();
    },
    onTick: (handler: () => void) => {
      this.tick = handler;
      return () => {
        this.tick = null;
      };
    },
    onOpen: () => () => undefined,
  };

  fireTick(): void {
    this.tick?.();
  }

  get subscribed(): boolean {
    return this.tick !== null;
  }
}

describe('AlertReminderService', () => {
  let clock: MutableClock;
  let alerts: FakeAlertRepository;
  let bridge: FakeAlertsBridge;
  let service: AlertReminderService;

  function boot(initial: readonly ProjectAlert[] = [alert()]): void {
    TestBed.resetTestingModule();
    clock = new MutableClock();
    alerts = new FakeAlertRepository(initial);
    bridge = new FakeAlertsBridge();
    Object.defineProperty(window, 'trackwork', { value: bridge, configurable: true });

    TestBed.configureTestingModule({
      providers: [
        { provide: AlertRepository, useValue: alerts },
        { provide: ProjectRepository, useValue: new FakeProjectRepository() },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: Clock, useValue: clock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });

    TestBed.inject(ActivityStore).hydrate();
    TestBed.inject(AlertsStore).hydrate();
    service = TestBed.inject(AlertReminderService);
    service.start();
  }

  afterEach(() => {
    service?.stop();
    TestBed.resetTestingModule();
    Object.defineProperty(window, 'trackwork', { value: undefined, configurable: true });
  });

  it('notifies due alerts on start and once per slot', () => {
    boot();

    expect(bridge.notifications).toHaveLength(1);
    expect(bridge.notifications[0]).toEqual({
      title: 'Ship it',
      body: 'Sprint 25 · Ends tomorrow',
      projectId: 'p1',
      alertId: 'a1',
    });
    expect(alerts.saved[0].lastNotifiedSlot).toBe('2026-12-19T09:00');

    bridge.fireTick();
    expect(bridge.notifications).toHaveLength(1);

    clock.now = '2026-12-19T15:05:00';
    bridge.fireTick();
    expect(bridge.notifications).toHaveLength(2);
    expect(alerts.saved[0].lastNotifiedSlot).toBe('2026-12-19T15:00');
  });

  it('stays quiet outside the warning window, when muted or snoozed', () => {
    boot([alert({ muted: true })]);
    expect(bridge.notifications).toHaveLength(0);

    service.stop();
    boot([alert({ snoozedUntil: '2026-12-20' })]);
    expect(bridge.notifications).toHaveLength(0);

    service.stop();
    boot([alert({ endDate: '2026-12-25' })]);
    expect(bridge.notifications).toHaveLength(0);
  });

  it('re-arms the next day at the first slot', () => {
    boot();
    clock.now = '2026-12-20T09:10:00';
    bridge.fireTick();

    expect(bridge.notifications).toHaveLength(2);
    expect(alerts.saved[0].lastNotifiedSlot).toBe('2026-12-20T09:00');
  });

  it('unsubscribes from the heartbeat on stop', () => {
    boot();
    expect(bridge.subscribed).toBe(true);

    service.stop();
    expect(bridge.subscribed).toBe(false);
  });
});
