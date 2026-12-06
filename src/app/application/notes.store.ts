import { computed, inject, Injectable, signal } from '@angular/core';
import { isFileNote, NoteDraft, ProjectNote } from '../domain/entities/project-note.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { NoteRepository } from '../domain/ports/note.repository';
import { ActivityStore } from './activity.store';
import { describeNoteCreated, describeNoteDeleted, describeNoteUpdated } from './describe-changes';
import { SubtasksStore } from './subtasks.store';
import { CreateNoteUseCase } from './use-cases/create-note.use-case';
import { DeleteNoteUseCase } from './use-cases/delete-note.use-case';
import { UpdateNoteUseCase } from './use-cases/update-note.use-case';

const NO_NOTES: readonly ProjectNote[] = [];

/**
 * Notes of every project. File bytes go to IndexedDB; only metadata is kept in
 * the state and in localStorage.
 */
@Injectable({ providedIn: 'root' })
export class NotesStore {
  private readonly repository = inject(NoteRepository);
  private readonly attachments = inject(AttachmentRepository);
  private readonly activity = inject(ActivityStore);
  private readonly subtasks = inject(SubtasksStore);
  private readonly createNote = inject(CreateNoteUseCase);
  private readonly deleteNote = inject(DeleteNoteUseCase);
  private readonly updateNote = inject(UpdateNoteUseCase);

  private readonly state = signal<readonly ProjectNote[]>([]);

  readonly notes = this.state.asReadonly();

  private readonly grouped = computed<ReadonlyMap<string, readonly ProjectNote[]>>(() => {
    const grouped = new Map<string, ProjectNote[]>();
    const sorted = [...this.state()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    for (const note of sorted) {
      const list = grouped.get(note.projectId);
      if (list) {
        list.push(note);
      } else {
        grouped.set(note.projectId, [note]);
      }
    }

    return grouped;
  });

  hydrate(): void {
    this.state.set(this.repository.load());
  }

  notesFor(projectId: string): readonly ProjectNote[] {
    return this.grouped().get(projectId) ?? NO_NOTES;
  }

  /**
   * Notes of several projects (a node plus its ancestors), newest first.
   * Used by the consolidated view; the caller annotates the origin project.
   */
  notesForScope(projectIds: readonly string[]): readonly ProjectNote[] {
    const ids = new Set(projectIds);
    return [...this.state()]
      .filter((note) => ids.has(note.projectId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** File based notes of a project, used when a subtask references project files. */
  filesFor(projectId: string): readonly ProjectNote[] {
    return this.notesFor(projectId).filter((note) => isFileNote(note.kind));
  }

  /** File notes across a scope, used to link subtasks to inherited notes. */
  filesForScope(projectIds: readonly string[]): readonly ProjectNote[] {
    return this.notesForScope(projectIds).filter((note) => isFileNote(note.kind));
  }

  async create(
    projectId: string,
    draft: NoteDraft,
    file: File | null,
  ): Promise<ProjectNote | null> {
    const result = this.createNote.execute(this.state(), projectId, draft);
    if (!result) {
      return null;
    }

    try {
      if (file) {
        await this.attachments.save(result.note.id, file);
      }
    } catch {
      return null;
    }

    this.state.set(result.notes);
    this.repository.save(result.notes);
    this.activity.record({
      projectId,
      type: 'note.created',
      subject: result.note.title,
      details: describeNoteCreated(result.note),
    });

    return result.note;
  }

  /**
   * Updates a note in its original project. When replacing a file, retain a
   * snapshot so a failed metadata write can restore the previous binary.
   */
  async update(noteId: string, draft: NoteDraft, file: File | null): Promise<ProjectNote | null> {
    const result = this.updateNote.execute(this.state(), noteId, draft);
    if (!result) {
      return null;
    }

    const { before, note, notes } = result;
    const changed =
      file !== null ||
      before.title !== note.title ||
      before.body !== note.body ||
      !sameAttachment(before, note);
    if (!changed) {
      return before;
    }

    let previousAttachment: Blob | null = null;
    let replacementStored = false;
    try {
      if (file) {
        previousAttachment = await this.attachments.loadForReplacement(note.id);
        await this.attachments.save(note.id, file);
        replacementStored = true;
      }
      await this.repository.persist(notes);
    } catch {
      if (replacementStored) {
        try {
          if (previousAttachment) {
            await this.attachments.save(note.id, previousAttachment);
          } else {
            await this.attachments.removeForReplacement(note.id);
          }
        } catch {
          // Keep the prior metadata and report the failed save to the editor.
        }
      }
      try {
        await this.repository.persist(this.state());
      } catch {
        // A failed write leaves the in-memory note unchanged; retrying the old
        // snapshot also repairs a partial commit from a storage adapter.
      }
      return null;
    }

    this.state.set(notes);
    this.activity.record({
      projectId: before.projectId,
      type: 'note.updated',
      subject: note.title,
      details: describeNoteUpdated(before, note, file !== null),
    });

    return note;
  }

  /**
   * Replaces the body of a text note (HU-016): toggling a task-list checkbox
   * in a rendered note rewrites its Markdown and persists it. The metadata
   * (title, kind, attachment) is untouched.
   */
  updateBody(noteId: string, body: string): void {
    const note = this.state().find((candidate) => candidate.id === noteId);
    if (!note || note.body === body) {
      return;
    }

    const updated: ProjectNote = { ...note, body };
    this.state.set(this.state().map((n) => (n.id === noteId ? updated : n)));
    this.repository.save(this.state());
    this.activity.record({
      projectId: note.projectId,
      type: 'note.updated',
      subject: note.title,
      details: [{ label: 'markdown', from: '', to: 'edited' }],
    });
  }

  async delete(noteId: string): Promise<boolean> {
    const note = this.state().find((candidate) => candidate.id === noteId);
    if (!note) {
      return false;
    }

    const next = this.deleteNote.execute(this.state(), noteId);
    if (next === this.state()) {
      return false;
    }

    this.state.set(next);
    this.repository.save(next);
    this.subtasks.unlinkNoteEverywhere(note.id, note.title);

    if (note.attachment) {
      try {
        await this.attachments.remove(note.id);
      } catch {
        // The metadata is gone; a stray blob is harmless.
      }
    }

    this.activity.record({
      projectId: note.projectId,
      type: 'note.deleted',
      subject: note.title,
      details: describeNoteDeleted(note),
    });

    return true;
  }

  readAttachment(noteId: string): Promise<Blob | null> {
    return this.attachments.load(noteId);
  }

  /**
   * Cascade helper (HU-009): removes the notes of a set of doomed projects
   * together with their binaries, without recording activity (the caller
   * prunes the whole subtree timeline).
   */
  removeForProjects(projectIds: readonly string[]): void {
    const ids = new Set(projectIds);
    const doomed = this.state().filter((note) => ids.has(note.projectId));
    if (!doomed.length) {
      return;
    }

    this.state.set(this.state().filter((note) => !ids.has(note.projectId)));
    this.repository.save(this.state());
    this.subtasks.unlinkNotesSilently(doomed.map((note) => note.id));

    for (const note of doomed) {
      if (note.attachment) {
        void this.attachments.remove(note.id).catch(() => undefined);
      }
    }
  }
}

function sameAttachment(left: ProjectNote, right: ProjectNote): boolean {
  return (
    left.attachment?.fileName === right.attachment?.fileName &&
    left.attachment?.mimeType === right.attachment?.mimeType &&
    left.attachment?.size === right.attachment?.size
  );
}
