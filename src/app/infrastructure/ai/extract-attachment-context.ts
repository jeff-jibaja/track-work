import { isFileNote, ProjectNote } from '../../domain/entities/project-note.model';

/** Each attachment contributes at most this many characters of text. */
const MAX_ATTACHMENT_CHARS = 8_000;
/** Hard cap for the whole consolidated notes context. */
const MAX_CONTEXT_CHARS = 60_000;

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
  'sh', 'bash', 'zsh', 'sql', 'ini', 'cfg', 'conf', 'env', 'svg',
]);

export interface AttachmentContextResult {
  /** Note bodies plus extracted attachment text, ready for the prompt. */
  readonly contextText: string;
  /** Display names of attachments this text-only provider cannot read. */
  readonly unsupported: readonly string[];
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
  const blocks: string[] = [];
  const unsupported: string[] = [];

  for (const note of notes) {
    if (note.kind === 'secret') {
      continue;
    }

    if (!isFileNote(note.kind)) {
      if (note.body.trim()) {
        blocks.push(`Note "${note.title}":\n${note.body.trim()}`);
      }
      continue;
    }

    const name = attachmentDisplayName(note);
    const blob = blobs.get(note.id) ?? null;
    if (!blob || !isTextLike(blob.type, name)) {
      unsupported.push(name);
      continue;
    }

    const text = (await blob.text()).slice(0, MAX_ATTACHMENT_CHARS).trim();
    if (text) {
      blocks.push(`Attachment "${name}":\n${text}`);
    }
  }

  return { contextText: blocks.join('\n\n').slice(0, MAX_CONTEXT_CHARS), unsupported };
}
