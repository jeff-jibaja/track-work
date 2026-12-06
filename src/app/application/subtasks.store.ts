import { computed, inject, Injectable, signal } from '@angular/core';
import { ProjectsStore } from './projects.store';
import { Measurement, projectUnit } from '../domain/entities/project.model';
import {
  sortSubtasks,
  Subtask,
  SubtaskAttachment,
  SubtaskDraft,
  subtaskAttachmentKey,
  subtaskStatusLabel,
  SubtaskStatus,
} from '../domain/entities/subtask.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { ActivityStore } from './activity.store';
import {
  describeSubtaskCompleted,
  describeSubtaskCreated,
  describeSubtaskDeleted,
  describeSubtaskMoved,
  describeSubtaskUpdated,
} from './describe-changes';
import { AddSubtaskUseCase } from './use-cases/add-subtask.use-case';
import { CreatePlanSubtasksUseCase } from './use-cases/create-plan-subtasks.use-case';
import { DeleteSubtaskUseCase } from './use-cases/delete-subtask.use-case';
import { MoveSubtaskUseCase } from './use-cases/move-subtask.use-case';
import { SetSubtaskStatusUseCase } from './use-cases/set-subtask-status.use-case';
import { UpdateSubtaskUseCase } from './use-cases/update-subtask.use-case';

export interface SubtaskSummary {
  readonly total: number;
  readonly done: number;
  readonly blocked: number;
  readonly points: number;
  readonly donePoints: number;
}

const NO_SUBTASKS: readonly Subtask[] = [];
const EMPTY_SUMMARY: SubtaskSummary = {
  total: 0,
  done: 0,
  blocked: 0,
  points: 0,
  donePoints: 0,
};

/**
 * Subtasks of every task. Priorities are dense zero based positions, so the
 * order is stable across reloads and simple to move up and down.
 */
@Injectable({ providedIn: 'root' })
export class SubtasksStore {
  private readonly repository = inject(SubtaskRepository);
  private readonly attachments = inject(AttachmentRepository);
  private readonly activity = inject(ActivityStore);
  private readonly ids = inject(IdGenerator);
  private readonly projects = inject(ProjectsStore);
  private readonly addSubtask = inject(AddSubtaskUseCase);
  private readonly updateSubtask = inject(UpdateSubtaskUseCase);
  private readonly deleteSubtask = inject(DeleteSubtaskUseCase);
  private readonly moveSubtask = inject(MoveSubtaskUseCase);
  private readonly setSubtaskStatus = inject(SetSubtaskStatusUseCase);
  private readonly createPlanSubtasks = inject(CreatePlanSubtasksUseCase);

  private readonly state = signal<readonly Subtask[]>([]);

  readonly subtasks = this.state.asReadonly();

  private readonly grouped = computed<ReadonlyMap<string, readonly Subtask[]>>(() => {
    const grouped = new Map<string, Subtask[]>();

    for (const subtask of this.state()) {
      const list = grouped.get(subtask.taskId);
      if (list) {
        list.push(subtask);
      } else {
        grouped.set(subtask.taskId, [subtask]);
      }
    }

    for (const [taskId, list] of grouped) {
      grouped.set(taskId, [...sortSubtasks(list)]);
    }

    return grouped;
  });

  /** Subtasks of every task, grouped by task id, for domain computations. */
  readonly groupedByTask = this.grouped;

  private readonly summaryMap = computed<
    ReadonlyMap<string, SubtaskSummary>
  >(() => {
    const summaries = new Map<
      string,
      { total: number; done: number; blocked: number; points: number; donePoints: number }
    >();

    for (const subtask of this.state()) {
      const current = summaries.get(subtask.taskId) ?? {
        total: 0,
        done: 0,
        blocked: 0,
        points: 0,
        donePoints: 0,
      };

      current.total += 1;
      current.points += subtask.points;
      if (subtask.status === 'done') {
        current.done += 1;
        current.donePoints += subtask.points;
      } else if (subtask.status === 'blocked') {
        current.blocked += 1;
      }

      summaries.set(subtask.taskId, current);
    }

    return summaries;
  });

