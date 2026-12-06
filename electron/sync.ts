/**
 * Google Drive sync of the encrypted database (HU-013).
 *
 * Full-file sync, no backend: the single object `track-work.sqlite` inside
 * Drive's `appDataFolder` (scope `drive.appdata`), still SQLCipher-encrypted
 * in the cloud. Pull-before-push with explicit conflicts — see
 * `sync-decision.ts` for the decision table.
 *
 * Guarantees:
 * - The live open database is NEVER uploaded: pushes go through a
 *   `VACUUM INTO` snapshot written to a temp file.
 * - Conflicts are surfaced (`conflict-<fecha>.sqlite` in userData) and
 *   resolved only by explicit user choice; no last-writer-wins.
 * - Sync state lives in the encrypted DB's `meta` table
 *   (`sync_last_modified_time`, `sync_account`, `sync_dirty`,
 *   `sync_conflict_file`).
 * - All IPC-facing methods resolve with a status snapshot; failures are
 *   reported as `status.error` and never crash the app or block startup.
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { google, type drive_v3 } from 'googleapis';
import type { SyncConflictChoice, SyncStatusPayload } from './bridge-model';
import { DesktopDatabase, getMeta, setMeta } from './database';
import {
  DRIVE_FILE_NAME,
  GoogleOAuthService,
  SyncError,
} from './oauth';
import {
  canResolveConflict,
  conflictFileName,
  decideSyncAction,
  SYNC_META,
} from './sync-decision';

/** Everything the sync service needs from the main process. */
export interface SyncDependencies {
  readonly oauth: GoogleOAuthService;
  /** The currently open encrypted database. */
  readonly requireDb: () => DesktopDatabase;
  /**
   * Atomically replaces the live DB file with `downloadedPath` (temp copy of
   * the remote) and reopens it in place; resolves with the new handle.
   */
  readonly reopenDatabase: (downloadedPath: string) => Promise<DesktopDatabase>;
  readonly userDataPath: () => string;
}

export class DriveSyncService {
  private inFlight = false;
  private lastError: string | null = null;
  private drive: drive_v3.Drive | null = null;
  /** Set when an operation replaced the local DB (pull / use-remote). */
  private replacedData = false;

  constructor(private readonly deps: SyncDependencies) {}

  async getStatus(): Promise<SyncStatusPayload> {
    const db = this.deps.requireDb();
    const configured = this.deps.oauth.isConfigured();
    const connected = this.deps.oauth.hasStoredTokens() && configured;

    return {
      available: true,
      configured,
      connected,
      accountEmail: connected ? await getMeta(db, SYNC_META.account) : null,
      lastSyncTime: await getMeta(db, SYNC_META.lastModifiedTime),
      conflictPending: (await getMeta(db, SYNC_META.conflictFile)) !== null,
      conflictFile: await getMeta(db, SYNC_META.conflictFile),
      inFlight: this.inFlight,
      error: this.lastError,
      dataReplaced: false,
    };
  }

  /**
   * Connects (interactive OAuth in the system browser) when there is no
   * account yet, then performs one full sync cycle.
   */
  async start(): Promise<SyncStatusPayload> {
    if (this.inFlight) {
      return this.getStatus();
    }
    this.inFlight = true;
    this.lastError = null;

    try {
      let client = await this.deps.oauth.getConnectedClient();
      if (!client) {
        client = await this.deps.oauth.connect();
        const email = this.deps.oauth.getAccountEmail();
        if (email) {
          await setMeta(this.deps.requireDb(), SYNC_META.account, email);
        }
      }

      await this.ensureDrive(client);
      await this.runCycle();

      return this.withError(null, {
        ...(await this.getStatus()),
        dataReplaced: this.consumeDataReplaced(),
      });
    } catch (error) {
      return this.withError(error, await this.getStatus());
    } finally {
      this.inFlight = false;
    }
  }

  async disconnect(): Promise<SyncStatusPayload> {
    this.lastError = null;
    try {
      await this.deps.oauth.disconnect();
    } catch (error) {
      return this.withError(error, await this.getStatus());
    }
    return this.getStatus();
  }

  /**
   * Resolves a pending conflict exactly as the user chose:
   * - `use-remote`: replace the local DB file with the saved remote copy.
   * - `keep-local`: snapshot + force push the local database.
   */
  async resolveConflict(choice: SyncConflictChoice): Promise<SyncStatusPayload> {
    if (this.inFlight) {
      return this.getStatus();
    }

    const db = this.deps.requireDb();
    const pending = (await getMeta(db, SYNC_META.conflictFile)) !== null;
    if (!canResolveConflict(pending, choice)) {
      return this.withError(
        new SyncError('drive-error', 'There is no pending conflict to resolve.'),
        await this.getStatus(),
      );
    }

    this.inFlight = true;
    this.lastError = null;
    try {
      const client = await this.deps.oauth.getConnectedClient();
      if (!client) {
        throw new SyncError('auth-failed', 'Connect your Google account first.');
      }
      await this.ensureDrive(client);

      if (choice === 'use-remote') {
        this.replacedData = true;
        await this.applyRemoteAsLocal();
      } else {
        await this.pushSnapshot();
      }

      await setMeta(this.deps.requireDb(), SYNC_META.conflictFile, '');
      return this.withError(null, {
        ...(await this.getStatus()),
        dataReplaced: this.consumeDataReplaced(),
      });
    } catch (error) {
      return this.withError(error, await this.getStatus());
    } finally {
      this.inFlight = false;
    }
  }

  // ---- internals ---------------------------------------------------------

  private async ensureDrive(client: NonNullable<Awaited<ReturnType<GoogleOAuthService['getConnectedClient']>>>): Promise<void> {
    this.drive = google.drive({ version: 'v3', auth: client });
  }

