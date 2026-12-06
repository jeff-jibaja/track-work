import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WorkspaceBackgroundComponent } from './presentation/shared/ui/workspace-background/workspace-background';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, WorkspaceBackgroundComponent],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {}
