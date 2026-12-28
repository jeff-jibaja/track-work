import { Project } from './project.model';
import {
  ancestorIds,
  buildProjectTree,
  childIds,
  descendantIds,
  isContainer,
  subtreeIds,
  validateReparent,
  wouldCreateCycle,
} from './project-tree.model';

const project = (id: string, parentId: string | null): Project => ({
  id,
  title: id,
  description: '',
  startDate: '2026-01-01',
  endDate: null,
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

// root -> mid -> leaf, plus an independent sibling root.
const projects: readonly Project[] = [
  project('root', null),
  project('mid', 'root'),
  project('leaf', 'mid'),
  project('other', null),
];

describe('project tree helpers', () => {
  it('collects every descendant id, depth first', () => {
    expect(descendantIds(projects, 'root')).toEqual(['mid', 'leaf']);
    expect(descendantIds(projects, 'leaf')).toEqual([]);
  });

  it('collects every ancestor id up to the root', () => {
    expect(ancestorIds(projects, 'leaf')).toEqual(['mid', 'root']);
    expect(ancestorIds(projects, 'root')).toEqual([]);
  });

  it('lists direct children and container status', () => {
    expect(childIds(projects, 'root')).toEqual(['mid']);
    expect(isContainer(projects, 'root')).toBe(true);
    expect(isContainer(projects, 'leaf')).toBe(false);
  });

  it('scopes a subtree as the node plus its descendants', () => {
    expect(subtreeIds(projects, 'mid')).toEqual(['mid', 'leaf']);
    expect(subtreeIds(projects, 'other')).toEqual(['other']);
  });

  it('rejects re-parents that close a cycle', () => {
    expect(wouldCreateCycle(projects, 'root', 'leaf')).toBe(true);
    expect(wouldCreateCycle(projects, 'root', 'root')).toBe(true);
    expect(wouldCreateCycle(projects, 'leaf', 'other')).toBe(false);
    expect(wouldCreateCycle(projects, 'leaf', null)).toBe(false);
  });

  it('rejects re-parents to unknown projects', () => {
    expect(wouldCreateCycle(projects, 'leaf', 'ghost')).toBe(true);
  });

  it('terminates on malformed cyclic data instead of hanging', () => {
    const cyclic: readonly Project[] = [
      project('a', 'b'),
      project('b', 'a'),
    ];
    expect(descendantIds(cyclic, 'a')).toEqual(['b']);
    expect(ancestorIds(cyclic, 'a')).toEqual(['b']);
  });
});

describe('validateReparent', () => {
  const windowed = (id: string, parentId: string | null, startDate: string, endDate: string | null): Project => ({
    ...project(id, parentId),
    startDate,
    endDate,
  });

  const tree: readonly Project[] = [
    windowed('root', null, '2026-01-01', '2026-12-31'),
    windowed('mid', 'root', '2026-02-01', '2026-06-30'),
    windowed('leaf', 'mid', '2026-02-01', '2026-03-31'),
    windowed('wide', null, '2026-01-01', '2026-12-31'),
    windowed('late', null, '2026-08-01', '2026-12-31'),
    windowed('open', null, '2026-01-01', null),
  ];

  it('accepts a valid parent whose window contains the subproject', () => {
    expect(validateReparent(tree, 'leaf', 'root')).toEqual({ ok: true });
    expect(validateReparent(tree, 'leaf', 'open')).toEqual({ ok: true });
    expect(validateReparent(tree, 'leaf', 'wide')).toEqual({ ok: true });
  });

  it('accepts extracting a subproject to the root', () => {
    expect(validateReparent(tree, 'leaf', null)).toEqual({ ok: true });
  });

  it('rejects moving a project to the same parent', () => {
    expect(validateReparent(tree, 'leaf', 'mid')).toEqual({
      ok: false,
      reason: 'same-parent',
    });
    expect(validateReparent(tree, 'root', null)).toEqual({
      ok: false,
      reason: 'same-parent',
    });
  });

  it('rejects a parent outside the project date window or without an end date target', () => {
    // leaf ends 2026-03-31, before late starts 2026-08-01.
    expect(validateReparent(tree, 'leaf', 'late')).toEqual({
      ok: false,
      reason: 'outside-window',
    });

    const mustBeTimeboxed: readonly Project[] = [
      project('leaf', null),
      windowed('parent', null, '2026-01-01', '2026-12-31'),
    ];
    // leaf has an open end date, so it cannot become a subproject.
    expect(validateReparent(mustBeTimeboxed, 'leaf', 'parent')).toEqual({
      ok: false,
      reason: 'outside-window',
    });
  });

  it('rejects moving a project into itself or one of its descendants', () => {
    expect(validateReparent(tree, 'root', 'root')).toEqual({
      ok: false,
      reason: 'cycle',
    });
    expect(validateReparent(tree, 'root', 'leaf')).toEqual({
      ok: false,
      reason: 'cycle',
    });
  });

  it('rejects missing projects and unknown parents', () => {
    expect(validateReparent(tree, 'ghost', 'root')).toEqual({
      ok: false,
      reason: 'project-missing',
    });
    expect(validateReparent(tree, 'leaf', 'ghost')).toEqual({
      ok: false,
      reason: 'parent-missing',
    });
  });
});

describe('buildProjectTree', () => {
  // root
  //  ├─ childA (not last: childB follows)
  //  │   ├─ grandA1
  //  │   └─ grandA2  <- active
  //  └─ childB (last)
  //      └─ grandB1
  const tree: readonly Project[] = [
    project('root', null),
    project('childA', 'root'),
    project('grandA1', 'childA'),
    project('grandA2', 'childA'),
    project('childB', 'root'),
    project('grandB1', 'childB'),
  ];

  const node = (nodes: ReturnType<typeof buildProjectTree>, projectId: string) =>
    nodes.find((candidate) => candidate.projectId === projectId);

  it('marks the last child of every parent, not its earlier siblings', () => {
    const nodes = buildProjectTree(tree, new Set(), null);

    expect(node(nodes, 'childA')?.isLast).toBe(false);
    expect(node(nodes, 'childB')?.isLast).toBe(true);
    expect(node(nodes, 'grandA1')?.isLast).toBe(false);
    expect(node(nodes, 'grandA2')?.isLast).toBe(true);
    expect(node(nodes, 'grandB1')?.isLast).toBe(true);
  });

  it('never draws guides or an elbow for root-level nodes', () => {
    const nodes = buildProjectTree(tree, new Set(), null);
    const root = node(nodes, 'root');

    expect(root?.depth).toBe(0);
    expect(root?.ancestorLines).toEqual([]);
  });

  it('keeps an ancestor column running through a sibling that still has siblings below it', () => {
    const nodes = buildProjectTree(tree, new Set(), null);

    // childA has a following sibling (childB), so its own children must
    // keep that column's guide line running through them.
    expect(node(nodes, 'grandA1')?.ancestorLines).toEqual([true]);
    expect(node(nodes, 'grandA2')?.ancestorLines).toEqual([true]);
  });

  it('closes an ancestor column once that ancestor is the last of its own siblings', () => {
    const nodes = buildProjectTree(tree, new Set(), null);

    // childB is the last of root's children, so its own children get no
    // guide line in that column: there is nothing left below to connect to.
    expect(node(nodes, 'grandB1')?.ancestorLines).toEqual([false]);
  });

  it('flags the active project and every one of its ancestors, and no one else', () => {
    const nodes = buildProjectTree(tree, new Set(), 'grandA2');

    expect(node(nodes, 'grandA2')?.isOnActivePath).toBe(true);
    expect(node(nodes, 'childA')?.isOnActivePath).toBe(true);
    expect(node(nodes, 'root')?.isOnActivePath).toBe(true);

    expect(node(nodes, 'grandA1')?.isOnActivePath).toBe(false);
    expect(node(nodes, 'childB')?.isOnActivePath).toBe(false);
    expect(node(nodes, 'grandB1')?.isOnActivePath).toBe(false);
  });

  it('flags nothing as active when there is no active project', () => {
    const nodes = buildProjectTree(tree, new Set(), null);
    expect(nodes.every((candidate) => !candidate.isOnActivePath)).toBe(true);
  });

  it('skips the children of a collapsed project entirely', () => {
    const nodes = buildProjectTree(tree, new Set(['childA']), null);

    expect(nodes.map((candidate) => candidate.projectId)).toEqual([
      'root',
      'childA',
      'childB',
      'grandB1',
    ]);
    expect(node(nodes, 'childA')?.hasChildren).toBe(true);
  });
});

describe('buildProjectTree active rail segmentation', () => {
  // Launch sprint
  //  ├─ F0 (not last: F1 follows)
  //  │   └─ G0a
  //  └─ F1
  const tree: readonly Project[] = [
    project('launch-sprint', null),
    project('f0', 'launch-sprint'),
    project('g0a', 'f0'),
    project('f1', 'launch-sprint'),
  ];

  const node = (nodes: ReturnType<typeof buildProjectTree>, projectId: string) =>
    nodes.find((candidate) => candidate.projectId === projectId);

  it('with G0a active, stops the rail at F0: its own continuation and the column beside G0a are muted', () => {
    const nodes = buildProjectTree(tree, new Set(), 'g0a');

    // F0 is on the path (ancestor of the active project): its own branch
    // arm lights up, but the path turns into F0's children here — it does
    // not keep running down toward F1, so F0's continuation stays muted.
    expect(node(nodes, 'f0')?.isOnActivePath).toBe(true);
    expect(node(nodes, 'f0')?.continuationActive).toBe(false);

    // G0a is the active project itself: its own branch arm lights up, and
    // the column it inherits from F0 (whether "Launch sprint"'s rail is
    // still open) is the same muted continuation it inherited from F0.
    expect(node(nodes, 'g0a')?.isOnActivePath).toBe(true);
    expect(node(nodes, 'g0a')?.ancestorActive).toEqual([false]);

    // F1 never sits on the path and nothing before it does either.
    expect(node(nodes, 'f1')?.isOnActivePath).toBe(false);
    expect(node(nodes, 'f1')?.continuationActive).toBe(false);
  });

  it('with F1 active (the mirror case), the rail stays lit past F0 and G0a on the way there', () => {
    const nodes = buildProjectTree(tree, new Set(), 'f1');

    // F0 is an earlier sibling of the active project, not an ancestor of
    // it: its own branch arm is NOT on the path, but the rail passes
    // through and below it on the way to F1, so its continuation lights up.
    expect(node(nodes, 'f0')?.isOnActivePath).toBe(false);
    expect(node(nodes, 'f0')?.continuationActive).toBe(true);

    // G0a sits inside F0's subtree, entirely above F1 in the list: the
    // column it inherits from F0's rail is on the way to F1, so it is lit,
    // even though G0a's own branch is not on the path at all.
    expect(node(nodes, 'g0a')?.isOnActivePath).toBe(false);
    expect(node(nodes, 'g0a')?.ancestorActive).toEqual([true]);

    // F1 itself is the active project: its own arm lights up, and (being
    // the last child) it has no continuation to light.
    expect(node(nodes, 'f1')?.isOnActivePath).toBe(true);
    expect(node(nodes, 'f1')?.continuationActive).toBe(false);
  });
});
