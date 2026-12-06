import { Injectable } from '@angular/core';
import { Clock } from '../../domain/ports/clock.port';
import { toLocalIsoDate } from './local-date';

@Injectable({ providedIn: 'root' })
export class SystemClock extends Clock {
  nowIso(): string {
    return new Date().toISOString();
  }

  today(): string {
    return toLocalIsoDate(new Date());
  }
}
