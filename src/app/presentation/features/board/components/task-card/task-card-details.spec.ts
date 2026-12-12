import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { Task } from '../../../../../domain/entities/task.model';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { TaskCardComponent } from './task-card';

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

function task(note: string): Task {
  return {
    id: 't1',
    projectId: 'p1',
    title: 'Write the release notes',
    note,
    status: 'todo',
    points: 3,
  };
}

function createCard(note: string) {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: SubtasksStore,
        useValue: { summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }) },
      },
      { provide: TaskResultsStore, useValue: { count: () => 0 } },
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
  fixture.componentRef.setInput('task', task(note));
  fixture.detectChanges();
  return fixture;
}

describe('TaskCardComponent – Markdown task details', () => {
  it('renders the note as Markdown (headings, checklists and tables)', () => {
    const fixture = createCard('## Steps\n\n- [x] ship it\n\n| a | b |\n| - | - |\n| 1 | 2 |');
    const note = fixture.nativeElement.querySelector('.task-card__note') as HTMLElement;

    expect(note.querySelector('h2')?.textContent).toContain('Steps');
    expect(note.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(note.querySelector('table')).not.toBeNull();
  });

  it('sanitizes raw HTML instead of rendering it', () => {
    const fixture = createCard('<script>alert(1)</script><img src=x onerror="alert(1)"> **safe**');
    const note = fixture.nativeElement.querySelector('.task-card__note') as HTMLElement;

    expect(note.querySelector('script')).toBeNull();
    expect(note.querySelector('img')).toBeNull();
    // Raw HTML is escaped by the renderer, never injected as markup.
    expect(note.querySelector('[onerror]')).toBeNull();
    expect(note.querySelector('strong')?.textContent).toBe('safe');
  });

  it('hides the details container when the task has no note', () => {
    const fixture = createCard('');

    expect(fixture.nativeElement.querySelector('.task-card__note')).toBeNull();
  });
});
