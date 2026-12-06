import { Pipe, PipeTransform } from '@angular/core';
import { formatTimestamp } from '../../../application/format/format-date';

/** Formats an ISO timestamp for the activity timeline. */
@Pipe({ name: 'timestamp' })
export class TimestampPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return value ? formatTimestamp(value) : '';
  }
}
