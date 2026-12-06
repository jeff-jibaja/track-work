import { Injectable } from '@angular/core';
import { Task } from '../../domain/entities/task.model';

/** Removes a task from the board. */
@Injectable({ providedIn: 'root' })
export class DeleteTaskUseCase {
  execute(tasks: readonly Task[], taskId: string): readonly Task[] {
    return tasks.filter((task) => task.id !== taskId);
  }
}
