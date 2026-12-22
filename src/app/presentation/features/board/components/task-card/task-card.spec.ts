import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { Task } from '../../../../../domain/entities/task.model';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { resetPopSound } from '../../../../shared/animations/pop-sound';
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

let audioContextCount = 0;

class FakeAudioContext {
  constructor() {
    audioContextCount += 1;
  }
  state = 'running';
  currentTime = 0;
  destination = {};
  resume = () => Promise.resolve();
  createOscillator = () => ({
    type: '',
    frequency: {
      setValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
    },
    connect: () => undefined,
    disconnect: () => undefined,
    start: () => undefined,
    stop: () => undefined,
    addEventListener: () => undefined,
  });
  createGain = () => ({
    gain: {
      setValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
    },
    connect: () => undefined,
    disconnect: () => undefined,
  });
}

function task(id: string, status: Task['status']): Task {
  return { id, projectId: 'p1', title: id, note: '', status, points: 3 };
}

describe('TaskCardComponent – done transition detection (HU-015)', () => {
  let animateSpy: ReturnType<typeof vi.fn>;
  let celebrations: {
    animationsAllowed: ReturnType<typeof vi.fn>;
    shouldCelebrateOnMount: ReturnType<typeof vi.fn>;
    sound: ReturnType<typeof vi.fn>;
  };

  function createCard(initial: Task): {
    fixture: ComponentFixture<TaskCardComponent>;
  } {
    const fixture = TestBed.createComponent(TaskCardComponent);
    fixture.componentRef.setInput('task', initial);
    fixture.detectChanges();
    return { fixture };
  }

  function animateCalls(): number {
    return animateSpy.mock.calls.length;
  }

  beforeEach(() => {
    resetPopSound();
    audioContextCount = 0;
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;

    // jsdom has no Web Animations API: install a spy so bursts are countable.
    animateSpy = vi.fn().mockReturnValue({ finished: Promise.resolve() });
    (Element.prototype as unknown as { animate: unknown }).animate = animateSpy;

    celebrations = {
      animationsAllowed: vi.fn().mockReturnValue(true),
      shouldCelebrateOnMount: vi.fn().mockReturnValue(true),
      sound: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SubtasksStore,
          useValue: { summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }) },
        },
        { provide: TaskResultsStore, useValue: { count: () => 0 } },
        { provide: WorkspacePreferences, useClass: FakePreferences },
        { provide: CelebrationsStore, useValue: celebrations },
      ],
    });
  });

  afterEach(() => {
    delete (Element.prototype as unknown as { animate?: unknown }).animate;
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  });

  it('fires exactly one burst when the card enters Done', async () => {
    const { fixture } = createCard(task('t1', 'todo'));
    expect(animateCalls()).toBe(0);

    fixture.componentRef.setInput('task', task('t1', 'done'));
    fixture.detectChanges();

    expect(animateCalls()).toBeGreaterThan(0);
    const afterFirst = animateCalls();

    // Same status again (e.g. reorder within Done): no new burst.
    fixture.componentRef.setInput('task', task('t1', 'done'));
    fixture.detectChanges();
    expect(animateCalls()).toBe(afterFirst);
    await Promise.resolve();
  });

  it('plays the pop sound only for task celebrations', () => {
    const { fixture } = createCard(task('t2', 'todo'));

    fixture.componentRef.setInput('task', task('t2', 'done'));
    fixture.detectChanges();

    expect(audioContextCount).toBe(1);
  });

  it('does not sound when the sound toggle is off', () => {
    celebrations.sound.mockReturnValue(false);
    const { fixture } = createCard(task('t3', 'todo'));

    fixture.componentRef.setInput('task', task('t3', 'done'));
    fixture.detectChanges();

    expect(animateCalls()).toBeGreaterThan(0); // confetti still happens
    expect(audioContextCount).toBe(0);
  });

  it('does not animate when celebrations are disabled', () => {
    celebrations.animationsAllowed.mockReturnValue(false);
    const { fixture } = createCard(task('t4', 'todo'));

    fixture.componentRef.setInput('task', task('t4', 'done'));
    fixture.detectChanges();

    expect(animateCalls()).toBe(0);
    expect(audioContextCount).toBe(0);
  });

  it('fires when a task is created directly in Done (live session)', () => {
    createCard(task('t5', 'done'));
    expect(animateCalls()).toBeGreaterThan(0);
  });

  it('does not fire when the board restores Done cards on boot', () => {
    celebrations.shouldCelebrateOnMount.mockReturnValue(false);
    createCard(task('t6', 'done'));
    expect(animateCalls()).toBe(0);
  });

  it('does not fire when leaving Done', () => {
    const { fixture } = createCard(task('t7', 'todo'));

    fixture.componentRef.setInput('task', task('t7', 'done'));
    fixture.detectChanges();
    const afterCelebration = animateCalls();
    expect(afterCelebration).toBeGreaterThan(0);

    fixture.componentRef.setInput('task', task('t7', 'todo'));
    fixture.detectChanges();

    expect(animateCalls()).toBe(afterCelebration);
  });
});

