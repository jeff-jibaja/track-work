import { Injectable } from '@angular/core';
import {
  createNote,
  isFileNote,
  NoteDraft,
  ProjectNote,
} from '../../domain/entities/project-note.model';

export interface UpdateNoteResult {
  readonly notes: readonly ProjectNote[];
  readonly before: ProjectNote;
  readonly note: ProjectNote;
}

/** Updates editable note fields while preserving its identity and origin. */
@Injectable({ providedIn: 'root' })
export class UpdateNoteUseCase {
  execute(
    notes: readonly ProjectNote[],
    noteId: string,
    draft: NoteDraft,
  ): UpdateNoteResult | null {
    const before = notes.find((note) => note.id === noteId);
    if (!before) {
      return null;
    }

    if (isFileNote(before.kind) && !draft.attachment) {
      return null;
    }
    if (!isFileNote(before.kind) && !draft.body.trim()) {
      return null;
    }

    const note = createNote(
      before.id,
      before.projectId,
      { ...draft, kind: before.kind },
      before.createdAt,
    );

    return {
      before,
      note,
      notes: notes.map((candidate) => (candidate.id === noteId ? note : candidate)),
    };
  }
}
