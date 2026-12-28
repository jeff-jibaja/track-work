/**
 * Pure tree helpers over the flat project list. The tree is defined solely by
 * `parentId` links; the list order is irrelevant. Cycles are prevented in the
 * create/update paths by `wouldCreateCycle`, so the walks below assume an
 * acyclic graph and guard against malformed data by terminating on repeats.
 */

import { isValidSubprojectWindow, Project } from './project.model';

/** Ids of every descendant of `projectId` (children, grandchildren, …). */
export function descendantIds(
  projects: readonly Project[],
  projectId: string,
): readonly string[] {
  const childrenByParent = childrenIndex(projects);
  const result: string[] = [];
  const visited = new Set<string>([projectId]);

  const walk = (parentId: string): void => {
    for (const child of childrenByParent.get(parentId) ?? []) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      result.push(child.id);
      walk(child.id);
    }
  };

  walk(projectId);
  return result;
}

/** Ids of every ancestor of `projectId` (parent, grandparent, … root). */
export function ancestorIds(
  projects: readonly Project[],
  projectId: string,
): readonly string[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const result: string[] = [];
  const visited = new Set<string>([projectId]);

  let current = byId.get(projectId);
  while (current?.parentId && !visited.has(current.parentId)) {
    visited.add(current.parentId);
    result.push(current.parentId);
    current = byId.get(current.parentId);
  }

  return result;
}

/** Direct children of a project, in list order. */
export function childIds(projects: readonly Project[], projectId: string): readonly string[] {
  return (childrenIndex(projects).get(projectId) ?? []).map((project) => project.id);
}

/** Whether a project has at least one child (i.e. it is a container). */
export function isContainer(projects: readonly Project[], projectId: string): boolean {
  return projects.some((project) => project.parentId === projectId);
}

/**
 * Whether setting `parentId` on `projectId` would close a cycle: the new
 * parent must be a missing or existing project that is not the project itself
 * nor one of its descendants.
 */
export function wouldCreateCycle(
  projects: readonly Project[],
  projectId: string,
  parentId: string | null,
): boolean {
  if (parentId === null) {
    return false;
  }

  const exists = projects.some((project) => project.id === parentId);
  if (!exists) {
    return true;
  }

  return projectId === parentId || descendantIds(projects, projectId).includes(parentId);
}

/** Why a project cannot be moved under a different parent (or to the root). */
export type ReparentRejection =
  | 'project-missing'
  | 'parent-missing'
  | 'same-parent'
  | 'cycle'
  | 'outside-window';

export type ReparentValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: ReparentRejection };

/**
 * Validates moving an existing project to a new parent (or to the root when
 * `parentId` is null) without changing its own fields. Mirrors the rules of
 * the update use case: the target must exist, cannot be the project itself or
 * one of its descendants, and a non-root destination must contain the
 * project's current date window. Re-parenting to the current parent is a
 * no-op and reported as `same-parent`.
 */
export function validateReparent(
  projects: readonly Project[],
  projectId: string,
  parentId: string | null,
): ReparentValidation {
  const project = projects.find((candidate) => candidate.id === projectId);
  if (!project) {
    return { ok: false, reason: 'project-missing' };
  }
  if (project.parentId === parentId) {
    return { ok: false, reason: 'same-parent' };
  }
  if (parentId === null) {
    return { ok: true };
  }

  const parent = projects.find((candidate) => candidate.id === parentId);
  if (!parent) {
    return { ok: false, reason: 'parent-missing' };
  }
  if (wouldCreateCycle(projects, projectId, parentId)) {
    return { ok: false, reason: 'cycle' };
  }
  if (!isValidSubprojectWindow(parent, project)) {
    return { ok: false, reason: 'outside-window' };
  }

  return { ok: true };
}

/** Subtree scope of a project: itself plus every descendant id. */
export function subtreeIds(projects: readonly Project[], projectId: string): readonly string[] {
  return [projectId, ...descendantIds(projects, projectId)];
}

