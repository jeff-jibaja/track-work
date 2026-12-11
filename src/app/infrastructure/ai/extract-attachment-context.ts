import { isFileNote, ProjectNote } from '../../domain/entities/project-note.model';

/** Each attachment contributes at most this many characters of text. */
const MAX_ATTACHMENT_CHARS = 8_000;
/** Hard cap for the whole consolidated notes context. */
const MAX_CONTEXT_CHARS = 60_000;
/** Max chars of a single blob to encode as base64 for the image prompt (avoid token overflow). */
const MAX_IMAGE_CHARS = 4_000;

const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/sql',
  'application/toml',
  'application/xhtml+xml',
  'application/rtf',
]);

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yml', 'yaml', 'toml',
  'log', 'html', 'htm', 'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx',
  'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cpp', 'cs', 'php',
  'sh', 'bash', 'zsh', 'sql', 'ini', 'cfg', 'conf', 'env',
]);

export interface AttachmentContextResult {
  /** Note bodies plus extracted attachment text, ready for the prompt. */
  readonly contextText: string;
  /** Display names of attachments this text-only provider cannot read. */
  readonly unsupported: readonly string[];
  /** Attachments that are images (base64-encoded, limited size). To be included in prompts only when using a vision-capable model. */
  readonly imageAttachments: readonly ImageAttachment[];
}

export interface ImageAttachment {
  readonly name: string;
  readonly mimeType: string;
  /** Base64-encoded blob content, limited to MAX_IMAGE_CHARS characters to avoid context overflow. */
  readonly base64: string;
}

function isTextLike(mimeType: string, fileName: string): boolean {
  if (mimeType.startsWith('text/')) {
    return true;
  }
  if (TEXT_MIME_TYPES.has(mimeType.toLowerCase())) {
    return true;
  }
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  return extension !== '' && TEXT_EXTENSIONS.has(extension);
}

function isImageLike(mimeType: string, fileName: string): boolean {
  if (mimeType.startsWith('image/')) {
    return true;
  }
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(extension);
}

export function attachmentDisplayName(note: ProjectNote): string {
  return note.attachment?.fileName || note.title;
}

/**
 * Builds the consolidated notes context (HU-018): text note bodies plus the
 * readable text of attachments. Binary attachments are reported as unsupported
 * instead of being sent. Secret notes never reach this function, but they are
 * also skipped defensively.
 */
export async function extractAttachmentContext(
  notes: readonly ProjectNote[],
  blobs: ReadonlyMap<string, Blob | null>,
): Promise<AttachmentContextResult> {
  const textBlocks: string[] = [];
  const unsupported: string[] = [];
  const imageAttachments: ImageAttachment[] = [];

  for (const note of notes) {
    if (note.kind === 'secret') {
      continue;
    }

    if (!isFileNote(note.kind)) {
      if (note.body.trim()) {
        textBlocks.push(`Note "${note.title}":\n${note.body.trim()}`);
      }
      continue;
    }

    const name = attachmentDisplayName(note);
    const blob = blobs.get(note.id) ?? null;

    if (!blob) {
      unsupported.push(name);
      continue;
    }

    if (isTextLike(blob.type, name)) {
      // Regular text attachment (markdown, csv, json, etc.)
      const text = (await blob.text()).slice(0, MAX_ATTACHMENT_CHARS).trim();
      if (text) {
        textBlocks.push(`Attachment "${name}":\n${text}`);
      }
    } else if (isImageLike(blob.type, name)) {
      // Image attachment: encode as base64 (limited size) for vision-capable models
      try {
        const raw = await blob.arrayBuffer();
        const u8 = new Uint8Array(raw);
        const chars = String.fromCharCode(...u8).slice(0, MAX_IMAGE_CHARS);
        const base64 = btoa(chars);
        imageAttachments.push({
          name,
          mimeType: blob.type || 'application/octet-stream',
          base64,
        });
      } catch {
        // If conversion fails, fall through to unsupported
        unsupported.push(name);
      }
    } else {
      // Non-text, non-image attachment (PDF, executable, etc.)
      unsupported.push(name);
    }
  }

  const contextText = textBlocks.join('\n\n').slice(0, MAX_CONTEXT_CHARS);

  return { contextText, unsupported, imageAttachments };
}
