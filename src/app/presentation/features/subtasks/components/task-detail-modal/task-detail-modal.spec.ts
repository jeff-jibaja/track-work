import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunStore } from '../../../../../application/agent-run.store';
import { AiSuggestionsStore } from '../../../../../application/ai-suggestions.store';
import { BoardStore } from '../../../../../application/board.store';
import { NotesStore } from '../../../../../application/notes.store';
import { ProjectsStore } from '../../../../../application/projects.store';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { Task } from '../../../../../domain/entities/task.model';
import { Clock } from '../../../../../domain/ports/clock.port';
import { RichEditorComponent } from '../../../../shared/rich-text/rich-editor/rich-editor';
import { TaskDetailModalComponent } from './task-detail-modal';

function task(note: string): Task {
  return {
    id: 't1',
    projectId: 'p1',
    title: 'Ship the release',
    note,
    status: 'todo',
    points: 3,
  };
}

describe('TaskDetailModalComponent – Markdown details', () => {
  let updateTask: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // jsdom lacks the native modal methods used by <app-modal>.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };

    updateTask = vi.fn().mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SubtasksStore,
          useValue: {
            forTask: () => [],
            summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }),
          },
        },
        { provide: TaskResultsStore, useValue: { forTask: () => [] } },
        { provide: NotesStore, useValue: { filesForScope: () => [] } },
        { provide: ProjectsStore, useValue: { ancestorsOf: () => [] } },
        {
          provide: AiSuggestionsStore,
          useValue: {
            configured: () => true,
            loading: () => false,
            suggestions: () => [],
            error: () => null,
            clear: () => undefined,
          },
        },
        { provide: AgentRunStore, useValue: { available: () => false } },
        { provide: Clock, useValue: { today: () => '2026-12-12' } },
        { provide: BoardStore, useValue: { updateTask } },
      ],
    });
  });

  function createModal(note: string) {
    const fixture = TestBed.createComponent(TaskDetailModalComponent);
    fixture.componentRef.setInput('task', task(note));
    fixture.detectChanges();
    return fixture;
  }

  it('renders the note as sanitized Markdown', () => {
    const fixture = createModal('## Plan\n\n- [x] ship **fast**\n\n<img src=x onerror="alert(1)">');
    const note = fixture.nativeElement.querySelector('.detail__note') as HTMLElement;

    expect(note.querySelector('h2')?.textContent).toContain('Plan');
    expect(note.querySelector('strong')?.textContent).toBe('fast');
    expect(note.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(note.querySelector('img')).toBeNull();
  });

  it('shows the empty hint when the task has no details', () => {
    const fixture = createModal('');

    expect(fixture.nativeElement.querySelector('.detail__note')).toBeNull();
    expect(fixture.nativeElement.querySelector('.detail__details-empty')).not.toBeNull();
  });

  it('edits the details with the rich editor and saves Markdown through the board store', async () => {
    const fixture = createModal('## Plan');
    const editButton = fixture.nativeElement.querySelector(
      '.detail__details-head button',
    ) as HTMLButtonElement;

    editButton.click();
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    const rich = fixture.debugElement.query(By.directive(RichEditorComponent))
      .componentInstance as RichEditorComponent;
    expect(rich).toBeTruthy();

    rich.insertText('next step');
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.detail__details-form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(updateTask).toHaveBeenCalledTimes(1);
    const [taskId, draft] = updateTask.mock.calls[0] as [string, { note: string }];
    expect(taskId).toBe('t1');
    expect(draft.note).toContain('## Plan');
    expect(draft.note).toContain('next step');

    // Back to the read view.
    expect(fixture.nativeElement.querySelector('.detail__details-form')).toBeNull();
  });
});
