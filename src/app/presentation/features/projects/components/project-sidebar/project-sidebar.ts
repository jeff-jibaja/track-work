import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ProjectSummary } from '../../../../../application/board.store';
import { BackupStore } from '../../../../../application/backup.store';
import { formatIsoDate } from '../../../../../application/format/format-date';
import { NotesStore } from '../../../../../application/notes.store';
import {
  buildProjectTree,
  ReparentRejection,
  validateReparent,
} from '../../../../../domain/entities/project-tree.model';
import { isFileNote } from '../../../../../domain/entities/project-note.model';
import { Project } from '../../../../../domain/entities/project.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { CountBadgeComponent } from '../../../../shared/ui/count-badge/count-badge';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { IconButtonComponent } from '../../../../shared/ui/icon-button/icon-button';
import { PanelDirective } from '../../../../shared/ui/panel/panel.directive';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { unitLabel } from '../../../../shared/unit';
import { SyncButtonComponent } from '../../../../shared/ui/sync-button/sync-button';
import { CelebrationSettingsComponent } from '../celebration-settings/celebration-settings';
import { MoveProjectModalComponent } from '../move-project-modal/move-project-modal';
import {
  BRANCH_PALETTE,
  GRAPH_NODE_GAP,
  SidebarGraph,
  SidebarGraphRow,
  assignBranchColors,
  buildSidebarGraph,
  nodeXForDepth,
} from './project-sidebar-graph';

/** One visible row of the tree: a summary plus its depth, expand state and
 * the branch color/node position used by the GitKraken-style graph. */
export interface ProjectTreeRow {
  readonly summary: ProjectSummary;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly noteCount: number;
  readonly fileCount: number;
  readonly color: string;
  readonly isOnActivePath: boolean;
  readonly isActive: boolean;
}

export interface ProjectNotesRequest {
  readonly projectId: string;
  readonly filter: 'all' | 'files';
}

/** A request to move a project under a new parent, or to the root (`null`). */
export interface ProjectReparentRequest {
  readonly projectId: string;
  readonly parentId: string | null;
}

/** Sentinel key for the drop zone that extracts a project to the root. */
const ROOT_DROP_KEY = '__root__';

/** Live explanation shown while dragging over a valid or blocked target. */
interface DropHint {
  readonly kind: 'valid' | 'blocked';
  readonly text: string;
}

/**
 * Project navigation as an expandable tree. Selecting a project scopes the
 * board; containers roll their progress up from their descendants.
 */
@Component({
  selector: 'app-project-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PanelDirective,
    ButtonComponent,
    CountBadgeComponent,
    IconComponent,
    IconButtonComponent,
    SyncButtonComponent,
    CelebrationSettingsComponent,
    MoveProjectModalComponent,
    PointsPipe,
  ],
  styleUrl: './project-sidebar.css',
  templateUrl: './project-sidebar.html',
})
export class ProjectSidebarComponent implements AfterViewInit {
  readonly projects = input.required<readonly ProjectSummary[]>();
  readonly activeId = input.required<string | null>();

  readonly selected = output<string>();
  readonly createRequested = output<void>();
  readonly subprojectRequested = output<string>();
  readonly deleteRequested = output<string>();
  readonly settingsRequested = output<void>();
  readonly notesRequested = output<ProjectNotesRequest>();
  readonly reparentRequested = output<ProjectReparentRequest>();

  private readonly notesStore = inject(NotesStore);
  private readonly destroyRef = inject(DestroyRef);

  /** Ids the user explicitly collapsed; nodes start expanded. */
  private readonly collapsedIds = signal<ReadonlySet<string>>(new Set());

  /** Project whose keyboard/touch move dialog is open. */
  protected readonly movingProjectId = signal<string | null>(null);

  /** Project currently being dragged in the tree. */
  protected readonly draggingId = signal<string | null>(null);

  /** Highlighted drop target: a project id or `ROOT_DROP_KEY`. */
  protected readonly dropKey = signal<string | null>(null);

  /** Why the row currently under the pointer rejects the dragged project. */
  protected readonly blockedDropMessage = signal<string | null>(null);

  /** Reason kept visible after an invalid drop attempt until the next drag. */
  protected readonly failedDropHint = signal<string | null>(null);

  protected readonly rootDropKey = ROOT_DROP_KEY;

