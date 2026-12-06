import { DEFAULT_PROJECT_ID } from '../../domain/entities/project.model';
import { Task } from '../../domain/entities/task.model';
import { createId } from '../id/create-id';

interface SampleTask {
  readonly title: string;
  readonly note: string;
  readonly status: Task['status'];
  readonly points: number;
}

const SAMPLE_TASKS: readonly SampleTask[] = [
  {
    title: 'Review the Q4 launch brief',
    note: 'Design + copy, final pass',
    status: 'todo',
    points: 3,
  },
  {
    title: 'Book flights for the Berlin offsite',
    note: 'Before Thursday',
    status: 'todo',
    points: 1,
  },
  {
    title: 'Outline the onboarding email series',
    note: 'Five emails, friendly tone',
    status: 'todo',
    points: 5,
  },
  {
    title: 'Polish the dashboard motion pass',
    note: 'Easing + stagger timings',
    status: 'progress',
    points: 3,
  },
  {
    title: 'Draft the investor update',
    note: 'Numbers due Friday',
    status: 'progress',
    points: 5,
  },
  {
    title: 'Ship the pricing page refresh',
    note: 'Merged at 09:20',
    status: 'done',
    points: 5,
  },
  {
    title: 'Sync with the design guild',
    note: 'Notes saved in Notion',
    status: 'done',
    points: 2,
  },
];

/** First-run content, so the board is never empty on a fresh install. */
export function createSampleTasks(): readonly Task[] {
  return SAMPLE_TASKS.map((sample) => ({
    id: createId(),
    projectId: DEFAULT_PROJECT_ID,
    ...sample,
  }));
}