  hydrate(): void {
    this.state.set(this.repository.load());
  }

  forTask(taskId: string): readonly Subtask[] {
    return this.grouped().get(taskId) ?? NO_SUBTASKS;
  }

  summary(taskId: string): SubtaskSummary {
    return this.summaryMap().get(taskId) ?? EMPTY_SUMMARY;
  }

  /** HU-021: measurement of the owning project, for estimate normalisation. */
  private measurementOf(projectId: string): Measurement {
    return (
      this.projects.projects().find((candidate) => candidate.id === projectId)?.measurement ??
      'points'
    );
  }

  /** HU-021: short unit label of the owning project (`pts` / `h`). */
  private unitOf(projectId: string): 'pts' | 'h' {
    const project = this.projects.projects().find((candidate) => candidate.id === projectId);
    return project ? projectUnit(project) : 'pts';
  }

  add(projectId: string, taskId: string, draft: SubtaskDraft): Subtask | null {
    const result = this.addSubtask.execute(
      this.state(),
      projectId,
      taskId,
      draft,
      this.measurementOf(projectId),
    );
    if (!result) {
      return null;
    }

    this.commit(result.subtasks);
    this.activity.record({
      projectId,
      type: 'subtask.created',
      subject: result.subtask.title,
      details: describeSubtaskCreated(result.subtask, this.unitOf(projectId)),
    });

    return result.subtask;
  }

  update(subtaskId: string, draft: SubtaskDraft): boolean {
    const before = this.find(subtaskId);
    const next = before
      ? this.updateSubtask.execute(
          this.state(),
          subtaskId,
          draft,
          this.measurementOf(before.projectId),
        )
      : this.state();
    if (!before || next === this.state()) {
      return false;
    }

    const after = next.find((subtask) => subtask.id === subtaskId);
    if (!after) {
      return false;
    }

    this.commit(next);

    const details = describeSubtaskUpdated(before, after, this.unitOf(after.projectId));
    if (details.length) {
      this.activity.record({
        projectId: after.projectId,
        type: 'subtask.updated',
        subject: after.title,
        details,
      });
    }

    return true;
  }

  move(subtaskId: string, targetIndex: number): boolean {
    const before = this.find(subtaskId);
    const next = this.moveSubtask.execute(this.state(), subtaskId, targetIndex);
    if (!before || next === this.state()) {
      return false;
    }

    const after = next.find((subtask) => subtask.id === subtaskId);
    if (!after) {
      return false;
    }

    this.commit(next);
    this.activity.record({
      projectId: after.projectId,
      type: 'subtask.moved',
      subject: after.title,
      details: describeSubtaskMoved(before, after),
    });

    return true;
  }

  setStatus(subtaskId: string, status: SubtaskStatus): boolean {
    const before = this.find(subtaskId);
    if (!before || before.status === status) {
      return false;
    }

    const next = this.setSubtaskStatus.execute(this.state(), subtaskId, status);
    const after = next.find((subtask) => subtask.id === subtaskId);
    if (!after) {
      return false;
    }

    this.commit(next);

    // Entering or leaving 'done' is a completion event; any other transition
    // is a plain update.
    const completed = before.status === 'done' || status === 'done';
    this.activity.record({
      projectId: after.projectId,
      type: completed ? 'subtask.completed' : 'subtask.updated',
      subject: after.title,
      details: completed
        ? describeSubtaskCompleted(before, after)
        : [{ label: 'Status', from: subtaskStatusLabel(before.status), to: subtaskStatusLabel(status) }],
    });

    return true;
  }

