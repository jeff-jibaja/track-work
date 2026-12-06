import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Ambient background of the workspace: soft, slowly drifting light blobs. */
@Component({
  selector: 'app-workspace-background',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <span class="blob blob--one"></span>
    <span class="blob blob--two"></span>
    <span class="blob blob--three"></span>
  `,
  styleUrl: './workspace-background.css',
})
export class WorkspaceBackgroundComponent {}