/** One visible node of the project tree, with the shape data explorer-style
 * tree guides need: is it the last child of its parent, and for every
 * ancestor level above its direct parent, does that ancestor still have
 * siblings below it (so the guide column must keep running through this
 * node's own descendants)?
 *
 * The active-path fields are deliberately split per rail segment, not one
 * flag for the whole row: a rail is the vertical line a group of siblings
 * shares, and only the stretch from the top of that rail down to the sibling
 * that continues toward the active project is "on the path" — everything
 * past that sibling's own branch point is just siblings-after-it, and stays
 * muted even though it is physically the same line.
 *
 * - `isOnActivePath`: this node itself is the active project or one of its
 *   ancestors. Lights the node's own branch arm.
 * - `continuationActive`: the rail segment *below* this node's own branch
 *   point is on the path — true only for a sibling strictly before the one
 *   that continues the path (never for the path sibling itself: the path
 *   turns into its children, it does not keep running past it).
 * - `ancestorActive`: parallel to `ancestorLines`; for each ancestor level
 *   above the direct parent, whether *this* node's position in that
 *   ancestor's rail still lies on the path to the active project.
 */
export interface ProjectTreeNode {
  readonly projectId: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly isLast: boolean;
  readonly ancestorLines: readonly boolean[];
  readonly ancestorActive: readonly boolean[];
  readonly isOnActivePath: boolean;
  readonly continuationActive: boolean;
}

/**
 * Depth-first, visible-only walk of the project tree: children of a
 * collapsed project are skipped entirely, so their guides disappear along
 * with them. Root-level projects (depth 0) never draw guides of their own —
 * each root starts an independent tree — so their `isLast`/`ancestorLines`
 * carry no visual meaning and `ancestorLines` for depth-1 nodes is always
 * empty.
 */
export function buildProjectTree(
  projects: readonly Project[],
  collapsedIds: ReadonlySet<string>,
  activeId: string | null,
): readonly ProjectTreeNode[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const childrenOf = new Map<string, Project[]>();
  const roots: Project[] = [];

  for (const project of projects) {
    const parent = project.parentId;
    if (parent && byId.has(parent)) {
      const list = childrenOf.get(parent);
      if (list) {
        list.push(project);
      } else {
        childrenOf.set(parent, [project]);
      }
    } else {
      roots.push(project);
    }
  }

  const activePath = activeId
    ? new Set<string>([activeId, ...ancestorIds(projects, activeId)])
    : new Set<string>();

  const nodes: ProjectTreeNode[] = [];

  const walk = (
    list: readonly Project[],
    depth: number,
    ancestorLines: readonly boolean[],
    ancestorActive: readonly boolean[],
  ): void => {
    // At most one sibling in this list continues the active path downward
    // (the path visits one child per level); everything before it is on the
    // way there, it and everything after it is not.
    const pathIndex = activeId ? list.findIndex((candidate) => activePath.has(candidate.id)) : -1;

    list.forEach((project, index) => {
      const children = childrenOf.get(project.id) ?? [];
      const isLast = index === list.length - 1;
      const continuationActive = pathIndex !== -1 && index < pathIndex;

      nodes.push({
        projectId: project.id,
        depth,
        hasChildren: children.length > 0,
        isLast,
        ancestorLines,
        ancestorActive,
        isOnActivePath: activePath.has(project.id),
        continuationActive,
      });

      if (children.length && !collapsedIds.has(project.id)) {
        const childAncestorLines = depth === 0 ? [] : [...ancestorLines, !isLast];
        const childAncestorActive = depth === 0 ? [] : [...ancestorActive, continuationActive];
        walk(children, depth + 1, childAncestorLines, childAncestorActive);
      }
    });
  };

  walk(roots, 0, [], []);
  return nodes;
}

function childrenIndex(projects: readonly Project[]): ReadonlyMap<string, Project[]> {
  const index = new Map<string, Project[]>();
  for (const project of projects) {
    if (!project.parentId) {
      continue;
    }
    const list = index.get(project.parentId);
    if (list) {
      list.push(project);
    } else {
      index.set(project.parentId, [project]);
    }
  }
  return index;
}
