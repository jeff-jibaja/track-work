/** Port used by the use cases to create identifiers without knowing the platform. */
export abstract class IdGenerator {
  abstract next(): string;
}
