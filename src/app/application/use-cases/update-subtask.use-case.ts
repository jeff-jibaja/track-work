import { Injectable } from '@angular/core';
import {
  applySubtaskDraft,
  isValidSubtaskDraft,
  Subtask,
  SubtaskDraft,
} from '../../domain/entities/subtask.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';

/** Edits the title, estimate, dates and category of a subtask. */
@Injectable({ providedIn: 'root' })
export class UpdateSubtaskUseCase {
  execute(
    subtasks: readonly Subtask[],
    subtaskId: string,
    draft: SubtaskDraft,
    measurement: Measurement = DEFAULT_MEASUREMENT,
  ): readonly Subtask[] {
    const subtask = subtasks.find((candidate) => candidate.id === subtaskId);
    if (!subtask || !isValidSubtaskDraft(draft)) {
      return subtasks;
    }

    const updated = applySubtaskDraft(subtask, draft, measurement);
    if (
      updated.title === subtask.title &&
      updated.points === subtask.points &&
      updated.startDate === subtask.startDate &&
      updated.endDate === subtask.endDate &&
      updated.category === subtask.category
    ) {
      return subtasks;
    }

    return subtasks.map((candidate) => (candidate.id === subtaskId ? updated : candidate));
  }
}
