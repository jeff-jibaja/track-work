import { Directive } from '@angular/core';

/**
 * Styles any element as a glass panel.
 * A directive (instead of a wrapper component) keeps the DOM flat.
 *
 * ```html
 * <header appPanel class="hero">…</header>
 * ```
 */
@Directive({
  selector: '[appPanel]',
  host: { class: 'ui-panel' },
})
export class PanelDirective {}
