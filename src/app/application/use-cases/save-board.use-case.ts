import { inject, Injectable } from '@angular/core';
import { Task } from '../../domain/entities/task.model';
import { TaskRepository } from '../../domain/ports/task-repository.port';

/** Persists the current board snapshot. */
@Injectable({ providedIn: 'root' })
export class SaveBoardUseCase {
  private readonly repository = inject(TaskRepository);

  execute(tasks: readonly Task[]): void {
    this.repository.save(tasks);
  }
}