  /** One pull-before-push cycle, driven by the pure decision function. */
  private async runCycle(): Promise<void> {
    const db = this.deps.requireDb();
    const remote = await this.findRemoteFile();
    const decision = decideSyncAction({
      remote,
      lastSyncModifiedTime: await getMeta(db, SYNC_META.lastModifiedTime),
      localDirty: (await getMeta(db, SYNC_META.dirty)) === '1',
    });

    switch (decision) {
      case 'push':
        await this.pushSnapshot();
        break;
      case 'pull':
        await this.applyRemoteAsLocal();
        break;
      case 'conflict':
        await this.saveConflictCopy();
        break;
      case 'noop':
        break;
    }
  }

  /** Finds `track-work.sqlite` in `appDataFolder`, or null on first run. */
  private async findRemoteFile(): Promise<{ fileId: string; modifiedTime: string } | null> {
    const response = await this.drive!.files.list({
      spaces: 'appDataFolder',
      q: `name = '${DRIVE_FILE_NAME}'`,
      fields: 'files(id, modifiedTime)',
      pageSize: 2,
    });
    const file = response.data.files?.[0];
    if (!file?.id || !file.modifiedTime) {
      return null;
    }
    return { fileId: file.id, modifiedTime: file.modifiedTime };
  }

  /**
   * Push: `VACUUM INTO` a consistent snapshot (never the hot live file),
   * upload it as a full-file create/update, then record the new remote
   * `modifiedTime` and clear the dirty flag.
   */
  private async pushSnapshot(): Promise<void> {
    const db = this.deps.requireDb();
    const snapshot = path.join(os.tmpdir(), `track-work-sync-${crypto.randomUUID()}.sqlite`);
    await db.run('VACUUM INTO ?', snapshot);
    try {
      const remote = await this.findRemoteFile();
      const media = { mimeType: 'application/octet-stream', body: fs.createReadStream(snapshot) };
      // Full-file upload: `files.update` when the file exists, `files.create`
      // on first push. The response carries the new remote `modifiedTime`.
      const response = (remote
        ? await this.drive!.files.update({ fileId: remote.fileId, media, fields: 'modifiedTime' })
        : await this.drive!.files.create({
            requestBody: { name: DRIVE_FILE_NAME, parents: ['appDataFolder'] },
            media,
            fields: 'modifiedTime',
          })) as { data: { modifiedTime?: string | null } };

      const modifiedTime = response.data.modifiedTime;
      if (modifiedTime) {
        await setMeta(db, SYNC_META.lastModifiedTime, modifiedTime);
      }
      await setMeta(db, SYNC_META.dirty, '0');
    } finally {
      fs.rmSync(snapshot, { force: true });
    }
  }

  /**
   * Pull: download the remote encrypted file to a temp file, close the live
   * DB, replace the file in place and reopen it with the same password.
   */
  private async applyRemoteAsLocal(): Promise<void> {
    const remote = await this.findRemoteFile();
    if (!remote) {
      throw new SyncError('drive-error', 'The remote database no longer exists.');
    }

    const response = await this.drive!.files.get(
      { fileId: remote.fileId, alt: 'media' },
      { responseType: 'arraybuffer' },
    );
    const bytes = Buffer.from(response.data as ArrayBuffer);

    const livePath = path.join(this.deps.userDataPath(), DRIVE_FILE_NAME);
    const downloaded = `${livePath}.pull-${crypto.randomUUID()}`;
    fs.writeFileSync(downloaded, bytes);

    // Close the live database only once the full remote copy is on disk,
    // then swap the files and reopen at the canonical path.
    await this.deps.reopenDatabase(downloaded);
    fs.rmSync(downloaded, { force: true });

    const db = this.deps.requireDb();
    await setMeta(db, SYNC_META.lastModifiedTime, remote.modifiedTime);
    await setMeta(db, SYNC_META.dirty, '0');
    this.replacedData = true;
  }

  /**
   * Conflict: download the untouched remote copy to
   * `userData/conflict-<fecha>.sqlite` and flag it; the local database is
   * left exactly as it is until the user decides.
   */
  private async saveConflictCopy(): Promise<void> {
    const remote = await this.findRemoteFile();
    if (!remote) {
      return;
    }

    const response = await this.drive!.files.get(
      { fileId: remote.fileId, alt: 'media' },
      { responseType: 'arraybuffer' },
    );
    const fileName = conflictFileName();
    fs.writeFileSync(
      path.join(this.deps.userDataPath(), fileName),
      Buffer.from(response.data as ArrayBuffer),
    );

    await setMeta(this.deps.requireDb(), SYNC_META.conflictFile, fileName);
  }

  private async withError(
    error: unknown,
    status: SyncStatusPayload,
  ): Promise<SyncStatusPayload> {
    if (error === null) {
      this.lastError = null;
      return { ...status, error: null };
    }

    this.lastError = describeError(error);
    return { ...status, inFlight: false, error: this.lastError };
  }

  private consumeDataReplaced(): boolean {
    const value = this.replacedData;
    this.replacedData = false;
    return value;
  }
}

/** Maps known sync failures to actionable, user-facing messages. */
export function describeError(error: unknown): string {
  if (error instanceof SyncError) {
    return error.message;
  }
  const message = error instanceof Error ? error.message : String(error);
  // googleapis network failures surface as ENOTFOUND/EAI_AGAIN/timeout.
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|fetch failed|network/i.test(message)) {
    return 'You appear to be offline. Check your connection and try again — your data stays safe locally.';
  }
  if (/invalid_grant/i.test(message)) {
    return 'Your Google authorization expired or was revoked. Disconnect and connect again to restore sync.';
  }
  return `Sync failed: ${message}`;
}
