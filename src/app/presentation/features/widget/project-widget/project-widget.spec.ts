import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityStore } from '../../../../application/activity.store';
import { BoardStore, ProjectSummary } from '../../../../application/board.store';
import { ProjectsStore } from '../../../../application/projects.store';
import { ActivityEntry } from '../../../../domain/entities/activity.model';
import { Project } from '../../../../domain/entities/project.model';
import { ProjectWidgetComponent } from './project-widget';

const PROJECT: Project = {
  id: 'p1',
  title: 'Sprint 25',
  description: '',
  startDate: '2026-12-01',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-12-01T00:00:00.000Z',
};

const SUMMARY: ProjectSummary = {
  project: PROJECT,
  tasks: 4,
  done: 2,
  points: 10,
  donePoints: 5,
  percent: 50,
};

const ENTRY: ActivityEntry = {
  id: 'e1',
  projectId: 'p1',
  type: 'task.moved',
  at: '2026-12-15T10:00:00.000Z',
  subject: 'Ship widget',
  details: [],
};

describe('ProjectWidgetComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProjectWidgetComponent],
      providers: [
        {
          provide: BoardStore,
          useValue: { summaries: signal<readonly ProjectSummary[]>([SUMMARY]) },
        },
        {
          provide: ProjectsStore,
          useValue: {
            activeId: signal<string | null>('p1'),
            projects: signal<readonly Project[]>([PROJECT]),
          },
        },
        {
          provide: ActivityStore,
          useValue: { entries: signal<readonly ActivityEntry[]>([ENTRY]) },
        },
      ],
    }).compileComponents();
  });

  it('renders overall progress, project rows and recent activity', () => {
    const fixture = TestBed.createComponent(ProjectWidgetComponent);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('TrackWork');
    expect(text).toContain('2 of 4 tasks');
    expect(text).toContain('Sprint 25');
    expect(text).toContain('50%');
    expect(text).toContain('Moved task');
    expect(text).toContain('Ship widget');
  });
});