  remove(subtaskId: string): boolean {
    const subtask = this.find(subtaskId);
    if (!subtask) {
      return false;
    }

    const next = this.deleteSubtask.execute(this.state(), subtaskId);
    if (next === this.state()) {
      return false;
    }

    this.commit(next);
    this.removeAttachments(subtask);
    this.activity.record({
      projectId: subtask.projectId,
      type: 'subtask.deleted',
      subject: subtask.title,
      details: describeSubtaskDeleted(subtask, this.unitOf(subtask.projectId)),
    });

    return true;
  }

  /** Called when the parent task is deleted: drops subtasks and their files. */
  removeForTask(taskId: string): void {
    this.removeForTasks([taskId]);
  }

  /**
   * Batch variant of `removeForTask`: drops the subtasks of several tasks and
   * their binary attachments, without recording activity (the caller, the
   * project cascade, prunes the whole subtree timeline anyway).
   */
  removeForTasks(taskIds: readonly string[]): void {
    const ids = new Set(taskIds);
    const doomed = this.state().filter((subtask) => ids.has(subtask.taskId));
    if (!doomed.length) {
      return;
    }

    this.commit(this.state().filter((subtask) => !ids.has(subtask.taskId)));
    for (const subtask of doomed) {
      this.removeAttachments(subtask);
    }
  }

  /**
   * HU-020: batch append of imported subtasks, without activity entries
   * (the import records one summary entry instead).
   */
  appendMany(subtasks: readonly Subtask[]): void {
    if (!subtasks.length) {
      return;
    }

    this.commit([...this.state(), ...subtasks]);
  }

  /**
   * HU-022 Fase 3: appends the agent's plan steps as real subtasks of the
   * task in ONE batch (dense positions, status `todo`, defaults per project's
   * measurement) and records exactly ONE summary activity entry, mirroring
   * the import pattern (batch append + single entry, not one entry per row).
   * Returns the number of subtasks created.
   */
  addPlanSubtasks(
    projectId: string,
    taskId: string,
    subject: string,
    planSteps: readonly string[],
  ): number {
    const created = this.createPlanSubtasks.execute({
      projectId,
      taskId,
      planSteps,
      existingSubtasks: this.forTask(taskId),
      measurement: this.measurementOf(projectId),
    });
    if (!created.subtasks.length) {
      return 0;
    }

    this.appendMany(created.subtasks);
    this.activity.record({
      projectId,
      type: 'subtask.created',
      subject,
      details: [{ label: 'Subtasks', from: '', to: String(created.subtasks.length) }],
    });

    return created.subtasks.length;
  }

  async addAttachment(subtaskId: string, file: File): Promise<boolean> {
    const subtask = this.find(subtaskId);
    if (!subtask) {
      return false;
    }

    const attachment: SubtaskAttachment = {
      id: this.ids.next(),
      fileName: file.name || 'Attachment',
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
    };

    try {
      await this.attachments.save(
        subtaskAttachmentKey(subtask.id, attachment.id),
        file,
      );
    } catch {
      return false;
    }

    this.commit(
      this.state().map((item) =>
        item.id === subtaskId
          ? { ...item, attachments: [...item.attachments, attachment] }
          : item,
      ),
    );
    this.activity.record({
      projectId: subtask.projectId,
      type: 'subtask.updated',
      subject: subtask.title,
      details: [{ label: 'Attachment', from: '', to: attachment.fileName }],
    });

    return true;
  }

  async removeAttachment(subtaskId: string, attachmentId: string): Promise<boolean> {
    const subtask = this.find(subtaskId);
    const attachment = subtask?.attachments.find((item) => item.id === attachmentId);
    if (!subtask || !attachment) {
      return false;
    }

    try {
      await this.attachments.remove(
        subtaskAttachmentKey(subtask.id, attachment.id),
      );
    } catch {
      // Removing the metadata is enough to unlink it from the UI.
    }

    this.commit(
      this.state().map((item) =>
        item.id === subtaskId
          ? {
              ...item,
              attachments: item.attachments.filter((file) => file.id !== attachmentId),
            }
          : item,
      ),
    );
    this.activity.record({
      projectId: subtask.projectId,
      type: 'subtask.updated',
      subject: subtask.title,
      details: [{ label: 'Attachment', from: attachment.fileName, to: '' }],
    });

    return true;
  }

