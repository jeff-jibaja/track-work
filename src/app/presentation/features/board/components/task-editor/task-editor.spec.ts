import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PointPickerComponent } from '../../../../shared/ui/point-picker/point-picker';
import { HourPickerComponent } from '../../../../shared/ui/hour-picker/hour-picker';
import { RichEditorComponent } from '../../../../shared/rich-text/rich-editor/rich-editor';
import { Task, TaskDraft } from '../../../../../domain/entities/task.model';
import { TaskEditorComponent } from './task-editor';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'p1',
    title: 'Task',
    note: '',
    status: 'todo',
    points: 3,
    ...overrides,
  };
}

/**
 * HU-021: the estimate control follows the project's unit — point picker for
 * points projects, numeric 0.5-step input for hours projects.
 */
describe('TaskEditorComponent – estimate control per unit', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  function createEditor(current: Task, unit: 'pts' | 'h') {
    const fixture = TestBed.createComponent(TaskEditorComponent);
    fixture.componentRef.setInput('task', current);
    fixture.componentRef.setInput('unit', unit);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the point picker for points projects', () => {
    const fixture = createEditor(task(), 'pts');

    expect(fixture.debugElement.query(By.directive(PointPickerComponent))).toBeTruthy();
    expect(fixture.debugElement.query(By.directive(HourPickerComponent))).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Points');
  });

  it('renders the hours input for hours projects', () => {
    const fixture = createEditor(task(), 'h');

    expect(fixture.debugElement.query(By.directive(HourPickerComponent))).toBeTruthy();
    expect(fixture.debugElement.query(By.directive(PointPickerComponent))).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Hours');
  });

  it('binds the hours input with 0.5 steps and [0.5, 500] bounds', () => {
    const fixture = createEditor(task(), 'h');
    const input = fixture.debugElement
      .query(By.directive(HourPickerComponent))
      .query(By.css('input')).nativeElement as HTMLInputElement;

    expect(input.getAttribute('step')).toBe('0.5');
    expect(input.getAttribute('min')).toBe('0.5');
    expect(input.getAttribute('max')).toBe('500');
  });
});

/**
 * The task details are Markdown edited through the shared rich editor; the
 * stored/serialized value must always be the Markdown source.
 */
describe('TaskEditorComponent – Markdown details', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  async function createEditor(current: Task) {
    const fixture = TestBed.createComponent(TaskEditorComponent);
    fixture.componentRef.setInput('task', current);
    fixture.detectChanges();
    // TipTap is created in afterNextRender.
    await Promise.resolve();
    fixture.detectChanges();
    return fixture;
  }

  it('loads the note as rendered Markdown and saves edits back as Markdown', async () => {
    const fixture = await createEditor(task({ note: '## Details' }));
    const rich = fixture.debugElement.query(By.directive(RichEditorComponent))
      .componentInstance as RichEditorComponent;

    expect(fixture.nativeElement.querySelector('.rich-editor__input h2')?.textContent).toContain(
      'Details',
    );

    rich.insertText('appended note');
    fixture.detectChanges();

    let saved: TaskDraft | null = null;
    fixture.componentInstance.saved.subscribe((draft) => (saved = draft));
    fixture.nativeElement.querySelector('.task-editor__form').dispatchEvent(new Event('submit'));

    expect(saved).not.toBeNull();
    expect(saved!.note).toContain('## Details');
    expect(saved!.note).toContain('appended note');
  });

  it('toggles the live split preview', async () => {
    const fixture = await createEditor(task({ note: '**bold**' }));
    const toggle = fixture.nativeElement.querySelector(
      '.task-editor__preview-toggle',
    ) as HTMLButtonElement;

    toggle.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.rich-editor__preview strong')?.textContent).toBe(
      'bold',
    );
  });
});
