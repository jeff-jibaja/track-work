import { Injectable } from '@angular/core';
import { IDBPDatabase, openDB } from 'idb';
import { AttachmentRepository } from '../../domain/ports/attachment.repository';

const DB_NAME = 'track-work';
const DB_VERSION = 1;
const STORE = 'attachments';

/** Stores files in IndexedDB: localStorage is too small for images/documents. */
@Injectable({ providedIn: 'root' })
export class IndexedDbAttachmentRepository extends AttachmentRepository {
  private database: Promise<IDBPDatabase> | null = null;

  async save(id: string, file: Blob): Promise<void> {
    const db = await this.open();
    await db.put(STORE, file, id);
  }

  async load(id: string): Promise<Blob | null> {
    try {
      const db = await this.open();
      return (await db.get(STORE, id)) ?? null;
    } catch {
      return null;
    }
  }

  override async loadForReplacement(id: string): Promise<Blob | null> {
    const db = await this.open();
    return (await db.get(STORE, id)) ?? null;
  }

  async remove(id: string): Promise<void> {
    try {
      const db = await this.open();
      await db.delete(STORE, id);
    } catch {
      // Attachment already gone or storage unavailable.
    }
  }

  /** Clears the whole attachments store (HU-010 import replaces everything). */
  override async clearAttachments(): Promise<void> {
    try {
      const db = await this.open();
      await db.clear(STORE);
    } catch {
      // Storage unavailable: import continues, old binaries stay harmless.
    }
  }

  override async removeForReplacement(id: string): Promise<void> {
    const db = await this.open();
    await db.delete(STORE, id);
  }

  private open(): Promise<IDBPDatabase> {
    this.database ??= openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
      },
    });

    return this.database;
  }
}
