import { Pipe, PipeTransform } from '@angular/core';
import { ActivityType } from '../../../domain/entities/activity.model';

const LABELS: Readonly<Record<ActivityType, string>> = {
  'project.created': 'Created project',
  'project.updated': 'Updated project',
  'project.deleted': 'Deleted project',
  'task.created': 'Added task',
  'task.updated': 'Updated task',
  'task.moved': 'Moved task',
  'task.deleted': 'Deleted task',
  'task.imported': 'Imported tasks',
  'subtask.created': 'Added subtask',
  'subtask.updated': 'Updated subtask',
  'subtask.moved': 'Reordered subtask',
  'subtask.completed': 'Completed subtask',
  'subtask.deleted': 'Deleted subtask',
  'note.created': 'Added note',
  'note.updated': 'Edited note',
  'note.deleted': 'Deleted note',
  'alert.created': 'Added alert',
  'alert.updated': 'Updated alert',
  'alert.deleted': 'Deleted alert',
  'task.agent-run': 'Ran agent on task',
  'subtask.agent-run': 'Ran agent on subtask',
};

/** Human readable action of an activity entry. */
@Pipe({ name: 'activityLabel' })
export class ActivityLabelPipe implements PipeTransform {
  transform(value: ActivityType): string {
    return LABELS[value];
  }
}
