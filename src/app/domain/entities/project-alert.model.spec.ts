import {
  addDays,
  alertState,
  applyAlertDraft,
  createAlert,
  isActionable,
  isReminderDue,
  lastSlotOf,
  markNotified,
  ProjectAlert,
  setAlertMuted,
  snoozeUntilTomorrow,
  toRemindDays,
} from './project-alert.model';

function alert(overrides: Partial<ProjectAlert> = {}): ProjectAlert {
  return {
    id: 'alert-1',
    projectId: 'project-1',
    title: 'Ship the release',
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

describe('addDays', () => {
  it('crosses month and year boundaries without timezone drift', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-15', 0)).toBe('2026-12-15');
    expect(addDays('2026-12-15', 30)).toBe('2027-01-14');
  });
});

describe('toRemindDays', () => {
  it('falls back to the default for unusable values', () => {
    expect(toRemindDays('nope')).toBe(1);
    expect(toRemindDays(null)).toBe(1);
    expect(toRemindDays(undefined)).toBe(1);
  });

  it('clamps to a sane range', () => {
    expect(toRemindDays(-4)).toBe(0);
    expect(toRemindDays(2.7)).toBe(2);
    expect(toRemindDays(99)).toBe(30);
  });
});

describe('alertState', () => {
  it('is overdue the day after the end date', () => {
    expect(alertState(alert(), '2026-12-21')).toBe('overdue');
  });

  it('is due soon from the warning window up to the end date', () => {
    expect(alertState(alert(), '2026-12-19')).toBe('due-soon');
    expect(alertState(alert(), '2026-12-20')).toBe('due-soon');
  });

  it('is on track before the warning window', () => {
    expect(alertState(alert(), '2026-12-18')).toBe('on-track');
    expect(alertState(alert(), '2026-12-01')).toBe('on-track');
  });

  it('is pending before the start date, even if the window opened early', () => {
    const early = alert({ startDate: '2026-12-18', remindDaysBefore: 7 });
    expect(alertState(early, '2026-12-15')).toBe('pending');
  });

  it('is due soon the same day when the window is zero', () => {
    expect(alertState(alert({ remindDaysBefore: 0 }), '2026-12-20')).toBe('due-soon');
    expect(alertState(alert({ remindDaysBefore: 0 }), '2026-12-19')).toBe('on-track');
  });

  it('treats a one-day alert as due soon from its only day', () => {
    const single = alert({ startDate: '2026-12-20', endDate: '2026-12-20' });
    expect(alertState(single, '2026-12-20')).toBe('due-soon');
  });

  it('flags only due soon and overdue as actionable', () => {
    expect(isActionable('overdue')).toBe(true);
    expect(isActionable('due-soon')).toBe(true);
    expect(isActionable('on-track')).toBe(false);
    expect(isActionable('pending')).toBe(false);
  });
});

describe('lastSlotOf', () => {
  it('returns nothing before the first slot of the day', () => {
    expect(lastSlotOf('08:59')).toBeNull();
    expect(lastSlotOf('00:10')).toBeNull();
  });

  it('returns the most recent slot already reached', () => {
    expect(lastSlotOf('09:00')).toBe('09:00');
    expect(lastSlotOf('12:30')).toBe('09:00');
    expect(lastSlotOf('15:00')).toBe('15:00');
    expect(lastSlotOf('16:59')).toBe('15:00');
    expect(lastSlotOf('17:00')).toBe('17:00');
    expect(lastSlotOf('23:59')).toBe('17:00');
  });
});

describe('isReminderDue', () => {
  const inside = alert({ endDate: '2026-12-20', remindDaysBefore: 1 });

  it('notifies inside the warning window', () => {
    expect(isReminderDue(inside, '2026-12-19', '09:00')).toBe(true);
  });

  it('stays quiet before the window, before the start and after the end', () => {
    expect(isReminderDue(inside, '2026-12-18', '09:00')).toBe(false);
    expect(isReminderDue(alert({ startDate: '2026-12-20' }), '2026-12-19', '09:00')).toBe(false);
    expect(isReminderDue(inside, '2026-12-21', '09:00')).toBe(false);
  });

  it('stays quiet before the first slot of the day', () => {
    expect(isReminderDue(inside, '2026-12-19', '08:30')).toBe(false);
  });

  it('notifies once per slot and again on the next slot', () => {
    const morning = markNotified(inside, '2026-12-19', '09:10');
    expect(morning.lastNotifiedSlot).toBe('2026-12-19T09:00');
    expect(isReminderDue(morning, '2026-12-19', '09:30')).toBe(false);
    expect(isReminderDue(morning, '2026-12-19', '15:00')).toBe(true);
    expect(isReminderDue(morning, '2026-12-20', '09:00')).toBe(true);
  });

  it('catches up a single time when the app opens after several slots', () => {
    const notified = markNotified(inside, '2026-12-19', '09:05');
    expect(isReminderDue(notified, '2026-12-19', '23:00')).toBe(true);
    expect(markNotified(notified, '2026-12-19', '23:00').lastNotifiedSlot).toBe(
      '2026-12-19T17:00',
    );
  });

  it('respects mute and snooze', () => {
    expect(isReminderDue(setAlertMuted(inside, true), '2026-12-19', '09:00')).toBe(false);
    expect(
      isReminderDue(alert({ snoozedUntil: '2026-12-20' }), '2026-12-19', '09:00'),
    ).toBe(false);
    expect(
      isReminderDue(alert({ snoozedUntil: '2026-12-20' }), '2026-12-20', '09:00'),
    ).toBe(true);
  });
});

describe('snoozeUntilTomorrow', () => {
  it('resumes the next local day and re-arms the current one', () => {
    const due = alert({ startDate: '2026-12-10', endDate: '2026-12-16', remindDaysBefore: 0 });
    const notified = markNotified(due, '2026-12-15', '09:05');
    const snoozed = snoozeUntilTomorrow(notified, '2026-12-15');
    expect(snoozed.snoozedUntil).toBe('2026-12-16');
    expect(snoozed.lastNotifiedSlot).toBeNull();
    expect(isReminderDue(snoozed, '2026-12-15', '15:00')).toBe(false);
    expect(isReminderDue(snoozed, '2026-12-16', '09:00')).toBe(true);
  });
});

describe('createAlert', () => {
  it('trims the text and stores the window', () => {
    const created = createAlert(
      'a1',
      'p1',
      {
        title: '  Review contract  ',
        note: '  with legal  ',
        startDate: '2026-12-01',
        endDate: '2026-12-05',
        remindDaysBefore: 2,
      },
      '2026-11-30T10:00:00.000Z',
    );

    expect(created?.title).toBe('Review contract');
    expect(created?.note).toBe('with legal');
    expect(created?.remindDaysBefore).toBe(2);
    expect(created?.muted).toBe(false);
    expect(created?.lastNotifiedSlot).toBeNull();
  });

  it('rejects an empty title, bad dates or an inverted range', () => {
    const base = {
      title: 'Alert',
      note: '',
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      remindDaysBefore: 1,
    };

    expect(createAlert('a1', 'p1', { ...base, title: '   ' }, 'now')).toBeNull();
    expect(createAlert('a1', 'p1', { ...base, startDate: '01/12/2026' }, 'now')).toBeNull();
    expect(createAlert('a1', 'p1', { ...base, endDate: '2026-11-30' }, 'now')).toBeNull();
    expect(createAlert('a1', 'p1', { ...base, endDate: '2026-12-01' }, 'now')).not.toBeNull();
  });
});

describe('applyAlertDraft', () => {
  const draft = {
    title: 'Renamed',
    note: '',
    startDate: '2026-12-01',
    endDate: '2026-12-20',
    remindDaysBefore: 1,
  };

  it('keeps the notification stamp when the schedule did not change', () => {
    const notified = markNotified(alert(), '2026-12-19', '09:05');
    expect(applyAlertDraft(notified, draft)?.lastNotifiedSlot).toBe('2026-12-19T09:00');
  });

  it('re-arms the alert when the window or the end date changes', () => {
    const notified = markNotified(alert(), '2026-12-19', '09:05');
    expect(
      applyAlertDraft(notified, { ...draft, remindDaysBefore: 3 })?.lastNotifiedSlot,
    ).toBeNull();
    expect(applyAlertDraft(notified, { ...draft, endDate: '2026-12-22' })?.lastNotifiedSlot).toBeNull();
  });

  it('rejects an invalid draft', () => {
    expect(applyAlertDraft(alert(), { ...draft, title: '' })).toBeNull();
  });
});
