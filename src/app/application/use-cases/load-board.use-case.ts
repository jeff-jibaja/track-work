import { inject, Injectable } from '@angular/core';
import { Task } from '../../domain/entities/task.model';
import { TaskRepository } from '../../domain/ports/task-repository.port';

/** Loads the persisted board, seeding it when there is nothing stored yet. */
@Injectable({ providedIn: 'root' })
export class LoadBoardUseCase {
  private readonly repository = inject(TaskRepository);

  execute(): readonly Task[] {
    return this.repository.load();
  }
}
