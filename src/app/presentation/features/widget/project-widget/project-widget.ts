import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { IconComponent } from '../../../shared/ui/icon/icon';
import { PointsPipe } from '../../../shared/pipes/points.pipe';
import { ActivityLabelPipe } from '../../../shared/pipes/activity-label.pipe';
import { TimestampPipe } from '../../../shared/pipes/timestamp.pipe';
import { BoardStore, ProjectSummary } from '../../../../application/board.store';
import { ProjectsStore } from '../../../../application/projects.store';
import { ActivityStore } from '../../../../application/activity.store';
import { desktopBridge } from '../../../../infrastructure/desktop/desktop-bridge';
import { projectUnit } from '../../../../domain/entities/project.model';
import { ActivityType } from '../../../../domain/entities/activity.model';

/** One tree row for the project list. */
interface ProjectRow {
  readonly summary: ProjectSummary;
  readonly depth: number;
}

/** One recent activity event for the feed. */
interface ActivityEvent {
  readonly id: string;
  readonly type: ActivityType;
  readonly subject: string;
  readonly projectTitle: string;
  readonly at: string;
}

@Component({
  selector: 'app-project-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, PointsPipe, ActivityLabelPipe, TimestampPipe],
  templateUrl: './project-widget.html',
  styleUrl: './project-widget.css',
})
export class ProjectWidgetComponent {
  private readonly board = inject(BoardStore);
  private readonly projects = inject(ProjectsStore);
  private readonly activity = inject(ActivityStore);
  private readonly bridge = desktopBridge();

  /** Unit label helper for points display. */
  protected readonly projectUnit = projectUnit;

  /** Currently active project id. */
  protected readonly activeId = this.projects.activeId;

  /** Project tree rows, depth-first from roots. */
  protected readonly rows = computed<ProjectRow[]>(() => {
    const summaries = this.board.summaries();
    if (!summaries.length) {
      return [];
    }

    // Build a parentId -> children map. Projects whose parent is missing from
    // the list (malformed data) still show up as roots, like the sidebar does.
    const byId = new Map(summaries.map((summary) => [summary.project.id, summary]));
    const children = new Map<string, ProjectSummary[]>();
    const roots: ProjectSummary[] = [];
    for (const summary of summaries) {
      const parentId = summary.project.parentId;
      if (parentId && byId.has(parentId)) {
        const list = children.get(parentId) ?? [];
        list.push(summary);
        children.set(parentId, list);
      } else {
        roots.push(summary);
      }
    }

    // Depth-first from each root, guarding against a malformed cycle.
    const result: ProjectRow[] = [];
    const visited = new Set<string>();
    const visit = (summary: ProjectSummary, depth: number): void => {
      if (visited.has(summary.project.id)) {
        return;
      }
      visited.add(summary.project.id);
      result.push({ summary, depth });
      for (const child of children.get(summary.project.id) ?? []) {
        visit(child, depth + 1);
      }
    };
    for (const root of roots) {
      visit(root, 0);
    }
    return result;
  });

  /** Overall progress across root projects only (no double-counting). */
  protected readonly overall = computed(() => {
    const summaries = this.board.summaries();
    const roots = summaries.filter((s) => !s.project.parentId);
    const tasks = roots.reduce((sum, s) => sum + s.tasks, 0);
    const done = roots.reduce((sum, s) => sum + s.done, 0);
    return {
      tasks,
      done,
      percent: tasks === 0 ? 0 : Math.round((done / tasks) * 100),
    };
  });

  /** Newest 4 activity entries with project title lookup. */
  protected readonly events = computed<ActivityEvent[]>(() => {
    const entries = this.activity.entries();
    const projects = this.projects.projects();
    const titleOf = (id: string) => projects.find((p) => p.id === id)?.title ?? '';
    return entries.slice(0, 4).map((entry) => ({
      id: entry.id,
      type: entry.type,
      subject: entry.subject,
      projectTitle: titleOf(entry.projectId),
      at: entry.at,
    }));
  });

  /** Opens the workspace (restores the main window), optionally selecting a project. */
  protected openProject(projectId: string | null = null): void {
    void this.bridge?.widget.openWorkspace(projectId);
  }

  /** Closes the widget; the main window stays minimized. */
  protected close(): void {
    void this.bridge?.widget.close();
  }
}
