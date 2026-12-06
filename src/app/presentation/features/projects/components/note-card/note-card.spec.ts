import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoteCardComponent } from './note-card';
import { NotesStore } from '../../../../../application/notes.store';
import { ProjectNote } from '../../../../../domain/entities/project-note.model';

const NOTE: ProjectNote = {
  id: 'n1',
  projectId: 'p1',
  kind: 'text',
  title: 'Checklist note',
  body: '- [ ] first\n- [x] second\n\n| a | b |\n| - | - |\n| 1 | 2 |',
  createdAt: '2026-11-17T10:00:00.000Z',
  attachment: null,
};

describe('NoteCardComponent (HU-016 markdown)', () => {
  let fixture: ComponentFixture<NoteCardComponent>;
  let updateBody: { updateBody: (id: string, body: string) => void; calls: string[][]; readAttachment: () => Promise<null> };

  beforeEach(async () => {
    const calls: string[][] = [];
    const storeStub = {
      updateBody: (id: string, body: string) => calls.push([id, body]),
      calls,
      readAttachment: () => Promise.resolve(null),
    };

    await TestBed.configureTestingModule({
      imports: [NoteCardComponent],
      providers: [{ provide: NotesStore, useValue: storeStub }],
    }).compileComponents();

    updateBody = storeStub;
    fixture = TestBed.createComponent(NoteCardComponent);
    fixture.componentRef.setInput('note', NOTE);
    fixture.detectChanges();
  });

  it('renders the Markdown body (tables and checkboxes) sanitized', () => {
    const body = fixture.nativeElement.querySelector('.markdown-body') as HTMLElement;
    expect(body.querySelector('table')).not.toBeNull();
    expect(body.querySelectorAll('input.task-list-item-checkbox').length).toBe(2);
    expect(body.querySelector('script')).toBeNull();
  });

  it('toggling the nth checkbox persists the rewritten Markdown', () => {
    const body = fixture.nativeElement.querySelector('.markdown-body') as HTMLElement;
    const boxes = body.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox');
    boxes[0].checked = true;
    boxes[0].dispatchEvent(new Event('change', { bubbles: true }));

    expect(updateBody.calls.length).toBe(1);
    expect(updateBody.calls[0][0]).toBe('n1');
    expect(updateBody.calls[0][1]).toBe('- [x] first\n- [x] second\n\n| a | b |\n| - | - |\n| 1 | 2 |');
  });

  it('toggling a checked box unchecks it in the stored Markdown', () => {
    const body = fixture.nativeElement.querySelector('.markdown-body') as HTMLElement;
    const boxes = body.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox');
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change', { bubbles: true }));

    expect(updateBody.calls[0][1]).toBe('- [ ] first\n- [ ] second\n\n| a | b |\n| - | - |\n| 1 | 2 |');
  });

  it('a raw-source toggle shows the Markdown source without rendering it', () => {
    const toggle = fixture.nativeElement.querySelector(
      'button[aria-label="Show Markdown source"]',
    ) as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    toggle.click();
    fixture.detectChanges();

    const source = fixture.nativeElement.querySelector('.note__body--source') as HTMLElement;
    expect(source.textContent).toContain('- [ ] first');
    expect(fixture.nativeElement.querySelector('.markdown-body table')).toBeNull();
  });

  it('secrets stay plain text (no markdown rendering)', () => {
    fixture.componentRef.setInput('note', {
      ...NOTE,
      kind: 'secret',
      body: 'hunter2 **not markdown**',
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.markdown-body')).toBeNull();

    const reveal = fixture.nativeElement.querySelector(
      'button[aria-label="Reveal secret"]',
    ) as HTMLButtonElement;
    reveal.click();
    fixture.detectChanges();

    expect((fixture.nativeElement.querySelector('.note__value') as HTMLElement).textContent)
      .toContain('hunter2 **not markdown**');
  });
});
