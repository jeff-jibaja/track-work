import { ProjectNote } from '../entities/project-note.model';

/** Persistence port for the notes of every project. */
export abstract class NoteRepository {
  abstract load(): readonly ProjectNote[];
  abstract save(notes: readonly ProjectNote[]): void;

  /** Awaitable persistence for edits that must roll back a replaced attachment. */
  async persist(notes: readonly ProjectNote[]): Promise<void> {
    this.save(notes);
  }
}
