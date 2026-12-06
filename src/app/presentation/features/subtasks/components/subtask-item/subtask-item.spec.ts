import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NotesStore } from '../../../../../application/notes.store';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { Subtask, subtaskCategoryColor } from '../../../../../domain/entities/subtask.model';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { SubtaskItemComponent } from './subtask-item';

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

function subtask(id: string, status: Subtask['status']): Subtask {
  return {
    id,
    projectId: 'p1',
    taskId: 'task-1',
    title: `Subtask ${id}`,
    status,
    points: 2,
    position: 0,
    category: 'development',
    startDate: null,
    endDate: null,
    attachments: [],
    linkedNoteIds: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('SubtaskItemComponent – done celebration (HU-015)', () => {
  let celebrations: {
    animationsAllowed: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    celebrations = {
      animationsAllowed: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: NotesStore, useValue: { readAttachment: async () => null } },
        { provide: SubtasksStore, useValue: { readAttachment: async () => null, summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }) } },
        { provide: WorkspacePreferences, useClass: FakePreferences },
        { provide: CelebrationsStore, useValue: celebrations },
      ],
    });
  });

  function render(initial: Subtask) {
    const fixture = TestBed.createComponent(SubtaskItemComponent);
    fixture.componentRef.setInput('subtask', initial);
    fixture.componentRef.setInput('index', 0);
    fixture.componentRef.setInput('total', 1);
    fixture.detectChanges();
    return fixture;
  }

  function row(fixture: ReturnType<typeof render>): HTMLElement {
    return fixture.nativeElement.querySelector('.subtask');
  }

  it('paints the category colour on the left border', () => {
    const fixture = render(subtask('s1', 'todo'));
    expect(row(fixture).style.getPropertyValue('--category-color')).toBe(
      subtaskCategoryColor('development'),
    );
  });

  it('celebrates entering done with the row animation class', () => {
    const fixture = render(subtask('s2', 'todo'));
    expect(row(fixture).classList.contains('subtask--celebrating')).toBe(false);

    fixture.componentRef.setInput('subtask', subtask('s2', 'done'));
    fixture.detectChanges();

    expect(row(fixture).classList.contains('subtask--celebrating')).toBe(true);
  });

  it('does not celebrate when mounting already done (restore)', () => {
    const fixture = render(subtask('s3', 'done'));
    expect(row(fixture).classList.contains('subtask--celebrating')).toBe(false);
  });

  it('does not celebrate when celebrations are disabled', () => {
    celebrations.animationsAllowed.mockReturnValue(false);
    const fixture = render(subtask('s4', 'todo'));

    fixture.componentRef.setInput('subtask', subtask('s4', 'done'));
    fixture.detectChanges();

    expect(row(fixture).classList.contains('subtask--celebrating')).toBe(false);
  });

  it('reverting to another state never triggers the celebration', () => {
    const fixture = render(subtask('s5', 'done'));

    fixture.componentRef.setInput('subtask', subtask('s5', 'todo'));
    fixture.detectChanges();

    expect(row(fixture).classList.contains('subtask--celebrating')).toBe(false);
  });
});
