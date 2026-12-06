import { Pipe, PipeTransform } from '@angular/core';

/** Formats a byte count as `820 B`, `48 KB` or `1.4 MB`. */
@Pipe({ name: 'fileSize' })
export class FileSizePipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return '0 KB';
    }

    if (value < 1024) {
      return `${Math.round(value)} B`;
    }

    const kilobytes = value / 1024;
    if (kilobytes < 1024) {
      return `${Math.round(kilobytes)} KB`;
    }

    return `${(kilobytes / 1024).toFixed(1)} MB`;
  }
}
