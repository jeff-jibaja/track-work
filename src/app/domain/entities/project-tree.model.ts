/**
 * Pure tree helpers over the flat project list. The tree is defined solely by
 * `parentId` links; the list order is irrelevant. Cycles are prevented in the
 * create/update paths by `wouldCreateCycle`, so the walks below assume an
 * acyclic graph and guard against malformed data by terminating on repeats.
 */

import { Project } from './project.model';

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

/** Subtree scope of a project: itself plus every descendant id. */
export function subtreeIds(projects: readonly Project[], projectId: string): readonly string[] {
  return [projectId, ...descendantIds(projects, projectId)];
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
