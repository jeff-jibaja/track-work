import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { IconComponent } from '../icon/icon';
import { PanelDirective } from '../panel/panel.directive';

/**
 * Centered modal built on the native `<dialog>` element, so focus trapping,
 * Escape handling and the inert background come from the platform.
 *
 * ```html
 * <app-modal title="New project" (closed)="close()"> ... </app-modal>
 * ```
 */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelDirective, IconComponent],
  styleUrl: './modal.css',
  template: `
    <dialog
      #dialog
      class="modal"
      closedby="any"
      [class.modal--wide]="wide()"
      (cancel)="onCancel($event)"
      (click)="onBackdrop($event)"
    >
      <div class="modal__surface" appPanel>
        <header class="modal__header">
          <h2 class="modal__title">{{ title() }}</h2>
          <button
            type="button"
            class="modal__close"
            aria-label="Close"
            (click)="requestClose()"
          >
            <app-icon name="close" [size]="15" />
          </button>
        </header>
        <div class="modal__body">
          <ng-content />
        </div>
      </div>
    </dialog>
  `,
})
export class ModalComponent {
  readonly title = input.required<string>();
  readonly wide = input(false, { transform: booleanAttribute });

  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private isClosed = false;

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (!dialog.open) {
        dialog.showModal();
      }
    });
  }

  protected requestClose(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;

    const dialog = this.dialog().nativeElement;
    if (dialog.open) {
      dialog.close();
    }
    this.closed.emit();
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.requestClose();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.requestClose();
    }
  }
}
