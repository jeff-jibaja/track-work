import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, DebugElement } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RichEditorComponent } from './rich-editor';

@Component({
  imports: [ReactiveFormsModule, RichEditorComponent],
  template: `<app-rich-editor [formControl]="control" [showPreview]="true" />`,
})
class HostComponent {
  readonly control = new FormControl('');
}

describe('RichEditorComponent (HU-016)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let rich: RichEditorComponent;

  const markdown = (): string => host.control.value ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    const target: DebugElement | undefined = fixture.debugElement.query(
      (node) => node.componentInstance instanceof RichEditorComponent,
    );
    rich = target!.componentInstance as RichEditorComponent;
  });

  it('creates the editor toolbar once ready', () => {
    expect(fixture.nativeElement.querySelector('.rich-editor__toolbar')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.rich-editor__tool').length).toBeGreaterThan(5);
  });

  it('round-trips Markdown: writeValue renders, edits serialize back to Markdown', () => {
    rich.writeValue('# Hello\n\n- [ ] task\n\n| a | b |\n| - | - |\n| 1 | 2 |');
    fixture.detectChanges();

    const area = fixture.nativeElement.querySelector('.rich-editor__input') as HTMLElement;
    expect(area.querySelector('h1')?.textContent).toContain('Hello');
    expect(area.querySelectorAll('ul li').length).toBeGreaterThan(0);

    // Editing flows back through the form control as Markdown.
    rich.insertText('appended note');
    const value = markdown();
    expect(value).toContain('# Hello');
    expect(value).toContain('appended note');
    expect(value).toContain('- [ ] task');
    expect(value).toContain('| a | b |');
  });

  it('renders a live sanitized preview alongside the editor', () => {
    rich.writeValue('**bold** <img src=x onerror=alert(1)>');
    fixture.detectChanges();

    const preview = fixture.nativeElement.querySelector('.rich-editor__preview') as HTMLElement;
    expect(preview).not.toBeNull();
    expect(preview.querySelector('strong')?.textContent).toBe('bold');
    expect(preview.querySelector('img')).toBeNull();
  });

  it('emits pasted image files instead of embedding binary', () => {
    let pasted: readonly File[] | null = null;
    rich.filesPasted.subscribe((files) => (pasted = files));

    const area = fixture.nativeElement.querySelector('.ProseMirror') as HTMLElement;
    const file = new File(['png'], 'shot.png', { type: 'image/png' });
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [file],
        types: ['Files'],
        items: [],
        getData: () => '',
      },
    });
    area.dispatchEvent(event);

    expect(pasted).not.toBeNull();
    expect(pasted![0].name).toBe('shot.png');
    // No binary was inserted into the Markdown.
    expect(markdown()).not.toContain('PNG');
  });
});
