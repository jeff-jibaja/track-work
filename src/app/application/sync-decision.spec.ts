import {
  canResolveConflict,
  conflictFileName,
  decideSyncAction,
  SYNC_META,
  timeIsNewer,
  timeValue,
} from '../../../electron/sync-decision';

describe('sync-decision (HU-013 pull-before-push)', () => {
  const T1 = '2026-11-17T10:00:00.000Z';
  const T2 = '2026-11-17T11:00:00.000Z';

  const remoteAt = (modifiedTime: string) => ({ fileId: 'abc', modifiedTime });

  describe('timeValue', () => {
    it('parses RFC 3339 timestamps to epoch milliseconds', () => {
      expect(timeValue(T1)).toBe(Date.parse(T1));
    });

    it('treats null as the oldest possible value', () => {
      expect(timeValue(null)).toBe(Number.NEGATIVE_INFINITY);
    });

    it('treats a malformed timestamp as the oldest possible value', () => {
      expect(timeValue('not-a-date')).toBe(Number.NEGATIVE_INFINITY);
    });
  });

  describe('timeIsNewer', () => {
    it('detects a strictly newer remote', () => {
      expect(timeIsNewer(T2, T1)).toBe(true);
    });

    it('does not treat equal timestamps as newer', () => {
      expect(timeIsNewer(T1, T1)).toBe(false);
    });

    it('does not treat an older remote as newer', () => {
      expect(timeIsNewer(T1, T2)).toBe(false);
    });

    it('treats any real timestamp as newer than a missing baseline', () => {
      expect(timeIsNewer(T1, null)).toBe(true);
    });

    it('never reports newer when both sides are unknown', () => {
      expect(timeIsNewer(null, null)).toBe(false);
    });
  });

  describe('decideSyncAction', () => {
    it('pushes to create the file when the remote does not exist', () => {
      expect(
        decideSyncAction({ remote: null, lastSyncModifiedTime: null, localDirty: true }),
      ).toBe('push');
    });

    it('pushes even when clean if there is no remote file yet', () => {
      expect(
        decideSyncAction({ remote: null, lastSyncModifiedTime: T1, localDirty: false }),
      ).toBe('push');
    });

    it('pushes when the remote is unchanged and the local copy is dirty', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T1), lastSyncModifiedTime: T1, localDirty: true }),
      ).toBe('push');
    });

    it('pushes when the remote is older than the last sync and local is dirty', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T1), lastSyncModifiedTime: T2, localDirty: true }),
      ).toBe('push');
    });

    it('does nothing when the remote is unchanged and the local copy is clean', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T1), lastSyncModifiedTime: T1, localDirty: false }),
      ).toBe('noop');
    });

    it('pulls when the remote is newer and the local copy is clean', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T2), lastSyncModifiedTime: T1, localDirty: false }),
      ).toBe('pull');
    });

    it('pulls when the remote is newer even with no recorded last sync and clean local', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T2), lastSyncModifiedTime: null, localDirty: false }),
      ).toBe('pull');
    });

    it('flags a conflict when the remote is newer AND the local copy is dirty', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T2), lastSyncModifiedTime: T1, localDirty: true }),
      ).toBe('conflict');
    });

    it('flags a conflict when the device never synced but remote exists and local is dirty', () => {
      expect(
        decideSyncAction({ remote: remoteAt(T2), lastSyncModifiedTime: null, localDirty: true }),
      ).toBe('conflict');
    });

    it('never suggests a silent overwrite: dirty local + unknown baseline is conflict', () => {
      const action = decideSyncAction({
        remote: remoteAt('garbage'),
        lastSyncModifiedTime: T1,
        localDirty: true,
      });
      // Malformed remote time reads as "unknown" → newest → safe side.
      expect(action).toBe('conflict');
    });
  });

  describe('conflictFileName', () => {
    it('follows the `conflict-<fecha>.sqlite` contract', () => {
      expect(conflictFileName(new Date('2026-11-17T09:30:00.000Z'))).toBe(
        'conflict-2026-11-17T09-30-00.sqlite',
      );
    });

    it('produces filesystem-safe names (no colons) and the .sqlite extension', () => {
      const name = conflictFileName();
      expect(name.startsWith('conflict-')).toBe(true);
      expect(name.endsWith('.sqlite')).toBe(true);
      expect(name).not.toContain(':');
    });
  });

  describe('canResolveConflict', () => {
    it('allows both choices when a conflict is pending', () => {
      expect(canResolveConflict(true, 'use-remote')).toBe(true);
      expect(canResolveConflict(true, 'keep-local')).toBe(true);
    });

    it('rejects any resolution attempt without a pending conflict', () => {
      expect(canResolveConflict(false, 'use-remote')).toBe(false);
      expect(canResolveConflict(false, 'keep-local')).toBe(false);
    });
  });

  describe('SYNC_META keys', () => {
    it('uses the documented meta key names', () => {
      expect(SYNC_META.lastModifiedTime).toBe('sync_last_modified_time');
      expect(SYNC_META.account).toBe('sync_account');
      expect(SYNC_META.dirty).toBe('sync_dirty');
      expect(SYNC_META.conflictFile).toBe('sync_conflict_file');
    });
  });
});
