/**
 * Domain entity: a note attached to a project.
 *
 * Notes can be plain text, a secret (masked in the UI), an image or any other
 * document. Binary files live outside the note (see `AttachmentRepository`), the
 * note only keeps the metadata that can be serialised.
 */

export const NOTE_KINDS = ['text', 'secret', 'image', 'document'] as const;

export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_KIND_LABELS: Readonly<Record<NoteKind, string>> = {
  text: 'Text',
  secret: 'Secret',
  image: 'Image',
  document: 'Document',
};

export interface NoteAttachment {
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
}

export interface ProjectNote {
  readonly id: string;
  readonly projectId: string;
  readonly kind: NoteKind;
  readonly title: string;
  /** Text or secret content. Empty for file based notes. */
  readonly body: string;
  readonly attachment: NoteAttachment | null;
  readonly createdAt: string;
}

/** Editable part of a note, as provided by the user. */
export interface NoteDraft {
  readonly kind: NoteKind;
  readonly title: string;
  readonly body: string;
  readonly attachment: NoteAttachment | null;
}

export function isNoteKind(value: unknown): value is NoteKind {
  return typeof value === 'string' && (NOTE_KINDS as readonly string[]).includes(value);
}

export function isFileNote(kind: NoteKind): boolean {
  return kind === 'image' || kind === 'document';
}

function fallbackTitle(kind: NoteKind, attachment: NoteAttachment | null): string {
  if (attachment?.fileName) {
    return attachment.fileName;
  }

  return kind === 'secret' ? 'Secret' : kind === 'text' ? 'Note' : 'Attachment';
}

/** Builds a valid note, normalising user input. */
export function createNote(
  id: string,
  projectId: string,
  draft: NoteDraft,
  createdAt: string,
): ProjectNote {
  const kind = isNoteKind(draft.kind) ? draft.kind : 'text';
  const attachment = isFileNote(kind) ? draft.attachment : null;

  return {
    id,
    projectId,
    kind,
    title: draft.title.trim() || fallbackTitle(kind, attachment),
    // HU-022: an agent-summary note is a document WITH a Markdown body, so
    // documents keep their body; only images stay bodyless.
    body: kind === 'image' ? '' : draft.body,
    attachment,
    createdAt,
  };
}
