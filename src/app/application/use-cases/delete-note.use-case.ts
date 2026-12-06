import { Injectable } from '@angular/core';
import { ProjectNote } from '../../domain/entities/project-note.model';

/** Removes a note from the project. */
@Injectable({ providedIn: 'root' })
export class DeleteNoteUseCase {
  execute(notes: readonly ProjectNote[], noteId: string): readonly ProjectNote[] {
    return notes.filter((note) => note.id !== noteId);
  }
}
