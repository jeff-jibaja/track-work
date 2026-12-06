import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { SubtasksStore } from '../../../../../application/subtasks.store';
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