  protected readonly dropHint = computed<DropHint | null>(() => {
    const dragged = this.draggingProject();
    if (!dragged) {
      return null;
    }
    const key = this.dropKey();
    if (key && key !== ROOT_DROP_KEY) {
      const target = this.allProjects().find((project) => project.id === key);
      if (target) {
        return {
          kind: 'valid',
          text: `Drop to nest “${dragged.title}” inside “${target.title}”.`,
        };
      }
    }
    const blocked = this.blockedDropMessage();
    return blocked ? { kind: 'blocked', text: blocked } : null;
  });

  protected readonly allProjects = computed(() =>
    this.projects().map((summary) => summary.project),
  );

  protected readonly movingProject = computed(() => {
    const projectId = this.movingProjectId();
    return projectId
      ? (this.allProjects().find((project) => project.id === projectId) ?? null)
      : null;
  });

  protected readonly draggingProject = computed(() => {
    const projectId = this.draggingId();
    return projectId
      ? (this.allProjects().find((project) => project.id === projectId) ?? null)
      : null;
  });

  /** Every parent that would validly accept the dragged project, plus root. */
  protected readonly validDropKeys = computed<ReadonlySet<string>>(() => {
    const projectId = this.draggingId();
    if (!projectId) {
      return new Set<string>();
    }

    const projects = this.allProjects();
    const keys = new Set<string>();
    if (validateReparent(projects, projectId, null).ok) {
      keys.add(ROOT_DROP_KEY);
    }
    for (const target of projects) {
      if (validateReparent(projects, projectId, target.id).ok) {
        keys.add(target.id);
      }
    }
    return keys;
  });

  /** Tree SVG overlay: measured row centers + generated branch paths. */
  protected readonly graph = signal<SidebarGraph>({
    width: 0,
    height: 0,
    nodes: [],
    edges: [],
  });

  private readonly treeRef = viewChild<ElementRef<HTMLElement>>('tree');
  private readonly listRef = viewChild<ElementRef<HTMLElement>>('list');
  private resizeObserver?: ResizeObserver;

