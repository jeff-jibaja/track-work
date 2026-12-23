import { Project } from '../../../../../domain/entities/project.model';
import {
  BRANCH_PALETTE,
  assignBranchColors,
  buildSidebarGraph,
  nodeXForDepth,
} from './project-sidebar-graph';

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

describe('assignBranchColors', () => {
  const projects = [
    project('root', null),
    project('a', 'root'),
    project('b', 'root'),
    project('a1', 'a'),
  ];

  it('cycles root colors and gives every sibling a distinct non-parent color', () => {
    const colors = assignBranchColors(projects);

    expect(colors.get('root')).toBe(BRANCH_PALETTE[0]);
    expect(colors.get('a')).toBe(BRANCH_PALETTE[1]);
    expect(colors.get('b')).toBe(BRANCH_PALETTE[2]);
    expect(colors.get('a1')).toBe(BRANCH_PALETTE[2]);
    expect(colors.get('b')).not.toBe(colors.get('a'));
  });

  it('still colors malformed cyclic data', () => {
    const cyclic = [project('x', 'y'), project('y', 'x')];
    const colors = assignBranchColors(cyclic);
    expect(colors.get('x')).toBeDefined();
    expect(colors.get('y')).toBeDefined();
  });
});

describe('buildSidebarGraph', () => {
  const rows = [
    { id: 'root', parentId: null, depth: 0, y: 30, color: BRANCH_PALETTE[0], onActivePath: true, active: false },
    { id: 'a', parentId: 'root', depth: 1, y: 90, color: BRANCH_PALETTE[1], onActivePath: true, active: false },
    { id: 'b', parentId: 'root', depth: 1, y: 150, color: BRANCH_PALETTE[2], onActivePath: false, active: false },
    { id: 'a1', parentId: 'a', depth: 2, y: 210, color: BRANCH_PALETTE[2], onActivePath: true, active: true },
  ];

  it('puts each node on its depth lane at the measured height', () => {
    const graph = buildSidebarGraph(rows, { width: 260, height: 260 });
    expect(graph.nodes.map((node) => node.x)).toEqual([
      nodeXForDepth(0),
      nodeXForDepth(1),
      nodeXForDepth(1),
      nodeXForDepth(2),
    ]);
    expect(graph.nodes.at(-1)).toMatchObject({ y: 210, active: true, onActivePath: true });
  });

  it('draws muted rails and curved arms for every parent-child relation', () => {
    const graph = buildSidebarGraph(rows, { width: 260, height: 260 });
    const inactive = graph.edges.filter((edge) => !edge.active);

    // root rail + arms to a/b; a rail + arm to a1.
    expect(inactive).toHaveLength(5);
    expect(inactive.filter((edge) => edge.d.includes(' C '))).toHaveLength(3);
    expect(inactive.every((edge) => edge.color === BRANCH_PALETTE[0] || edge.color === BRANCH_PALETTE[1])).toBe(true);
  });

  it('adds brighter active edges along the open path only', () => {
    const graph = buildSidebarGraph(rows, { width: 260, height: 260 });
    const active = graph.edges.filter((edge) => edge.active);

    expect(active.map((edge) => edge.color)).toEqual([BRANCH_PALETTE[0], BRANCH_PALETTE[1]]);
    expect(active.every((edge) => edge.d.includes(' C '))).toBe(true);
  });

  it('draws straight vertical edges once the depth cap shares a lane', () => {
    const deep = [
      { id: 'd0', parentId: null, depth: 0, y: 20, color: BRANCH_PALETTE[0], onActivePath: true, active: false },
      { id: 'd1', parentId: 'd0', depth: 1, y: 70, color: BRANCH_PALETTE[1], onActivePath: true, active: false },
      { id: 'd2', parentId: 'd1', depth: 2, y: 120, color: BRANCH_PALETTE[2], onActivePath: true, active: false },
      { id: 'd3', parentId: 'd2', depth: 3, y: 170, color: BRANCH_PALETTE[3], onActivePath: true, active: false },
      { id: 'd4', parentId: 'd3', depth: 4, y: 220, color: BRANCH_PALETTE[4], onActivePath: true, active: true },
    ];
    const graph = buildSidebarGraph(deep, { width: 260, height: 260 });
    expect(nodeXForDepth(4)).toBe(nodeXForDepth(3));
    const depthCapEdge = graph.edges.find((edge) => edge.d.startsWith(`M ${nodeXForDepth(3)} 170`));
    expect(depthCapEdge?.d).toContain(' L ');
    expect(depthCapEdge?.d).not.toContain(' C ');
  });

  it('does not draw edges for collapsed children that are not visible', () => {
    const graph = buildSidebarGraph(rows.slice(0, 1), { width: 260, height: 60 });
    expect(graph.edges).toEqual([]);
  });
});
