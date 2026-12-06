import { Injectable } from '@angular/core';
import { isNoteKind, ProjectNote } from '../../domain/entities/project-note.model';
import { NoteRepository } from '../../domain/ports/note.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the notes port. Cached in memory so the
 * synchronous port holds; the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcNoteRepository extends NoteRepository {
  private cache: readonly ProjectNote[] | null = null;

  /** Loads the persisted notes into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    this.cache = (await bridge.notes.load()).flatMap((note) =>
      isNoteKind(note.kind)
        ? [
            {
              id: note.id,
              projectId: note.projectId,
              kind: note.kind,
              title: note.title,
              body: note.body,
              attachment: note.attachment,
              createdAt: note.createdAt,
            },
          ]
        : [],
    );
  }

  load(): readonly ProjectNote[] {
    return this.cache ?? [];
  }

  save(notes: readonly ProjectNote[]): void {
    this.cache = notes;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.notes.save(notes).catch(() => undefined);
    }
  }

  override async persist(notes: readonly ProjectNote[]): Promise<void> {
    const bridge = desktopBridge();
    if (bridge) {
      await bridge.notes.save(notes);
    }
    this.cache = notes;
  }
}
