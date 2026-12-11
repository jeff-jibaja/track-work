import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { Task } from '../../../../../domain/entities/task.model';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { TaskCardComponent } from './task-card';

const task: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'Ship the pricing page',
  note: '',
  status: 'todo',
  points: 3,
};

class FakePreferences extends WorkspacePreferences {
  getActiveProjectId(): string | null {
    return null;
  }

  setActiveProjectId(): void {}

  getTheme(): 'system' {
    return 'system';
  }

  setTheme(): void {}
}

function createCard(resultCount: number) {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: SubtasksStore,
        useValue: { summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }) },
      },
      { provide: TaskResultsStore, useValue: { count: () => resultCount } },
      { provide: WorkspacePreferences, useClass: FakePreferences },
      {
        provide: CelebrationsStore,
        useValue: {
          animationsAllowed: () => false,
          shouldCelebrateOnMount: () => false,
          sound: () => false,
        },
      },
    ],
  });

  const fixture = TestBed.createComponent(TaskCardComponent);
  fixture.componentRef.setInput('task', task);
  fixture.detectChanges();
  return fixture;
}

describe('TaskCardComponent – results chip', () => {
  it('is hidden when the task has no results', () => {
    const fixture = createCard(0);
    expect(fixture.nativeElement.querySelector('.task-card__results')).toBeNull();
  });

  it('uses the singular label for one result', () => {
    const fixture = createCard(1);
    expect(fixture.nativeElement.querySelector('.task-card__results')?.textContent).toContain(
      '1 result',
    );
  });

  it('uses the plural label for several results', () => {
    const fixture = createCard(3);
    expect(fixture.nativeElement.querySelector('.task-card__results')?.textContent).toContain(
      '3 results',
    );
  });

  it('opens the task detail when clicked', () => {
    const fixture = createCard(2);
    let opened = 0;
    fixture.componentInstance.detailRequested.subscribe(() => {
      opened += 1;
    });

    fixture.nativeElement.querySelector('.task-card__results').click();

    expect(opened).toBe(1);
  });
});
