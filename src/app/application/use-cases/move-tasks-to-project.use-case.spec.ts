import { TestBed } from '@angular/core/testing';
import { MoveTasksToProjectUseCase } from './move-tasks-to-project.use-case';
import { Project } from '../../domain/entities/project.model';
import { Task } from '../../domain/entities/task.model';

const project = (id: string, parentId: string | null): Project => ({
  id,
  title: id,
  description: '',
  startDate: '2026-01-01',
  endDate: null,
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

const task = (id: string, projectId: string, status: Task['status']): Task => ({
  id,
  projectId,
  title: `Task ${id}`,
  note: '',
  status,
  points: 3,
});

const projects: readonly Project[] = [project('parent', null), project('child', 'parent')];

describe('MoveTasksToProjectUseCase', () => {
  let useCase: MoveTasksToProjectUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    useCase = TestBed.inject(MoveTasksToProjectUseCase);
  });

  it('re-points every moved task to the destination project', () => {
    const tasks: readonly Task[] = [
      task('a', 'parent', 'todo'),
      task('b', 'parent', 'done'),
    ];

    const result = useCase.execute(tasks, ['a', 'b'], 'child', projects);

    expect(result?.moved).toHaveLength(2);
    expect(result?.tasks.map((candidate) => candidate.projectId)).toEqual(['child', 'child']);
    expect(result?.moved[0]['fromProjectId']).toBe('parent');
  });

  it('keeps the relative order inside each column', () => {
    const tasks: readonly Task[] = [
      task('a', 'parent', 'todo'),
      task('b', 'parent', 'todo'),
      task('c', 'child', 'todo'),
    ];

    const result = useCase.execute(tasks, ['a', 'b'], 'child', projects);

    expect(result?.tasks.filter((candidate) => candidate.projectId === 'child')).toEqual([
      { ...task('a', 'child', 'todo') },
      { ...task('b', 'child', 'todo') },
      task('c', 'child', 'todo'),
    ]);
  });

  it('leaves tasks of other projects untouched', () => {
    const tasks: readonly Task[] = [task('c', 'child', 'todo')];
    const result = useCase.execute(tasks, ['c'], 'child', projects);

    expect(result?.moved).toHaveLength(0);
    expect(result?.tasks).toEqual(tasks);
  });

  it('rejects an unknown destination', () => {
    const tasks: readonly Task[] = [task('a', 'parent', 'todo')];
    expect(useCase.execute(tasks, ['a'], 'ghost', projects)).toBeNull();
  });
});
