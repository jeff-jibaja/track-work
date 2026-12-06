import { Injectable } from '@angular/core';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { createId } from './create-id';

@Injectable({ providedIn: 'root' })
export class CryptoIdGenerator extends IdGenerator {
  next(): string {
    return createId();
  }
}
