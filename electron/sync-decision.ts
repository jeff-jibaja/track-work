/**
 * Pure pull-before-push decision logic for the Google Drive sync (HU-013).
 *
 * No Electron, Node or Drive imports: this module is shared verbatim by the
 * main process (which applies the decision) and the renderer/tests, so the
 * conflict rule has a single source of truth and can be unit-tested with
 * plain Vitest.
 *
 * The rule (closed product decision): the remote is never silently
 * overwritten and the local copy is never silently replaced. If the remote
 * changed since the last known sync AND the local database has unsynced
 * changes, the outcome is a conflict surfaced to the user.
 */

/** Metadata of `track-work.sqlite` as found in Drive's `appDataFolder`. */
export interface RemoteFileInfo {
  readonly fileId: string;
  /** RFC 3339 timestamp from Drive (`files.modifiedTime`). */
  readonly modifiedTime: string;
}

export interface SyncDecisionInput {
  /** `null` when the file does not exist in Drive yet (first push). */
  readonly remote: RemoteFileInfo | null;
  /** `modifiedTime` recorded after the last successful sync, from `meta`. */
  readonly lastSyncModifiedTime: string | null;
  /** True when local data changed since the last completed sync. */
  readonly localDirty: boolean;
}

// `push`:    no remote file (first push) or remote unchanged with local changes.
// `noop`:    remote unchanged and nothing local to send.
// `pull`:    remote newer, local copy clean.
// `conflict`:remote newer + local unsynced changes — never overwrite silently.
export type SyncAction = 'push' | 'noop' | 'pull' | 'conflict';

/**
 * Compares two RFC 3339 timestamps by absolute time. Unparsable values are
 * treated as "unknown/oldest" rather than throwing, so a malformed clock
 * never crashes the sync — it just degrades to the safe (conflict) path.
 */
export function timeValue(iso: string | null): number {
  if (iso === null) {
    return Number.NEGATIVE_INFINITY;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/** True when `candidate` is strictly newer than `baseline`. */
export function timeIsNewer(candidate: string | null, baseline: string | null): boolean {
  return timeValue(candidate) > timeValue(baseline);
}

/**
 * The pull-before-push decision table:
 *
 * | remote            | localDirty | lastSync           | action   |
 * |-------------------|------------|--------------------|----------|
 * | missing           | *          | *                  | push     |
 * | unchanged-or-old  | true       | any                | push     |
 * | unchanged-or-old  | false      | any                | noop     |
 * | newer             | false      | any                | pull     |
 * | newer             | true       | any (incl. null)   | conflict |
 *
 * "Unchanged" means `remote.modifiedTime <= lastSyncModifiedTime`. When
 * `lastSyncModifiedTime` is null the device has never seen the remote file,
 * so any existing remote counts as newer (safe side).
 */
export function decideSyncAction(input: SyncDecisionInput): SyncAction {
  if (input.remote === null) {
    return 'push';
  }

  const remoteTime = timeValue(input.remote.modifiedTime);
  if (!Number.isFinite(remoteTime)) {
    // Unparsable remote clock: treated as "unknown, possibly newer" — the
    // safe side is never to overwrite silently.
    const action: SyncAction = input.localDirty ? 'conflict' : 'pull';
    return action;
  }

  const remoteKnown = remoteTime <= timeValue(input.lastSyncModifiedTime);

  // Local SyncAction annotations keep the literal-return control flow from
  // narrowing the function's declared return type.
  if (!remoteKnown) {
    const action: SyncAction = input.localDirty ? 'conflict' : 'pull';
    return action;
  }

  const action: SyncAction = input.localDirty ? 'push' : 'noop';
  return action;
}

/**
 * File name for the downloaded remote copy when a conflict is detected:
 * `conflict-<fecha>.sqlite` inside `userData`, per the spec.
 */
export function conflictFileName(at: Date = new Date()): string {
  const stamp = at
    .toISOString()
    .replace(/[:]/g, '-')
    .replace(/\.[0-9]{3}Z$/, '');
  return `conflict-${stamp}.sqlite`;
}

/** `meta` keys used by the sync feature (stored inside the encrypted DB). */
export const SYNC_META = {
  /** Drive `modifiedTime` captured after the last successful push/pull. */
  lastModifiedTime: 'sync_last_modified_time',
  /** Google account email shown in the UI. */
  account: 'sync_account',
  /** `'1'` while local data has changes that were not pushed yet. */
  dirty: 'sync_dirty',
  /** File name of the saved remote copy while a conflict is pending. */
  conflictFile: 'sync_conflict_file',
} as const;

/** Conflict resolution choices exposed over IPC. */
export type SyncConflictChoice = 'use-remote' | 'keep-local';

/**
 * Decides whether a pending conflict can be resolved with the given choice.
 * Kept pure so both resolution paths and their tests share one gate.
 */
export function canResolveConflict(pending: boolean, choice: SyncConflictChoice): boolean {
  return pending && (choice === 'use-remote' || choice === 'keep-local');
}
