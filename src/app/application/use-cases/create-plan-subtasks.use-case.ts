import { inject, Injectable } from '@angular/core';
import { createSubtask, DEFAULT_SUBTASK_CATEGORY, Subtask } from '../../domain/entities/subtask.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { MAX_PLAN_STEPS } from '../agent/agent-output';

export interface CreatePlanSubtasksInput {
  readonly projectId: string;
  readonly taskId: string;
  /** Checklist steps emitted by the agent's `## Plan` section. */
  readonly planSteps: readonly string[];
  /** Subtasks already tracked on the target task (duplicates are skipped). */
  readonly existingSubtasks: readonly Subtask[];
  readonly measurement?: Measurement;
}

export interface CreatePlanSubtasksOutput {
  /** New subtasks, dense positions continuing after the existing ones. */
  readonly subtasks: readonly Subtask[];
  /** Plan steps dropped (duplicates or beyond the cap). */
  readonly skipped: number;
}

/**
 * HU-022 Fase 3: converts the agent's plan checklist into real subtask
 * entities without touching any store. Duplicates (against existing subtask
 * titles and within the plan itself, case-insensitive) are skipped and the
 * batch is capped at MAX_PLAN_STEPS. Positions are dense and continue after
 * the existing subtasks; status/defaults come from `createSubtask` (status
 * `todo`, estimate normalized to the project's measurement).
 */
@Injectable({ providedIn: 'root' })
export class CreatePlanSubtasksUseCase {
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  execute(input: CreatePlanSubtasksInput): CreatePlanSubtasksOutput {
    const measurement = input.measurement ?? DEFAULT_MEASUREMENT;
    const now = this.clock.nowIso();

    const seen = new Set(
      input.existingSubtasks.map((subtask) => subtask.title.trim().toLowerCase()),
    );
    const nextPosition = input.existingSubtasks.reduce(
      (max, subtask) => Math.max(max, subtask.position + 1),
      0,
    );

    const subtasks: Subtask[] = [];
    let skipped = 0;
    for (const step of input.planSteps) {
      if (subtasks.length >= MAX_PLAN_STEPS) {
        skipped++;
        continue;
      }
      const title = step.trim();
      const key = title.toLowerCase();
      if (!title || seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      subtasks.push(
        createSubtask(
          this.ids.next(),
          input.projectId,
          input.taskId,
          nextPosition + subtasks.length,
          { title, points: 0, startDate: null, endDate: null, category: DEFAULT_SUBTASK_CATEGORY },
          now,
          measurement,
        ),
      );
    }

    return { subtasks, skipped };
  }
}
