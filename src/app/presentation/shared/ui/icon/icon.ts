import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'edit'
  | 'trash'
  | 'plus'
  | 'close'
  | 'note'
  | 'history'
  | 'settings'
  | 'palette'
  | 'list'
  | 'sparkles'
  | 'bell'
  | 'eye'
  | 'eye-off'
  | 'copy'
  | 'file'
  | 'image'
  | 'lock'
  | 'calendar'
  | 'download'
  | 'arrow-up'
  | 'arrow-down'
  | 'chevron'
  | 'paperclip'
  | 'link'
  | 'check'
  | 'upload'
  | 'search'
  | 'terminal'
  | 'stop'
  | 'expand'
  | 'move';

/** Inline SVG icon set. Reusable anywhere an icon is needed. */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.stroke-width]="weight()"
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
    >
      @switch (name()) {
        @case ('edit') {
          <path d="M4 20h4l10-10a2.83 2.83 0 0 0-4-4L4 16v4Z" />
          <path d="M13.5 6.5 17.5 10.5" />
        }
        @case ('bell') {
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        }
        @case ('trash') {
          <path d="M5 7h14" />
          <path d="M9 7V5.8A1.8 1.8 0 0 1 10.8 4h2.4A1.8 1.8 0 0 1 15 5.8V7" />
          <path d="M6.6 7l.8 11a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9l.8-11" />
        }
        @case ('plus') {
          <path d="M12 5v14M5 12h14" />
        }
        @case ('close') {
          <path d="M6 6l12 12M18 6 6 18" />
        }
        @case ('note') {
          <path d="M5 3.5h8.5L19 9v11.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" />
          <path d="M13.5 3.5V9H19" />
          <path d="M8 13h8M8 16.5h5" />
        }
        @case ('history') {
          <path d="M3 12a9 9 0 1 0 3.2-6.9" />
          <path d="M3 4.5V9h4.5" />
          <path d="M12 8v4.5l3 1.8" />
        }
        @case ('settings') {
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2" />
          <path d="M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
        }
        @case ('palette') {
          <path
            d="M12 3.5a8.5 8.5 0 1 0 0 17h1.1a2.1 2.1 0 0 0 .8-4 2.1 2.1 0 0 1 .8-4H16a4.5 4.5 0 0 0-4-9Z"
          />
          <circle cx="7.6" cy="11" r=".8" fill="currentColor" stroke="none" />
          <circle cx="10.2" cy="7.4" r=".8" fill="currentColor" stroke="none" />
          <circle cx="14.4" cy="7.8" r=".8" fill="currentColor" stroke="none" />
        }
        @case ('list') {
          <path d="M9 6h11M9 12h11M9 18h11" />
          <circle cx="4.5" cy="6" r="1" />
          <circle cx="4.5" cy="12" r="1" />
          <circle cx="4.5" cy="18" r="1" />
        }
        @case ('chevron') {
          <path d="M9 6l6 6-6 6" />
        }
        @case ('sparkles') {
          <path d="M12 3l1.6 4.9L18.5 9.5l-4.9 1.6L12 16l-1.6-4.9L5.5 9.5l4.9-1.6L12 3Z" />
          <path d="M18.5 15l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z" />
        }
        @case ('eye') {
          <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
          <circle cx="12" cy="12" r="2.5" />
        }
        @case ('eye-off') {
          <path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.8" />
          <path d="M6.3 7.9A17 17 0 0 0 2 12s3.6 6 10 6a9.7 9.7 0 0 0 4.1-.9" />
          <path d="M4 4l16 16" />
        }
        @case ('copy') {
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" />
        }
        @case ('file') {
          <path d="M6 3.5h7.5L18.5 8v12.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" />
          <path d="M13.5 3.5V8h5" />
        }
        @case ('image') {
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4.5 17 4.8-4.8 3.2 3.2 2.5-2.5 4.5 4.5" />
        }
        @case ('lock') {
          <rect x="5" y="10" width="14" height="10" rx="2" />
          <path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10" />
        }
        @case ('calendar') {
          <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
          <path d="M8 3v4M16 3v4M3.5 10h17" />
        }
        @case ('download') {
          <path d="M12 4v11" />
          <path d="m7 11 5 5 5-5" />
          <path d="M5 20h14" />
        }
        @case ('arrow-up') {
          <path d="M12 19V5" />
          <path d="m6 11 6-6 6 6" />
        }
        @case ('arrow-down') {
          <path d="M12 5v14" />
          <path d="m6 13 6 6 6-6" />
        }
        @case ('paperclip') {
          <path
            d="M20 11.5 12.6 19a4.5 4.5 0 0 1-6.4-6.4l7.4-7.4a3 3 0 0 1 4.3 4.3l-7.4 7.4a1.5 1.5 0 0 1-2.1-2.1l6.7-6.7"
          />
        }
        @case ('link') {
          <path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7" />
          <path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7" />
        }
        @case ('check') {
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        }
        @case ('upload') {
          <path d="M12 15V4" />
          <path d="m7 9 5-5 5 5" />
          <path d="M5 20h14" />
        }
        @case ('search') {
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        }
        @case ('terminal') {
          <rect x="3" y="4.5" width="18" height="15" rx="2" />
          <path d="m7 9 3 3-3 3" />
          <path d="M13 15h4" />
        }
        @case ('stop') {
          <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
        }
        @case ('move') {
          <path d="M12 3v18M3 12h18" />
          <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
        }
        @case ('expand') {
          <path d="M9 4H4v5" />
          <path d="M15 20h5v-5" />
          <path d="M4 9l6-6" />
          <path d="M20 15l-6 6" />
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    svg {
      display: block;
    }
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input(14);
  readonly weight = input(1.7);
}
