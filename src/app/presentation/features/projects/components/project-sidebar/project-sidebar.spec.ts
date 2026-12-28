import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BackupStore } from '../../../../../application/backup.store';
import { ProjectSummary } from '../../../../../application/board.store';
import { NotesStore } from '../../../../../application/notes.store';
import { Project } from '../../../../../domain/entities/project.model';
import { WorkspacePreferences } from '../../../../../domain/ports/workspace-preferences.port';
import {
  ProjectReparentRequest,
  ProjectSidebarComponent,
} from './project-sidebar';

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

const summary = (parent: Project): ProjectSummary => ({
  project: parent,
  tasks: 0,
  done: 0,
  points: 0,
  donePoints: 0,
  percent: 0,
});

function dragEvent(): DragEvent {
  const dataTransfer = {
    effectAllowed: 'all',
    dropEffect: 'none',
    setData: () => undefined,
  };
  return {
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    dataTransfer,
  } as unknown as DragEvent;
}

describe('ProjectSidebarComponent – reparent drag and dialog', () => {
  const projects = [
    project('root'),
    project('child', 'root', '2026-02-01', '2026-03-31'),
    project('other'),
    project('late', null, '2026-08-01', '2026-12-31'),
    project('nested', 'child', '2026-02-01', '2026-03-01'),
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ProjectSidebarComponent],
      providers: [
        { provide: NotesStore, useValue: { notes: signal([]).asReadonly() } },
        { provide: WorkspacePreferences, useClass: FakePreferences },
        {
          provide: BackupStore,
          useValue: {
            importing: signal(false).asReadonly(),
            error: signal<string | null>(null).asReadonly(),
            message: signal<string | null>(null).asReadonly(),
          },
        },
      ],
    });
  });

  function setup(): {
    component: ProjectSidebarComponent;
    emitted: ProjectReparentRequest[];
  } {
    const fixture = TestBed.createComponent(ProjectSidebarComponent);
    fixture.componentRef.setInput('projects', projects.map(summary));
    fixture.componentRef.setInput('activeId', 'root');
    const emitted: ProjectReparentRequest[] = [];
    fixture.componentInstance.reparentRequested.subscribe((request) => emitted.push(request));
    return { component: fixture.componentInstance, emitted };
  }

  it('accepts a valid new parent and extracts to root, rejecting cycles and windows', () => {
    const { component, emitted } = setup();
    const sidebar = component as unknown as {
      onDragStart(event: DragEvent, projectId: string): void;
      onDragOver(event: DragEvent, parentId: string | null): void;
      onDrop(event: DragEvent, parentId: string | null): void;
      validDropKeys(): ReadonlySet<string>;
    };

    sidebar.onDragStart(dragEvent(), 'child');
    sidebar.onDrop(dragEvent(), 'other');
    expect(emitted).toEqual([{ projectId: 'child', parentId: 'other' }]);

    sidebar.onDragStart(dragEvent(), 'child');
    sidebar.onDrop(dragEvent(), 'nested');
    sidebar.onDragStart(dragEvent(), 'child');
    sidebar.onDrop(dragEvent(), 'late');
    sidebar.onDragStart(dragEvent(), 'child');
    sidebar.onDrop(dragEvent(), 'root');

    // Self, descendants, outside-window targets and the current parent are rejected.
    expect(emitted).toHaveLength(1);
  });

  it('allows dragging a subproject to the root drop zone', () => {
    const { component, emitted } = setup();
    const sidebar = component as unknown as {
      onDragStart(event: DragEvent, projectId: string): void;
      onDragOver(event: DragEvent, parentId: string | null): void;
      onDrop(event: DragEvent, parentId: string | null): void;
      validDropKeys(): ReadonlySet<string>;
    };

    sidebar.onDragStart(dragEvent(), 'child');
    expect(sidebar.validDropKeys().has('__root__')).toBe(true);
    expect(sidebar.validDropKeys().has('other')).toBe(true);
    expect(sidebar.validDropKeys().has('root')).toBe(false);
    expect(sidebar.validDropKeys().has('late')).toBe(false);

    const over = dragEvent();
    sidebar.onDragOver(over, null);
    sidebar.onDrop(dragEvent(), null);
    expect(emitted).toEqual([{ projectId: 'child', parentId: null }]);
  });

  it('explains why a drop outside the parent window is rejected', () => {
    const { component } = setup();
    const sidebar = component as unknown as {
      onDragStart(event: DragEvent, projectId: string): void;
      onDragOver(event: DragEvent, parentId: string | null): void;
      onDragEnd(): void;
      dropHint(): { kind: string; text: string } | null;
      failedDropHint(): string | null;
    };

    sidebar.onDragStart(dragEvent(), 'child');
    sidebar.onDragOver(dragEvent(), 'late');
    const hint = sidebar.dropHint();

    expect(hint?.kind).toBe('blocked');
    expect(hint?.text).toContain('does not fit inside');
    expect(hint?.text).toContain('starts before the parent');
    expect(hint?.text).toContain('Edit its dates');

    sidebar.onDragEnd();
    expect(sidebar.failedDropHint()).toContain('Edit its dates');
  });

  it('opens the move dialog and emits its chosen destination', () => {
    const { component, emitted } = setup();
    const sidebar = component as unknown as {
      openMoveDialog(projectId: string): void;
      requestMove(parentId: string | null): void;
    };

    sidebar.openMoveDialog('child');
    sidebar.requestMove('other');

    expect(emitted).toEqual([{ projectId: 'child', parentId: 'other' }]);
  });
});
