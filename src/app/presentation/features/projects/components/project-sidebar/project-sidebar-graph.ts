import { Project } from '../../../../../domain/entities/project.model';

/** Branch palette for the GitKraken-style project graph. The first color is
 * the app accent, so a single root project starts in the same lime ink. */
export const BRANCH_PALETTE = [
  '#ccff00',
  '#4cc9f0',
  '#a78bfa',
  '#f472b6',
  '#fbbf24',
  '#34d399',
] as const;

/** Visual geometry shared by the inline CSS variables and the SVG overlay. */
export const GRAPH_NODE_START = 10;
export const GRAPH_NODE_STEP = 13;
export const GRAPH_NODE_GAP = 14;
export const GRAPH_MAX_DEPTH = 3;
export const GRAPH_CURVE = 16;

export function cappedGraphDepth(depth: number): number {
  return Math.min(Math.max(depth, 0), GRAPH_MAX_DEPTH);
}

/** X coordinate (px, relative to a row's left edge) of a lane's node. */
export function nodeXForDepth(depth: number): number {
  return GRAPH_NODE_START + cappedGraphDepth(depth) * GRAPH_NODE_STEP;
}

/**
 * Deterministic branch color per project. Roots cycle the palette by their
 * order; each child starts on a fresh color (next after its parent, shifted
 * by sibling index) so siblings never share a lane color and collapsing a
 * subtree cannot recolor the rest of the tree.
 */
export function assignBranchColors(projects: readonly Project[]): ReadonlyMap<string, string> {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const childrenOf = new Map<string, Project[]>();
  const roots: Project[] = [];

  for (const project of projects) {
    const parentId = project.parentId;
    if (parentId && parentId !== project.id && byId.has(parentId)) {
      const list = childrenOf.get(parentId);
      if (list) {
        list.push(project);
      } else {
        childrenOf.set(parentId, [project]);
      }
    } else {
      roots.push(project);
    }
  }

  const colors = new Map<string, string>();
  const visited = new Set<string>();
  const walk = (project: Project, colorIndex: number): void => {
    if (visited.has(project.id)) {
      return;
    }
    visited.add(project.id);
    colors.set(project.id, BRANCH_PALETTE[colorIndex % BRANCH_PALETTE.length]);
    const children = childrenOf.get(project.id) ?? [];
    children.forEach((child, index) => walk(child, colorIndex + 1 + index));
  };

  roots.forEach((root, index) => walk(root, index));

  // Malformed cyclic data never reaches a root; keep it renderable instead
  // of leaving rows without a color.
  projects.forEach((project, index) => {
    if (!colors.has(project.id)) {
      colors.set(project.id, BRANCH_PALETTE[index % BRANCH_PALETTE.length]);
    }
  });

  return colors;
}

/** One visible project row with its measured vertical center. */
export interface SidebarGraphRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly y: number;
  readonly color: string;
  readonly onActivePath: boolean;
  readonly active: boolean;
}

export interface SidebarGraphNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly onActivePath: boolean;
  readonly active: boolean;
}

export interface SidebarGraphEdge {
  readonly d: string;
  readonly color: string;
  /** Part of the root -> open project path: rendered brighter with a glow. */
  readonly active: boolean;
}

export interface SidebarGraph {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly SidebarGraphNode[];
  readonly edges: readonly SidebarGraphEdge[];
}

export interface SidebarGraphLayout {
  readonly width: number;
  readonly height: number;
}

const n = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

/** Smooth GitKraken-like arm from a parent's rail down/right to a child node. */
function armCurve(xp: number, departure: number, xc: number, yc: number): string {
  const c1y = departure + (yc - departure) * 0.72;
  const c2x = xc - (xc - xp) * 0.68;
  return `C ${n(xp)} ${n(c1y)} ${n(c2x)} ${n(yc)} ${n(xc)} ${n(yc)}`;
}

/**
 * Pure geometry for the sidebar graph: nodes centered on each measured row,
 * a vertical rail leaving every parent down to its last visible child, and a
 * curved arm into each child. Edges inherit the parent's branch color; the
 * active root-to-open path is emitted as a second, brighter edge.
 */
export function buildSidebarGraph(
  rows: readonly SidebarGraphRow[],
  layout: SidebarGraphLayout,
): SidebarGraph {
  const nodes: SidebarGraphNode[] = rows.map((row) => ({
    id: row.id,
    x: nodeXForDepth(row.depth),
    y: row.y,
    color: row.color,
    onActivePath: row.onActivePath,
    active: row.active,
  }));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const childrenOf = new Map<string, SidebarGraphNode[]>();

  for (const row of rows) {
    const parentId = row.parentId;
    if (!parentId) {
      continue;
    }
    const child = nodeById.get(row.id);
    if (!child || !nodeById.has(parentId)) {
      continue;
    }
    const list = childrenOf.get(parentId);
    if (list) {
      list.push(child);
    } else {
      childrenOf.set(parentId, [child]);
    }
  }

  const edges: SidebarGraphEdge[] = [];

  for (const [parentId, children] of childrenOf) {
    const parent = nodeById.get(parentId);
    if (!parent || children.length === 0) {
      continue;
    }

    const last = children[children.length - 1];
    const sameLane = children.every((child) => child.x === parent.x);
    const activeChild = children.find((child) => child.onActivePath);

    if (sameLane) {
      // Beyond the max depth every level shares the last lane; the rail is
      // simply a straight vertical continuation.
      if (last.y > parent.y) {
        edges.push({
          d: `M ${n(parent.x)} ${n(parent.y)} L ${n(last.x)} ${n(last.y)}`,
          color: parent.color,
          active: false,
        });
      }
      if (activeChild && activeChild.y > parent.y) {
        edges.push({
          d: `M ${n(parent.x)} ${n(parent.y)} L ${n(activeChild.x)} ${n(activeChild.y)}`,
          color: parent.color,
          active: true,
        });
      }
      continue;
    }

    const departure = (yc: number): number =>
      Math.min(yc - 1, Math.max(parent.y, yc - GRAPH_CURVE));

    // Shared vertical rail down to the last child's curve start.
    const lastDeparture = departure(last.y);
    if (lastDeparture > parent.y) {
      edges.push({
        d: `M ${n(parent.x)} ${n(parent.y)} L ${n(parent.x)} ${n(lastDeparture)}`,
        color: parent.color,
        active: false,
      });
    }

    for (const child of children) {
      const dep = departure(child.y);
      edges.push({
        d: `M ${n(parent.x)} ${n(dep)} ${armCurve(parent.x, dep, child.x, child.y)}`,
        color: parent.color,
        active: false,
      });
    }

    if (activeChild) {
      const dep = departure(activeChild.y);
      const rail = dep > parent.y ? `M ${n(parent.x)} ${n(parent.y)} L ${n(parent.x)} ${n(dep)} ` : `M ${n(parent.x)} ${n(parent.y)} `;
      edges.push({
        d: `${rail}${armCurve(parent.x, dep, activeChild.x, activeChild.y)}`,
        color: parent.color,
        active: true,
      });
    }
  }

  return { width: layout.width, height: layout.height, nodes, edges };
}