describe('TaskCardComponent – keyboard move affordance (a11y)', () => {
  function createCard(overrides: Partial<Record<'dragging' | 'editing' | 'draggable', boolean>> = {}) {
    const fixture = TestBed.createComponent(TaskCardComponent);
    fixture.componentRef.setInput('task', task('t1', 'todo'));
    for (const [key, value] of Object.entries(overrides)) {
      fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  function pressKey(element: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    element.dispatchEvent(event);
    return event;
  }

  beforeEach(() => {
    resetPopSound();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SubtasksStore,
          useValue: { summary: () => ({ total: 0, done: 0, donePoints: 0, points: 0 }) },
        },
        { provide: TaskResultsStore, useValue: { count: () => 0 } },
        { provide: WorkspacePreferences, useClass: FakePreferences },
        { provide: CelebrationsStore, useValue: { animationsAllowed: () => false, shouldCelebrateOnMount: () => false, sound: () => false } },
      ],
    });
  });

  afterEach(() => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  });

  it('is a focusable group exposing the move shortcut in its accessible name', () => {
    const { element } = createCard();

    expect(element.getAttribute('tabindex')).toBe('0');
    expect(element.getAttribute('role')).toBe('group');
    expect(element.getAttribute('aria-label')).toContain('Press Alt and left or right arrow');
    expect(element.getAttribute('title')).toContain('Alt + ← / →');
  });

  it('emits a left step on Alt+ArrowLeft and consumes the event', () => {
    const { fixture, element } = createCard();
    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));

    const event = pressKey(element, { key: 'ArrowLeft', altKey: true });

    expect(steps).toEqual([-1]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('emits a right step on Alt+ArrowRight', () => {
    const { fixture, element } = createCard();
    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));

    pressKey(element, { key: 'ArrowRight', altKey: true });

    expect(steps).toEqual([1]);
  });

  it('accepts the Meta variant of the shortcut', () => {
    const { fixture, element } = createCard();
    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));

    pressKey(element, { key: 'ArrowRight', metaKey: true });

    expect(steps).toEqual([1]);
  });

  it('ignores plain arrows, Ctrl/Shift variants and other keys', () => {
    const { fixture, element } = createCard();
    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));

    pressKey(element, { key: 'ArrowRight' });
    pressKey(element, { key: 'ArrowLeft', ctrlKey: true });
    pressKey(element, { key: 'ArrowRight', shiftKey: true });
    pressKey(element, { key: 'Enter', altKey: true });

    expect(steps).toEqual([]);
  });

  it('drops out of the tab order and ignores the shortcut while dragging', () => {
    const { fixture, element } = createCard({ dragging: true });

    expect(element.getAttribute('tabindex')).toBeNull();

    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));
    pressKey(element, { key: 'ArrowRight', altKey: true });
    expect(steps).toEqual([]);
  });

  it('is not focusable and inert while editing (editor owns the keyboard)', () => {
    const { fixture, element } = createCard({ editing: true });

    expect(element.getAttribute('tabindex')).toBeNull();

    const steps: Array<-1 | 1> = [];
    fixture.componentInstance.moveStep.subscribe((step) => steps.push(step));
    pressKey(element, { key: 'ArrowLeft', altKey: true });
    expect(steps).toEqual([]);
  });

  it('is not focusable when rendering as a drag ghost (draggable=false)', () => {
    const { element } = createCard({ draggable: false });

    expect(element.getAttribute('tabindex')).toBeNull();
  });
});

describe('TaskCardComponent – pending subtask distinction in Done', () => {
  let summary: { total: number; done: number; donePoints: number; points: number };

  function createCard(status: Task['status']): {
    fixture: ComponentFixture<TaskCardComponent>;
    element: HTMLElement;
  } {
    const fixture = TestBed.createComponent(TaskCardComponent);
    fixture.componentRef.setInput('task', task('t1', status));
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    resetPopSound();
    summary = { total: 2, done: 1, donePoints: 4, points: 10 };

    TestBed.configureTestingModule({
      providers: [
        { provide: SubtasksStore, useValue: { summary: () => summary } },
        { provide: TaskResultsStore, useValue: { count: () => 0 } },
        { provide: WorkspacePreferences, useClass: FakePreferences },
        {
          provide: CelebrationsStore,
          useValue: { animationsAllowed: () => false, shouldCelebrateOnMount: () => false, sound: () => false },
        },
      ],
    });
  });

  afterEach(() => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  });

  it('flags the subtasks pill when the card is Done and its subtasks are not all finished', () => {
    const { element } = createCard('done');

    const pill = element.querySelector('.task-card__subtasks');
    expect(pill?.classList.contains('task-card__subtasks--pending')).toBe(true);
    expect(pill?.getAttribute('aria-label')).toContain('still pending');
  });

  it('does not flag the pill once every subtask is done', () => {
    summary = { total: 2, done: 2, donePoints: 10, points: 10 };
    const { element } = createCard('done');

    const pill = element.querySelector('.task-card__subtasks');
    expect(pill?.classList.contains('task-card__subtasks--pending')).toBe(false);
  });

  it('does not flag the pill outside Done, even with pending subtasks', () => {
    const { element } = createCard('progress');

    const pill = element.querySelector('.task-card__subtasks');
    expect(pill?.classList.contains('task-card__subtasks--pending')).toBe(false);
  });
});
