import { Injectable } from '@angular/core';
import {
  isNoteKind,
  NoteAttachment,
  NoteKind,
  ProjectNote,
} from '../../domain/entities/project-note.model';
import { NoteRepository } from '../../domain/ports/note.repository';
import { createId } from '../id/create-id';

const STORAGE_KEY = 'track-work-notes-v1';

@Injectable({ providedIn: 'root' })
export class LocalStorageNoteRepository extends NoteRepository {
  load(): readonly ProjectNote[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['notes'])) {
        return [];
      }

      return parsed['notes']
        .map((value) => toNote(value))
        .filter((note): note is ProjectNote => note !== null);
    } catch {
      return [];
    }
  }

  save(notes: readonly ProjectNote[]): void {
    try {
      this.write(notes);
    } catch {
      // Ignore quota errors: notes stay available for the current session.
    }
  }

  override async persist(notes: readonly ProjectNote[]): Promise<void> {
    this.write(notes);
  }

  private write(notes: readonly ProjectNote[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, notes }));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toNote(value: unknown): ProjectNote | null {
  if (!isRecord(value)) {
    return null;
  }

  const title = typeof value['title'] === 'string' ? value['title'].trim() : '';
  const projectId = typeof value['projectId'] === 'string' ? value['projectId'] : '';
  if (!title || !projectId || !isNoteKind(value['kind'])) {
    return null;
  }

  const kind: NoteKind = value['kind'];

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    projectId,
    kind,
    title,
    body: typeof value['body'] === 'string' ? value['body'] : '',
    attachment: toAttachment(value['attachment']),
    createdAt:
      typeof value['createdAt'] === 'string' ? value['createdAt'] : new Date().toISOString(),
  };
}

function toAttachment(value: unknown): NoteAttachment | null {
  if (!isRecord(value)) {
    return null;
  }

  const fileName = typeof value['fileName'] === 'string' ? value['fileName'] : '';
  if (!fileName) {
    return null;
  }

  return {
    fileName,
    mimeType:
      typeof value['mimeType'] === 'string' ? value['mimeType'] : 'application/octet-stream',
    size: typeof value['size'] === 'number' && value['size'] >= 0 ? value['size'] : 0,
  };
}
