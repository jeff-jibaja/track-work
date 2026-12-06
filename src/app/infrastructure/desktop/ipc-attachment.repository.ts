import { Injectable } from '@angular/core';
import { AttachmentRepository } from '../../domain/ports/attachment.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the binary attachments port.
 * Keys mirror the web implementation: a note id, or `subtask:<sid>:<aid>`;
 * the main process uses the key shape to pick the right table. Files travel
 * as `Uint8Array` over IPC and as `Blob` at the port boundary.
 */
@Injectable({ providedIn: 'root' })
export class IpcAttachmentRepository extends AttachmentRepository {
  async save(id: string, file: Blob): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    const data = new Uint8Array(await file.arrayBuffer());
    await bridge.attachments.save(id, {
      // The file name lives with the note/subtask metadata; the binary only
      // keeps its mime type for serving it back.
      fileName: '',
      mimeType: file.type || 'application/octet-stream',
      size: data.byteLength,
      data,
    });
  }

  async load(id: string): Promise<Blob | null> {
    const bridge = desktopBridge();
    if (!bridge) {
      return null;
    }

    const binary = await bridge.attachments.load(id);
    if (!binary) {
      return null;
    }

    // Copy into a fresh buffer: structured-clone data can be read-only.
    return new Blob([binary.data.slice()], { type: binary.mimeType });
  }

  async remove(id: string): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    await bridge.attachments.remove(id);
  }
}
