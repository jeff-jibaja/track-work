import { TestBed } from '@angular/core/testing';
import { ProjectNote } from '../../domain/entities/project-note.model';
import { Project } from '../../domain/entities/project.model';
import { Subtask } from '../../domain/entities/subtask.model';
import { Task } from '../../domain/entities/task.model';
import { DeleteProjectUseCase } from './delete-project.use-case';

function project(id: string, parentId: string | null): Project {
  return {
    id,
    title: `Project ${id}`,
    description: '',
    startDate: '2026-11-17',
    endDate: null,
    parentId,
    measurement: 'points',
    createdAt: '2026-11-17T10:00:00.000Z',
  };
}

function task(id: string, projectId: string): Task {
  return { id, projectId, title: `Task ${id}`, note: '', status: 'todo', points: 1 };
}

function subtask(id: string, projectId: string, taskId: string): Subtask {
  return {
    id,
    projectId,
    taskId,
    title: `Subtask ${id}`,
    points: 1,
    startDate: null,
    endDate: null,
    category: 'development',
    status: 'todo',
    position: 0,
    attachments: [],
    linkedNoteIds: [],
    createdAt: '2026-11-17T10:00:00.000Z',
  };
}

function note(id: string, projectId: string): ProjectNote {
  return {
    id,
    projectId,
    kind: 'text',
    title: `Note ${id}`,
    body: '',
    attachment: null,
    createdAt: '2026-11-17T10:00:00.000Z',
  };
}

describe('DeleteProjectUseCase', () => {
  let useCase: DeleteProjectUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    useCase = TestBed.inject(DeleteProjectUseCase);
  });

  // Tree: root ── child ── grandchild, plus a surviving sibling root.
  const projects: readonly Project[] = [
    project('root', null),
    project('child', 'root'),
    project('grandchild', 'child'),
    project('other-root', null),
  ];
  const tasks: readonly Task[] = [
    task('t1', 'root'),
    task('t2', 'grandchild'),
    task('t3', 'other-root'),
  ];
  const subtasks: readonly Subtask[] = [
    subtask('s1', 'root', 't1'),
    subtask('s2', 'grandchild', 't2'),
    subtask('s3', 'other-root', 't3'),
  ];
  const notes: readonly ProjectNote[] = [
    note('n1', 'child'),
    note('n2', 'other-root'),
  ];

  describe('nested deletion (whole subtree)', () => {
    const input = { projects, tasks, subtasks, notes, projectId: 'root' };

    it('plans the subtree scope with aggregate counts', () => {
      const plan = useCase.plan(input);

      expect(plan?.projectIds).toEqual(['root', 'child', 'grandchild']);
      expect(plan?.impact).toEqual({ subprojects: 2, tasks: 2, subtasks: 2, notes: 1 });
    });

    it('points the trace and the selection fallback at the nearest ancestor', () => {
      const plan = useCase.plan({ ...input, projectId: 'grandchild' });

      expect(plan?.survivingAncestorId).toBe('child');
      expect(plan?.fallbackProjectId).toBe('child');
    });

    it('keeps everything outside the subtree when executed', () => {
      const result = useCase.execute(input);

      expect(result?.projects.map((project) => project.id)).toEqual(['other-root']);
    });

    it('returns null for an unknown project', () => {
      expect(useCase.execute({ ...input, projectId: 'missing' })).toBeNull();
    });
  });

  describe('root deletion (workspace-level fallback)', () => {
    it('reports no surviving ancestor and falls back to the first surviving root', () => {
      const plan = useCase.plan({ projects, tasks, subtasks, notes, projectId: 'root' });

      expect(plan?.survivingAncestorId).toBeNull();
      expect(plan?.fallbackProjectId).toBe('other-root');
    });

    it('falls back to null when the workspace is left empty', () => {
      const plan = useCase.plan({
        projects: [project('root', null)],
        tasks: [],
        subtasks: [],
        notes: [],
        projectId: 'root',
      });

      expect(plan?.fallbackProjectId).toBeNull();
    });
  });

  describe('leaf deletion', () => {
    it('counts zero subprojects and only its own entities', () => {
      const plan = useCase.plan({
        projects,
        tasks,
        subtasks,
        notes,
        projectId: 'grandchild',
      });

      expect(plan?.projectIds).toEqual(['grandchild']);
      expect(plan?.impact).toEqual({ subprojects: 0, tasks: 1, subtasks: 1, notes: 0 });
    });
  });
});
