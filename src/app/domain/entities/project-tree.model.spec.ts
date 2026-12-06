import { Project } from './project.model';
import {
  ancestorIds,
  childIds,
  descendantIds,
  isContainer,
  subtreeIds,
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
