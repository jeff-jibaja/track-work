import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ProjectSummary } from '../../../../../application/board.store';
import { BackupStore } from '../../../../../application/backup.store';
import { NotesStore } from '../../../../../application/notes.store';
import { buildProjectTree } from '../../../../../domain/entities/project-tree.model';
import { isFileNote } from '../../../../../domain/entities/project-note.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { CountBadgeComponent } from '../../../../shared/ui/count-badge/count-badge';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { IconButtonComponent } from '../../../../shared/ui/icon-button/icon-button';
import { PanelDirective } from '../../../../shared/ui/panel/panel.directive';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { unitLabel } from '../../../../shared/unit';
import { SyncButtonComponent } from '../../../../shared/ui/sync-button/sync-button';
import { CelebrationSettingsComponent } from '../celebration-settings/celebration-settings';

/** Deepest level the sidebar still draws its own indent/guides for; beyond
 * this, nodes keep the same indent as the cap so deep trees don't push cards
 * out of the panel. */
const MAX_INDENT_DEPTH = 3;

/** One visible row of the tree: a summary plus its depth, expand state and
 * the shape data needed to draw explorer-style tree guides. */
export interface ProjectTreeRow {
  readonly summary: ProjectSummary;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly noteCount: number;
  readonly fileCount: number;
  /** Last child of its parent: closes with an elbow instead of a branch. */
  readonly isLast: boolean;
  /** For each ancestor level above the direct parent, whether that ancestor
   * still has siblings below it (so its guide column keeps running through
   * this row). Capped to what `MAX_INDENT_DEPTH` can draw. */
  readonly ancestorLines: readonly boolean[];
  /** Parallel to `ancestorLines`: whether this row's position in that
   * ancestor's rail is still on the path to the active project. A rail is
   * only "on the path" from its top down to the sibling that continues
   * toward the active project — past that sibling it is muted, even though
   * it is physically the same line. */
  readonly ancestorActive: readonly boolean[];
  /** This row is the active project or one of its ancestors: lights its own
   * branch arm. */
  readonly isOnActivePath: boolean;
  /** The rail segment below this row's own branch point is on the path to
   * the active project — true only for a sibling strictly before the one
   * that continues the path, never for that sibling itself. */
  readonly continuationActive: boolean;
}

export interface ProjectNotesRequest {
  readonly projectId: string;
  readonly filter: 'all' | 'files';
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
    PointsPipe,
  ],
  styleUrl: './project-sidebar.css',
  templateUrl: './project-sidebar.html',
})
export class ProjectSidebarComponent {
  readonly projects = input.required<readonly ProjectSummary[]>();
  readonly activeId = input.required<string | null>();

  readonly selected = output<string>();
  readonly createRequested = output<void>();
  readonly subprojectRequested = output<string>();
  readonly deleteRequested = output<string>();
  readonly settingsRequested = output<void>();
  readonly notesRequested = output<ProjectNotesRequest>();

  private readonly notesStore = inject(NotesStore);

  /** Ids the user explicitly collapsed; nodes start expanded. */
  private readonly collapsedIds = signal<ReadonlySet<string>>(new Set());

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

  /** Depth-first rows of the tree, honouring the collapsed set. Tree shape
   * (depth, last-child, ancestor guide columns, active path) is pure domain
   * logic computed by `buildProjectTree`; this just attaches the per-project
   * summary data the row also needs to render. */
  protected readonly rows = computed<readonly ProjectTreeRow[]>(() => {
    const summaries = this.projects();
    const counts = this.noteCounts();
    const byId = new Map(summaries.map((summary) => [summary.project.id, summary]));
    const projects = summaries.map((summary) => summary.project);
    const nodes = buildProjectTree(projects, this.collapsedIds(), this.activeId());
    const collapsed = this.collapsedIds();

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
        isLast: node.isLast,
        ancestorLines: node.ancestorLines.slice(-(MAX_INDENT_DEPTH - 1)),
        ancestorActive: node.ancestorActive.slice(-(MAX_INDENT_DEPTH - 1)),
        isOnActivePath: node.isOnActivePath,
        continuationActive: node.continuationActive,
      });
    }
    return rows;
  });

  /** Width of one tree-guide column, in rem. Shared by the padding that
   * reserves room for the guides and the guides' own horizontal offsets. */
  protected readonly indentRem = 0.9;

  /** Visible indent levels for a row, capped so deep trees don't shrink the
   * cards or push them out of the panel. */
  protected levelsFor(depth: number): number {
    return Math.min(Math.max(depth, 0), MAX_INDENT_DEPTH);
  }

  /** Left padding reserved for a row's indent + guides, in rem. Applied as
   * padding (not margin) so every card keeps the panel's full width; the
   * guides are drawn inside that padding. */
  protected treeIndent(depth: number): number {
    return this.levelsFor(depth) * this.indentRem;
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
