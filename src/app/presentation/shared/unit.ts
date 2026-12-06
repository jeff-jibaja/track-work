import { Project, projectUnit } from '../../domain/entities/project.model';

/** Short unit label of a project: `pts` (points) or `h` (hours). HU-021. */
export function unitLabel(project: Project | null | undefined): 'pts' | 'h' {
  return project ? projectUnit(project) : 'pts';
}

/** Long unit word for captions: `points` or `hours`. */
export function unitWord(unit: 'pts' | 'h'): string {
  return unit === 'h' ? 'hours' : 'points';
}