  readAttachment(subtaskId: string, attachmentId: string): Promise<Blob | null> {
    return this.attachments.load(subtaskAttachmentKey(subtaskId, attachmentId));
  }

  /**
   * Drops the links to deleted notes from every remaining subtask, silently
   * (no activity): used by the project cascade, which prunes the timeline.
   */
  unlinkNotesSilently(noteIds: readonly string[]): void {
    const ids = new Set(noteIds);
    const affected = this.state().some((subtask) =>
      subtask.linkedNoteIds.some((id) => ids.has(id)),
    );
    if (!affected) {
      return;
    }

    this.commit(
      this.state().map((subtask) =>
        subtask.linkedNoteIds.some((id) => ids.has(id))
          ? {
              ...subtask,
              linkedNoteIds: subtask.linkedNoteIds.filter((id) => !ids.has(id)),
            }
          : subtask,
      ),
    );
  }

  linkNote(subtaskId: string, noteId: string, noteTitle: string): boolean {
    const subtask = this.find(subtaskId);
    if (!subtask || subtask.linkedNoteIds.includes(noteId)) {
      return false;
    }

    this.commit(
      this.state().map((item) =>
        item.id === subtaskId
          ? { ...item, linkedNoteIds: [...item.linkedNoteIds, noteId] }
          : item,
      ),
    );
    this.activity.record({
      projectId: subtask.projectId,
      type: 'subtask.updated',
      subject: subtask.title,
      details: [{ label: 'Linked note', from: '', to: noteTitle }],
    });

    return true;
  }

  unlinkNote(subtaskId: string, noteId: string, noteTitle: string): boolean {
    const subtask = this.find(subtaskId);
    if (!subtask || !subtask.linkedNoteIds.includes(noteId)) {
      return false;
    }

    this.commit(
      this.state().map((item) =>
        item.id === subtaskId
          ? {
              ...item,
              linkedNoteIds: item.linkedNoteIds.filter((id) => id !== noteId),
            }
          : item,
      ),
    );
    this.activity.record({
      projectId: subtask.projectId,
      type: 'subtask.updated',
      subject: subtask.title,
      details: [{ label: 'Linked note', from: noteTitle, to: '' }],
    });

    return true;
  }

  /** Removes a deleted project note from every subtask that referenced it. */
  unlinkNoteEverywhere(noteId: string, noteTitle: string): void {
    const affected = this.state().filter((subtask) => subtask.linkedNoteIds.includes(noteId));
    if (!affected.length) {
      return;
    }

    this.commit(
      this.state().map((subtask) =>
        subtask.linkedNoteIds.includes(noteId)
          ? {
              ...subtask,
              linkedNoteIds: subtask.linkedNoteIds.filter((id) => id !== noteId),
            }
          : subtask,
      ),
    );

    for (const subtask of affected) {
      this.activity.record({
        projectId: subtask.projectId,
        type: 'subtask.updated',
        subject: subtask.title,
        details: [{ label: 'Linked note', from: noteTitle, to: '' }],
      });
    }
  }

  private find(subtaskId: string): Subtask | undefined {
    return this.state().find((subtask) => subtask.id === subtaskId);
  }

  private removeAttachments(subtask: Subtask): void {
    for (const attachment of subtask.attachments) {
      void this.attachments
        .remove(subtaskAttachmentKey(subtask.id, attachment.id))
        .catch(() => undefined);
    }
  }

  private commit(subtasks: readonly Subtask[]): void {
    this.state.set(subtasks);
    this.repository.save(subtasks);
  }
}
