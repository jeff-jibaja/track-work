import { TestBed } from '@angular/core/testing';
import { BoardColumnView } from '../../../../../application/board.store';
import { BoardProgress } from '../../../../../domain/entities/board-progress.model';
import { BoardHeroComponent } from './board-hero';

function progress(overrides: Partial<BoardProgress> = {}): BoardProgress {
  return {
    total: 4,
    done: 1,
    percent: 25,
    totalPoints: 10,
    donePoints: 2,
    counts: { todo: 2, progress: 1, done: 1 },
    points: { todo: 5, progress: 3, done: 2 },
    ...overrides,
  };
}

const noColumns: readonly BoardColumnView[] = [];

describe('BoardHeroComponent – done-with-pending-subtasks notice', () => {
  function render(donePendingCount?: number) {
    const fixture = TestBed.createComponent(BoardHeroComponent);
    fixture.componentRef.setInput('progress', progress());
    fixture.componentRef.setInput('columns', noColumns);
    if (donePendingCount !== undefined) {
      fixture.componentRef.setInput('donePendingCount', donePendingCount);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows no notice when every Done task counts its full points', () => {
    const element = render(0);

    expect(element.querySelector('.figure__notice')).toBeNull();
  });

  it('shows no notice when the input is left at its default', () => {
    const element = render();

    expect(element.querySelector('.figure__notice')).toBeNull();
  });

  it('names the exact count, pluralized, as a plain fact without emphasis', () => {
    const element = render(3);

    const notice = element.querySelector('.figure__notice');
    expect(notice?.textContent).toContain('3 tasks in Done');
    expect(notice?.textContent).not.toContain('!');
  });

  it('uses the singular form for exactly one pending task', () => {
    const element = render(1);

    const notice = element.querySelector('.figure__notice');
    expect(notice?.textContent).toContain('1 task in Done');
    expect(notice?.textContent).not.toContain('1 tasks');
  });
});
