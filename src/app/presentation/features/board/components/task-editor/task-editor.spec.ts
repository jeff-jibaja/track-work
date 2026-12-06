import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PointPickerComponent } from '../../../../shared/ui/point-picker/point-picker';
import { HourPickerComponent } from '../../../../shared/ui/hour-picker/hour-picker';
import { Task } from '../../../../../domain/entities/task.model';
import { TaskEditorComponent } from './task-editor';

function task(overrides: Partial<Task> = {}): Task {
  return { id: 't1', projectId: 'p1', title: 'Task', note: '', status: 'todo', points: 3, ...overrides };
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
    const input = fixture.debugElement.query(By.directive(HourPickerComponent))
      .query(By.css('input'))
      .nativeElement as HTMLInputElement;

    expect(input.getAttribute('step')).toBe('0.5');
    expect(input.getAttribute('min')).toBe('0.5');
    expect(input.getAttribute('max')).toBe('500');
  });
});
