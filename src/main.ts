import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { widgetConfig } from './app/widget.config';
import { App } from './app/app';
import { ProjectWidgetComponent } from './app/presentation/features/widget/project-widget/project-widget';

const isWidget = new URLSearchParams(window.location.search).get('widget') === '1';

if (isWidget) {
  document.documentElement.classList.add('widget-mode');
  // The widget component lives on its own selector; mount a matching host
  // instead of `app-root` so bootstrapApplication finds an element.
  const host = document.createElement('app-project-widget');
  const appRoot = document.querySelector('app-root');
  if (appRoot) {
    appRoot.replaceWith(host);
  } else {
    document.body.appendChild(host);
  }
  bootstrapApplication(ProjectWidgetComponent, widgetConfig).catch((err) => console.error(err));
} else {
  bootstrapApplication(App, appConfig).catch((err) => console.error(err));
}
