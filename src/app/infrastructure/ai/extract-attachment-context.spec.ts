import { TestBed } from '@angular/core/testing';
import { extractAttachmentContext } from './extract-attachment-context';
import { createNote, ProjectNote } from '../../domain/entities/project-note.model';

function note(
  id: string,
  projectId: string,
  kind: ProjectNote['kind'],
  body: string,
  attachment: ProjectNote['attachment'] = null,
): ProjectNote {
  return createNote(id, projectId, { kind, title: `Note ${id}`, body, attachment }, '2026-11-17T10:00:00.000Z');
}

describe('extractAttachmentContext', () => {
  it('includes text note bodies', async () => {
    const notes = [note('1', 'p', 'text', 'Launch checklist: review copy')];
    const result = await extractAttachmentContext(notes, new Map([['1', null]]));

    expect(result.contextText).toContain('Launch checklist');
    expect(result.unsupported).toEqual([]);
  });

  it('includes readable text attachments as extracted text', async () => {
    const notes = [
      note('1', 'p', 'document', '', {
        fileName: 'spec.md',
        mimeType: 'text/markdown',
        size: 20,
      }),
    ];
    const blobs = new Map([['1', new Blob(['# Spec\nShip it'], { type: 'text/markdown' })]]);

    const result = await extractAttachmentContext(notes, blobs);

    expect(result.contextText).toContain('spec.md');
    expect(result.contextText).toContain('Ship it');
    expect(result.unsupported).toEqual([]);
  });

  it('accepts text-like formats by extension even with a generic mime type', async () => {
    const notes = [
      note('1', 'p', 'document', '', {
        fileName: 'notes.csv',
        mimeType: 'application/octet-stream',
        size: 10,
      }),
    ];
    const blobs = new Map([['1', new Blob(['a,b'], { type: 'application/octet-stream' })]]);

    const result = await extractAttachmentContext(notes, blobs);

    expect(result.contextText).toContain('a,b');
    expect(result.unsupported).toEqual([]);
  });

  it('flags images and binary documents as unsupported', async () => {
    const notes = [
      note('1', 'p', 'image', '', { fileName: 'shot.png', mimeType: 'image/png', size: 5 }),
      note('2', 'p', 'document', '', { fileName: 'brief.pdf', mimeType: 'application/pdf', size: 5 }),
    ];
    const blobs = new Map([
      ['1', new Blob([], { type: 'image/png' })],
      ['2', new Blob(['%PDF'], { type: 'application/pdf' })],
    ]);

    const result = await extractAttachmentContext(notes, blobs);

    expect(result.contextText).toBe('');
    expect(result.unsupported).toEqual(['brief.pdf']);
    expect(result.imageAttachments).toEqual([
      expect.objectContaining({ name: 'shot.png' }),
    ]);
  });

  it('flags attachments whose blob is missing', async () => {
    const notes = [
      note('1', 'p', 'document', '', { fileName: 'a.txt', mimeType: 'text/plain', size: 2 }),
    ];

    const result = await extractAttachmentContext(notes, new Map([['1', null]]));

    expect(result.unsupported).toEqual(['a.txt']);
  });

  it('excludes secret notes entirely, even defensively', async () => {
    const notes = [
      note('1', 'p', 'secret', 'the password is hunter2'),
      note('2', 'p', 'text', 'normal note'),
    ];

    const result = await extractAttachmentContext(notes, new Map());

    expect(result.contextText).toContain('normal note');
    expect(result.contextText).not.toContain('hunter2');
  });
});
