import { Injectable } from '@angular/core';
import { Subtask } from '../../domain/entities/subtask.model';

/** Removes a subtask. Its attachments are cleaned up by the store. */
@Injectable({ providedIn: 'root' })
export class DeleteSubtaskUseCase {
  execute(subtasks: readonly Subtask[], subtaskId: string): readonly Subtask[] {
    return subtasks.filter((subtask) => subtask.id !== subtaskId);
  }
}
