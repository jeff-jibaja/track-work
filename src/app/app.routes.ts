import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'Today · Workspace',
    loadComponent: () =>
      import('./presentation/features/board/board-page/board-page').then((m) => m.BoardPage),
  },
  { path: '**', redirectTo: '' },
];
