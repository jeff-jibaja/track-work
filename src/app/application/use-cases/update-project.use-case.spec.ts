import { TestBed } from '@angular/core/testing';
import { UpdateProjectUseCase } from './update-project.use-case';
import { Project } from '../../domain/entities/project.model';

const project = (id: string, parentId: string | null): Project => ({
  id,
  title: id,
  description: '',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

const projects: readonly Project[] = [
  project('root', null),
  project('mid', 'root'),
  project('leaf', 'mid'),
];

describe('UpdateProjectUseCase – re-parenting', () => {
  let useCase: UpdateProjectUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    useCase = TestBed.inject(UpdateProjectUseCase);
  });

  it('re-parents a node to a valid new parent', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'leaf',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',

      parentId: 'root',
      measurement: 'points',
    });

    expect(next.find((candidate) => candidate.id === 'leaf')?.parentId).toBe('root');
  });

  it('rejects a re-parent that would close a cycle', () => {
    const next = useCase.execute(projects, 'root', {
      title: 'root',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',

      parentId: 'leaf',
      measurement: 'points',
    });

    expect(next).toBe(projects);
  });

  it('rejects a re-parent to an unknown project', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'leaf',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',

      parentId: 'ghost',
      measurement: 'points',
    });

    expect(next).toBe(projects);
  });

  it('keeps the current parent when the draft omits it', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'Renamed',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });

    expect(next.find((candidate) => candidate.id === 'leaf')?.parentId).toBe('mid');
    expect(next.find((candidate) => candidate.id === 'leaf')?.title).toBe('Renamed');
  });

  it('validates the subproject window against the current parent', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'leaf',
      description: '',
      startDate: '2026-01-01',
      // The parent window ends earlier, so this open range is invalid.
      endDate: null,
    });

    expect(next).toBe(projects);
  });

  it('reparents to the root (null) without window rules', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'leaf',
      description: '',
      startDate: '2026-01-01',
      endDate: null,

      parentId: null,
      measurement: 'points',
    });

    expect(next.find((candidate) => candidate.id === 'leaf')?.parentId).toBeNull();
  });
});

// HU-021: the project form carries the measurement; switching keeps numbers.
describe('UpdateProjectUseCase – measurement', () => {
  let useCase: UpdateProjectUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    useCase = TestBed.inject(UpdateProjectUseCase);
  });

  it('applies a measurement change from the draft', () => {
    const next = useCase.execute(projects, 'leaf', {
      title: 'leaf',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      measurement: 'hours',
    });

    const leaf = next.find((project) => project.id === 'leaf');
    expect(leaf?.measurement).toBe('hours');
    // No conversion: title/dates untouched.
    expect(leaf?.startDate).toBe('2026-01-01');
  });

  it('keeps the current measurement when the draft omits it', () => {
    const hours: readonly Project[] = [
      { ...project('leaf', null), measurement: 'hours' },
    ];

    const next = useCase.execute(hours, 'leaf', {
      title: 'renamed',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });

    expect(next.find((candidate) => candidate.id === 'leaf')?.measurement).toBe('hours');
  });
});
