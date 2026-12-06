import { Pipe, PipeTransform } from '@angular/core';
import { formatPoints } from '../../../domain/entities/task.model';

/**
 * Formats a stored estimate in the project's unit (HU-021): `1 pt` / `3 pts`
 * for points projects, `4 h` / `2.5 h` for hours projects. Call sites pass
 * the short unit of the owning project.
 */
@Pipe({ name: 'points' })
export class PointsPipe implements PipeTransform {
  transform(value: number | null | undefined, unit: 'pts' | 'h' = 'pts'): string {
    const points = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    return unit === 'h' ? `${points} h` : formatPoints(points);
  }
}
