import { ProjectAlert } from '../entities/project-alert.model';

/** Persistence port for the alerts (reminders) of the workspace. */
export abstract class AlertRepository {
  abstract load(): readonly ProjectAlert[];
  abstract save(alerts: readonly ProjectAlert[]): void;
}
