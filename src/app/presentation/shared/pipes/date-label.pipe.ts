import { Pipe, PipeTransform } from '@angular/core';
import { formatIsoDate } from '../../../application/format/format-date';

/** Formats `YYYY-MM-DD` as a readable date, keeping the local day. */
@Pipe({ name: 'dateLabel' })
export class DateLabelPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return formatIsoDate(value) || 'No date';
  }
}