  constructor() {
    afterRenderEffect(() => {
      const rows = this.rows();
      this.measureGraph(rows);
    });
    this.destroyRef.onDestroy(() => this.resizeObserver?.disconnect());
  }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const tree = this.treeRef()?.nativeElement;
    const list = this.listRef()?.nativeElement;
    if (!tree || !list) {
      return;
    }
    this.resizeObserver = new ResizeObserver(() => this.measureGraph(this.rows()));
    this.resizeObserver.observe(tree);
    this.resizeObserver.observe(list);
  }

  /** Workspace backup (HU-010): import only; export is on hold for now. */
  protected readonly backup = inject(BackupStore);

  /** Transient feedback line for the last backup action. */
  protected readonly backupStatus = computed(() => {
    if (this.backup.importing()) {
      return 'Importing…';
    }
    return this.backup.error() ?? this.backup.message();
  });

  /** Own note/file counts, rolled up through the project ancestry. */
  private readonly noteCounts = computed(() => {
    const summaries = this.projects();
    const projects = summaries.map((summary) => summary.project);
    const projectById = new Map(projects.map((project) => [project.id, project]));
    const ownCounts = new Map(
      projects.map((project) => [project.id, { noteCount: 0, fileCount: 0 }]),
    );

    for (const note of this.notesStore.notes()) {
      const count = ownCounts.get(note.projectId);
      if (!count) {
        continue;
      }
      count.noteCount += 1;
      if (isFileNote(note.kind) && note.attachment) {
        count.fileCount += 1;
      }
    }

    const totals = new Map([...ownCounts].map(([projectId, count]) => [projectId, { ...count }]));
    for (const project of projects) {
      const own = ownCounts.get(project.id);
      if (!own) {
        continue;
      }

      const visited = new Set([project.id]);
      let parentId = project.parentId;
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId);
        const parentTotal = totals.get(parentId);
        if (!parentTotal) {
          break;
        }
        parentTotal.noteCount += own.noteCount;
        parentTotal.fileCount += own.fileCount;
        parentId = projectById.get(parentId)?.parentId ?? null;
      }
    }

    return totals;
  });

  /** Deterministic branch color per project (stable across collapse/expand). */
  private readonly branchColors = computed(() =>
    assignBranchColors(this.projects().map((summary) => summary.project)),
  );

  /** Depth-first rows of the tree, honouring the collapsed set. Tree shape
   * (depth, active path) is pure domain logic computed by
   * `buildProjectTree`; this attaches the per-project summary data and branch
   * color the row needs to render. */
  protected readonly rows = computed<readonly ProjectTreeRow[]>(() => {
    const summaries = this.projects();
    const counts = this.noteCounts();
    const byId = new Map(summaries.map((summary) => [summary.project.id, summary]));
    const projects = summaries.map((summary) => summary.project);
    const nodes = buildProjectTree(projects, this.collapsedIds(), this.activeId());
    const collapsed = this.collapsedIds();
    const colors = this.branchColors();
    const activeId = this.activeId();

    const rows: ProjectTreeRow[] = [];
    for (const node of nodes) {
      const summary = byId.get(node.projectId);
      if (!summary) {
        continue;
      }
      rows.push({
        summary,
        depth: node.depth,
        hasChildren: node.hasChildren,
        expanded: !collapsed.has(node.projectId),
        noteCount: counts.get(node.projectId)?.noteCount ?? 0,
        fileCount: counts.get(node.projectId)?.fileCount ?? 0,
        color: colors.get(node.projectId) ?? BRANCH_PALETTE[0],
        isOnActivePath: node.isOnActivePath,
        isActive: node.projectId === activeId,
      });
    }
    return rows;
  });

  /** Minimum space between a lane's node and the row content. */
  protected readonly nodeGap = GRAPH_NODE_GAP;

  /** Horizontal position (px) of a project's node in its depth lane. */
  protected nodeX(depth: number): number {
    return nodeXForDepth(depth);
  }

  /** Measures the rendered rows and rebuilds the SVG graph overlay. */
  private measureGraph(rows: readonly ProjectTreeRow[]): void {
    const tree = this.treeRef()?.nativeElement;
    const list = this.listRef()?.nativeElement;
    if (!tree || !list) {
      return;
    }
    const width = tree.clientWidth;
    if (!rows.length || width <= 0) {
      const current = this.graph();
      if (current.width !== width || current.height !== 0 || current.nodes.length || current.edges.length) {
        this.graph.set({ width, height: 0, nodes: [], edges: [] });
      }
      return;
    }

    const treeRect = tree.getBoundingClientRect();
    const scrollTop = tree.scrollTop;
    const elements = new Map<string, HTMLElement>();
    for (const element of list.querySelectorAll<HTMLElement>('[data-project-id]')) {
      const id = element.dataset['projectId'];
      if (id) {
        elements.set(id, element);
      }
    }

    const graphRows: SidebarGraphRow[] = [];
    for (const row of rows) {
      const id = row.summary.project.id;
      const element = elements.get(id);
      if (!element) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      graphRows.push({
        id,
        parentId: row.summary.project.parentId,
        depth: row.depth,
        y: rect.top - treeRect.top + scrollTop + rect.height / 2,
        color: row.color,
        onActivePath: row.isOnActivePath,
        active: row.isActive,
      });
    }

    const height = Math.max(list.scrollHeight, tree.scrollHeight);
    this.graph.set(buildSidebarGraph(graphRows, { width, height }));
  }

  /** HU-021: short unit of a project row (`pts` / `h`). */
  protected unitOf(project: ProjectSummary['project']): 'pts' | 'h' {
    return unitLabel(project);
  }

  protected toggle(projectId: string): void {
    const collapsed = new Set(this.collapsedIds());
    if (collapsed.has(projectId)) {
      collapsed.delete(projectId);
    } else {
      collapsed.add(projectId);
    }
    this.collapsedIds.set(collapsed);
  }

  private expand(projectId: string): void {
    if (!this.collapsedIds().has(projectId)) {
      return;
    }
    const next = new Set(this.collapsedIds());
    next.delete(projectId);
    this.collapsedIds.set(next);
  }

  protected openMoveDialog(projectId: string): void {
    this.movingProjectId.set(projectId);
  }

  protected requestMove(parentId: string | null): void {
    const projectId = this.movingProjectId();
    if (!projectId) {
      return;
    }
    if (parentId) {
      this.expand(parentId);
    }
    this.movingProjectId.set(null);
    this.reparentRequested.emit({ projectId, parentId });
  }

  protected onDragStart(event: DragEvent, projectId: string): void {
    this.draggingId.set(projectId);
    this.dropKey.set(null);
    this.blockedDropMessage.set(null);
    this.failedDropHint.set(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', projectId);
    }
  }

  protected onDragEnd(): void {
    if (this.blockedDropMessage()) {
      this.failedDropHint.set(this.blockedDropMessage());
    }
    this.draggingId.set(null);
    this.dropKey.set(null);
    this.blockedDropMessage.set(null);
  }

  /** Dragging over empty tree space clears any stale row highlight. */
  protected onTreeDragOver(): void {
    if (!this.draggingId()) {
      return;
    }
    if (this.dropKey() !== null) {
      this.dropKey.set(null);
    }
    if (this.blockedDropMessage() !== null) {
      this.blockedDropMessage.set(null);
    }
  }

  protected onDragOver(event: DragEvent, parentId: string | null): void {
    const projectId = this.draggingId();
    if (!projectId) {
      return;
    }
    event.stopPropagation();
    const key = parentId ?? ROOT_DROP_KEY;
    const validation = validateReparent(this.allProjects(), projectId, parentId);
    if (!validation.ok) {
      if (this.dropKey() !== null) {
        this.dropKey.set(null);
      }
      const message = this.describeBlockedDrop(projectId, parentId, validation.reason);
      if (this.blockedDropMessage() !== message) {
        this.blockedDropMessage.set(message);
      }
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    if (this.blockedDropMessage() !== null) {
      this.blockedDropMessage.set(null);
    }
    if (this.dropKey() !== key) {
      this.dropKey.set(key);
    }
  }

  protected onDrop(event: DragEvent, parentId: string | null): void {
    event.stopPropagation();
    const projectId = this.draggingId();
    if (!projectId) {
      return;
    }
    const validation = validateReparent(this.allProjects(), projectId, parentId);
    this.draggingId.set(null);
    this.dropKey.set(null);
    this.blockedDropMessage.set(null);
    if (!validation.ok) {
      this.failedDropHint.set(this.describeBlockedDrop(projectId, parentId, validation.reason));
      return;
    }
    event.preventDefault();
    this.failedDropHint.set(null);
    if (parentId) {
      this.expand(parentId);
    }
    this.reparentRequested.emit({ projectId, parentId });
  }

  /** Human explanation for a rejected drop, including the date conflict. */
  private describeBlockedDrop(
    projectId: string,
    parentId: string | null,
    reason: ReparentRejection,
  ): string {
    const projects = this.allProjects();
    const project = projects.find((candidate) => candidate.id === projectId);
    if (!project) {
      return 'That project cannot be moved there.';
    }
    if (!parentId) {
      return reason === 'same-parent'
        ? `“${project.title}” is already a top-level project.`
        : `“${project.title}” cannot be moved to the root.`;
    }

    const parent = projects.find((candidate) => candidate.id === parentId);
    if (!parent) {
      return `“${project.title}” cannot be moved there because the destination no longer exists.`;
    }
    switch (reason) {
      case 'same-parent':
        return `“${project.title}” is already inside “${parent.title}”.`;
      case 'cycle':
        return `“${project.title}” cannot move inside its own subproject “${parent.title}”.`;
      case 'outside-window':
        return this.describeWindowConflict(project, parent);
      default:
        return `“${project.title}” cannot be moved inside “${parent.title}”.`;
    }
  }

  private describeWindowConflict(project: Project, parent: Project): string {
    if (!project.endDate) {
      return `“${project.title}” needs an end date before it can become a subproject of “${parent.title}”.`;
    }
    const projectWindow = `${formatIsoDate(project.startDate)} to ${formatIsoDate(project.endDate)}`;
    const parentWindow = `${formatIsoDate(parent.startDate)} to ${
      parent.endDate ? formatIsoDate(parent.endDate) : 'open ended'
    }`;
    const conflict =
      project.startDate < parent.startDate ? 'it starts before the parent' : 'it ends after the parent';
    return `“${project.title}” (${projectWindow}) does not fit inside “${parent.title}” (${parentWindow}): ${conflict}. Edit its dates to fit the parent window.`;
  }

  /** Reads a backup file, confirms, and replaces the whole workspace. */
  protected async importBackup(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    const confirmed = window.confirm(
      `Replace the entire workspace with the contents of "${file.name}"? ` +
        'Projects, tasks, subtasks, notes, attachments and history will be replaced. This cannot be undone.',
    );
    if (!confirmed) {
      input.value = '';
      return;
    }

    const result = await this.backup.importWorkspace(file);
    input.value = '';

    // Desktop: the IPC stores cache data in memory, so a reload is the
    // safest way to pick up the imported workspace.
    if (result.ok && result.dataReplaced) {
      void window.location.reload();
    }
  }

  /** Builds the backup and downloads it as a dated JSON file. */
  protected async exportBackup(): Promise<void> {
    const backup = await this.backup.exportWorkspace();
    if (!backup) {
      return;
    }

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `track-work-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}
