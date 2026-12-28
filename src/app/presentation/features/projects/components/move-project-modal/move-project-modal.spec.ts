import { TestBed } from '@angular/core/testing';
import { Project } from '../../../../../domain/entities/project.model';
import { MoveProjectModalComponent } from './move-project-modal';

const project = (
  id: string,
  parentId: string | null = null,
  startDate = '2026-01-01',
  endDate: string | null = '2026-12-31',
): Project => ({
  id,
  title: id,
  description: '',
  startDate,
  endDate,
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

describe('MoveProjectModalComponent', () => {
  beforeEach(() => {
    // jsdom lacks the native modal methods used by <app-modal>.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    TestBed.configureTestingModule({ imports: [MoveProjectModalComponent] });
  });

  function render(projectToMove: Project, projects: readonly Project[]) {
    const fixture = TestBed.createComponent(MoveProjectModalComponent);
    fixture.componentRef.setInput('project', projectToMove);
    fixture.componentRef.setInput('projects', projects);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const emitted: Array<string | null> = [];
    fixture.componentInstance.moveRequested.subscribe((parentId) => emitted.push(parentId));
    const titles = [...root.querySelectorAll('.move__option-title')].map(
      (element) => element.textContent?.trim(),
    );
    return { fixture, root, emitted, titles };
  }

  it('offers only valid destinations and emits the chosen parent', () => {
    const projects = [
      project('root'),
      project('child', 'root', '2026-02-01', '2026-03-31'),
      project('other'),
      project('late', null, '2026-08-01', '2026-12-31'),
    ];
    const { fixture, root, emitted, titles } = render(projects[1], projects);

    expect(titles).toEqual(['Independent project', 'other']);

    const radios = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    radios[1].checked = true;
    radios[1].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    root
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(emitted).toEqual(['other']);
  });

  it('omits the root option for top-level projects and excludes cycles and windows', () => {
    const projects = [
      project('leaf', null, '2026-02-01', '2026-03-31'),
      project('nested', 'leaf', '2026-02-01', '2026-03-01'),
      project('parent'),
      project('late', null, '2026-08-01', '2026-12-31'),
    ];
    const { fixture, root, emitted, titles } = render(projects[0], projects);

    expect(titles).toEqual(['parent']);

    const radio = root.querySelector<HTMLInputElement>('input[type="radio"]');
    radio!.checked = true;
    radio!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    root
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(emitted).toEqual(['parent']);
  });

  it('explains the empty state when no destination is valid', () => {
    const single = [project('only', null, '2026-02-01', '2026-03-31')];
    const { root, titles } = render(single[0], single);

    expect(titles).toEqual([]);
    expect(root.querySelector('.move__empty')?.textContent).toContain('No destination');
  });
});
