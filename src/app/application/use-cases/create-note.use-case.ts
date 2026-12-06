import { inject, Injectable } from '@angular/core';
import {
  createNote,
  isFileNote,
  NoteDraft,
  ProjectNote,
} from '../../domain/entities/project-note.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';

export interface CreateNoteResult {
  readonly notes: readonly ProjectNote[];
  readonly note: ProjectNote;
}

/** Adds a note to a project. File notes require their file metadata. */
@Injectable({ providedIn: 'root' })
export class CreateNoteUseCase {
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  execute(
    notes: readonly ProjectNote[],
    projectId: string,
    draft: NoteDraft,
  ): CreateNoteResult | null {
    if (isFileNote(draft.kind) && !draft.attachment) {
      return null;
    }

    if (!isFileNote(draft.kind) && !draft.body.trim()) {
      return null;
    }

    const note = createNote(this.ids.next(), projectId, draft, this.clock.nowIso());
    return { notes: [note, ...notes], note };
  }
}
