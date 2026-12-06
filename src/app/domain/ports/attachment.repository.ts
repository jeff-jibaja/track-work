/**
 * Port for binary attachments. Images and documents are too large for the
 * synchronous key/value storage, so implementations use an async store.
 */
export abstract class AttachmentRepository {
  abstract save(id: string, file: Blob): Promise<void>;
  abstract load(id: string): Promise<Blob | null>;
  abstract remove(id: string): Promise<void>;

  /**
   * Removes every stored binary (HU-010 import). Optional: the default is a
   * no-op, only backends with a real binary store need to override it.
   */
  async clearAttachments(): Promise<void> {}

  /** Read without swallowing storage errors before replacing an existing file. */
  loadForReplacement(id: string): Promise<Blob | null> {
    return this.load(id);
  }

  /** Remove without swallowing storage errors while rolling back a replacement. */
  removeForReplacement(id: string): Promise<void> {
    return this.remove(id);
  }
}
